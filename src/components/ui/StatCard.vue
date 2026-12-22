<script setup lang="ts">
import AppIcon from './AppIcon.vue'

withDefaults(
  defineProps<{
    label: string
    value: string | number
    hint?: string
    icon?: string
    accent?: 'amber' | 'mint' | 'orange' | 'blue'
    trend?: string
  }>(),
  { accent: 'amber', icon: 'chart' },
)
</script>

<template>
  <article class="stat card" :class="`stat--${accent}`">
    <div class="stat__top">
      <span class="stat__label">{{ label }}</span>
      <span class="stat__icon"><AppIcon :name="icon" :size="18" /></span>
    </div>
    <strong class="stat__value">{{ value }}</strong>
    <div class="stat__bottom">
      <span v-if="trend" class="stat__trend">{{ trend }}</span>
      <span v-if="hint" class="stat__hint">{{ hint }}</span>
    </div>
  </article>
</template>

<style scoped>
.stat { display: flex; flex-direction: column; gap: 8px; padding: 18px 20px; position: relative; overflow: hidden; }
.stat::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px; background: var(--stat-color); }
.stat--amber { --stat-color: var(--color-accent-text); }
.stat--mint { --stat-color: var(--color-success); }
.stat--orange { --stat-color: var(--color-danger); }
.stat--blue { --stat-color: var(--color-info); }
.stat__top { display: flex; align-items: center; justify-content: space-between; }
.stat__label { font-size: 0.75rem; color: var(--color-text-muted); }
.stat__icon { color: var(--stat-color); opacity: 0.8; }
.stat__value { font-size: 1.75rem; font-weight: 600; line-height: 1.1; color: var(--color-heading); font-variant-numeric: tabular-nums; }
.stat__bottom { display: flex; gap: 8px; align-items: center; font-size: 0.75rem; }
.stat__trend { color: var(--stat-color); font-weight: 500; }
.stat__hint { color: var(--color-text-subtle); }
</style>
