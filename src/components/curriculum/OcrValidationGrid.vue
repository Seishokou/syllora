<script setup lang="ts">
import { computed } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import type { ParsedCourse } from '@/lib/prospectusParser'
import { normalizeCode } from '@/lib/prospectusCommon'
import type { CourseType } from '@/types'

const props = defineProps<{ rows: ParsedCourse[]; checkPrerequisites: boolean }>()
const emit = defineEmits<{ (e: 'update:rows', rows: ParsedCourse[]): void }>()

function patch(index: number, key: keyof ParsedCourse, value: unknown) {
  const next = props.rows.map((row, i) => (i === index ? { ...row, [key]: value } : row))
  emit('update:rows', next)
}

function remove(index: number) {
  emit('update:rows', props.rows.filter((_, i) => i !== index))
}

function addRow() {
  emit('update:rows', [
    ...props.rows,
    { code: '', title: '', lec: 3, lab: 0, units: 3, yearLevel: 1, semester: 1, courseType: 'core', prerequisites: [], confidence: 1, warnings: [] },
  ])
}

const codes = computed(() => new Set(props.rows.map((r) => normalizeCode(r.code)).filter(Boolean)))
function isBroken(row: ParsedCourse) {
  if (!props.checkPrerequisites) return false
  return row.prerequisites.some((p) => {
    const code = normalizeCode(p)
    return Boolean(code) && !codes.value.has(code)
  })
}
function confidenceClass(confidence: number) {
  if (confidence >= 0.9) return 'badge--success'
  if (confidence >= 0.7) return 'badge--accent'
  return 'badge--danger'
}
function confidenceLabel(confidence: number) {
  if (confidence >= 0.9) return 'High'
  if (confidence >= 0.7) return 'Review'
  return 'Low'
}
const lowCount = computed(() => props.rows.filter((r) => r.confidence < 0.7).length)
const brokenCount = computed(() => props.rows.filter(isBroken).length)
const totalUnits = computed(() => props.rows.reduce((sum, r) => sum + (Number(r.units) || 0), 0))

function onPrereqs(index: number, event: Event) {
  const value = (event.target as HTMLInputElement).value
  patch(index, 'prerequisites', value.split(',').map((s) => normalizeCode(s)).filter(Boolean))
}
function onType(index: number, event: Event) {
  patch(index, 'courseType', (event.target as HTMLSelectElement).value as CourseType)
}
</script>

<template>
  <div class="grid-wrap">
    <div class="summary">
      <span><strong>{{ rows.length }}</strong> subjects</span>
      <span :class="lowCount ? 'text-danger' : ''"><strong>{{ lowCount }}</strong> low confidence</span>
      <span :class="brokenCount ? 'text-danger' : ''"><strong>{{ brokenCount }}</strong> broken prerequisites</span>
      <span><strong>{{ totalUnits }}</strong> units</span>
      <button class="btn btn--secondary btn--sm" type="button" @click="addRow"><AppIcon name="plus" :size="14" /> Add row</button>
    </div>

    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Confidence</th><th>Code</th><th>Title</th><th>Lec</th><th>Lab</th><th>Units</th><th>Year</th><th>Sem</th><th>Type</th><th>Prerequisites</th><th />
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in rows" :key="index" :class="{ 'row--low': row.confidence < 0.7, 'row--broken': isBroken(row) }">
            <td>
              <span class="badge" :class="confidenceClass(row.confidence)">{{ confidenceLabel(row.confidence) }} {{ Math.round(row.confidence * 100) }}%</span>
            </td>
            <td><input class="cell-input mono" :value="row.code" aria-label="Course code" @input="patch(index, 'code', ($event.target as HTMLInputElement).value.toUpperCase())" /></td>
            <td><input class="cell-input" :value="row.title" aria-label="Course title" @input="patch(index, 'title', ($event.target as HTMLInputElement).value)" /></td>
            <td><input class="cell-input cell-input--num mono" type="number" min="0" max="12" :value="row.lec" aria-label="Lecture hours" @input="patch(index, 'lec', Number(($event.target as HTMLInputElement).value))" /></td>
            <td><input class="cell-input cell-input--num mono" type="number" min="0" max="12" :value="row.lab" aria-label="Laboratory hours" @input="patch(index, 'lab', Number(($event.target as HTMLInputElement).value))" /></td>
            <td><input class="cell-input cell-input--num mono" type="number" min="1" max="12" :value="row.units" aria-label="Units" @input="patch(index, 'units', Number(($event.target as HTMLInputElement).value))" /></td>
            <td>
              <select class="cell-input cell-input--num" :value="row.yearLevel" aria-label="Year level" @change="patch(index, 'yearLevel', Number(($event.target as HTMLSelectElement).value))">
                <option v-for="y in [1, 2, 3, 4, 5]" :key="y" :value="y">{{ y }}</option>
              </select>
            </td>
            <td>
              <select class="cell-input cell-input--num" :value="row.semester" aria-label="Semester" @change="patch(index, 'semester', Number(($event.target as HTMLSelectElement).value))">
                <option :value="1">1st</option><option :value="2">2nd</option><option :value="3">Summer</option>
              </select>
            </td>
            <td>
              <select class="cell-input" :value="row.courseType" aria-label="Course type" @change="onType(index, $event)">
                <option value="core">Major</option><option value="ge">Minor</option><option value="elective">Elective</option>
              </select>
            </td>
            <td>
              <input class="cell-input mono" :class="{ 'cell-input--error': isBroken(row) }" :value="row.prerequisites.join(', ')" aria-label="Prerequisites" placeholder="CPE 211, MATH 221" @input="onPrereqs(index, $event)" />
              <small v-for="(warning, warningIndex) in row.warnings" :key="warningIndex" class="warn">{{ warning }}</small>
            </td>
            <td><button class="icon-btn icon-btn--danger" type="button" title="Remove row" @click="remove(index)"><AppIcon name="trash" :size="15" /></button></td>
          </tr>
          <tr v-if="!rows.length">
            <td colspan="11" class="empty">No subjects extracted. Add a row manually or try a clearer scan.</td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.grid-wrap { border: 1px solid var(--color-border); border-radius: var(--radius-lg); overflow: hidden; }
.summary { display: flex; align-items: center; gap: 20px; flex-wrap: wrap; padding: 12px 16px; background: var(--color-surface-2); border-bottom: 1px solid var(--color-border); font-size: 0.8125rem; color: var(--color-text-muted); }
.summary strong { color: var(--color-heading); }
.summary .btn { margin-left: auto; }
.table-scroll { overflow-x: auto; }
table { width: 100%; min-width: 1240px; border-collapse: collapse; font-size: 0.8125rem; }
th { text-align: left; padding: 9px 10px; background: var(--color-surface); color: var(--color-text-subtle); font-size: 0.6875rem; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid var(--color-border); }
td { padding: 8px 10px; border-bottom: 1px solid var(--color-border); vertical-align: top; }
tr.row--low { background: rgba(232, 76, 34, 0.06); }
tr.row--broken { box-shadow: inset 3px 0 0 var(--color-danger); }
.cell-input { width: 100%; min-width: 90px; min-height: 34px; padding: 5px 8px; border-radius: var(--radius-sm); border: 1px solid var(--color-border-strong); background: var(--color-bg-deep); color: var(--color-text); font: inherit; }
.cell-input:focus { outline: none; border-color: var(--color-accent); box-shadow: 0 0 0 2px var(--color-accent-soft); }
.cell-input--num { min-width: 64px; width: 72px; }
.cell-input--error { border-color: var(--color-danger); }
.warn { display: block; margin-top: 4px; font-size: 0.625rem; color: var(--color-danger); max-width: 200px; }
.icon-btn { width: 30px; height: 30px; display: grid; place-items: center; border-radius: var(--radius-sm); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); }
.icon-btn--danger:hover { color: var(--color-danger); border-color: var(--color-danger); }
.empty { text-align: center; color: var(--color-text-subtle); padding: 36px; }
</style>
