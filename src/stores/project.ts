import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { useWorkspaceStore, type FileNode } from './workspace'
import { useSettingsStore } from './settings'
import { useCompilersStore } from './compilers'
import { useTasksStore } from './tasks'
import { joinPath } from '@/lib/paths'

export type ActionKind = 'run' | 'build' | 'preview' | 'check' | 'deploy' | 'test' | 'clean'

export interface ProjectAction {
  id: string
  label: string
  kind: ActionKind
  /** Arguments after the program, e.g. ['dev']. */
  args: string[]
  /** 'sinth' runs the resolved Sinth compiler; anything else is a program on PATH. */
  program: string
  /** What the action does, shown next to its name in menus. */
  about?: string
}

export interface ResolvedCompiler {
  source: 'project' | 'managed' | 'global' | null
  entry: string | null
  version: string | null
  node: string | null
}

type ProjectKind = 'sinth' | 'node' | 'rust' | 'python' | 'go' | null

const isWindows = navigator.userAgent.includes('Windows')

async function readText(path: string): Promise<string | null> {
  try { return await invoke<string>('read_text_file', { path }) } catch { return null }
}

async function listDir(path: string): Promise<FileNode[]> {
  try { return await invoke<FileNode[]>('read_directory', { path }) } catch { return [] }
}

/** Actions that start a long-running local server, shown as Stop while they run. */
export function isServer(action: ProjectAction): boolean {
  return action.kind === 'run' || action.kind === 'preview'
}

const POSIX_SHELL = /(^|[\\/])(ba|z|da|k|fi)?sh(\.exe)?$/i
const NODE_SCRIPTS = new Set(['npm', 'npx', 'pnpm', 'yarn'])

/** Tasks run in PowerShell on Windows, unless the terminal is set to a POSIX shell such as Git Bash. */
function taskShell(terminalShell: string): 'powershell' | 'posix' {
  return isWindows && !POSIX_SHELL.test(terminalShell.trim()) ? 'powershell' : 'posix'
}

/** Quotes one argument for the shell a task runs in. */
export function quoteArg(arg: string, shell: 'powershell' | 'posix'): string {
  if (/^[\w+:./-]+$/.test(arg)) return arg
  return shell === 'powershell' ? `'${arg.replace(/'/g, "''")}'` : `'${arg.replace(/'/g, `'\\''`)}'`
}

export const useProjectStore = defineStore('project', () => {
  const workspace = useWorkspaceStore()
  const settings = useSettingsStore()
  const compilers = useCompilersStore()

  const kind = ref<ProjectKind>(null)
  const actions = ref<ProjectAction[]>([])
  const compiler = ref<ResolvedCompiler | null>(null)
  const detecting = ref(false)
  let generation = 0

  const isSinth = computed(() => kind.value === 'sinth')
  const nodeMissing = computed(() => compilers.checked && !compilers.nodeReady && (kind.value === 'sinth' || kind.value === 'node'))

  async function refreshCompiler(forRoot?: string): Promise<void> {
    const root = forRoot ?? workspace.rootPath
    if (!root) { compiler.value = null; return }
    try { compiler.value = await invoke<ResolvedCompiler>('resolve_sinth', { root }) } catch { compiler.value = null }
  }

  async function detect(): Promise<void> {
    const root = workspace.rootPath
    const gen = ++generation
    if (!root) { kind.value = null; actions.value = []; compiler.value = null; return }
    detecting.value = true
    try {
      const [pkgRaw, configRaw, top] = await Promise.all([readText(joinPath(root, 'package.json')), readText(joinPath(root, 'sinth.config.json')), listDir(root)])
      let pkg: { scripts?: Record<string, string>; packageManager?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string> } | null = null
      if (pkgRaw) { try { pkg = JSON.parse(pkgRaw) } catch { pkg = null } }
      const hasSinthFiles = top.some(n => !n.isDirectory && n.name.endsWith('.sinth')) ||
        (top.some(n => n.isDirectory && n.name === 'pages') && (await listDir(joinPath(root, 'pages'))).some(n => n.name.endsWith('.sinth') || n.isDirectory))
      const usesSinth = configRaw !== null || hasSinthFiles || !!pkg?.dependencies?.['@yannosay/sinth'] || !!pkg?.devDependencies?.['@yannosay/sinth']
      const next: ProjectAction[] = []
      let nextKind: ProjectKind = null
      if (usesSinth) {
        nextKind = 'sinth'
        next.push(
          { id: 'dev', label: 'Run', kind: 'run', program: 'sinth', args: ['dev'], about: 'Start the site and update it on every save' },
          { id: 'build', label: 'Build', kind: 'build', program: 'sinth', args: ['build'], about: 'Make the finished site in dist/' },
          { id: 'preview', label: 'Try the build', kind: 'preview', program: 'sinth', args: ['preview'], about: 'Open the finished site in your browser' },
          { id: 'check', label: 'Check', kind: 'check', program: 'sinth', args: ['check'], about: 'Look for mistakes in every file' },
          { id: 'deploy', label: 'Deploy', kind: 'deploy', program: 'sinth', args: ['deploy'], about: 'Put the site online' },
        )
        // Projects set up with `sinth desktop init` also run and package as a native app.
        if (top.some(n => n.isDirectory && n.name === 'src-tauri')) {
          next.push(
            { id: 'desktop', label: 'Run app', kind: 'preview', program: 'sinth', args: ['desktop', 'dev'], about: 'Start the desktop app' },
            { id: 'desktop-build', label: 'Build app', kind: 'build', program: 'sinth', args: ['desktop', 'build'], about: 'Make installers' },
          )
        }
      } else if (pkg) {
        nextKind = 'node'
        let pm = (pkg.packageManager ?? '').split('@')[0]
        if (!pm) pm = top.some(n => n.name === 'pnpm-lock.yaml') ? 'pnpm' : top.some(n => n.name === 'yarn.lock') ? 'yarn' : 'npm'
        const scripts = pkg.scripts ?? {}
        const map: Array<[string, string, ActionKind]> = [['dev', 'Run', 'run'], ['start', 'Start', 'run'], ['build', 'Build', 'build'], ['preview', 'Preview', 'preview'], ['test', 'Test', 'test']]
        for (const [key, label, k] of map) if (scripts[key]) next.push({ id: key, label, kind: k, program: pm, args: pm === 'npm' ? ['run', key] : [key] })
      } else if (top.some(n => n.name === 'Cargo.toml')) {
        nextKind = 'rust'
        next.push({ id: 'run', label: 'Run', kind: 'run', program: 'cargo', args: ['run'] }, { id: 'build', label: 'Build', kind: 'build', program: 'cargo', args: ['build'] }, { id: 'test', label: 'Test', kind: 'test', program: 'cargo', args: ['test'] })
      } else if (top.some(n => n.name === 'go.mod')) {
        nextKind = 'go'
        next.push({ id: 'run', label: 'Run', kind: 'run', program: 'go', args: ['run', '.'] }, { id: 'test', label: 'Test', kind: 'test', program: 'go', args: ['test', './...'] })
      } else if (top.some(n => n.name === 'pyproject.toml' || n.name === 'requirements.txt')) {
        nextKind = 'python'
        next.push({ id: 'test', label: 'Test', kind: 'test', program: 'python', args: ['-m', 'pytest'] })
      }
      if (gen !== generation) return
      kind.value = nextKind
      actions.value = next
      await refreshCompiler(root)
    } finally {
      if (gen === generation) detecting.value = false
    }
  }

  /** PowerShell would pick npm.ps1, which fresh Windows installs refuse to run. */
  function program(name: string, shell: 'powershell' | 'posix'): string {
    return shell === 'powershell' && NODE_SCRIPTS.has(name) ? `${name}.cmd` : name
  }

  /** The command line typed into the terminal for an action. Sinth commands always pass --root, so they work from any directory. */
  function commandLine(action: ProjectAction): string {
    const root = workspace.rootPath ?? ''
    const shell = taskShell(settings.terminalShell)
    const q = (a: string): string => quoteArg(a, shell)
    if (action.program === 'sinth') {
      const args = [...action.args, '--root', root].map(q).join(' ')
      const entry = compiler.value?.entry
      if (entry) return `node ${q(entry)} ${args}`
      return `${program('npx', shell)} --yes ${q('@yannosay/sinth@latest')} ${args}`
    }
    const cd = shell === 'powershell' ? `Set-Location -LiteralPath ${q(root)}; ` : `cd ${q(root)} && `
    return cd + [program(action.program, shell), ...action.args].map(q).join(' ')
  }

  /**
   * Where a server action shows its address once it prints it. `sinth preview` serves production
   * headers that forbid framing, so it always opens in the browser.
   */
  function openTarget(action: ProjectAction): 'preview' | 'browser' | null {
    if (!isServer(action) || settings.runTarget === 'none' || action.id === 'desktop') return null
    if (action.program === 'sinth' && action.id === 'dev') return settings.runTarget
    return 'browser'
  }

  /**
   * Starts an action in its own terminal tab. A running server (Run, Preview) is stopped instead;
   * other running actions are not started twice.
   */
  function runAction(action: ProjectAction): void {
    const tasks = useTasksStore()
    if (tasks.byAction(action.id)) {
      if (isServer(action)) window.dispatchEvent(new CustomEvent('sinth:task-stop', { detail: { actionId: action.id } }))
      return
    }
    window.dispatchEvent(new CustomEvent('sinth:terminal-run'))
    window.dispatchEvent(new CustomEvent('sinth:task-run', {
      detail: {
        actionId: action.id,
        title: action.label,
        command: commandLine(action),
        shell: isWindows && taskShell(settings.terminalShell) === 'powershell' && !/(pwsh|powershell)(\.exe)?$/i.test(settings.terminalShell) ? null : settings.terminalShell || null,
        open: openTarget(action),
      },
    }))
  }

  /** Installs the Sinth agent skill for the project (`sinth skill`). Needs Sinth 5.3.4 or newer. */
  const skillAction: ProjectAction = { id: 'skill', label: 'Install AI agent skill', kind: 'build', program: 'sinth', args: ['skill'] }

  return { kind, actions, compiler, detecting, isSinth, nodeMissing, detect, refreshCompiler, commandLine, runAction, skillAction }
})
