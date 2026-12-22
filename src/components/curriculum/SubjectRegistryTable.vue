<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { courseTypeLabel, courseTypeShortLabel } from '@/lib/placement'
import type { Course } from '@/types'

const props = defineProps<{
  courses: Course[]
  isAdmin?: boolean
  highlight?: string
}>()

const emit = defineEmits<{
  (e: 'open-course', course: Course): void
  (e: 'edit-course', course: Course): void
  (e: 'remove-course', course: Course): void
}>()

function typeBadgeClass(course: Course): string {
  if (course.courseType === 'ge') return 'badge--success'
  if (course.courseType === 'elective') return 'badge--muted'
  return 'badge--accent'
}

function prerequisiteText(course: Course): string {
  return course.prerequisites.length ? course.prerequisites.join(', ') : 'None'
}
</script>

<template>
  <div class="table-scroll">
    <table>
      <colgroup>
        <col style="width: 14%">
        <col style="width: 32%">
        <col style="width: 7%">
        <col style="width: 15%">
        <col style="width: 20%">
        <col :style="{ width: isAdmin ? '12%' : '8%' }">
      </colgroup>
      <thead>
        <tr>
          <th>Code</th>
          <th>Title</th>
          <th>Units</th>
          <th>Type</th>
          <th>Prerequisites</th>
          <th class="actions-head"><span class="sr-only">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="course in props.courses"
          :key="course.id"
          class="subject-row"
          :class="{ 'subject-row--highlight': highlight && course.code === highlight }"
          @click="emit('open-course', course)"
        >
          <td><code class="mono subject-code">{{ course.code }}</code></td>
          <td class="subject-title">{{ course.title }}</td>
          <td class="mono subject-units">{{ course.units }}</td>
          <td>
            <span class="badge" :class="typeBadgeClass(course)" :title="courseTypeLabel(course.courseType)">
              {{ courseTypeShortLabel(course.courseType) }}
            </span>
          </td>
          <td class="subject-prereq" :class="{ 'subject-prereq--none': !course.prerequisites.length }">
            {{ prerequisiteText(course) }}
          </td>
          <td class="subject-actions">
            <button
              v-if="isAdmin"
              type="button"
              class="icon-btn"
              :aria-label="`Edit ${course.code}`"
              title="Edit"
              @click.stop="emit('edit-course', course)"
            >
              <AppIcon name="edit" :size="14" />
            </button>
            <button
              v-if="isAdmin"
              type="button"
              class="icon-btn icon-btn--danger"
              :aria-label="`Remove ${course.code}`"
              title="Remove"
              @click.stop="emit('remove-course', course)"
            >
              <AppIcon name="trash" :size="14" />
            </button>
            <button
              type="button"
              class="icon-btn row-open"
              :aria-label="`View ${course.code} details`"
              title="View details"
              @click.stop="emit('open-course', course)"
            >
              <AppIcon name="chevronRight" :size="15" />
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.table-scroll { overflow-x: auto; }
table { width: 100%; min-width: 720px; border-collapse: collapse; font-size: 0.8125rem; }
th {
  text-align: left;
  padding: 9px 14px;
  background: var(--color-surface-2);
  color: var(--color-text-subtle);
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  border-bottom: 1px solid var(--color-border);
}
td {
  padding: 11px 14px;
  border-bottom: 1px solid var(--color-border);
  vertical-align: middle;
}
tbody tr:last-child td { border-bottom: 0; }
.subject-row { cursor: pointer; transition: background-color var(--dur-micro) var(--ease); }
.subject-row:hover { background: var(--color-surface-2); }
.subject-row--highlight { box-shadow: inset 3px 0 0 var(--color-accent); }
.subject-code { font-size: 0.75rem; font-weight: 600; color: var(--color-heading); white-space: nowrap; }
.subject-title { color: var(--color-text); line-height: 1.4; }
.subject-units { color: var(--color-text-muted); font-variant-numeric: tabular-nums; }
.subject-prereq {
  font-family: var(--font-mono);
  font-size: 0.6875rem;
  color: var(--color-text-muted);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.subject-prereq--none { font-family: var(--font-sans); color: var(--color-text-subtle); }
.subject-actions { text-align: right; white-space: nowrap; }
.icon-btn {
  width: 28px;
  height: 28px;
  display: inline-grid;
  place-items: center;
  margin-left: 4px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-muted);
  transition: color var(--dur-micro) var(--ease), border-color var(--dur-micro) var(--ease);
}
.icon-btn:hover { color: var(--color-accent-text); border-color: var(--color-accent); }
.icon-btn--danger:hover { color: var(--color-danger); border-color: var(--color-danger); }
.icon-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.row-open { color: var(--color-text-subtle); }
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
</style>
