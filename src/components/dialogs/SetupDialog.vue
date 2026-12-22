<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { open as openUrl } from '@tauri-apps/plugin-shell'
import { useCompilersStore } from '@/stores/compilers'
import { useProjectStore } from '@/stores/project'
import { useSessionStore } from '@/stores/session'
import { useSettingsStore } from '@/stores/settings'
import { useWorkspaceStore } from '@/stores/workspace'
import Modal from '@/components/ui/Modal.vue'
import Select from '@/components/ui/Select.vue'
import Spinner from '@/components/ui/Spinner.vue'

const session = useSessionStore()
const settings = useSettingsStore()
const compilers = useCompilersStore()
const project = useProjectStore()
const workspace = useWorkspaceStore()

const nodeBusy = ref<'install' | 'check' | null>(null)
const nodeError = ref<string | null>(null)
const sinthBusy = ref(false)
const sinthError = ref<string | null>(null)
const version = ref('')

const sinthReady = computed(() => !!compilers.activeVersion)
const ready = computed(() => compilers.nodeReady && sinthReady.value)
const busy = computed(() => !!nodeBusy.value || sinthBusy.value)

const nodeText = computed(() => {
  if (nodeBusy.value === 'install') return 'Installing. Windows may ask for your permission. This can take a few minutes.'
  if (compilers.nodeReady) return `Version ${compilers.nodeVersion?.replace(/^v/, '')} is installed.`
  if (compilers.nodeAvailable) return `Version ${compilers.nodeVersion?.replace(/^v/, '')} is too old. Sinth needs version 18 or newer.`
  return 'A free program that runs Sinth on your computer. It is not installed yet.'
})
const versions = computed(() => compilers.available
  .filter(v => !v.deprecated && !v.version.includes('-'))
  .slice(0, 20)
  .map((v, i) => ({ value: v.version, label: i === 0 ? `${v.version} (newest)` : v.version })))
const percent = computed(() => {
  const p = compilers.progress
  return p?.bytesTotal ? Math.min(100, Math.round((p.bytesReceived / p.bytesTotal) * 100)) : 0
})
const sinthText = computed(() => {
  if (sinthBusy.value) return compilers.progress?.stage === 'dependencies' ? 'Installing what Sinth needs' : `Downloading Sinth ${version.value}`
  if (sinthReady.value) return `Version ${compilers.activeVersion} is installed. You can change it in the settings.`
  return 'Turns your files into a website. If you are not sure which version, take the newest.'
})

watch(() => session.setupOpen, open => {
  if (!open) return
  nodeError.value = sinthError.value = null
  void compilers.refreshAvailable()
})
watch(versions, list => { if (!list.some(v => v.value === version.value)) version.value = list[0]?.value ?? '' }, { immediate: true })

async function checkNode(): Promise<void> {
  if (nodeBusy.value) return
  nodeBusy.value = 'check'
  nodeError.value = null
  await compilers.checkNode(true)
  nodeBusy.value = null
  if (workspace.rootPath) void project.detect()
}

async function installNode(): Promise<void> {
  if (nodeBusy.value) return
  nodeBusy.value = 'install'
  nodeError.value = null
  try { await compilers.installNode() }
  catch (err) { nodeError.value = String(err).replace(/^Error:\s*/, '') }
  finally { nodeBusy.value = null }
  if (workspace.rootPath) void project.detect()
}

async function installSinth(): Promise<void> {
  if (!version.value || sinthBusy.value) return
  sinthBusy.value = true
  sinthError.value = null
  try {
    await compilers.install(version.value)
    await compilers.activate(version.value)
    if (workspace.rootPath) await project.detect()
  } catch (err) {
    sinthError.value = String(err).replace(/^Error:\s*/, '')
  } finally {
    sinthBusy.value = false
  }
}

function finish(next?: () => void): void {
  settings.setupDone = true
  session.setupOpen = false
  next?.()
}

function onFocus(): void {
  if (session.setupOpen && !compilers.nodeReady) void checkNode()
}
onMounted(() => window.addEventListener('focus', onFocus))
onBeforeUnmount(() => window.removeEventListener('focus', onFocus))
</script>

<template>
  <Modal :open="session.setupOpen" title="Set up Sinth" :width="540" :close-on-backdrop="false" @update:open="v => { if (!v && !busy) finish() }">
    <p class="setup__lead">Two things are needed before you can build a website.</p>
    <ol class="setup">
      <li class="step" :class="{ 'step--done': compilers.nodeReady }">
        <span class="step__mark" aria-hidden="true">
          <svg v-if="compilers.nodeReady" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          <template v-else>1</template>
        </span>
        <div class="step__body">
          <h3 class="step__title">Node.js</h3>
          <p class="step__text">{{ nodeText }}</p>
          <div v-if="!compilers.nodeReady" class="step__actions">
            <button v-if="compilers.canInstallNode" class="btn btn--primary" type="button" :disabled="!!nodeBusy" @click="installNode">
              <Spinner v-if="nodeBusy === 'install'" :size="13" />Install Node.js
            </button>
            <button class="btn" :class="compilers.canInstallNode ? 'btn--ghost' : 'btn--primary'" type="button" :disabled="nodeBusy === 'install'" @click="openUrl('https://nodejs.org/en/download')">Open nodejs.org</button>
            <button class="btn btn--ghost" type="button" :disabled="!!nodeBusy" @click="checkNode">Check again</button>
          </div>
          <p v-if="nodeError" class="step__error" role="alert">{{ nodeError }}</p>
        </div>
      </li>
      <li class="step" :class="{ 'step--done': sinthReady, 'step--waiting': !compilers.nodeReady && !sinthReady }">
        <span class="step__mark" aria-hidden="true">
          <svg v-if="sinthReady" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
          <template v-else>2</template>
        </span>
        <div class="step__body">
          <h3 class="step__title">Sinth</h3>
          <p class="step__text">{{ sinthText }}</p>
          <div v-if="sinthBusy" class="step__bar" role="progressbar" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100"><span :style="{ width: percent + '%' }" /></div>
          <div v-else-if="!sinthReady" class="step__actions">
            <Select v-if="versions.length" v-model="version" class="step__version" :options="versions" :disabled="!compilers.nodeReady" label="Sinth version" />
            <button v-if="versions.length" class="btn btn--primary" type="button" :disabled="!compilers.nodeReady" @click="installSinth">Install Sinth</button>
            <span v-else-if="compilers.loadingAvailable" class="step__loading"><Spinner :size="13" />Loading the versions</span>
            <button v-else class="btn btn--ghost" type="button" @click="compilers.refreshAvailable(true)">Load the versions again</button>
          </div>
          <p v-if="sinthError ?? (sinthReady ? null : compilers.lastError)" class="step__error" role="alert">{{ sinthError ?? compilers.lastError }}</p>
        </div>
      </li>
    </ol>
    <template #footer>
      <template v-if="ready && workspace.rootPath">
        <button class="btn btn--primary" type="button" @click="finish()">Done</button>
      </template>
      <template v-else-if="ready">
        <button class="btn btn--ghost" type="button" @click="finish(session.pickFolder)">Open a folder</button>
        <button class="btn btn--primary" type="button" @click="finish(session.newProject)">Create your first project</button>
      </template>
      <button v-else class="btn btn--ghost" type="button" :disabled="busy" @click="finish()">Set up later</button>
    </template>
  </Modal>
</template>

<style scoped>
.setup__lead { margin: 0 0 18px; font-size: 13px; line-height: 1.6; color: var(--fg-muted); }
.setup { display: flex; flex-direction: column; margin: 0; padding: 0; list-style: none; }
.step { position: relative; display: flex; gap: 14px; padding-bottom: 24px; }
.step:last-child { padding-bottom: 4px; }
.step:not(:last-child)::before { content: ''; position: absolute; left: 12px; top: 30px; bottom: 4px; width: 1px; background: var(--border-strong); }
.step__mark { display: flex; align-items: center; justify-content: center; flex: 0 0 25px; height: 25px; border: 1px solid var(--accent); border-radius: 50%; font-size: 12.5px; font-weight: 600; color: var(--accent); transition: background 200ms var(--ease), color 200ms var(--ease), border-color 200ms var(--ease); }
.step--waiting .step__mark { border-color: var(--border-strong); color: var(--fg-subtle); }
.step--done .step__mark { background: var(--success); border-color: var(--success); color: var(--bg-0); }
.step__body { flex: 1; min-width: 0; }
.step__title { margin: 2px 0 4px; font-size: 14px; font-weight: 600; color: var(--fg); }
.step__text { margin: 0; font-size: 13px; line-height: 1.6; color: var(--fg-muted); }
.step__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
.step__version { width: 170px; }
.step__loading { display: inline-flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--fg-muted); }
.step__error { margin: 10px 0 0; font-size: 12.5px; line-height: 1.5; color: var(--error); overflow-wrap: anywhere; user-select: text; }
.step__bar { height: 4px; margin-top: 14px; border-radius: 2px; background: var(--bg-3); overflow: hidden; }
.step__bar span { display: block; height: 100%; background: var(--accent); transition: width 160ms linear; }
</style>
