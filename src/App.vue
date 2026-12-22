<script setup lang="ts">
import { onMounted, watch } from 'vue'
import { useSettingsStore } from '@/stores/settings'
import { useUpdaterStore } from '@/stores/updater'
import { useCompilersStore } from '@/stores/compilers'
import { useSessionStore } from '@/stores/session'
import { useShortcutRouter } from '@/composables/useShortcutRouter'
import Workbench from '@/views/Workbench.vue'

const settings = useSettingsStore()
const updater = useUpdaterStore()
const compilers = useCompilersStore()
const session = useSessionStore()

useShortcutRouter()

function applyTheme(): void {
  const html = document.documentElement
  const themes = ['theme-dark', 'theme-light']
  for (const t of themes) html.classList.remove(t)
  html.classList.add(`theme-${settings.theme}`)
  if (settings.theme === 'light') html.classList.remove('dark')
  else html.classList.add('dark')
}

onMounted(async () => {
  await settings.load()
  applyTheme()
  updater.checkOnStartup()
  await compilers.bootstrap()
  if (compilers.nodeReady && compilers.activeVersion) settings.setupDone = true
  else if (!settings.setupDone) session.setupOpen = true
})

watch(() => settings.theme, applyTheme)
</script>

<template>
  <Workbench v-if="settings.loaded" />
</template>