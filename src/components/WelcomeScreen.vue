<script setup lang="ts">
import { computed } from 'vue'
import { open as openUrl } from '@tauri-apps/plugin-shell'
import { useSettingsStore } from '@/stores/settings'
import { useCompilersStore } from '@/stores/compilers'
import { useSessionStore } from '@/stores/session'
import { basename, dirname } from '@/lib/paths'
import { platformShortcut } from '@/composables/useShortcutRouter'
import BrandMark from '@/components/chrome/BrandMark.vue'

const settings = useSettingsStore()
const compilers = useCompilersStore()
const session = useSessionStore()

const recent = computed(() => settings.recentFolders.slice(0, 6))
const ready = computed(() => compilers.nodeReady && !!compilers.activeVersion)
</script>

<template>
  <div class="welcome">
    <div class="welcome__inner">
      <header class="welcome__head">
        <BrandMark :size="40" />
        <h1 class="welcome__title">Sinth IDE</h1>
        <p class="welcome__lead">Write a page, press Run, and see it beside your code.</p>
        <div v-if="compilers.checked && !ready" class="welcome__setup">
          <span>{{ compilers.nodeReady ? 'Sinth is not installed yet.' : 'Node.js is missing or too old.' }}</span>
          <button class="btn btn--primary" type="button" @click="session.setupOpen = true">Continue setup</button>
        </div>
      </header>

      <div class="welcome__grid">
        <section class="welcome__col">
          <h2 class="welcome__section">Start</h2>
          <button class="welcome__action" type="button" @click="session.newProject()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"><path d="M12 5v14M5 12h14" /></svg>
            <span>New project</span>
          </button>
          <button class="welcome__action" type="button" @click="session.pickFolder()">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></svg>
            <span>Open folder</span>
            <kbd class="kbd">{{ platformShortcut('Ctrl+Shift+O') }}</kbd>
          </button>
          <button class="welcome__action" type="button" @click="openUrl('https://sinth.yannosay.com/docs')">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5a2 2 0 0 1 2-2h12v18H6a2 2 0 0 1-2-2z" /><path d="M4 17a2 2 0 0 1 2-2h12" /></svg>
            <span>Documentation</span>
          </button>
        </section>

        <section class="welcome__col">
          <h2 class="welcome__section">Recent</h2>
          <p v-if="recent.length === 0" class="welcome__empty">Folders you open show up here.</p>
          <button v-for="p in recent" :key="p" class="welcome__recent" type="button" :title="p" @click="session.openFolder(p)">
            <span class="welcome__recent-name truncate">{{ basename(p) }}</span>
            <span class="welcome__recent-path truncate">{{ dirname(p) }}</span>
          </button>
        </section>
      </div>

      <footer class="welcome__env">
        <span v-if="ready">Sinth {{ compilers.activeVersion }}, Node.js {{ compilers.nodeVersion?.replace(/^v/, '') }}</span>
        <button class="btn btn--link" type="button" @click="session.settingsOpen = true">Settings</button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.welcome { position: absolute; inset: 0; display: flex; align-items: center; justify-content: safe center; background: var(--bg-0); overflow: auto; }
.welcome__inner { width: 100%; max-width: 680px; padding: 56px 40px; }
.welcome__head { display: flex; flex-direction: column; align-items: flex-start; gap: 14px; margin-bottom: 48px; }
.welcome__title { margin: 6px 0 0; font-family: var(--font-brand); font-size: 30px; font-weight: 500; letter-spacing: -0.02em; color: var(--fg); }
.welcome__lead { margin: 0; max-width: 460px; font-size: 13px; line-height: 1.7; color: var(--fg-muted); }
.welcome__grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 40px; }
.welcome__col { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.welcome__section { margin: 0 0 10px; font-size: 13px; font-weight: 500; color: var(--fg); }
.welcome__action { display: flex; align-items: center; gap: 12px; height: 36px; padding: 0 10px; margin-left: -10px; border-radius: var(--radius-sm); color: var(--fg-muted); font-size: 13px; text-align: left; transition: background 120ms var(--ease), color 120ms var(--ease); }
.welcome__action:hover { background: var(--bg-2); color: var(--fg); }
.welcome__action svg { color: var(--accent); }
.welcome__action .kbd { margin-left: auto; }
.welcome__recent { display: flex; flex-direction: column; gap: 3px; padding: 7px 10px; margin-left: -10px; border-radius: var(--radius-sm); text-align: left; min-width: 0; }
.welcome__recent:hover { background: var(--bg-2); }
.welcome__recent-name { font-size: 13px; color: var(--fg); }
.welcome__recent-path { font-family: var(--font-mono); font-size: 12px; color: var(--fg-subtle); }
.welcome__empty { margin: 0; font-size: 12.5px; color: var(--fg-subtle); }
.welcome__setup { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; margin-top: 10px; padding: 12px 14px; border: 1px solid var(--accent); border-radius: var(--radius-md); background: var(--accent-soft); font-size: 13px; }
.welcome__env { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 20px; margin-top: 48px; padding-top: 18px; border-top: 1px solid var(--border); font-size: 12.5px; color: var(--fg-muted); }
</style>
