<script setup lang="ts">
import { computed, ref } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { coursePlacement } from '@/lib/placement'
import type { Course } from '@/types'

const props = withDefaults(defineProps<{
  courses: Course[]
  modelValue: string[]
  label?: string
  hint?: string
  id?: string
  disabled?: boolean
}>(), {
  label: 'Failed subjects',
  hint: 'Choose from the selected curriculum’s Prospectus matrix.',
  id: 'failed-subjects',
  disabled: false,
})

const emit = defineEmits<{
  (e: 'update:modelValue', value: string[]): void
}>()

const query = ref('')
const selectedSet = computed(() => new Set(props.modelValue))
const selectedCourses = computed(() => props.modelValue
  .map((code) => props.courses.find((course) => course.code === code) ?? null)
  .filter((course): course is Course => Boolean(course)))
const orphanCodes = computed(() =>
  props.modelValue.filter((code) => !props.courses.some((course) => course.code === code)),
)
const filteredCourses = computed(() => {
  const q = query.value.trim().toLowerCase()
  return props.courses.filter((course) =>
    !q
    || course.code.toLowerCase().includes(q)
    || course.title.toLowerCase().includes(q),
  )
})

function isSelected(course: Course): boolean {
  return selectedSet.value.has(course.code)
}

function courseMeta(course: Course): string {
  if (course.yearLevel <= 0) return 'Not in current prospectus'
  return `${course.units} unit${course.units === 1 ? '' : 's'} · ${coursePlacement(course)}`
}

function toggle(course: Course, checked: boolean) {
  const next = checked
    ? [...props.modelValue, course.code]
    : props.modelValue.filter((code) => code !== course.code)
  emit('update:modelValue', [...new Set(next)])
}

function onCheck(course: Course, event: Event) {
  toggle(course, (event.target as HTMLInputElement).checked)
}

function remove(code: string) {
  emit('update:modelValue', props.modelValue.filter((item) => item !== code))
}
</script>

<template>
  <div class="failed-picker" :class="{ 'failed-picker--disabled': disabled }">
    <div class="failed-picker__top">
      <label class="failed-picker__label" :for="`${id}-search`">{{ label }}</label>
      <span class="failed-picker__count">{{ modelValue.length }} selected</span>
    </div>
    <p v-if="hint" class="hint">{{ hint }}</p>

    <div v-if="modelValue.length" class="selected-chips" aria-live="polite">
      <span v-for="course in selectedCourses" :key="course.code" class="selected-chip">
        <code>{{ course.code }}</code>
        <span class="selected-chip__title">{{ course.title }}</span>
        <button
          type="button"
          class="chip-remove"
          :aria-label="`Remove ${course.code}`"
          :disabled="disabled"
          @click="remove(course.code)"
        >
          <AppIcon name="x" :size="12" />
        </button>
      </span>
      <span v-for="code in orphanCodes" :key="code" class="selected-chip">
        <code>{{ code }}</code>
        <span class="selected-chip__title">Not in current prospectus</span>
        <button
          type="button"
          class="chip-remove"
          :aria-label="`Remove ${code}`"
          :disabled="disabled"
          @click="remove(code)"
        >
          <AppIcon name="x" :size="12" />
        </button>
      </span>
    </div>
    <p v-else class="text-subtle failed-picker__empty">No {{ label.toLowerCase() }} selected yet.</p>

    <div class="picker-search">
      <AppIcon name="search" :size="15" />
      <input
        :id="`${id}-search`"
        v-model="query"
        class="input picker-search__input"
        type="search"
        placeholder="Search course code or title..."
        autocomplete="off"
        :disabled="disabled"
      />
    </div>

    <ul v-if="filteredCourses.length" class="failed-course-list" aria-label="Available subjects">
      <li v-for="course in filteredCourses" :key="course.id">
        <label class="failed-course" :class="{ 'failed-course--selected': isSelected(course) }">
          <input
            type="checkbox"
            :checked="isSelected(course)"
            :disabled="disabled"
            @change="onCheck(course, $event)"
          />
          <span class="failed-course__body">
            <span class="failed-course__top">
              <code>{{ course.code }}</code>
              <span class="failed-course__meta">{{ courseMeta(course) }}</span>
            </span>
            <span class="failed-course__title">{{ course.title }}</span>
          </span>
        </label>
      </li>
    </ul>
    <p v-else-if="!courses.length" class="hint">
      No subjects are loaded for the selected curriculum. Check the Prospectus matrix first.
    </p>
    <p v-else class="hint">No subjects match “{{ query }}”.</p>
  </div>
</template>

<style scoped>
.failed-picker { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.failed-picker__top { display: flex; align-items: baseline; justify-content: space-between; gap: 10px; }
.failed-picker__label { font-size: 0.8125rem; color: var(--color-text); }
.failed-picker__count { font-size: 0.6875rem; color: var(--color-text-subtle); white-space: nowrap; }
.hint { margin: 0; font-size: 0.75rem; color: var(--color-text-subtle); }
.failed-picker__empty { margin: 0; font-size: 0.75rem; }
.selected-chips { display: flex; flex-wrap: wrap; gap: 6px; }
.selected-chip { display: inline-flex; align-items: center; gap: 5px; max-width: 100%; padding: 4px 5px 4px 8px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border-strong); font-size: 0.75rem; }
.selected-chip code { font-family: var(--font-mono); font-weight: 600; color: var(--color-heading); white-space: nowrap; }
.selected-chip__title { color: var(--color-text-muted); font-size: 0.6875rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.chip-remove { display: inline-grid; place-items: center; width: 20px; height: 20px; flex: 0 0 20px; padding: 0; border: 0; border-radius: var(--radius-pill); background: transparent; color: var(--color-text-muted); cursor: pointer; }
.chip-remove:hover:not(:disabled) { background: var(--color-surface-muted); color: var(--color-danger); }
.chip-remove:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
.picker-search { position: relative; }
.picker-search :deep(svg) { position: absolute; left: 10px; top: 11px; color: var(--color-text-subtle); pointer-events: none; }
.picker-search__input { padding-left: 32px; }
.failed-course-list { display: flex; flex-direction: column; gap: 2px; max-height: 220px; overflow-y: auto; margin: 0; padding: 4px; list-style: none; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); }
.failed-course { display: flex; align-items: flex-start; gap: 8px; padding: 7px 8px; border-radius: var(--radius-sm); cursor: pointer; }
.failed-course:hover { background: var(--color-surface-2); }
.failed-course--selected { background: var(--color-accent-soft); }
.failed-course input[type='checkbox'] { width: 16px; height: 16px; flex: 0 0 16px; margin-top: 1px; accent-color: var(--color-accent); cursor: pointer; }
.failed-course__body { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.failed-course__top { display: flex; align-items: baseline; flex-wrap: wrap; gap: 2px 8px; }
.failed-course__top code { font-family: var(--font-mono); font-size: 0.75rem; font-weight: 600; color: var(--color-heading); }
.failed-course__meta { font-size: 0.6875rem; color: var(--color-text-subtle); }
.failed-course__title { font-size: 0.75rem; color: var(--color-text-muted); line-height: 1.35; }
.failed-picker--disabled { opacity: 0.65; }
</style>
