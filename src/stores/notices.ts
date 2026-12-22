import { defineStore } from 'pinia'
import { ref } from 'vue'

export interface Notice { id: number; text: string }

const LIFETIME_MS = 6000

/** Short error messages shown above the status bar. */
export const useNoticesStore = defineStore('notices', () => {
  const items = ref<Notice[]>([])
  let seq = 0

  function dismiss(id: number): void { items.value = items.value.filter(n => n.id !== id) }

  function error(context: string, err: unknown): void {
    const text = `${context}: ${String(err).replace(/^Error:\s*/, '')}`
    const id = ++seq
    items.value = [...items.value.filter(n => n.text !== text), { id, text }].slice(-3)
    setTimeout(() => dismiss(id), LIFETIME_MS)
  }

  return { items, error, dismiss }
})
