<script setup lang="ts">
const model = defineModel<number>({ required: true })
const props = defineProps<{ min: number; max: number; label: string; unit?: string }>()

function commit(e: Event): void {
  const input = e.target as HTMLInputElement
  const value = Math.round(input.valueAsNumber)
  if (Number.isFinite(value)) model.value = Math.min(props.max, Math.max(props.min, value))
  input.value = String(model.value)
}
</script>

<template>
  <span class="number">
    <input type="number" class="field__input number__input" :value="model" :min="min" :max="max" :aria-label="label" @change="commit">
    <span v-if="unit" class="number__unit">{{ unit }}</span>
  </span>
</template>

<style scoped>
.number { display: inline-flex; align-items: center; gap: 8px; }
.number__input { width: 72px; }
.number__unit { font-size: 12.5px; color: var(--fg-muted); }
</style>
