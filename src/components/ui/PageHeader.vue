<script setup lang="ts">
defineProps<{ title: string; subtitle?: string; eyebrow?: string }>()
</script>

<template>
  <header class="page-header">
    <div>
      <p v-if="eyebrow" class="eyebrow">{{ eyebrow }}</p>
      <h1>{{ title }}</h1>
      <p v-if="subtitle" class="subtitle">{{ subtitle }}</p>
    </div>
    <div class="actions"><slot name="actions" /></div>
  </header>
</template>

<style scoped>
.page-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-bottom: 24px; flex-wrap: wrap; }
.eyebrow { font-size: 0.6875rem; letter-spacing: 0.12em; text-transform: uppercase; color: var(--color-accent-text); font-weight: 600; margin-bottom: 6px; }
h1 { font-size: 1.75rem; color: var(--color-brand); }
.subtitle { color: var(--color-text-muted); font-size: 0.875rem; margin-top: 4px; }
.actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
</style>
