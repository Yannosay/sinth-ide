import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { useConfirmStore } from './confirm'
import { useNoticesStore } from './notices'
import { useSettingsStore } from './settings'
import { basename, isInside, pathKey } from '@/lib/paths'

export interface EditorTab {
  id: string
  path: string
  name: string
  language: string
  content: string
  originalContent: string
  dirty: boolean
  readonly: boolean
  encoding: string
  lineEnding: 'lf' | 'crlf'
}

let counter = 0
function nextId(): string {
  counter += 1
  return `tab-${counter}`
}

const LANGUAGE_MAP: ReadonlyArray<readonly [string, string]> = [
  ['.sinth', 'sinth'],
  ['.ts', 'typescript'], ['.tsx', 'typescript'], ['.mts', 'typescript'], ['.cts', 'typescript'],
  ['.js', 'javascript'], ['.mjs', 'javascript'], ['.cjs', 'javascript'], ['.jsx', 'javascript'],
  ['.json', 'json'],
  ['.html', 'html'], ['.htm', 'html'],
  ['.css', 'css'],
  ['.scss', 'scss'], ['.sass', 'scss'],
  ['.md', 'markdown'], ['.markdown', 'markdown'],
  ['.rs', 'rust'],
  ['.toml', 'ini'], ['.ini', 'ini'], ['.env', 'ini'],
  ['.yaml', 'yaml'], ['.yml', 'yaml'],
  ['.xml', 'xml'], ['.svg', 'xml'], ['.vue', 'html'],
  ['.sh', 'shell'], ['.bash', 'shell'], ['.zsh', 'shell'],
  ['.ps1', 'powershell'],
  ['.py', 'python']
]

export function languageForPath(path: string): string {
  const lower = path.toLowerCase()
  for (const [ext, lang] of LANGUAGE_MAP) if (lower.endsWith(ext)) return lang
  return 'plaintext'
}

export function detectLineEnding(content: string): 'lf' | 'crlf' {
  return content.includes('\r\n') ? 'crlf' : 'lf'
}

export const useEditorStore = defineStore('editor', () => {
  const tabs = ref<EditorTab[]>([])
  const activeTabId = ref<string | null>(null)
  const cursorLine = ref(1)
  const cursorColumn = ref(1)
  const selectionLength = ref(0)
  /** Position the editor jumps to once the active tab is shown. */
  const reveal = ref<{ line: number; column: number } | null>(null)

  const activeTab = computed<EditorTab | null>(() => tabs.value.find(t => t.id === activeTabId.value) ?? null)

  function openFile(path: string, content: string, readonly = false): EditorTab {
    const existing = tabs.value.find(t => pathKey(t.path) === pathKey(path))
    if (existing) { activeTabId.value = existing.id; return existing }
    const tab: EditorTab = {
      id: nextId(),
      path,
      name: basename(path),
      language: languageForPath(path),
      content,
      originalContent: content,
      dirty: false,
      readonly,
      encoding: 'utf-8',
      lineEnding: detectLineEnding(content)
    }
    tabs.value.push(tab)
    activeTabId.value = tab.id
    return tab
  }

  /** Opens a file from disk, optionally at a position. Every "open" in the app goes through here. */
  async function openPath(path: string, position?: { line: number; column?: number }): Promise<boolean> {
    try {
      const open = tabs.value.find(t => pathKey(t.path) === pathKey(path))
      if (open) activeTabId.value = open.id
      else openFile(path, await invoke<string>('read_text_file', { path }))
      useSettingsStore().pushRecentFile(path)
      if (position) reveal.value = { line: position.line, column: position.column ?? 1 }
      return true
    } catch (err) {
      useNoticesStore().error(`Could not open ${basename(path)}`, err)
      return false
    }
  }

  /** Follows a file or folder that was renamed in the explorer. */
  function movePath(from: string, to: string): void {
    for (const tab of tabs.value) {
      if (pathKey(tab.path) !== pathKey(from) && !isInside(tab.path, from)) continue
      tab.path = to + tab.path.slice(from.length)
      tab.name = basename(tab.path)
      tab.language = languageForPath(tab.path)
    }
  }

  function closeUnder(path: string): void {
    for (const tab of [...tabs.value]) if (pathKey(tab.path) === pathKey(path) || isInside(tab.path, path)) closeTab(tab.id)
  }

  function closeTab(id: string): void {
    const idx = tabs.value.findIndex(t => t.id === id)
    if (idx < 0) return
    tabs.value.splice(idx, 1)
    if (activeTabId.value === id) {
      const next = tabs.value[idx] ?? tabs.value[idx - 1] ?? null
      activeTabId.value = next ? next.id : null
    }
  }

  function closeAll(): void {
    tabs.value = []
    activeTabId.value = null
  }

  function setActive(id: string): void {
    if (tabs.value.some(t => t.id === id)) activeTabId.value = id
  }

  function updateContent(id: string, content: string): void {
    const tab = tabs.value.find(t => t.id === id)
    if (!tab || tab.readonly) return
    tab.content = content
    tab.dirty = content !== tab.originalContent
  }

  function markSaved(id: string, content: string): void {
    const tab = tabs.value.find(t => t.id === id)
    if (!tab) return
    tab.content = content
    tab.originalContent = content
    tab.dirty = false
  }

  async function saveTab(id: string): Promise<boolean> {
    const tab = tabs.value.find(t => t.id === id)
    if (!tab || tab.readonly) return false
    if (!tab.dirty) return true
    const content = tab.content
    await invoke('write_text_file', { path: tab.path, content })
    markSaved(id, content)
    return true
  }

  /**
   * Asks what to do with unsaved changes in `dirty`. Resolves true when it is safe to continue
   * (saved or discarded), false when the user cancelled or a save failed.
   */
  async function settleUnsaved(dirty: EditorTab[]): Promise<boolean> {
    if (!dirty.length) return true
    const one = dirty.length === 1
    const choice = await useConfirmStore().ask({
      title: one ? `Save changes to ${dirty[0].name}?` : `Save changes to ${dirty.length} files?`,
      message: one ? 'Your changes are lost if you do not save them.' : `${dirty.map(t => t.name).join(', ')} have unsaved changes. They are lost if you do not save them.`,
      choices: [
        { id: 'cancel', label: 'Cancel' },
        { id: 'discard', label: "Don't save", kind: 'danger' },
        { id: 'save', label: one ? 'Save' : 'Save all', kind: 'primary' },
      ],
      cancel: 'cancel',
    })
    if (choice === 'cancel') return false
    if (choice === 'save') {
      try { for (const t of dirty) await saveTab(t.id) } catch (err) { useNoticesStore().error('Could not save', err); return false }
    }
    return true
  }

  async function requestClose(id: string): Promise<boolean> {
    const tab = tabs.value.find(t => t.id === id)
    if (!tab) return true
    if (!(await settleUnsaved(tab.dirty ? [tab] : []))) return false
    closeTab(id)
    return true
  }

  async function requestCloseAll(): Promise<boolean> {
    if (!(await settleUnsaved(tabs.value.filter(t => t.dirty)))) return false
    closeAll()
    return true
  }

  /**
   * Picks up changes made outside the IDE (another editor, git, an AI agent) for tabs without
   * unsaved edits. Tabs whose file was deleted are left open so nothing is lost.
   */
  async function syncFromDisk(): Promise<void> {
    for (const tab of tabs.value.slice(0, 30)) {
      if (tab.dirty || tab.readonly) continue
      try {
        const disk = await invoke<string>('read_text_file', { path: tab.path })
        const current = tabs.value.find(t => t.id === tab.id)
        if (current && !current.dirty && disk !== current.originalContent) markSaved(tab.id, disk)
      } catch { /* file removed or unreadable */ }
    }
  }

  return {
    tabs, activeTabId, activeTab, cursorLine, cursorColumn, selectionLength, reveal,
    openFile, openPath, movePath, closeUnder, closeTab, closeAll, setActive, updateContent, markSaved,
    saveTab, settleUnsaved, requestClose, requestCloseAll, syncFromDisk
  }
})