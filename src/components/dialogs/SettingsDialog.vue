<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSettingsStore, type RunTarget, type ThemeName } from '@/stores/settings'
import { useConfirmStore } from '@/stores/confirm'
import { useSessionStore } from '@/stores/session'
import { useUpdaterStore } from '@/stores/updater'
import { platformShortcut } from '@/composables/useShortcutRouter'
import Modal from '@/components/ui/Modal.vue'
import NumberInput from '@/components/ui/NumberInput.vue'
import Select from '@/components/ui/Select.vue'
import Toggle from '@/components/ui/Toggle.vue'
import FormRow from '@/components/ui/FormRow.vue'
import SinthVersionSection from '@/components/panels/SinthVersionSection.vue'

const settings = useSettingsStore()
const updater = useUpdaterStore()
const session = useSessionStore()
const confirm = useConfirmStore()

const sections = [
  { id: 'general', label: 'General' },
  { id: 'sinth', label: 'Sinth' },
  { id: 'editor', label: 'Editor' },
  { id: 'run', label: 'Run and terminal' },
  { id: 'keyboard', label: 'Keyboard' },
] as const
const section = ref<typeof sections[number]['id']>('general')

const updateHint = computed(() => {
  switch (updater.state) {
    case 'upToDate': return 'You have the newest version.'
    case 'available': return `Version ${updater.availableVersion} is available.`
    case 'failed': return updater.errorMessage ?? 'The update check failed.'
    case 'downloading': return 'Downloading the update.'
    case 'ready': return 'Restart to finish updating.'
    default: return updater.lastChecked ? `Last checked at ${updater.lastChecked.toLocaleTimeString()}.` : undefined
  }
})

const themeOptions = [{ value: 'dark', label: 'Dark' }, { value: 'light', label: 'Light' }]
const runTargetOptions = [
  { value: 'preview', label: 'Beside the code' },
  { value: 'browser', label: 'In my browser' },
  { value: 'none', label: 'Do not open it' },
]
const whitespaceOptions = [
  { value: 'none', label: 'Never' },
  { value: 'selection', label: 'In selected text' },
  { value: 'boundary', label: 'Except single spaces' },
  { value: 'all', label: 'Always' },
]

const shortcuts: Array<[string, string]> = [
  ['Find a file', 'Ctrl+P'],
  ['All commands', 'Ctrl+Shift+P'],
  ['Search in all files', 'Ctrl+Shift+F'],
  ['Show files', 'Ctrl+Shift+E'],
  ['Show or hide the side bar', 'Ctrl+B'],
  ['Show or hide the preview', 'Ctrl+Shift+V'],
  ['Show or hide the terminal', 'Ctrl+`'],
  ['New terminal', 'Ctrl+Shift+`'],
  ['Save', 'Ctrl+S'],
  ['Save all files', 'Ctrl+Shift+S'],
  ['Close file', 'Ctrl+W'],
  ['Open folder', 'Ctrl+Shift+O'],
  ['Settings', 'Ctrl+,'],
]

function openSetup(): void {
  session.settingsOpen = false
  session.setupOpen = true
}

async function reset(): Promise<void> {
  const choice = await confirm.ask({
    title: 'Reset all settings?',
    message: 'Theme, editor, terminal and update settings go back to how they were at first. Your projects are not touched.',
    choices: [{ id: 'cancel', label: 'Cancel' }, { id: 'reset', label: 'Reset settings', kind: 'danger' }],
    cancel: 'cancel',
  })
  if (choice === 'reset') settings.reset()
}
</script>

<template>
  <Modal v-model:open="session.settingsOpen" title="Settings" :width="760">
    <div class="settings">
      <nav class="settings__nav" aria-label="Settings sections">
        <button v-for="s in sections" :key="s.id" type="button" class="settings__link" :class="{ 'settings__link--on': section === s.id }" :aria-current="section === s.id" @click="section = s.id">{{ s.label }}</button>
      </nav>
      <div class="settings__body">
        <template v-if="section === 'general'">
          <FormRow label="Theme"><Select :model-value="settings.theme" :options="themeOptions" label="Theme" @update:model-value="v => settings.theme = v as ThemeName" /></FormRow>
          <FormRow label="Look for updates when the IDE starts"><Toggle v-model="settings.autoCheckUpdates" label="Look for updates when the IDE starts" /></FormRow>
          <FormRow :label="`Sinth IDE ${updater.currentVersion}`" :hint="updateHint">
            <button class="btn btn--ghost" type="button" :disabled="updater.state === 'checking' || updater.state === 'downloading'" @click="updater.state === 'available' ? updater.reopen() : updater.checkForUpdate()">
              {{ updater.state === 'checking' ? 'Checking' : updater.state === 'available' ? `Install ${updater.availableVersion}` : 'Check for updates' }}
            </button>
          </FormRow>
          <FormRow label="Setup" hint="Checks Node.js and Sinth, and installs what is missing."><button class="btn btn--ghost" type="button" @click="openSetup">Open setup</button></FormRow>
          <FormRow label="Reset"><button class="btn btn--danger" type="button" @click="reset">Reset all settings</button></FormRow>
        </template>
        <SinthVersionSection v-else-if="section === 'sinth'" />
        <template v-else-if="section === 'editor'">
          <FormRow label="Text size"><NumberInput v-model="settings.editorFontSize" :min="10" :max="28" unit="px" label="Text size" /></FormRow>
          <FormRow label="Font" hint="Empty uses JetBrains Mono."><input v-model="settings.editorFontFamily" type="text" class="field__input" placeholder="JetBrains Mono" aria-label="Font"></FormRow>
          <FormRow label="Spaces per indent"><NumberInput v-model="settings.editorTabSize" :min="1" :max="8" label="Spaces per indent" /></FormRow>
          <FormRow label="Wrap long lines"><Toggle v-model="settings.editorWordWrap" label="Wrap long lines" /></FormRow>
          <FormRow label="Line numbers"><Toggle v-model="settings.editorLineNumbers" label="Line numbers" /></FormRow>
          <FormRow label="Minimap" hint="A small overview of the file at the right edge."><Toggle v-model="settings.editorMinimap" label="Minimap" /></FormRow>
          <FormRow label="Color matching brackets"><Toggle v-model="settings.editorBracketPairColorization" label="Color matching brackets" /></FormRow>
          <FormRow label="Show spaces as dots"><Select :model-value="settings.editorRenderWhitespace" :options="whitespaceOptions" label="Show spaces as dots" @update:model-value="v => settings.editorRenderWhitespace = v as never" /></FormRow>
        </template>
        <template v-else-if="section === 'run'">
          <FormRow label="Show the page after Run"><Select :model-value="settings.runTarget" :options="runTargetOptions" label="Show the page after Run" @update:model-value="v => settings.runTarget = v as RunTarget" /></FormRow>
          <FormRow label="Terminal text size"><NumberInput v-model="settings.terminalFontSize" :min="10" :max="24" unit="px" label="Terminal text size" /></FormRow>
          <FormRow label="Terminal program" hint="Empty uses the one of your system. Applies to new terminals."><input v-model.lazy="settings.terminalShell" type="text" class="field__input" placeholder="System default" spellcheck="false" aria-label="Terminal program"></FormRow>
        </template>
        <dl v-else class="shortcuts">
          <div v-for="[label, keys] in shortcuts" :key="label" class="shortcut"><dt>{{ label }}</dt><dd><kbd class="kbd">{{ platformShortcut(keys) }}</kbd></dd></div>
        </dl>
      </div>
    </div>
  </Modal>
</template>

<style scoped>
.settings { display: grid; grid-template-columns: 160px 1fr; gap: 28px; height: min(460px, calc(100vh - 200px)); }
.settings__nav { display: flex; flex-direction: column; gap: 2px; }
.settings__link { height: 32px; padding: 0 12px; border-radius: var(--radius-sm); text-align: left; font-size: 13px; color: var(--fg-muted); }
.settings__link:hover { background: var(--bg-3); color: var(--fg); }
.settings__link--on, .settings__link--on:hover { background: var(--accent-soft); color: var(--fg); font-weight: 500; }
.settings__body { min-width: 0; overflow: auto; padding-right: 6px; }
.settings__body :deep(.form-row + .form-row) { border-top: 1px solid var(--border); }
.shortcuts { margin: 0; }
.shortcut { display: flex; align-items: center; justify-content: space-between; min-height: 34px; font-size: 13px; color: var(--fg); }
.shortcut + .shortcut { border-top: 1px solid var(--border); }
.shortcut dd { margin: 0; }
</style>
