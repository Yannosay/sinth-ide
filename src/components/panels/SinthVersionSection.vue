<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useCompilersStore } from '@/stores/compilers'
import { useProjectStore } from '@/stores/project'
import { useSessionStore } from '@/stores/session'
import FormRow from '@/components/ui/FormRow.vue'
import Select from '@/components/ui/Select.vue'

const compilers = useCompilersStore()
const project = useProjectStore()
const session = useSessionStore()
const working = ref<string | null>(null)
const failure = ref<string | null>(null)

onMounted(() => { void compilers.refreshAvailable() })

const options = computed(() => {
  const installed = new Set(compilers.installed.map(i => i.version))
  const versions = [...new Set([...compilers.available.filter(v => !v.deprecated).map(v => v.version), ...installed])]
  return [
    ...(compilers.activeVersion ? [] : [{ value: '', label: 'Not installed' }]),
    ...versions.map(v => ({ value: v, label: installed.has(v) ? `${v} (downloaded)` : v })),
  ]
})

const usedBy = computed(() => {
  const c = project.compiler
  if (c?.source === 'project') return `The open project brings its own Sinth ${c.version} and ignores this.`
  if (c?.source === 'global') return `The open project uses Sinth ${c.version}, installed with npm on this computer.`
  return 'Used for every project that does not bring its own.'
})

const percent = computed(() => {
  const p = compilers.progress
  return working.value && p?.bytesTotal ? Math.min(100, Math.round((p.bytesReceived / p.bytesTotal) * 100)) : null
})

const others = computed(() => compilers.installed.filter(i => !i.active))

async function use(version: string): Promise<void> {
  if (!version || working.value || version === compilers.activeVersion) return
  working.value = version
  failure.value = null
  try {
    if (!compilers.installed.some(i => i.version === version)) await compilers.install(version)
    await compilers.activate(version)
    await project.refreshCompiler()
  } catch (err) {
    failure.value = String(err)
  } finally {
    working.value = null
  }
}

function setup(): void {
  session.settingsOpen = false
  session.setupOpen = true
}

async function removeOthers(): Promise<void> {
  failure.value = null
  try { for (const i of [...others.value]) await compilers.uninstall(i.version) }
  catch (err) { failure.value = String(err) }
}
</script>

<template>
  <FormRow label="Sinth version" :hint="working ? `Downloading Sinth ${working}${percent === null ? '' : `, ${percent}%`}` : usedBy">
    <Select :model-value="working ?? compilers.activeVersion ?? ''" :options="options" label="Sinth version" :disabled="!!working" @update:model-value="use" />
  </FormRow>
  <FormRow v-if="others.length" label="Other downloaded versions" :hint="others.map(o => o.version).join(', ')">
    <button class="btn btn--ghost" type="button" :disabled="!!working" @click="removeOthers">Remove</button>
  </FormRow>
  <FormRow label="Node.js" :hint="compilers.nodePath ?? 'Runs Sinth on your computer. Open the setup to install it.'">
    <span v-if="compilers.nodeReady" class="mono">{{ compilers.nodeVersion }}</span>
    <button v-else class="btn btn--primary" type="button" @click="setup">Open setup</button>
  </FormRow>
  <p v-if="failure ?? compilers.lastError" class="failure">{{ failure ?? compilers.lastError }}</p>
</template>

<style scoped>
.mono { font-size: 12.5px; color: var(--fg-muted); }
.failure { margin: 4px 0 0; font-size: 13px; color: var(--error); overflow-wrap: anywhere; }
</style>
