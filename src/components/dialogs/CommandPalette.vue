<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { invoke } from '@tauri-apps/api/core'
import { joinPath, relativePath } from '@/lib/paths'
import { useWorkspaceStore } from '@/stores/workspace'
import { useEditorStore } from '@/stores/editor'
import { useSettingsStore } from '@/stores/settings'
import { useUpdaterStore } from '@/stores/updater'
import { useProjectStore } from '@/stores/project'
import { usePreviewStore } from '@/stores/preview'
import { useSessionStore } from '@/stores/session'
import { platformShortcut } from '@/composables/useShortcutRouter'
import FileIcon from '@/components/ui/FileIcon.vue'

interface Command {
  id: string
  label: string
  category: string
  hint?: string
  run: () => void | Promise<void>
}

interface FileItem { rel: string; name: string; dir: string; score: number }

const props = defineProps<{ open: boolean; prefix?: string }>()
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>()

const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<HTMLUListElement | null>(null)
const query = ref('')
const selectedIndex = ref(0)
const files = ref<string[]>([])
const filesRoot = ref<string | null>(null)

const workspace = useWorkspaceStore()
const editor = useEditorStore()
const settings = useSettingsStore()
const updater = useUpdaterStore()
const project = useProjectStore()
const preview = usePreviewStore()
const session = useSessionStore()

const commandMode = computed(() => query.value.startsWith('>') || !workspace.rootPath)
const term = computed(() => (commandMode.value ? query.value.replace(/^>/, '') : query.value).trim().toLowerCase())

async function openFile(): Promise<void> {
  const picked = await openDialog({ multiple: false })
  if (typeof picked !== 'string') return
  await editor.openPath(picked)
}

const commands = computed<Command[]>(() => [
  ...project.actions.map(a => ({ id: 'project.' + a.id, label: a.label, category: 'Project', hint: a.about ?? [a.program, ...a.args].join(' '), run: () => project.runAction(a) })),
  ...(project.isSinth ? [
    { id: 'sinth.skill', label: 'Teach AI agents Sinth', category: 'Project', hint: 'Adds the Sinth skill to this project', run: () => project.runAction(project.skillAction) },
    { id: 'preview.toggle', label: preview.visible ? 'Hide preview' : 'Show preview', category: 'View', hint: platformShortcut('Ctrl+Shift+V'), run: () => preview.toggle() },
  ] : []),
  { id: 'project.new', label: 'New project', category: 'File', run: () => session.newProject() },
  { id: 'folder.open', label: 'Open folder', category: 'File', hint: platformShortcut('Ctrl+Shift+O'), run: () => session.pickFolder() },
  ...(workspace.rootPath ? [{ id: 'folder.close', label: 'Close folder', category: 'File', run: () => session.closeFolder() }] : []),
  { id: 'file.open', label: 'Open file', category: 'File', run: openFile },
  ...(editor.tabs.length ? [
    { id: 'file.closeTab', label: 'Close file', category: 'File', hint: platformShortcut('Ctrl+W'), run: () => { if (editor.activeTabId) void editor.requestClose(editor.activeTabId) } },
    { id: 'file.closeAll', label: 'Close all files', category: 'File', run: () => { void editor.requestCloseAll() } },
  ] : []),
  ...(workspace.rootPath ? [
    { id: 'view.terminal', label: settings.terminalOpen ? 'Hide terminal' : 'Show terminal', category: 'View', hint: platformShortcut('Ctrl+`'), run: () => window.dispatchEvent(new CustomEvent('sinth:toggle-terminal')) },
    { id: 'view.newTerminal', label: 'New terminal', category: 'View', hint: platformShortcut('Ctrl+Shift+`'), run: () => window.dispatchEvent(new CustomEvent('sinth:new-terminal')) },
    { id: 'view.sidebar', label: settings.sidebarVisible ? 'Hide side bar' : 'Show side bar', category: 'View', hint: platformShortcut('Ctrl+B'), run: () => { settings.sidebarVisible = !settings.sidebarVisible } },
  ] : []),
  { id: 'view.statusBar', label: settings.statusBarVisible ? 'Hide status bar' : 'Show status bar', category: 'View', run: () => { settings.statusBarVisible = !settings.statusBarVisible } },
  { id: 'settings.open', label: 'Settings', category: 'Sinth IDE', hint: platformShortcut('Ctrl+,'), run: () => { session.settingsOpen = true } },
  { id: 'setup.open', label: 'Setup', category: 'Sinth IDE', hint: 'Install Node.js and Sinth', run: () => { session.setupOpen = true } },
  { id: 'update.check', label: 'Check for updates', category: 'Sinth IDE', run: () => updater.checkForUpdate() },
])

const filteredCommands = computed(() => {
  const q = term.value
  if (!q) return commands.value
  return commands.value.filter(c => `${c.category} ${c.label}`.toLowerCase().includes(q) || c.label.toLowerCase().split(' ').some(w => w.startsWith(q)))
})

/** Subsequence match; consecutive characters and matches in the file name score higher. */
function score(rel: string, q: string): number {
  const hay = rel.toLowerCase()
  const name = hay.slice(hay.lastIndexOf('/') + 1)
  if (name.startsWith(q)) return 1000 - name.length
  if (name.includes(q)) return 800 - name.length
  let pos = -1
  let total = 0
  let streak = 0
  for (const ch of q) {
    const next = hay.indexOf(ch, pos + 1)
    if (next < 0) return -1
    streak = next === pos + 1 ? streak + 1 : 0
    total += 1 + streak * 2
    pos = next
  }
  return total - hay.length / 100
}

const filteredFiles = computed<FileItem[]>(() => {
  const q = term.value.replace(/\\/g, '/')
  const recentRel = new Set(settings.recentFiles.map(p => relativePath(p, workspace.rootPath)))
  const out: FileItem[] = []
  for (const rel of files.value) {
    const s = q ? score(rel, q) : (recentRel.has(rel) ? 1 : 0)
    if (s < 0) continue
    const cut = rel.lastIndexOf('/')
    out.push({ rel, name: rel.slice(cut + 1), dir: cut > 0 ? rel.slice(0, cut) : '', score: s })
  }
  out.sort((a, b) => b.score - a.score || a.rel.length - b.rel.length)
  return out.slice(0, 60)
})

const count = computed(() => commandMode.value ? filteredCommands.value.length : filteredFiles.value.length)

async function loadFiles(): Promise<void> {
  const root = workspace.rootPath
  if (!root) { files.value = []; return }
  if (filesRoot.value === root && files.value.length) return
  try {
    files.value = await invoke<string[]>('list_files', { path: root })
    filesRoot.value = root
  } catch (err) {
    console.error('[palette]', err)
    files.value = []
  }
}

// Keys are handled on the window while open, so they work wherever focus is.
function onWindowKey(e: KeyboardEvent): void { onKeyDown(e) }
onBeforeUnmount(() => window.removeEventListener('keydown', onWindowKey, true))

watch(() => props.open, async v => {
  if (!v) { window.removeEventListener('keydown', onWindowKey, true); return }
  window.addEventListener('keydown', onWindowKey, true)
  query.value = props.prefix ?? ''
  selectedIndex.value = 0
  filesRoot.value = null
  void loadFiles()
  await nextTick()
  inputRef.value?.focus()
})

watch(query, () => { selectedIndex.value = 0 })

function close(): void { emit('update:open', false) }

async function runCommand(c: Command): Promise<void> {
  close()
  try { await c.run() } catch (err) { console.error('[palette]', err) }
}

async function pickFile(f: FileItem): Promise<void> {
  close()
  const root = workspace.rootPath
  if (!root) return
  await editor.openPath(joinPath(root, f.rel))
}

function choose(i: number): void {
  if (commandMode.value) { const c = filteredCommands.value[i]; if (c) void runCommand(c) }
  else { const f = filteredFiles.value[i]; if (f) void pickFile(f) }
}

function move(delta: number): void {
  if (!count.value) return
  selectedIndex.value = (selectedIndex.value + delta + count.value) % count.value
  void nextTick(() => listRef.value?.children[selectedIndex.value]?.scrollIntoView({ block: 'nearest' }))
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return }
  if (e.key === 'ArrowDown') { e.preventDefault(); move(1); return }
  if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); return }
  if (e.key === 'Enter') { e.preventDefault(); choose(selectedIndex.value) }
}
</script>

<template>
  <Transition name="palette">
    <div v-if="open" class="palette" @mousedown="e => { if (e.target === e.currentTarget) close() }">
      <div class="palette__dialog" role="dialog" aria-label="Command palette">
        <div class="palette__input-wrap">
          <input
            ref="inputRef"
            v-model="query"
            type="text"
            :placeholder="workspace.rootPath ? 'Search files, or type > for commands' : 'Type a command'"
            class="palette__input"
            spellcheck="false"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
          >
        </div>
        <ul v-if="count" id="palette-list" ref="listRef" class="palette__list" role="listbox">
          <template v-if="commandMode">
            <li
              v-for="(c, i) in filteredCommands"
              :key="c.id"
              class="palette__item"
              role="option"
              :aria-selected="i === selectedIndex"
              :class="{ 'palette__item--selected': i === selectedIndex }"
              @mousemove="selectedIndex = i"
              @click="choose(i)"
            >
              <span class="palette__label"><span class="palette__category">{{ c.category }}:</span> {{ c.label }}</span>
              <span v-if="c.hint" class="palette__hint">{{ c.hint }}</span>
            </li>
          </template>
          <template v-else>
            <li
              v-for="(f, i) in filteredFiles"
              :key="f.rel"
              class="palette__item"
              role="option"
              :aria-selected="i === selectedIndex"
              :class="{ 'palette__item--selected': i === selectedIndex }"
              @mousemove="selectedIndex = i"
              @click="choose(i)"
            >
              <FileIcon :name="f.name" />
              <span class="palette__label">{{ f.name }}</span>
              <span class="palette__dir truncate">{{ f.dir }}</span>
            </li>
          </template>
        </ul>
        <div v-else class="palette__empty">{{ commandMode ? 'No command has this name.' : files.length ? 'No file has this name.' : 'Loading files' }}</div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.palette { position: fixed; inset: 0; background: rgba(5, 5, 6, 0.5); display: flex; justify-content: center; padding-top: 10vh; z-index: 1100; }
.palette__dialog { width: 620px; max-width: calc(100vw - 48px); background: var(--bg-elevated); border: 1px solid var(--border-strong); border-radius: var(--radius-lg); box-shadow: var(--shadow-lg); overflow: hidden; display: flex; flex-direction: column; max-height: 62vh; align-self: flex-start; }
.palette__input-wrap { display: flex; align-items: center; padding: 6px; border-bottom: 1px solid var(--border); }
.palette__input { flex: 1; height: 34px; padding: 0 12px; background: var(--bg-0); border: 1px solid var(--border); border-radius: var(--radius-sm); outline: none; color: var(--fg); font: inherit; font-size: 12.5px; }
.palette__input:focus { border-color: var(--accent); }
.palette__list { list-style: none; margin: 0; padding: 4px; overflow-y: auto; }
.palette__item { display: flex; align-items: center; gap: 10px; height: 30px; padding: 0 10px; border-radius: var(--radius-sm); cursor: pointer; font-size: 13px; color: var(--fg); }
.palette__item--selected { background: var(--accent-soft); }
.palette__category { color: var(--fg-muted); }
.palette__label { white-space: nowrap; }
.palette__dir { flex: 1; min-width: 0; font-size: 12px; color: var(--fg-subtle); }
.palette__hint { margin-left: auto; font-size: 12px; color: var(--fg-subtle); white-space: nowrap; }
.palette__empty { padding: 22px; text-align: center; color: var(--fg-muted); font-size: 12.5px; }
.palette-enter-active, .palette-leave-active { transition: opacity 120ms var(--ease); }
.palette-enter-from, .palette-leave-to { opacity: 0; }
</style>
