<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { documentDir, homeDir } from '@tauri-apps/api/path'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { useCompilersStore } from '@/stores/compilers'
import { useSessionStore, type Template } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { joinPath } from '@/lib/paths'
import { projectNameProblem } from '@/lib/projectName'
import Modal from '@/components/ui/Modal.vue'
import Spinner from '@/components/ui/Spinner.vue'

const session = useSessionStore()
const settings = useSettingsStore()
const compilers = useCompilersStore()

const templates: Array<{ id: Template; label: string; text: string }> = [
  { id: 'starter', label: 'Starter', text: 'Two pages with a menu, buttons and cards. Best for a first look.' },
  { id: 'minimal', label: 'Minimal', text: 'One page with a counter.' },
  { id: 'blank', label: 'Blank', text: 'Empty folders and a config file.' },
]

const name = ref('my-site')
const parent = ref('')
const template = ref<Template>('starter')
const error = ref<string | null>(null)
const creating = ref(false)
const nameInput = ref<HTMLInputElement | null>(null)

const problem = computed(() => projectNameProblem(name.value.trim()))
const target = computed(() => parent.value && !problem.value ? joinPath(parent.value, name.value.trim()) : null)
const status = computed(() => {
  const p = compilers.progress
  return p && p.stage !== 'done' && p.stage !== 'error' ? 'Installing Sinth first' : 'Creating the project'
})

watch(() => session.newProjectOpen, async open => {
  if (!open) return
  error.value = null
  compilers.clearProgress()
  parent.value ||= settings.projectsFolder || await documentDir().catch(() => homeDir()).catch(() => '')
  await nextTick()
  requestAnimationFrame(() => nameInput.value?.select())
})
watch([name, parent, template], () => { error.value = null })

async function chooseParent(): Promise<void> {
  const picked = await openDialog({ directory: true, multiple: false, title: 'Choose where to create the project', defaultPath: parent.value || undefined })
  if (typeof picked === 'string') parent.value = picked
}

async function create(): Promise<void> {
  if (!target.value || creating.value) return
  creating.value = true
  error.value = null
  try {
    await session.createProject(parent.value, name.value.trim(), template.value)
    session.newProjectOpen = false
  } catch (err) {
    error.value = String(err).replace(/^Error:\s*/, '')
  } finally {
    creating.value = false
  }
}

function setOpen(open: boolean): void {
  if (!creating.value) session.newProjectOpen = open
}
</script>

<template>
  <Modal :open="session.newProjectOpen" title="New project" :width="500" :close-on-backdrop="false" @update:open="setOpen">
    <form id="new-project" class="create" @submit.prevent="create">
      <label class="field">
        <span class="field__label">Name</span>
        <input ref="nameInput" v-model="name" class="field__input" spellcheck="false" autocomplete="off" :disabled="creating" :aria-invalid="!!problem" aria-describedby="new-project-note">
      </label>
      <div class="field">
        <span id="new-project-location" class="field__label">Location</span>
        <div class="create__location">
          <span class="create__path truncate" :title="parent">{{ parent || 'No folder chosen' }}</span>
          <button class="btn btn--ghost" type="button" aria-describedby="new-project-location" :disabled="creating" @click="chooseParent">Change</button>
        </div>
      </div>
      <fieldset class="create__templates" :disabled="creating">
        <legend class="field__label">Start with</legend>
        <label v-for="t in templates" :key="t.id" class="create__template" :class="{ 'create__template--on': template === t.id }">
          <input v-model="template" type="radio" name="template" :value="t.id">
          <span class="create__template-label">{{ t.label }}</span>
          <span class="create__template-text">{{ t.text }}</span>
        </label>
      </fieldset>
      <p v-if="error" class="create__error" role="alert">{{ error }}</p>
      <p v-else id="new-project-note" class="create__note" :class="{ 'create__note--problem': problem }">{{ problem ?? (target ? `Creates ${target}` : 'Choose a location.') }}</p>
    </form>
    <template #footer>
      <span v-if="creating" class="create__status" role="status"><Spinner :size="14" />{{ status }}</span>
      <button class="btn btn--ghost" type="button" :disabled="creating" @click="setOpen(false)">Cancel</button>
      <button class="btn btn--primary" type="submit" form="new-project" :disabled="!target || creating">Create project</button>
    </template>
  </Modal>
</template>

<style scoped>
.create { display: flex; flex-direction: column; gap: 16px; }
.create__location { display: flex; align-items: center; gap: 8px; }
.create__path { flex: 1; min-width: 0; font-size: 13px; color: var(--fg); user-select: text; }
.create__templates { display: grid; gap: 6px; margin: 0; padding: 0; border: 0; }
.create__templates legend { margin-bottom: 6px; }
.create__template { position: relative; display: grid; grid-template-columns: 76px 1fr; align-items: baseline; gap: 10px; padding: 10px 12px; border: 1px solid var(--border); border-radius: var(--radius-sm); cursor: pointer; }
.create__template:hover { border-color: var(--border-strong); }
.create__template input { position: absolute; opacity: 0; pointer-events: none; }
.create__template--on, .create__template--on:hover { border-color: var(--accent); background: var(--accent-soft); }
.create__template:focus-within { outline: 2px solid var(--accent); outline-offset: 1px; }
.create__template-label { font-size: 13px; font-weight: 500; color: var(--fg); }
.create__template-text { font-size: 12.5px; color: var(--fg-muted); }
.create__note { margin: 0; font-size: 12.5px; line-height: 1.5; color: var(--fg-muted); overflow-wrap: anywhere; }
.create__note--problem, .create__error { color: var(--error); }
.create__error { margin: 0; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; user-select: text; }
.create__status { display: inline-flex; align-items: center; gap: 8px; margin-right: auto; font-size: 12.5px; color: var(--fg-muted); }
</style>
