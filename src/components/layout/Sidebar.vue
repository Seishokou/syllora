<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useStorage } from '@vueuse/core'
import AppIcon from '@/components/ui/AppIcon.vue'
import { navGroups, pinnedItems } from '@/data/nav'
import { useAuthStore } from '@/stores/auth'
import { vMotionIndicator } from '@/directives/motionIndicator'
import type { NavItem } from '@/types'

const navIndicator = {
  selector: '.nav-item--active',
  variant: 'sidebar' as const,
  observe: '.nav-item, .rail__collapse',
}

const emit = defineEmits<{
  (e: 'width-change', width: number): void
}>()

const route = useRoute()
const auth = useAuthStore()
const collapsed = useStorage<boolean>('syllora:rail-collapsed', false)
const railWidth = computed(() => (collapsed.value ? 64 : 260))
watch(railWidth, (width) => emit('width-change', width), { immediate: true })

const openGroups = ref<Record<string, boolean>>({
  'CpE Curriculums': true,
  'Academic Tracking': true,
  'Administration': true,
})

const visible = (item: NavItem) => auth.can(item.roles)

function isActive(item: NavItem) {
  if (item.to.includes('?')) return route.fullPath === item.to
  if (item.to === '/roster') return route.path === '/roster' || route.path.startsWith('/roster/')
  // "Curriculum versions" is the parent entry for every internal view of
  // /curriculums (Versions, Subject registry, and Prospectus matrix tabs).
  if (item.to === '/curriculums') {
    return route.path === '/curriculums'
  }
  if (route.query.view) return false
  // Exact path only: a parent like /curriculums must not stay highlighted
  // when a child route such as /curriculums/import is open.
  return route.path === item.to
}

function toggle() {
  collapsed.value = !collapsed.value
}
</script>

<template>
  <aside class="rail" :class="{ 'rail--collapsed': collapsed }" aria-label="Main navigation">
    <div class="rail__brand">
      <img class="rail__seal" src="/brand/cjc-logo.png" alt="Cor Jesu College seal" width="40" height="40" />
      <div v-if="!collapsed" class="brand-text">
        <strong>SYLLORA</strong>
        <span>Evaluation Assistant</span>
      </div>
      <button
        v-if="!collapsed"
        class="rail__toggle"
        type="button"
        :aria-label="collapsed ? 'Expand navigation' : 'Collapse navigation'"
        @click="toggle"
      >
        <AppIcon name="chevronLeft" :size="18" />
      </button>
    </div>

    <button v-if="collapsed" class="rail__expand" type="button" aria-label="Expand navigation" @click="toggle">
      <AppIcon name="chevronRight" :size="18" />
    </button>

    <nav class="rail__scroll" v-motion-indicator="navIndicator">
      <ul v-if="!collapsed" class="rail__section">
        <li class="section-caption">Pinned</li>
        <li v-for="item in pinnedItems.filter(visible)" :key="item.to">
          <RouterLink class="nav-item" :class="{ 'nav-item--active': isActive(item) }" :to="item.to">
            <AppIcon :name="item.icon" :size="19" />
            <span>{{ item.label }}</span>
          </RouterLink>
        </li>
      </ul>

      <div v-for="group in navGroups" :key="group.label" class="rail__group">
        <button
          v-if="!collapsed"
          class="group-toggle"
          type="button"
          :aria-expanded="openGroups[group.label]"
          @click="openGroups[group.label] = !openGroups[group.label]"
        >
          <span class="group-dot" :style="{ background: group.accent }" />
          <span>{{ group.label }}</span>
          <AppIcon name="chevronDown" :size="14" class="group-chev" :class="{ 'group-chev--closed': !openGroups[group.label] }" />
        </button>
        <div v-else class="group-divider" :style="{ background: group.accent }" />

        <div class="rail__collapse" :class="{ 'rail__collapse--open': collapsed || openGroups[group.label] }">
        <ul class="rail__section">
          <li v-for="item in group.items.filter(visible)" :key="item.to">
            <RouterLink
              class="nav-item"
              :class="{ 'nav-item--active': isActive(item) }"
              :to="item.to"
              :title="item.label"
            >
              <AppIcon :name="item.icon" :size="19" />
              <span v-if="!collapsed">{{ item.label }}</span>
            </RouterLink>
          </li>
        </ul>
        </div>
      </div>
    </nav>

  </aside>
</template>

<style scoped>
.rail {
  width: var(--rail-expanded);
  height: 100vh;
  /* Truly pinned to the viewport: a spacer in AppShell reserves the width,
     so scrolling the page never moves the rail or leaves a gap. */
  position: fixed;
  top: 0;
  left: 0;
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  border-right: 1px solid var(--color-border);
  transition: width var(--dur-component) var(--ease), flex-basis var(--dur-component) var(--ease),
    background-color var(--dur-page) var(--ease), border-color var(--dur-page) var(--ease);
  z-index: 20;
}
.rail--collapsed { width: var(--rail-collapsed); }

.rail__brand {
  height: var(--topbar-height);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 0 12px 0 16px;
  border-bottom: 1px solid var(--color-border);
  overflow: hidden;
}
.rail__seal { display: block; flex: 0 0 auto; width: 40px; height: 40px; object-fit: contain; }
.rail--collapsed .rail__brand { justify-content: center; padding: 0; }
.brand-text { display: flex; flex-direction: column; gap: 2px; line-height: 1.15; white-space: nowrap; min-width: 0; }
.brand-text strong { letter-spacing: 0.12em; font-size: 0.9375rem; font-weight: 600; color: var(--color-brand); }
.brand-text span { font-size: 0.75rem; color: var(--color-text-muted); }
.rail__toggle {
  margin-left: auto;
  width: 32px;
  height: 32px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-muted);
  transition: color var(--dur-micro) var(--ease), border-color var(--dur-micro) var(--ease), background-color var(--dur-micro) var(--ease);
}
.rail__toggle:hover { color: var(--color-text); border-color: var(--color-border-strong); background: var(--color-surface-muted); }
.rail__toggle:focus-visible, .rail__expand:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.rail__expand {
  align-self: center;
  margin: 10px 0 4px;
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-muted);
  transition: color var(--dur-micro) var(--ease), border-color var(--dur-micro) var(--ease), background-color var(--dur-micro) var(--ease);
}
.rail__expand:hover { color: var(--color-text); border-color: var(--color-border-strong); background: var(--color-surface-muted); }

.rail__scroll { flex: 1; overflow-y: auto; overflow-x: hidden; padding: 12px 8px; }
.rail__section { display: flex; flex-direction: column; gap: 2px; min-height: 0; }
.rail__collapse {
  display: grid;
  grid-template-rows: 0fr;
  opacity: 0;
  transition: grid-template-rows 200ms var(--ease), opacity 200ms var(--ease);
}
.rail__collapse--open { grid-template-rows: 1fr; opacity: 1; }
.rail__collapse > .rail__section { overflow: hidden; }
.section-caption {
  padding: 8px 12px 4px;
  font-size: 0.6875rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--color-text-subtle);
}
.nav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 40px;
  padding: 0 12px;
  border-radius: var(--radius-md);
  color: var(--color-text);
  font-size: 0.875rem;
  text-decoration: none !important;
  transition:
    background-color var(--dur-micro) var(--ease),
    color var(--dur-micro) var(--ease),
    transform var(--dur-press) var(--ease-press);
  white-space: nowrap;
}
.nav-item:hover:not(.nav-item--active) { background: var(--color-surface-muted); color: var(--color-text); }
.nav-item--active { background: transparent; color: var(--color-accent-text); font-weight: 500; }
.rail--collapsed .nav-item { justify-content: center; padding: 0; }
kbd {
  margin-left: auto;
  padding: 1px 5px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono);
  font-size: 0.6875rem;
  color: var(--color-text-subtle);
}

.rail__group { margin-top: 14px; }
.group-toggle {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 6px 12px;
  background: transparent;
  border: 0;
  color: var(--color-text-subtle);
  font-size: 0.6875rem;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  font-weight: 600;
}
.group-dot { width: 6px; height: 6px; border-radius: var(--radius-pill); }
.group-chev { margin-left: auto; transition: transform var(--dur-micro) var(--ease); }
.group-chev--closed { transform: rotate(-90deg); }
.group-divider { height: 1px; margin: 14px 12px 8px; opacity: 0.35; }
.rail__footer { padding: 8px; border-top: 1px solid var(--color-border); }
</style>
