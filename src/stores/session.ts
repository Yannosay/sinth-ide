import { defineStore } from 'pinia'
import { ref } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { useCompilersStore } from './compilers'
import { useEditorStore } from './editor'
import { useNoticesStore } from './notices'
import { useSettingsStore } from './settings'
import { useTasksStore } from './tasks'
import { useWorkspaceStore } from './workspace'
import { isInside, joinPath, pathKey } from '@/lib/paths'

export type Template = 'starter' | 'minimal' | 'blank'

/** Which project is open, and the dialogs that lead to one. Every "open folder" in the app goes through here. */
export const useSessionStore = defineStore('session', () => {
  const workspace = useWorkspaceStore()
  const editor = useEditorStore()
  const settings = useSettingsStore()
  const compilers = useCompilersStore()
  const tasks = useTasksStore()
  const notices = useNoticesStore()

  const newProjectOpen = ref(false)
  const setupOpen = ref(false)
  const settingsOpen = ref(false)

  function stopTasks(): void {
    for (const task of tasks.running) window.dispatchEvent(new CustomEvent('sinth:task-stop', { detail: { actionId: task.actionId } }))
  }

  /** Opens a folder in place of the current one. False when it could not be read or the user kept their unsaved files. */
  async function openFolder(path: string): Promise<boolean> {
    if (workspace.rootPath && pathKey(workspace.rootPath) === pathKey(path)) return true
    const outside = editor.tabs.filter(t => !isInside(t.path, path))
    if (!(await editor.settleUnsaved(outside.filter(t => t.dirty)))) return false
    try {
      await workspace.openFolder(path)
    } catch (err) {
      settings.recentFolders = settings.recentFolders.filter(p => p !== path)
      notices.error('Could not open the folder', err)
      return false
    }
    for (const tab of outside) editor.closeTab(tab.id)
    stopTasks()
    settings.lastFolder = workspace.rootPath
    settings.pushRecentFolder(workspace.rootPath ?? path)
    settings.sidebarVisible = true
    return true
  }

  async function pickFolder(): Promise<void> {
    const picked = await openDialog({ directory: true, multiple: false, title: 'Open a project folder' })
    if (typeof picked === 'string') await openFolder(picked)
  }

  async function closeFolder(): Promise<void> {
    if (!(await editor.requestCloseAll())) return
    stopTasks()
    workspace.close()
    settings.lastFolder = null
  }

  function newProject(): void {
    if (compilers.nodeReady) newProjectOpen.value = true
    else setupOpen.value = true
  }

  /** Creates a project, opens it and shows its first page. Installs Sinth first when there is none. */
  async function createProject(parent: string, name: string, template: Template): Promise<void> {
    const dir = joinPath(parent, name)
    try {
      await invoke('create_project', { dir, template })
    } catch (err) {
      if (String(err) !== 'NO_COMPILER') throw err
      await compilers.installLatest()
      await invoke('create_project', { dir, template })
    }
    settings.projectsFolder = parent
    if (!(await openFolder(dir))) return
    if (template === 'blank') return
    await workspace.toggle(joinPath(workspace.rootPath ?? dir, 'pages'))
    await editor.openPath(joinPath(workspace.rootPath ?? dir, 'pages', 'index.sinth'))
  }

  return { newProjectOpen, setupOpen, settingsOpen, openFolder, pickFolder, closeFolder, newProject, createProject }
})
