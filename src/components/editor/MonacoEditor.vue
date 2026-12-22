<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref, watch, shallowRef } from 'vue'
import { monaco } from '@/sinth/monaco'
import { registerSinth, monacoThemeFor } from '@/sinth'
import { useEditorStore, type EditorTab } from '@/stores/editor'
import { useSettingsStore } from '@/stores/settings'
import { useDiagnosticsStore } from '@/stores/diagnostics'

const props = defineProps<{ tab: EditorTab | null }>()

const container = ref<HTMLDivElement | null>(null)
const instance = shallowRef<monaco.editor.IStandaloneCodeEditor | null>(null)
const settings = useSettingsStore()
const editor = useEditorStore()
const diagnostics = useDiagnosticsStore()

function applyMarkers(): void {
  const model = instance.value?.getModel()
  if (!model) return
  const path = props.tab?.path
  const markers = path ? diagnostics.forFile(path).map(d => {
    const line = d.loc?.line ?? 1
    const col = d.loc?.col ?? 1
    const safeLine = Math.min(Math.max(1, line), model.getLineCount())
    const word = model.getWordAtPosition({ lineNumber: safeLine, column: Math.min(col, model.getLineMaxColumn(safeLine)) })
    const end = Math.max(col + (d.loc?.length ?? 1), word?.endColumn ?? col + 1)
    return {
      severity: d.severity === 'error' ? monaco.MarkerSeverity.Error : d.severity === 'hint' ? monaco.MarkerSeverity.Info : monaco.MarkerSeverity.Warning,
      message: d.hint ? `${d.message}
${d.hint}` : d.message,
      code: d.code,
      source: 'sinth',
      startLineNumber: line,
      startColumn: col,
      endLineNumber: line,
      endColumn: end
    }
  }) : []
  monaco.editor.setModelMarkers(model, 'sinth', markers)
}

// One model per tab keeps undo history, and the saved view state keeps cursor and scroll position, across tab switches.
const models = new Map<string, monaco.editor.ITextModel>()
const viewStates = new Map<string, monaco.editor.ICodeEditorViewState | null>()

function modelFor(tab: EditorTab): monaco.editor.ITextModel {
  let model = models.get(tab.id)
  if (!model || model.isDisposed()) {
    const uri = monaco.Uri.file(tab.path).with({ fragment: tab.id })
    model = monaco.editor.createModel(tab.content, tab.language, uri)
    models.set(tab.id, model)
  }
  return model
}

function showTab(next: EditorTab | null, previousId: string | undefined): void {
  const ed = instance.value
  if (!ed) return
  if (previousId && models.has(previousId)) viewStates.set(previousId, ed.saveViewState())
  if (!next) { ed.setModel(null); return }
  ed.setModel(modelFor(next))
  const state = viewStates.get(next.id)
  if (state) ed.restoreViewState(state)
  ed.updateOptions({ readOnly: next.readonly })
  applyMarkers()
  ed.focus()
}

onMounted(() => {
  registerSinth(monaco)
  if (!container.value) return

  instance.value = monaco.editor.create(container.value, {
    model: props.tab ? modelFor(props.tab) : null,
    theme: monacoThemeFor(settings.theme),
    automaticLayout: true,
    fontFamily: settings.editorFontFamily || 'JetBrains Mono, Cascadia Code, Consolas, monospace',
    fontSize: settings.editorFontSize,
    tabSize: settings.editorTabSize,
    wordWrap: settings.editorWordWrap ? 'on' : 'off',
    minimap: { enabled: settings.editorMinimap, showRegionSectionHeaders: false, showMarkSectionHeaders: false },
    lineNumbers: settings.editorLineNumbers ? 'on' : 'off',
    renderWhitespace: settings.editorRenderWhitespace,
    bracketPairColorization: { enabled: settings.editorBracketPairColorization },
    scrollBeyondLastLine: false,
    fixedOverflowWidgets: true,
    stickyScroll: { enabled: false },
    padding: { top: 8, bottom: 8 },
    readOnly: props.tab?.readonly ?? false,
    scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false }
  })

  instance.value.onDidChangeModelContent(() => {
    if (!props.tab || !instance.value) return
    editor.updateContent(props.tab.id, instance.value.getValue())
  })

  instance.value.onDidChangeCursorPosition(e => {
    editor.cursorLine = e.position.lineNumber
    editor.cursorColumn = e.position.column
  })

  instance.value.onDidChangeCursorSelection(e => {
    editor.selectionLength = e.selection.isEmpty() ? 0 : instance.value?.getModel()?.getValueInRange(e.selection).length ?? 0
  })
  applyMarkers()
  reveal()
  instance.value.focus()
})

function reveal(): void {
  const ed = instance.value
  const target = editor.reveal
  if (!ed || !target) return
  editor.reveal = null
  ed.setPosition({ lineNumber: target.line, column: target.column })
  ed.revealLineInCenter(target.line)
  ed.focus()
}

onBeforeUnmount(() => {
  instance.value?.dispose()
  instance.value = null
  for (const m of models.values()) m.dispose()
  models.clear()
})

watch(() => props.tab?.id, (_id, previousId) => showTab(props.tab, previousId))

watch(() => editor.reveal, reveal, { flush: 'post' })

watch(() => editor.tabs.map(t => t.id), ids => {
  for (const [id, model] of models) {
    if (ids.includes(id)) continue
    model.dispose()
    models.delete(id)
    viewStates.delete(id)
  }
})

watch(() => props.tab?.content, next => {
  const model = instance.value?.getModel()
  if (!model || next === undefined || model.getValue() === next) return
  model.pushEditOperations([], [{ range: model.getFullModelRange(), text: next }], () => null)
})

watch(() => props.tab?.language, lang => {
  const model = instance.value?.getModel()
  if (model && lang && model.getLanguageId() !== lang) monaco.editor.setModelLanguage(model, lang)
})

watch(() => settings.theme, t => monaco.editor.setTheme(monacoThemeFor(t)))
watch(() => [diagnostics.revision, props.tab?.path], applyMarkers)
watch(() => settings.editorFontSize, v => instance.value?.updateOptions({ fontSize: v }))
watch(() => settings.editorFontFamily, v => instance.value?.updateOptions({ fontFamily: v || 'JetBrains Mono, Cascadia Code, Consolas, monospace' }))
watch(() => settings.editorTabSize, v => instance.value?.updateOptions({ tabSize: v }))
watch(() => settings.editorWordWrap, v => instance.value?.updateOptions({ wordWrap: v ? 'on' : 'off' }))
watch(() => settings.editorMinimap, v => instance.value?.updateOptions({ minimap: { enabled: v } }))
watch(() => settings.editorLineNumbers, v => instance.value?.updateOptions({ lineNumbers: v ? 'on' : 'off' }))
watch(() => settings.editorRenderWhitespace, v => instance.value?.updateOptions({ renderWhitespace: v }))
watch(() => settings.editorBracketPairColorization, v => instance.value?.updateOptions({ bracketPairColorization: { enabled: v } }))
</script>

<template>
  <div ref="container" class="monaco-container" />
</template>

<style scoped>
.monaco-container { position: absolute; inset: 0; }
</style>