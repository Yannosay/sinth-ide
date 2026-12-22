<script setup lang="ts">
import { useNoticesStore } from '@/stores/notices'

const notices = useNoticesStore()
</script>

<template>
  <div class="notices" role="alert">
    <button v-for="n in notices.items" :key="n.id" type="button" class="notice" title="Dismiss" @click="notices.dismiss(n.id)">{{ n.text }}</button>
  </div>
</template>

<style scoped>
.notices { position: fixed; right: 12px; bottom: 36px; z-index: 1200; display: flex; flex-direction: column; gap: 6px; max-width: 420px; }
.notice { padding: 9px 12px; text-align: left; font-size: 13px; line-height: 1.5; color: var(--fg); background: var(--bg-elevated); border: 1px solid var(--border-strong); border-left: 2px solid var(--error); border-radius: var(--radius-sm); box-shadow: var(--shadow-md); overflow-wrap: anywhere; }
</style>
