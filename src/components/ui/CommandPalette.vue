<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '@/components/ui/AppIcon.vue'
import { navGroups, pinnedItems } from '@/data/nav'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import type { NavItem } from '@/types'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'update:open', value: boolean): void }>()

const router = useRouter()
const auth = useAuthStore()
const curriculum = useCurriculumStore()
const query = ref('')
const activeIndex = ref(0)
const input = ref<HTMLInputElement | null>(null)

interface Result { label: string; sub: string; icon: string; to: string; kind: string; versionId?: string }
const allNav: NavItem[] = [
  ...pinnedItems,
  ...navGroups.flatMap((g) => g.items),
  { label: 'Profile', to: '/account', icon: 'user', roles: ['admin', 'faculty'] },
]

const results = computed<Result[]>(() => {
  const q = query.value.trim().toLowerCase()
  const nav: Result[] = allNav
    .filter((item) => auth.can(item.roles))
    .map((item) => ({ label: item.label, sub: 'Navigate', icon: item.icon, to: item.to, kind: 'Page' }))
  const students: Result[] = curriculum.students.map((s) => ({
    label: s.name,
    sub: `${s.studentId} · ${s.standing}`,
    icon: 'user',
    to: `/roster/${encodeURIComponent(s.studentId)}`,
    kind: 'Student',
  }))
  const visibleVersions = new Map(curriculum.visibleVersions.map((version) => [version.id, version.code]))
  const courses: Result[] = curriculum.courses
    .filter((c) => visibleVersions.has(c.curriculumVersionId))
    .slice()
    .sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' }))
    .map((c) => ({
      label: c.code,
      sub: `${c.title} · ${visibleVersions.get(c.curriculumVersionId) ?? c.curriculumVersionId}`,
      icon: 'book',
      to: `/curriculums?view=prospectus&course=${encodeURIComponent(c.code)}`,
      kind: 'Course',
      versionId: c.curriculumVersionId,
    }))
  const pool = [...nav, ...students, ...courses]
  if (!q) return pool.slice(0, 8)
  return pool.filter((r) => `${r.label} ${r.sub}`.toLowerCase().includes(q)).slice(0, 10)
})

watch(() => props.open, async (open) => {
  if (open) {
    query.value = ''
    activeIndex.value = 0
    await nextTick()
    input.value?.focus()
  }
})

watch(query, () => { activeIndex.value = 0 })

function go(result: Result) {
  if (result.versionId) curriculum.selectVersion(result.versionId)
  void router.push(result.to)
  emit('update:open', false)
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) emit('update:open', false)
  if (!props.open) return
  if (e.key === 'ArrowDown') { e.preventDefault(); activeIndex.value = (activeIndex.value + 1) % Math.max(results.value.length, 1) }
  if (e.key === 'ArrowUp') { e.preventDefault(); activeIndex.value = (activeIndex.value - 1 + results.value.length) % Math.max(results.value.length, 1) }
  if (e.key === 'Enter') {
    const selected = results.value[activeIndex.value]
    if (selected) go(selected)
  }
}

function globalKey(e: KeyboardEvent) {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault()
    emit('update:open', !props.open)
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKey)
  window.addEventListener('keydown', globalKey)
})
onUnmounted(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('keydown', globalKey)
})
</script>

<template>
  <Transition name="palette">
    <div v-if="open" class="palette-backdrop" @click.self="emit('update:open', false)">
      <div class="palette" role="dialog" aria-modal="true" aria-label="Quick search">
        <div class="palette__input">
          <AppIcon name="search" :size="19" />
          <input ref="input" v-model="query" placeholder="Search pages, students, courses…" aria-label="Search" />
          <kbd>ESC</kbd>
        </div>
        <ul class="palette__list">
          <li v-for="(result, index) in results" :key="`${result.kind}:${result.versionId ?? ''}:${result.to}:${result.label}`">
            <button
              type="button"
              class="palette__item"
              :class="{ 'palette__item--active': index === activeIndex }"
              @mouseenter="activeIndex = index"
              @click="go(result)"
            >
              <span class="palette__icon"><AppIcon :name="result.icon" :size="17" /></span>
              <span class="palette__label">{{ result.label }}</span>
              <span class="palette__sub">{{ result.sub }}</span>
              <span class="palette__kind">{{ result.kind }}</span>
            </button>
          </li>
          <li v-if="!results.length" class="palette__empty">No matches for “{{ query }}”.</li>
        </ul>
        <div class="palette__footer">
          <span><kbd>↑</kbd><kbd>↓</kbd> navigate</span>
          <span><kbd>↵</kbd> open</span>
        </div>
      </div>
    </div>
  </Transition>
</template>

<style scoped>
.palette-backdrop {
  position: fixed;
  inset: 0;
  z-index: 200;
  display: flex;
  justify-content: center;
  align-items: flex-start;
  padding-top: 14vh;
  background: rgba(5, 8, 10, 0.7);
  backdrop-filter: blur(4px);
}
.palette {
  width: min(640px, calc(100vw - 32px));
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-strong);
  background: var(--color-surface-2);
  box-shadow: var(--shadow-lg);
  overflow: hidden;
}
.palette__input { display: flex; align-items: center; gap: 12px; padding: 16px 18px; border-bottom: 1px solid var(--color-border); color: var(--color-text-muted); }
.palette__input input { flex: 1; background: transparent; border: 0; outline: none; font-size: 1rem; color: var(--color-heading); }
.palette__input input::placeholder { color: var(--color-text-subtle); }
kbd { padding: 2px 6px; border: 1px solid var(--color-border-strong); border-radius: var(--radius-sm); font-family: var(--font-mono); font-size: 0.6875rem; color: var(--color-text-subtle); }
.palette__list { max-height: 380px; overflow-y: auto; padding: 8px; }
.palette__item { width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px 12px; border: 0; border-radius: var(--radius-md); background: transparent; color: var(--color-text); text-align: left; }
.palette__item--active { background: var(--color-accent-soft); }
.palette__icon { width: 30px; height: 30px; display: grid; place-items: center; border-radius: var(--radius-sm); background: var(--color-surface-muted); color: var(--color-accent-text); }
.palette__label { font-size: 0.875rem; font-weight: 500; }
.palette__sub { font-size: 0.75rem; color: var(--color-text-subtle); }
.palette__kind { margin-left: auto; font-size: 0.6875rem; color: var(--color-text-subtle); border: 1px solid var(--color-border); border-radius: var(--radius-sm); padding: 1px 6px; }
.palette__empty { padding: 24px; text-align: center; color: var(--color-text-muted); font-size: 0.875rem; }
.palette__footer { display: flex; gap: 16px; padding: 10px 18px; border-top: 1px solid var(--color-border); font-size: 0.75rem; color: var(--color-text-subtle); }
</style>
