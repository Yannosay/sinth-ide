<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useConfirmStore } from '@/stores/confirm'
import ConfirmDialog from '@/components/dialogs/ConfirmDialog.vue'

import TitleBar from '@/components/chrome/TitleBar.vue'
import ActivityBar, { type ActivityView } from '@/components/chrome/ActivityBar.vue'
import StatusBar from '@/components/chrome/StatusBar.vue'
import ExplorerPanel from '@/components/panels/ExplorerPanel.vue'
import SearchPanel from '@/components/panels/SearchPanel.vue'
import SettingsPanel from '@/components/panels/SettingsPanel.vue'
import EditorPane from '@/components/editor/EditorPane.vue'
import TerminalPane from '@/components/terminal/TerminalPane.vue'
import CommandPalette from '@/components/dialogs/CommandPalette.vue'
import UpdateDialog from '@/components/dialogs/UpdateDialog.vue'
import WelcomeScreen from '@/components/WelcomeScreen.vue'
import SplitPane from '@/components/ui/SplitPane.vue'
import Notices from '@/components/ui/Notices.vue'
import PreviewPane from '@/components/preview/PreviewPane.vue'
import { usePreviewStore } from '@/stores/preview'
import { useTasksStore } from '@/stores/tasks'

import { useEditorStore } from '@/stores/editor'
import { useWorkspaceStore } from '@/stores/workspace'
import { useSettingsStore } from '@/stores/settings'
import { useCompilersStore } from '@/stores/compilers'
import { useDiagnosticsStore } from '@/stores/diagnostics'
import { useProjectStore } from '@/stores/project'
import { registerShortcuts } from '@/composables/useShortcutRouter'
import { useTauriEvent } from '@/composables/useTauriEvent'
import { useNoticesStore } from '@/stores/notices'
import { isInside } from '@/lib/paths'

const editor = useEditorStore()
const workspace = useWorkspaceStore()
const settings = useSettingsStore()
const compilers = useCompilersStore()
const diagnostics = useDiagnosticsStore()
const project = useProjectStore()
const preview = usePreviewStore()
const tasks = useTasksStore()
const confirm = useConfirmStore()
const notices = useNoticesStore()
const showWelcome = computed(() => !workspace.rootPath && editor.tabs.length === 0)
const previewWidth = ref(settings.previewWidth)
watch(() => settings.previewWidth, v => { previewWidth.value = v })
watch(previewWidth, v => { settings.previewWidth = v })

watch(() => workspace.rootPath, () => { void project.detect() }, { immediate: true })

async function recheck(path?: string): Promise<void> {
  const root = workspace.rootPath
  if (!root) return
  if (!project.isSinth && (!path || /(\.sinth|[\\/]package\.json|[\\/]sinth\.config\.json)$/.test(path))) await project.detect()
  if (!project.isSinth) { diagnostics.clear(); return }
  if (!path || path.endsWith('.sinth') || path.endsWith('sinth.config.json')) void diagnostics.check(root)
}

watch(() => workspace.rootPath, root => {
  preview.hide()
  diagnostics.clear()
  if (root) void recheck()
})

const activityView = ref<ActivityView>('explorer')
const paletteOpen = ref(false)
const palettePrefix = ref('')
function openPalette(prefix: string): void { palettePrefix.value = prefix; paletteOpen.value = true }

async function pickFolder(): Promise<void> {
  const picked = await openDialog({ directory: true, multiple: false })
  if (typeof picked === 'string') await openFolder(picked)
}

async function openFolder(path: string): Promise<boolean> {
  try {
    await workspace.openFolder(path)
    settings.pushRecentFolder(workspace.rootPath ?? path)
    activityView.value = 'explorer'
    return true
  } catch (err) {
    settings.recentFolders = settings.recentFolders.filter(p => p !== path)
    notices.error('Could not open the folder', err)
    return false
  }
}

/** Opens files and folders from the file manager, the command line or a drop onto the window. */
async function openExternalPaths(paths: string[]): Promise<void> {
  for (const path of paths) {
    try {
      const target = await invoke<{ isDirectory: boolean; folder: string | null }>('describe_path', { path })
      if (target.isDirectory) { await openFolder(path); continue }
      const outside = !workspace.rootPath || (!isInside(path, workspace.rootPath) && editor.tabs.length === 0)
      if (outside && target.folder) await openFolder(target.folder)
      await editor.openPath(path)
    } catch (err) {
      notices.error('Could not open the file', err)
    }
  }
}

let opening = Promise.resolve()
function openLaunchPaths(): Promise<void> {
  opening = opening.then(async () => openExternalPaths(await invoke<string[]>('take_launch_paths'))).catch(err => notices.error('Could not open the file', err))
  return opening
}

async function restoreSession(): Promise<void> {
  await openLaunchPaths()
  const last = settings.recentFolders[0]
  if (!workspace.rootPath && last) await openFolder(last)
}

useTauriEvent('open-paths', () => { void openLaunchPaths() })
useTauriEvent<{ paths: string[] }>('tauri://drag-drop', event => { void openExternalPaths(event.payload.paths ?? []) })

const terminalVisible = computed({ get: () => settings.terminalOpen, set: v => { settings.terminalOpen = v } })
const terminalShown = computed(() => terminalVisible.value && (!showWelcome.value || tasks.running.length > 0))
const terminalHeight = ref(settings.terminalHeight)
const sidebarWidth = ref(settings.sidebarWidth)

useTauriEvent<{
  version: string
  stage: string
  bytesReceived: number
  bytesTotal: number
  message: string
}>('compiler-install-progress', event => {
  compilers.applyProgress({
    version: event.payload.version,
    stage: event.payload.stage as never,
    bytesReceived: event.payload.bytesReceived,
    bytesTotal: event.payload.bytesTotal,
    message: event.payload.message
  })
})

async function reportSaveError(name: string, err: unknown): Promise<void> {
  await confirm.ask({ title: `Could not save ${name}`, message: String(err).replace(/^Error:\s*/, ''), choices: [{ id: 'ok', label: 'OK', kind: 'primary' }], cancel: 'ok' })
}

async function saveActive(): Promise<void> {
  const tab = editor.activeTab
  if (!tab || tab.readonly || !tab.dirty) return
  try {
    await editor.saveTab(tab.id)
    void recheck(tab.path)
  } catch (err) { void reportSaveError(tab.name, err) }
}

async function saveAll(): Promise<void> {
  for (const tab of editor.tabs) {
    if (tab.readonly || !tab.dirty) continue
    try { await editor.saveTab(tab.id) } catch (err) { void reportSaveError(tab.name, err); break }
  }
  void recheck()
}

// Files change outside the IDE (git, formatters, AI agents): refresh clean tabs and the tree.
async function syncWorkspace(): Promise<void> {
  if (!workspace.rootPath) return
  await editor.syncFromDisk()
}
function onFocus(): void {
  void syncWorkspace()
  if (workspace.rootPath) void workspace.refresh()
}
let syncTimer: ReturnType<typeof setInterval> | null = null
let unlistenClose: (() => void) | null = null

function refitTerminal(): void { requestAnimationFrame(() => window.dispatchEvent(new Event("resize"))) }
function toggleTerminal(): void { terminalVisible.value = !terminalVisible.value; refitTerminal() }
function onTerminalRun(): void { if (!terminalVisible.value) { terminalVisible.value = true; refitTerminal() } }
function newTerminal(): void {
  terminalVisible.value = true
  requestAnimationFrame(() => window.dispatchEvent(new CustomEvent('sinth:new-terminal')))
}

function onToggleTerminalEvent(): void { toggleTerminal() }
function onNewTerminalEvent(): void { newTerminal() }

function showView(view: ActivityView): void {
  settings.sidebarVisible = true
  activityView.value = view
}

registerShortcuts({
  onCommandPalette: () => openPalette('>'),
  onQuickOpen: () => openPalette(''),
  onSave: () => void saveActive(),
  onSaveAll: () => void saveAll(),
  onCloseTab: () => { if (editor.activeTabId) void editor.requestClose(editor.activeTabId) },
  onToggleTerminal: toggleTerminal,
  onNewTerminal: newTerminal,
  onToggleSidebar: () => { settings.sidebarVisible = !settings.sidebarVisible },
  onOpenSettings: () => showView('settings'),
  onSearch: () => showView('search'),
  onExplorer: () => showView('explorer'),
  onOpenFolder: () => void pickFolder(),
  onTogglePreview: () => preview.toggle()
})

watch(() => settings.terminalHeight, v => { terminalHeight.value = v })
watch(terminalHeight, v => { settings.terminalHeight = v })
watch(() => settings.sidebarWidth, v => { sidebarWidth.value = v })
watch(sidebarWidth, v => { settings.sidebarWidth = v })

onMounted(() => {
  void restoreSession()
  window.addEventListener('focus', onFocus)
  syncTimer = setInterval(() => { void syncWorkspace() }, 2500)
  void getCurrentWindow().onCloseRequested(async event => {
    if (!editor.tabs.some(t => t.dirty)) return
    event.preventDefault()
    if (await editor.settleUnsaved(editor.tabs.filter(t => t.dirty))) await getCurrentWindow().destroy()
  }).then(u => { unlistenClose = u }).catch(() => undefined)
  window.addEventListener('sinth:toggle-terminal', onToggleTerminalEvent)
  window.addEventListener('sinth:new-terminal', onNewTerminalEvent)
  window.addEventListener('sinth:terminal-run', onTerminalRun)
})

onUnmounted(() => {
  window.removeEventListener('focus', onFocus)
  if (syncTimer) clearInterval(syncTimer)
  unlistenClose?.()
  window.removeEventListener('sinth:toggle-terminal', onToggleTerminalEvent)
  window.removeEventListener('sinth:new-terminal', onNewTerminalEvent)
  window.removeEventListener('sinth:terminal-run', onTerminalRun)
})
</script>

<template>
  <div class="workbench">
    <TitleBar
      @open-command-palette="openPalette('>')"
      @quick-open="openPalette('')"
      @open-folder="pickFolder"
    />
    <div class="workbench__body">
      <ActivityBar :view="activityView" @update:view="showView" />
      <SplitPane
        v-model:size="sidebarWidth"
        direction="horizontal"
        :min="200"
        :max="560"
        :hide-first="!settings.sidebarVisible || (showWelcome && activityView === 'explorer')"
        class="workbench__split"
      >
        <template #first>
          <ExplorerPanel v-if="activityView === 'explorer'" />
          <SearchPanel v-else-if="activityView === 'search'" />
          <SettingsPanel v-else-if="activityView === 'settings'" />
        </template>
        <template #second>
          <div class="workbench__main">
            <div class="workbench__stage">
              <WelcomeScreen v-if="showWelcome" />
              <SplitPane
                v-else
                v-model:size="previewWidth"
                direction="horizontal"
                fixed="second"
                :min="300"
                :max="1400"
                :collapsed="!preview.visible"
                class="workbench__editor-row"
              >
                <template #first><EditorPane /></template>
                <template #second><PreviewPane /></template>
              </SplitPane>
            </div>
            <TerminalPane v-show="terminalShown" :visible="terminalShown" v-model:height="terminalHeight" />
          </div>
        </template>
      </SplitPane>
    </div>
    <StatusBar
      v-if="settings.statusBarVisible"
      :terminal-visible="terminalVisible"
      @toggle-terminal="toggleTerminal"
    />
    <CommandPalette v-model:open="paletteOpen" :prefix="palettePrefix" />
    <UpdateDialog />
    <ConfirmDialog />
    <Notices />
  </div>
</template>

<style scoped>
.workbench { display: flex; flex-direction: column; height: 100vh; width: 100vw; background: var(--bg-0); color: var(--fg); overflow: hidden; }
.workbench__body { flex: 1; display: flex; min-height: 0; overflow: hidden; }
.workbench__split { flex: 1; min-width: 0; }
.workbench__stage { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }
.workbench__editor-row { flex: 1; min-height: 0; }
.workbench__editor-row :deep(.split__first) { display: flex; flex-direction: column; }
.workbench__main { position: relative; display: flex; flex-direction: column; height: 100%; min-width: 0; overflow: hidden; }
</style>