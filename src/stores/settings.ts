import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { pathKey } from '@/lib/paths'

const STORAGE_KEY = 'sinth-ide:settings:v1'

export type ThemeName = 'dark' | 'light'
/** Where Run shows the dev server: the built-in preview, the default browser, or nowhere. */
export type RunTarget = 'preview' | 'browser' | 'none'

export interface SettingsSnapshot {
  theme: ThemeName
  editorFontSize: number
  editorFontFamily: string
  editorTabSize: number
  editorWordWrap: boolean
  editorMinimap: boolean
  editorLineNumbers: boolean
  editorRenderWhitespace: 'none' | 'boundary' | 'selection' | 'all'
  editorBracketPairColorization: boolean
  terminalFontSize: number
  terminalShell: string
  runTarget: RunTarget
  previewWidth: number
  autoCheckUpdates: boolean
  sidebarVisible: boolean
  statusBarVisible: boolean
  sidebarWidth: number
  terminalHeight: number
  terminalOpen: boolean
  recentFolders: string[]
  recentFiles: string[]
  /** The folder to open at the next start; null after it was closed. */
  lastFolder: string | null
  /** Where new projects are created. */
  projectsFolder: string
  setupDone: boolean
}

const DEFAULTS: SettingsSnapshot = {
  theme: 'dark',
  editorFontSize: 14,
  editorFontFamily: '',
  editorTabSize: 2,
  editorWordWrap: false,
  editorMinimap: false,
  editorLineNumbers: true,
  editorRenderWhitespace: 'selection',
  editorBracketPairColorization: true,
  terminalFontSize: 13,
  terminalShell: '',
  runTarget: 'preview',
  previewWidth: 520,
  autoCheckUpdates: true,
  sidebarVisible: true,
  statusBarVisible: true,
  sidebarWidth: 280,
  terminalHeight: 240,
  terminalOpen: false,
  recentFolders: [],
  recentFiles: [],
  lastFolder: null,
  projectsFolder: '',
  setupDone: false
}

export const useSettingsStore = defineStore('settings', () => {
  const theme = ref<ThemeName>(DEFAULTS.theme)
  const editorFontSize = ref(DEFAULTS.editorFontSize)
  const editorFontFamily = ref(DEFAULTS.editorFontFamily)
  const editorTabSize = ref(DEFAULTS.editorTabSize)
  const editorWordWrap = ref(DEFAULTS.editorWordWrap)
  const editorMinimap = ref(DEFAULTS.editorMinimap)
  const editorLineNumbers = ref(DEFAULTS.editorLineNumbers)
  const editorRenderWhitespace = ref(DEFAULTS.editorRenderWhitespace)
  const editorBracketPairColorization = ref(DEFAULTS.editorBracketPairColorization)
  const terminalFontSize = ref(DEFAULTS.terminalFontSize)
  const terminalShell = ref(DEFAULTS.terminalShell)
  const runTarget = ref<RunTarget>(DEFAULTS.runTarget)
  const previewWidth = ref(DEFAULTS.previewWidth)
  const autoCheckUpdates = ref(DEFAULTS.autoCheckUpdates)
  const sidebarVisible = ref(DEFAULTS.sidebarVisible)
  const statusBarVisible = ref(DEFAULTS.statusBarVisible)
  const sidebarWidth = ref(DEFAULTS.sidebarWidth)
  const terminalHeight = ref(DEFAULTS.terminalHeight)
  const terminalOpen = ref(DEFAULTS.terminalOpen)
  const recentFolders = ref<string[]>(DEFAULTS.recentFolders)
  const recentFiles = ref<string[]>(DEFAULTS.recentFiles)

  const lastFolder = ref<string | null>(DEFAULTS.lastFolder)
  const projectsFolder = ref(DEFAULTS.projectsFolder)
  const setupDone = ref(DEFAULTS.setupDone)

  const loaded = ref(false)

  function snapshot(): SettingsSnapshot {
    return {
      theme: theme.value,
      editorFontSize: editorFontSize.value,
      editorFontFamily: editorFontFamily.value,
      editorTabSize: editorTabSize.value,
      editorWordWrap: editorWordWrap.value,
      editorMinimap: editorMinimap.value,
      editorLineNumbers: editorLineNumbers.value,
      editorRenderWhitespace: editorRenderWhitespace.value,
      editorBracketPairColorization: editorBracketPairColorization.value,
      terminalFontSize: terminalFontSize.value,
      terminalShell: terminalShell.value,
      runTarget: runTarget.value,
      previewWidth: previewWidth.value,
      autoCheckUpdates: autoCheckUpdates.value,
      sidebarVisible: sidebarVisible.value,
      statusBarVisible: statusBarVisible.value,
      sidebarWidth: sidebarWidth.value,
      terminalHeight: terminalHeight.value,
      terminalOpen: terminalOpen.value,
      recentFolders: recentFolders.value,
      recentFiles: recentFiles.value,
      lastFolder: lastFolder.value,
      projectsFolder: projectsFolder.value,
      setupDone: setupDone.value
    }
  }

  async function load(): Promise<void> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY)
      if (!raw) return
      const p = JSON.parse(raw) as Partial<SettingsSnapshot>
      if (p.theme === 'dark' || p.theme === 'light') theme.value = p.theme
      if (typeof p.editorFontSize === 'number') editorFontSize.value = p.editorFontSize
      if (typeof p.editorFontFamily === 'string') editorFontFamily.value = p.editorFontFamily
      if (typeof p.editorTabSize === 'number') editorTabSize.value = p.editorTabSize
      if (typeof p.editorWordWrap === 'boolean') editorWordWrap.value = p.editorWordWrap
      if (typeof p.editorMinimap === 'boolean') editorMinimap.value = p.editorMinimap
      if (typeof p.editorLineNumbers === 'boolean') editorLineNumbers.value = p.editorLineNumbers
      if (p.editorRenderWhitespace === 'none' || p.editorRenderWhitespace === 'boundary' || p.editorRenderWhitespace === 'selection' || p.editorRenderWhitespace === 'all') editorRenderWhitespace.value = p.editorRenderWhitespace
      if (typeof p.editorBracketPairColorization === 'boolean') editorBracketPairColorization.value = p.editorBracketPairColorization
      if (typeof p.terminalFontSize === 'number') terminalFontSize.value = p.terminalFontSize
      if (typeof p.terminalShell === 'string') terminalShell.value = p.terminalShell
      const legacy = p as { openBrowserOnRun?: unknown }
      if (p.runTarget === 'preview' || p.runTarget === 'browser' || p.runTarget === 'none') runTarget.value = p.runTarget
      else if (legacy.openBrowserOnRun === false) runTarget.value = 'none'
      if (typeof p.previewWidth === 'number' && p.previewWidth >= 280) previewWidth.value = p.previewWidth
      if (typeof p.autoCheckUpdates === 'boolean') autoCheckUpdates.value = p.autoCheckUpdates
      if (typeof p.sidebarVisible === 'boolean') sidebarVisible.value = p.sidebarVisible
      if (typeof p.statusBarVisible === 'boolean') statusBarVisible.value = p.statusBarVisible
      if (typeof p.sidebarWidth === 'number') sidebarWidth.value = p.sidebarWidth
      if (typeof p.terminalHeight === 'number') terminalHeight.value = p.terminalHeight
      if (typeof p.terminalOpen === 'boolean') terminalOpen.value = p.terminalOpen
      if (Array.isArray(p.recentFolders)) recentFolders.value = p.recentFolders.filter(x => typeof x === 'string')
      if (Array.isArray(p.recentFiles)) recentFiles.value = p.recentFiles.filter(x => typeof x === 'string')
      lastFolder.value = p.lastFolder === undefined ? recentFolders.value[0] ?? null : typeof p.lastFolder === 'string' ? p.lastFolder : null
      if (typeof p.projectsFolder === 'string') projectsFolder.value = p.projectsFolder
      if (typeof p.setupDone === 'boolean') setupDone.value = p.setupDone
    } catch (err) {
      console.warn('[settings] load failed:', err)
    } finally {
      loaded.value = true
    }
  }

  function reset(): void {
    theme.value = DEFAULTS.theme
    editorFontSize.value = DEFAULTS.editorFontSize
    editorFontFamily.value = DEFAULTS.editorFontFamily
    editorTabSize.value = DEFAULTS.editorTabSize
    editorWordWrap.value = DEFAULTS.editorWordWrap
    editorMinimap.value = DEFAULTS.editorMinimap
    editorLineNumbers.value = DEFAULTS.editorLineNumbers
    editorRenderWhitespace.value = DEFAULTS.editorRenderWhitespace
    editorBracketPairColorization.value = DEFAULTS.editorBracketPairColorization
    terminalFontSize.value = DEFAULTS.terminalFontSize
    terminalShell.value = DEFAULTS.terminalShell
    runTarget.value = DEFAULTS.runTarget
    previewWidth.value = DEFAULTS.previewWidth
    autoCheckUpdates.value = DEFAULTS.autoCheckUpdates
    sidebarVisible.value = DEFAULTS.sidebarVisible
    statusBarVisible.value = DEFAULTS.statusBarVisible
    sidebarWidth.value = DEFAULTS.sidebarWidth
    terminalHeight.value = DEFAULTS.terminalHeight
  }

  function pushRecentFolder(p: string): void {
    recentFolders.value = [p, ...recentFolders.value.filter(x => pathKey(x) !== pathKey(p))].slice(0, 12)
  }

  function pushRecentFile(p: string): void {
    recentFiles.value = [p, ...recentFiles.value.filter(x => x !== p)].slice(0, 20)
  }

  watch(
    () => snapshot(),
    () => { if (loaded.value) localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot())) },
    { deep: true }
  )

  return {
    loaded, theme, editorFontSize, editorFontFamily, editorTabSize, editorWordWrap,
    editorMinimap, editorLineNumbers, editorRenderWhitespace, editorBracketPairColorization,
    terminalFontSize, terminalShell, runTarget, previewWidth, autoCheckUpdates,
    sidebarVisible, statusBarVisible, sidebarWidth, terminalHeight, terminalOpen,
    recentFolders, recentFiles, lastFolder, projectsFolder, setupDone,
    load, reset, pushRecentFolder, pushRecentFile
  }
})