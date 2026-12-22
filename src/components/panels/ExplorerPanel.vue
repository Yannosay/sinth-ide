<script setup lang="ts">
import { computed, ref } from 'vue'
import { useWorkspaceStore, type FileNode } from '@/stores/workspace'
import { useEditorStore } from '@/stores/editor'
import { useConfirmStore } from '@/stores/confirm'
import { useNoticesStore } from '@/stores/notices'
import { basename, dirname } from '@/lib/paths'
import IconButton from '@/components/ui/IconButton.vue'
import FileIcon from '@/components/ui/FileIcon.vue'
import ContextMenu from '@/components/ui/ContextMenu.vue'

const workspace = useWorkspaceStore()
const editor = useEditorStore()
const confirm = useConfirmStore()
const notices = useNoticesStore()

const busy = ref(false)
const inlineAction = ref<null | { kind: 'file' | 'folder' | 'rename'; parentDir: string; target?: string }>(null)
const inlineName = ref('')
const vEdit = {
  mounted(el: HTMLInputElement): void {
    el.focus()
    const dot = el.value.lastIndexOf('.')
    el.setSelectionRange(0, dot > 0 ? dot : el.value.length)
  },
}
const contextMenu = ref<null | { x: number; y: number; path: string; isDirectory: boolean }>(null)

const menuItems = computed(() => {
  if (!contextMenu.value) return []
  return [
    { id: 'new-file', label: 'New file' },
    { id: 'new-folder', label: 'New folder' },
    ...(contextMenu.value.path === workspace.rootPath ? [] : [
      { id: 'rename', label: 'Rename', hint: 'F2', separator: true },
      { id: 'reveal', label: 'Copy path' },
      { id: 'delete', label: 'Delete', hint: 'Del', danger: true },
    ]),
  ]
})

async function refresh(): Promise<void> {
  busy.value = true
  try { await workspace.refresh() } finally { busy.value = false }
}

async function onClickNode(node: FileNode): Promise<void> {
  workspace.select(node.path)
  if (node.isDirectory) {
    await workspace.toggle(node.path)
    return
  }
  await editor.openPath(node.path)
}

function onContextMenu(e: MouseEvent, node: FileNode): void {
  e.preventDefault()
  workspace.select(node.path)
  contextMenu.value = { x: e.clientX, y: e.clientY, path: node.path, isDirectory: node.isDirectory }
}

function onRootContextMenu(e: MouseEvent): void {
  if (!workspace.rootPath) return
  e.preventDefault()
  contextMenu.value = { x: e.clientX, y: e.clientY, path: workspace.rootPath, isDirectory: true }
}

function onRowKey(e: KeyboardEvent, node: FileNode): void {
  if (e.target !== e.currentTarget) return
  const row = e.currentTarget as HTMLElement
  const rowsOnPage = [...row.parentElement!.querySelectorAll<HTMLElement>('[role="treeitem"]')]
  const focusRow = (step: number): void => rowsOnPage[rowsOnPage.indexOf(row) + step]?.focus()
  const open = workspace.isExpanded(node.path)
  const act: Record<string, () => void> = {
    Enter: () => void onClickNode(node),
    ' ': () => void onClickNode(node),
    ArrowDown: () => focusRow(1),
    ArrowUp: () => focusRow(-1),
    ArrowRight: () => { if (node.isDirectory && !open) void workspace.toggle(node.path); else focusRow(1) },
    ArrowLeft: () => { if (node.isDirectory && open) void workspace.toggle(node.path); else focusRow(-1) },
    F2: () => void runMenu('rename', node),
    Delete: () => void runMenu('delete', node),
  }
  if (!act[e.key]) return
  e.preventDefault()
  act[e.key]()
}

async function onMenuSelect(id: string): Promise<void> {
  if (contextMenu.value) await runMenu(id, contextMenu.value)
}

function closeContextMenu(): void {
  contextMenu.value = null
}

async function runMenu(id: string, ctx: { path: string; isDirectory: boolean }): Promise<void> {

  if (id === 'new-file' || id === 'new-folder') {
    const parentDir = ctx.isDirectory ? ctx.path : dirname(ctx.path)
    inlineAction.value = { kind: id === 'new-file' ? 'file' : 'folder', parentDir }
    inlineName.value = ''
    if (ctx.isDirectory && !workspace.isExpanded(ctx.path)) await workspace.toggle(ctx.path)
    return
  }

  if (id === 'rename') {
    inlineAction.value = { kind: 'rename', parentDir: dirname(ctx.path), target: ctx.path }
    inlineName.value = basename(ctx.path)
    return
  }

  if (id === 'reveal') {
    try { await navigator.clipboard.writeText(ctx.path) } catch { void 0 }
    return
  }

  if (id === 'delete') {
    const choice = await confirm.ask({
      title: `Delete ${basename(ctx.path)}?`,
      message: ctx.isDirectory ? 'The folder and everything in it are deleted permanently.' : 'The file is deleted permanently.',
      choices: [{ id: 'cancel', label: 'Cancel' }, { id: 'delete', label: 'Delete', kind: 'danger' }],
      cancel: 'cancel',
    })
    if (choice !== 'delete') return
    try {
      await workspace.remove(ctx.path)
      editor.closeUnder(ctx.path)
    } catch (err) { notices.error(`Could not delete ${basename(ctx.path)}`, err) }
    return
  }
}

function startNewFileInRoot(): void {
  if (!workspace.rootPath) return
  inlineAction.value = { kind: 'file', parentDir: workspace.rootPath }
  inlineName.value = ''
}

function startNewFolderInRoot(): void {
  if (!workspace.rootPath) return
  inlineAction.value = { kind: 'folder', parentDir: workspace.rootPath }
  inlineName.value = ''
}

async function commitInline(): Promise<void> {
  const action = inlineAction.value
  if (!action) return
  const name = inlineName.value.trim()
  cancelInline()
  if (!name) return

  try {
    if (action.kind === 'file') {
      const created = await workspace.createFile(action.parentDir, name)
      await editor.openPath(created)
    } else if (action.kind === 'folder') {
      await workspace.createFolder(action.parentDir, name)
    } else if (action.kind === 'rename' && action.target) {
      editor.movePath(action.target, await workspace.rename(action.target, name))
    }
  } catch (err) {
    notices.error(action.kind === 'rename' ? 'Could not rename' : `Could not create ${name}`, err)
  }
}

function cancelInline(): void {
  inlineAction.value = null
  inlineName.value = ''
}

function onInlineKey(e: KeyboardEvent): void {
  if (e.key === 'Enter') { e.preventDefault(); void commitInline() }
  else if (e.key === 'Escape') { e.preventDefault(); cancelInline() }
}

function indentStyle(depth: number): Record<string, string> {
  return { paddingLeft: `${8 + depth * 14}px` }
}

interface RenderedRow {
  node: FileNode
  depth: number
}

function renderNodes(nodes: FileNode[], depth: number): RenderedRow[] {
  const out: RenderedRow[] = []
  for (const n of nodes) {
    out.push({ node: n, depth })
    if (n.isDirectory && workspace.isExpanded(n.path) && n.children) {
      out.push(...renderNodes(n.children, depth + 1))
    }
  }
  return out
}

const rows = computed(() => renderNodes(workspace.tree, 0))

function isRenaming(path: string): boolean {
  return inlineAction.value?.kind === 'rename' && inlineAction.value.target === path
}

function rowVisibleForInline(parentDir: string): boolean {
  return !!inlineAction.value && inlineAction.value.kind !== 'rename' && inlineAction.value.parentDir === parentDir
}

</script>

<template>
  <div class="panel">
    <header class="panel__header">
      <span class="panel__title">Files</span>
      <div class="panel__actions">
        <IconButton title="New file" size="sm" :disabled="!workspace.rootPath" @click="startNewFileInRoot">
          <svg viewBox="0 0 24 24"><path d="M14 3v5h5M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM12 11v6M9 14h6" /></svg>
        </IconButton>
        <IconButton title="New folder" size="sm" :disabled="!workspace.rootPath" @click="startNewFolderInRoot">
          <svg viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM12 11v6M9 14h6" /></svg>
        </IconButton>
        <IconButton title="Refresh" size="sm" :disabled="!workspace.rootPath || busy" @click="refresh">
          <svg viewBox="0 0 24 24"><path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5" /></svg>
        </IconButton>
      </div>
    </header>

    <div class="panel__body">
      <div v-if="workspace.rootPath" class="tree" role="tree" aria-label="Files" @contextmenu.self="onRootContextMenu">
        <div v-if="rowVisibleForInline(workspace.rootPath!)" class="tree__row" :style="indentStyle(0)">
          <span class="tree__chevron" />
          <span class="tree__icon" />
          <input
            v-edit
            v-model="inlineName"
            class="tree__inline"
            :placeholder="inlineAction?.kind === 'folder' ? 'folder name' : 'file name'"
            @keydown="onInlineKey"
            @blur="commitInline"
          >
        </div>

        <template v-for="row in rows" :key="row.node.path">
          <div
            class="tree__row"
            :class="{ 'tree__row--selected': workspace.selected === row.node.path }"
            :style="indentStyle(row.depth)"
            role="treeitem"
            tabindex="0"
            :aria-level="row.depth + 1"
            :aria-selected="workspace.selected === row.node.path"
            :aria-expanded="row.node.isDirectory ? workspace.isExpanded(row.node.path) : undefined"
            @keydown="onRowKey($event, row.node)"
            @click="onClickNode(row.node)"
            @contextmenu="onContextMenu($event, row.node)"
          >
            <span class="tree__chevron" :class="{ 'tree__chevron--open': workspace.isExpanded(row.node.path) }">
              <svg v-if="row.node.isDirectory" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="m9 6 6 6-6 6" />
              </svg>
            </span>
            <span class="tree__icon">
              <FileIcon :name="row.node.name" :folder="row.node.isDirectory" :open="workspace.isExpanded(row.node.path)" />
            </span>
            <input
              v-if="isRenaming(row.node.path)"
              v-edit
              v-model="inlineName"
              class="tree__inline"
              @keydown="onInlineKey"
              @blur="commitInline"
            >
            <span v-else class="tree__label truncate">{{ row.node.name }}</span>
          </div>

          <div
            v-if="row.node.isDirectory && rowVisibleForInline(row.node.path)"
            class="tree__row"
            :style="indentStyle(row.depth + 1)"
          >
            <span class="tree__chevron" />
            <span class="tree__icon" />
            <input
              v-edit
              v-model="inlineName"
              class="tree__inline"
              :placeholder="inlineAction?.kind === 'folder' ? 'folder name' : 'file name'"
              @keydown="onInlineKey"
              @blur="commitInline"
            >
          </div>
        </template>
      </div>
    </div>

    <ContextMenu
      v-if="contextMenu"
      :x="contextMenu.x"
      :y="contextMenu.y"
      :items="menuItems"
      @select="onMenuSelect"
      @close="closeContextMenu"
    />
  </div>
</template>

<style scoped>
.panel { display: flex; flex-direction: column; height: 100%; background: var(--bg-1); }
.panel__header { display: flex; align-items: center; justify-content: space-between; height: 32px; flex: 0 0 32px; padding: 0 8px 0 12px; border-bottom: 1px solid var(--border); }
.panel__title { font-size: 13px; font-weight: 500; color: var(--fg); }
.panel__actions { display: flex; gap: 2px; }
.panel__body { flex: 1; overflow: auto; min-height: 0; }
.tree { min-height: 100%; padding: 4px 0 40px; }
.tree__row:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }
.tree__row { display: flex; align-items: center; gap: 4px; height: 26px; cursor: pointer; padding-right: 8px; font-size: 13px; color: var(--fg); transition: background 60ms; }
.tree__row:hover { background: var(--bg-2); }
.tree__row--selected { background: var(--accent-soft); }
.tree__chevron { display: inline-flex; width: 12px; height: 12px; color: var(--fg-subtle); transition: transform 80ms; }
.tree__chevron--open { transform: rotate(90deg); }
.tree__icon { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; }
.tree__label { flex: 1; min-width: 0; }
.tree__inline {
  flex: 1;
  min-width: 0;
  height: 18px;
  padding: 0 4px;
  background: var(--bg-0);
  border: 1px solid var(--accent);
  border-radius: 3px;
  color: var(--fg);
  font: inherit;
  font-size: 13px;
  outline: none;
}
</style>