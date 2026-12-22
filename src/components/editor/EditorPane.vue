<script setup lang="ts">
import { computed } from 'vue'
import EditorTabs from './EditorTabs.vue'
import MonacoEditor from './MonacoEditor.vue'
import { useEditorStore } from '@/stores/editor'
import { useProjectStore } from '@/stores/project'
import { useWorkspaceStore } from '@/stores/workspace'
import { platformShortcut } from '@/composables/useShortcutRouter'

const editor = useEditorStore()
const workspace = useWorkspaceStore()
const project = useProjectStore()
const active = computed(() => editor.activeTab)
const firstPage = computed(() => {
  if (!project.isSinth) return null
  const pages = workspace.tree.find(n => n.isDirectory && n.name === 'pages')
  return pages?.children?.find(n => n.name === 'index.sinth')?.path ?? null
})
</script>

<template>
  <div class="editor-pane">
    <EditorTabs />
    <div class="editor-pane__body">
      <div v-if="!active" class="editor-pane__empty">
        <p class="editor-pane__title">No file is open</p>
        <p class="editor-pane__hint">Click a file on the left, or press {{ platformShortcut('Ctrl+P') }} to find one by name.</p>
        <div v-if="firstPage" class="editor-pane__actions">
          <button class="btn btn--primary" type="button" @click="editor.openPath(firstPage)">Open the start page</button>
        </div>
      </div>
      <MonacoEditor v-else :tab="active" />
    </div>
  </div>
</template>

<style scoped>
.editor-pane { display: flex; flex-direction: column; flex: 1; min-height: 0; overflow: hidden; background: var(--bg-0); }
.editor-pane__body { position: relative; flex: 1; min-height: 0; overflow: hidden; }
.editor-pane__empty { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; color: var(--fg-muted); font-size: 13px; gap: 6px; }
.editor-pane__empty p { margin: 0; }
.editor-pane__title { font-size: 15px; font-weight: 600; color: var(--fg); }
.editor-pane__hint { font-size: 13px; }
.editor-pane__actions { margin-top: 12px; }
</style>