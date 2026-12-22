<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useStorage } from '@vueuse/core'
import AppIcon from '@/components/ui/AppIcon.vue'
import { normalizeCode } from '@/lib/prospectusCommon'
import { compareCourseCode, ordinal } from '@/lib/placement'
import { useCurriculumStore } from '@/stores/curriculum'
import { vMotionIndicator } from '@/directives/motionIndicator'
import type { Course, CourseType } from '@/types'

const props = withDefaults(defineProps<{ versionId?: string; highlight?: string; compact?: boolean }>(), { compact: false })
const emit = defineEmits<{ (e: 'open-course', course: Course): void }>()

const curriculum = useCurriculumStore()
const detailed = useStorage('syllora:matrix-detailed', true)
const search = ref('')
const typeFilter = ref<'all' | CourseType>('all')
const matrixEl = ref<HTMLElement | null>(null)
const densityIndicator = {
  selector: '.density__btn--active',
  variant: 'thumb' as const,
  observe: '.density__btn',
}

const courses = computed(() => curriculum.courses.filter((c) => c.curriculumVersionId === (props.versionId ?? curriculum.selectedVersionId)))
const courseByCode = computed(() => new Map(courses.value.map((course) => [normalizeCode(course.code), course])))
const years = computed(() => Array.from(new Set(courses.value.map((c) => c.yearLevel))).sort((a, b) => a - b))
const units = computed(() => courses.value.reduce((sum, c) => sum + c.units, 0))
const version = computed(() =>
  curriculum.visibleVersions.find((v) => v.id === (props.versionId ?? curriculum.selectedVersionId)) ?? null,
)
const expectedUnits = computed(() => version.value?.totalUnits ?? null)
const unitMismatch = computed(() =>
  courses.value.length > 0 && expectedUnits.value != null && units.value !== expectedUnits.value,
)

const typeCounts = computed(() => {
  const counts: Record<CourseType, number> = { core: 0, ge: 0, elective: 0 }
  for (const course of courses.value) counts[course.courseType] += 1
  return counts
})

const summaryStats = computed(() => [
  { label: 'Subjects', value: courses.value.length },
  { label: 'Total units', value: units.value },
  { label: 'Major (Core)', value: typeCounts.value.core },
  { label: 'Minor (GE)', value: typeCounts.value.ge },
  { label: 'Elective', value: typeCounts.value.elective },
])

const typeFilters = computed<Array<{ value: 'all' | CourseType; label: string; count: number; dotClass?: string }>>(() => [
  { value: 'all', label: 'All', count: courses.value.length },
  { value: 'core', label: 'Major (Core)', count: typeCounts.value.core, dotClass: 'dot--accent' },
  { value: 'ge', label: 'Minor (GE)', count: typeCounts.value.ge, dotClass: 'dot--mint' },
  { value: 'elective', label: 'Elective', count: typeCounts.value.elective, dotClass: 'dot--blue' },
])

const normalizedHighlight = computed(() => props.highlight ? normalizeCode(props.highlight) : '')

function courseSearchText(course: Course): string {
  const prerequisiteTitles = course.prerequisites.map((code) => findCourse(code)?.title ?? '')
  return [
    course.code,
    course.title,
    course.prerequisites.join(' '),
    prerequisiteTitles.join(' '),
  ].join(' ').toLowerCase()
}

const visibleCourses = computed(() => {
  const query = search.value.trim().toLowerCase()
  return courses.value.filter((course) => {
    if (typeFilter.value !== 'all' && course.courseType !== typeFilter.value) return false
    if (!query) return true
    return courseSearchText(course).includes(query)
  })
})

const visibleUnits = computed(() => visibleCourses.value.reduce((sum, c) => sum + c.units, 0))

const visibleGroups = computed(() => {
  const groups: Array<{
    year: number
    subjects: number
    units: number
    semesters: Array<{ sem: number; subjects: number; units: number; courses: Course[] }>
  }> = []
  for (const year of years.value) {
    const yearCourses = visibleCourses.value.filter((c) => c.yearLevel === year)
    if (!yearCourses.length) continue
    const sems = [...new Set(yearCourses.map((c) => c.semester))].sort((a, b) => a - b)
    const semesters = sems.map((sem) => {
      const list = yearCourses.filter((c) => c.semester === sem).sort(compareCourseCode)
      return {
        sem,
        subjects: list.length,
        units: list.reduce((sum, c) => sum + c.units, 0),
        courses: list,
      }
    })
    groups.push({
      year,
      subjects: yearCourses.length,
      units: yearCourses.reduce((sum, c) => sum + c.units, 0),
      semesters,
    })
  }
  return groups
})

const visibleYearSet = computed(() => new Set(visibleGroups.value.map((group) => group.year)))
const filterActive = computed(() => search.value.trim().length > 0 || typeFilter.value !== 'all')

function clearFilters() {
  search.value = ''
  typeFilter.value = 'all'
}

function semesterTitle(sem: number): string {
  if (sem === 3) return 'Summer'
  if (sem === 1) return '1st Semester'
  if (sem === 2) return '2nd Semester'
  return `Semester ${sem}`
}
function typeLabel(course: Course) {
  return course.courseType === 'ge' ? 'Minor' : course.courseType === 'elective' ? 'Elective' : 'Major'
}
function typeDotClass(course: Course) {
  return course.courseType === 'ge' ? 'dot--mint' : course.courseType === 'elective' ? 'dot--blue' : 'dot--accent'
}
function findCourse(code: string): Course | null {
  return courseByCode.value.get(normalizeCode(code)) ?? null
}
function openCourse(course: Course) {
  emit('open-course', course)
}
function openPrerequisite(code: string) {
  const target = findCourse(code)
  if (target) emit('open-course', target)
}
function displayHours(value: number | undefined) {
  return value == null ? '—' : String(value)
}
function prerequisiteTitle(code: string) {
  const target = findCourse(code)
  if (!target) return `${code} is not part of this prospectus`
  return `${target.code} — ${target.title} (Lec ${displayHours(target.lec)} · Lab ${displayHours(target.lab)} · ${target.units}u)`
}
function noteKind(note?: string) {
  if (!note) return 'Note'
  if (/^Co-requisite/i.test(note)) return 'Co-req'
  if (/^Standing/i.test(note)) return 'Standing'
  return 'Note'
}
function noteSummary(note?: string) {
  if (!note) return ''
  const standing = note.match(/^Standing note:\s*(.+)$/i)
  if (standing) return standing[1]!.trim()
  const plain = note.match(/^Note:\s*(.+)$/i)
  if (plain) return plain[1]!.trim()
  return note
}
function notesTitle(notes: string[]) {
  return notes.map(noteSummary).join(' · ')
}
function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}
async function scrollToYear(year: number) {
  await nextTick()
  const target = [...(matrixEl.value?.querySelectorAll<HTMLElement>('[data-year]') ?? [])]
    .find((el) => Number(el.dataset.year) === year)
  target?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}
function scrollToTop() {
  matrixEl.value?.scrollIntoView({ block: 'start', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}
async function scrollToHighlight() {
  if (!normalizedHighlight.value) return
  await nextTick()
  const target = [...(matrixEl.value?.querySelectorAll<HTMLElement>('.course') ?? [])]
    .find((el) => el.dataset.courseCode === normalizedHighlight.value)
  target?.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' })
}

watch([normalizedHighlight, () => courses.value.length], () => {
  void scrollToHighlight()
}, { immediate: true })
</script>

<template>
  <div ref="matrixEl" class="matrix" :class="{ 'matrix--compact': compact }">
    <div v-if="!courses.length" class="matrix-empty">
      <AppIcon name="book" :size="26" />
      <h3>No subjects imported yet</h3>
      <p class="text-muted">Import a prospectus or add subjects to this version to see the matrix.</p>
    </div>
    <template v-else>
    <p v-if="unitMismatch" class="matrix-warning" role="alert">
      <AppIcon name="alert" :size="14" />
      Subjects sum to {{ units }} units but this version requires {{ expectedUnits }}. Re-import the prospectus or fix the subject list.
    </p>

    <div class="matrix__summary" aria-label="Prospectus summary">
      <div v-for="stat in summaryStats" :key="stat.label" class="summary-stat">
        <span>{{ stat.label }}</span>
        <strong>{{ stat.value }}</strong>
      </div>
    </div>

    <div class="matrix__toolbar">
      <div class="matrix__controls">
        <label class="matrix__search">
          <AppIcon name="search" :size="15" class="matrix__search-icon" />
          <input
            v-model="search"
            class="input"
            type="search"
            placeholder="Search course code, title, or prerequisite…"
            aria-label="Search prospectus matrix"
            @keydown.esc="search = ''"
          />
          <button
            v-if="search"
            type="button"
            class="matrix__search-clear"
            aria-label="Clear search"
            @click="search = ''"
          >
            <AppIcon name="x" :size="14" />
          </button>
        </label>

        <div class="type-filters" role="group" aria-label="Filter by subject type">
          <button
            v-for="filter in typeFilters"
            :key="filter.value"
            type="button"
            class="type-filter"
            :class="{ 'type-filter--active': typeFilter === filter.value }"
            :aria-pressed="typeFilter === filter.value"
            @click="typeFilter = filter.value"
          >
            <i v-if="filter.dotClass" class="dot" :class="filter.dotClass" aria-hidden="true" />
            {{ filter.label }}
            <span class="type-filter__count">{{ filter.count }}</span>
          </button>
        </div>

        <div class="matrix__actions">
          <div class="density" role="group" aria-label="Matrix detail level" v-motion-indicator="densityIndicator">
            <button
              type="button"
              class="density__btn"
              :class="{ 'density__btn--active': !detailed }"
              :aria-pressed="!detailed"
              @click="detailed = false"
            >
              Compact
            </button>
            <button
              type="button"
              class="density__btn"
              :class="{ 'density__btn--active': detailed }"
              :aria-pressed="detailed"
              @click="detailed = true"
            >
              Detailed
            </button>
          </div>
        </div>
      </div>

      <div class="matrix__subbar">
        <div class="year-jumps" role="group" aria-label="Jump to year level">
          <button type="button" class="year-jump" @click="scrollToTop">All years</button>
          <button
            v-for="year in years"
            :key="year"
            type="button"
            class="year-jump"
            :disabled="!visibleYearSet.has(year)"
            @click="scrollToYear(year)"
          >
            {{ ordinal(year) }} Year
          </button>
        </div>
        <div class="matrix__result">
          <span class="matrix__total">Showing {{ visibleCourses.length }} of {{ courses.length }} subjects · {{ visibleUnits }} units</span>
          <button v-if="filterActive" type="button" class="matrix__clear" @click="clearFilters">Clear filters</button>
        </div>
      </div>
    </div>

    <div v-if="!visibleCourses.length" class="matrix-empty matrix-empty--filter">
      <AppIcon name="search" :size="26" />
      <h3>No subjects match your search</h3>
      <p class="text-muted">Try a different course code, title, prerequisite, or subject type.</p>
      <button class="btn btn--secondary btn--sm" type="button" @click="clearFilters">Clear filters</button>
    </div>

    <div v-else class="matrix__years">
      <section v-for="group in visibleGroups" :key="group.year" class="year-block" :data-year="group.year">
        <header class="year-head">
          <div class="year-head__title">
            <span class="year-badge">{{ group.year }}</span>
            <h3>{{ ordinal(group.year) }} Year</h3>
          </div>
          <span class="year-head__meta">{{ group.subjects }} {{ group.subjects === 1 ? 'subject' : 'subjects' }} · {{ group.units }} units</span>
        </header>
        <div class="sems" :class="{ 'sems--summer': group.semesters.length > 2 }">
          <div
            v-for="semester in group.semesters"
            :key="semester.sem"
            class="sem"
            :class="{ 'sem--summer': semester.sem === 3 }"
          >
            <div class="sem__head">
              <div class="sem__label">{{ semesterTitle(semester.sem) }}</div>
              <span class="sem__meta">{{ semester.subjects }} {{ semester.subjects === 1 ? 'subject' : 'subjects' }} · {{ semester.units }} units</span>
            </div>
            <ul class="course-list">
              <li
                v-for="course in semester.courses"
                :key="course.id"
                class="course"
                :class="[
                  `course--${course.courseType}`,
                  { 'course--highlight': normalizedHighlight && normalizeCode(course.code) === normalizedHighlight },
                ]"
                :data-course-code="normalizeCode(course.code)"
              >
                <button
                  type="button"
                  class="course__open"
                  :title="`View ${course.code} details`"
                  @click="openCourse(course)"
                >
                  <span class="course__top">
                    <code class="course__code">{{ course.code }}</code>
                    <span class="course__type">
                      <i class="dot" :class="typeDotClass(course)" aria-hidden="true" />
                      {{ typeLabel(course) }}
                    </span>
                  </span>
                  <span class="course__title">{{ course.title }}</span>
                  <span class="course__meta-line">
                    <span class="course__units">{{ course.units }} {{ course.units === 1 ? 'unit' : 'units' }}</span>
                    <span v-if="detailed" class="course__hours">Lec {{ displayHours(course.lec) }} · Lab {{ displayHours(course.lab) }}</span>
                  </span>
                </button>

                <div v-if="detailed || course.prerequisites.length || course.notes?.length" class="course__details">
                  <div v-if="detailed || course.prerequisites.length" class="course__prereq" :class="{ 'course__prereq--none': !course.prerequisites.length }">
                    <template v-if="course.prerequisites.length">
                      <span class="course__label">Prereq:</span>
                      <template v-for="(prerequisite, index) in course.prerequisites" :key="prerequisite">
                        <button
                          type="button"
                          class="pre-chip"
                          :class="{ 'pre-chip--missing': !findCourse(prerequisite) }"
                          :title="prerequisiteTitle(prerequisite)"
                          :disabled="!findCourse(prerequisite)"
                          @click="openPrerequisite(prerequisite)"
                        >
                          {{ prerequisite }}
                        </button>
                        <span v-if="index < course.prerequisites.length - 1" class="pre-sep">·</span>
                      </template>
                    </template>
                    <span v-else>Prereq: None</span>
                  </div>

                  <div v-if="course.notes?.length" class="course__notes" :title="notesTitle(course.notes)">
                    <AppIcon name="info" :size="12" />
                    <span v-if="detailed" class="course__note-text">{{ noteSummary(course.notes[0]) }}</span>
                    <span v-else class="course__note-label">{{ noteKind(course.notes[0]) }}</span>
                    <span v-if="course.notes.length > 1" class="course__note-more">+{{ course.notes.length - 1 }}</span>
                  </div>
                </div>
              </li>
            </ul>
          </div>
        </div>
      </section>
    </div>
    </template>
  </div>
</template>

<style scoped>
.matrix-empty { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 48px 24px; text-align: center; color: var(--color-text-subtle); border: 1px dashed var(--color-border); border-radius: var(--radius-lg); }
.matrix-empty h3 { font-size: 1rem; color: var(--color-heading); }
.matrix-empty p { font-size: 0.8125rem; }
.matrix-empty--filter { padding: 36px 24px; }
.matrix-warning { display: flex; align-items: center; gap: 8px; margin: 0 0 16px; padding: 10px 14px; border: 1px solid var(--color-danger); border-radius: var(--radius-md); color: var(--color-danger); font-size: 0.8125rem; }

.matrix__summary { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 10px; margin-bottom: 16px; }
.summary-stat { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding: 10px 12px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface-2); }
.summary-stat span { font-size: 0.6875rem; color: var(--color-text-subtle); line-height: 1.35; }
.summary-stat strong { font-size: 1.125rem; font-weight: 600; color: var(--color-heading); font-variant-numeric: tabular-nums; line-height: 1.2; }

.matrix__toolbar { display: flex; flex-direction: column; gap: 12px; padding: 14px; margin-bottom: 20px; border: 1px solid var(--color-border); border-radius: var(--radius-lg); background: var(--color-surface-2); }
.matrix__controls { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.matrix__search { position: relative; flex: 1 1 260px; min-width: min(220px, 100%); }
.matrix__search-icon { position: absolute; left: 10px; top: 50%; transform: translateY(-50%); color: var(--color-text-subtle); pointer-events: none; }
.matrix__search .input { width: 100%; padding-left: 32px; padding-right: 34px; background: var(--color-surface); }
.matrix__search-clear { position: absolute; right: 6px; top: 50%; transform: translateY(-50%); width: 28px; height: 28px; display: grid; place-items: center; border: 0; border-radius: var(--radius-pill); background: transparent; color: var(--color-text-muted); cursor: pointer; }
.matrix__search-clear:hover { color: var(--color-heading); background: var(--color-surface-muted); }
.matrix__search-clear:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }

.type-filters { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.type-filter { display: inline-flex; align-items: center; gap: 6px; padding: 5px 10px; border: 1px solid var(--color-border-strong); border-radius: var(--radius-pill); background: var(--color-surface); color: var(--color-text-muted); font-size: 0.75rem; font-weight: 500; line-height: 1.3; cursor: pointer; transition: background-color 0.2s, border-color 0.2s, color 0.2s; }
.type-filter:hover { border-color: var(--color-accent); color: var(--color-heading); }
.type-filter--active { border-color: var(--color-accent); background: var(--color-accent-soft); color: var(--color-accent-text); }
.type-filter:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.type-filter__count { font-size: 0.6875rem; font-variant-numeric: tabular-nums; opacity: 0.85; }

.matrix__actions { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; margin-left: auto; }
.density { display: inline-flex; padding: 2px; border: 1px solid var(--color-border); border-radius: var(--radius-pill); background: var(--color-surface); }
.density__btn { padding: 5px 11px; border: 0; border-radius: var(--radius-pill); background: transparent; color: var(--color-text-muted); font-size: 0.75rem; font-weight: 500; cursor: pointer; }
.density__btn:hover { color: var(--color-text); }
.density__btn--active { background: transparent; color: var(--color-heading); box-shadow: none; }
.density__btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }

.matrix__subbar { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding-top: 12px; border-top: 1px solid var(--color-border); }
.year-jumps { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.year-jump { padding: 4px 9px; border: 1px solid var(--color-border); border-radius: var(--radius-pill); background: transparent; color: var(--color-text-muted); font-size: 0.6875rem; font-weight: 500; line-height: 1.4; cursor: pointer; transition: border-color 0.2s, color 0.2s; }
.year-jump:hover:not(:disabled) { border-color: var(--color-accent); color: var(--color-accent-text); }
.year-jump:disabled { opacity: 0.45; cursor: not-allowed; }
.year-jump:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.matrix__result { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.matrix__total { color: var(--color-text-subtle); font-size: 0.75rem; font-variant-numeric: tabular-nums; }
.matrix__clear { border: 0; background: transparent; padding: 0; color: var(--color-accent-text); font-size: 0.75rem; font-weight: 500; cursor: pointer; }
.matrix__clear:hover { text-decoration: underline; }
.matrix__clear:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; border-radius: var(--radius-sm); }

.dot { width: 7px; height: 7px; border-radius: var(--radius-pill); flex: 0 0 auto; }
.dot--accent { background: var(--color-accent); }
.dot--mint { background: var(--color-success); }
.dot--blue { background: var(--color-info); }

.matrix__years { display: flex; flex-direction: column; gap: 24px; }
.year-block { background: var(--color-surface); border: 1px solid var(--color-border); border-radius: var(--radius-lg); padding: 18px; scroll-margin-top: 20px; }
.year-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.year-head__title { display: flex; align-items: center; gap: 10px; }
.year-head h3 { font-size: 1rem; }
.year-head__meta { font-size: 0.75rem; color: var(--color-text-subtle); font-variant-numeric: tabular-nums; }
.year-badge { width: 24px; height: 24px; display: grid; place-items: center; border-radius: var(--radius-sm); background: var(--color-accent-soft); color: var(--color-accent-text); font-size: 0.75rem; font-weight: 600; }

.sems { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.sems--summer { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.sem--summer { grid-column: 1 / -1; }
.sem { min-width: 0; }
.sem__head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; flex-wrap: wrap; margin-bottom: 8px; }
.sem__label { font-size: 0.6875rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--color-text-subtle); }
.sem__meta { font-size: 0.6875rem; color: var(--color-text-subtle); font-variant-numeric: tabular-nums; white-space: nowrap; }

.course-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(205px, 100%), 1fr)); gap: 10px; align-items: stretch; }
.course { display: flex; flex-direction: column; min-width: 0; padding: 12px; border-radius: var(--radius-md); border: 1px solid var(--color-border); border-left: 3px solid var(--color-border-strong); background: var(--color-surface-2); transition: border-color 0.2s, box-shadow 0.2s; }
.course:hover { border-color: var(--color-border-strong); box-shadow: var(--shadow-sm); }
.course:focus-within { border-color: var(--color-accent); }
.course--core { border-left-color: var(--color-accent); }
.course--ge { border-left-color: var(--color-success); }
.course--elective { border-left-color: var(--color-info); }
.course--highlight { border-color: var(--color-accent); box-shadow: 0 0 0 2px var(--color-accent-soft), var(--shadow-sm); }

.course__open { display: flex; flex-direction: column; gap: 6px; width: 100%; flex: 1; padding: 0; border: 0; background: transparent; color: inherit; text-align: left; cursor: pointer; }
.course__open:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 3px; border-radius: var(--radius-sm); }
.course__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; }
.course__code { font-family: var(--font-mono); font-size: 0.8125rem; font-weight: 600; color: var(--color-heading); line-height: 1.35; overflow-wrap: anywhere; }
.course__type { display: inline-flex; align-items: center; gap: 5px; flex: 0 0 auto; padding: 2px 7px; border: 1px solid var(--color-border); border-radius: var(--radius-pill); background: var(--color-surface); color: var(--color-text-muted); font-size: 0.625rem; font-weight: 500; line-height: 1.5; white-space: nowrap; }
.course__title { display: block; font-size: 0.8125rem; color: var(--color-text); line-height: 1.4; overflow-wrap: anywhere; }
.course__meta-line { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 2px; }
.course__units { display: inline-flex; align-items: center; padding: 1px 7px; border: 1px solid var(--color-border); border-radius: var(--radius-pill); background: var(--color-surface); color: var(--color-heading); font-size: 0.6875rem; font-weight: 600; line-height: 1.5; }
.course__hours { font-size: 0.6875rem; color: var(--color-text-muted); font-variant-numeric: tabular-nums; }

.course__details { display: flex; flex-direction: column; gap: 6px; margin-top: 9px; padding-top: 8px; border-top: 1px dashed var(--color-border); }
.course__prereq { display: flex; align-items: center; gap: 5px; flex-wrap: wrap; font-size: 0.6875rem; color: var(--color-text-muted); line-height: 1.45; }
.course__label { color: var(--color-text-subtle); font-size: 0.6875rem; font-weight: 500; }
.course__prereq--none { color: var(--color-text-subtle); }
.pre-chip { padding: 1px 6px; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: var(--color-surface); color: var(--color-accent-text); font: inherit; font-size: 0.6875rem; line-height: 1.45; cursor: pointer; text-decoration: none; transition: border-color 0.15s, background-color 0.15s; }
.pre-chip:hover:not(:disabled) { border-color: var(--color-accent); background: var(--color-accent-soft); }
.pre-chip:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; border-radius: 2px; }
.pre-chip--missing, .pre-chip:disabled { border-color: var(--color-danger); color: var(--color-danger); cursor: not-allowed; opacity: 1; }
.pre-sep { color: var(--color-text-subtle); }

.course__notes { display: flex; align-items: flex-start; gap: 5px; min-width: 0; font-size: 0.6875rem; color: var(--color-text-muted); line-height: 1.4; }
.course__notes :deep(svg) { flex: 0 0 auto; margin-top: 1px; color: var(--color-accent-text); }
.course__note-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.course__note-label { font-weight: 500; color: var(--color-text-muted); }
.course__note-more { flex: 0 0 auto; color: var(--color-text-subtle); }

.matrix--compact .year-block { padding: 12px; }
.matrix--compact .course { padding: 10px; }

@media (max-width: 1100px) {
  .matrix__summary { grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }
}
@media (max-width: 900px) {
  .sems, .sems--summer { grid-template-columns: 1fr; }
  .sem--summer { grid-column: auto; }
  .matrix__actions { width: 100%; justify-content: space-between; margin-left: 0; }
}
@media (max-width: 640px) {
  .matrix__summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .matrix__toolbar { padding: 12px; }
}
</style>
