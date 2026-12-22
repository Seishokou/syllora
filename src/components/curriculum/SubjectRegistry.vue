<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '@/components/ui/AppIcon.vue'
import SubjectRegistryTable from '@/components/curriculum/SubjectRegistryTable.vue'
import {
  compareCourseCode,
  courseTypeLabel,
  placementLabel,
  semesterLabel,
  yearLabel,
} from '@/lib/placement'
import type { Course, CourseType, CurriculumVersion } from '@/types'

const props = defineProps<{
  courses: Course[]
  version?: CurriculumVersion | null
  isAdmin?: boolean
  highlight?: string
  usingSeed?: boolean
}>()

const emit = defineEmits<{
  (e: 'open-course', course: Course): void
  (e: 'edit-course', course: Course): void
  (e: 'remove-course', course: Course): void
}>()

const route = useRoute()
const router = useRouter()

type TypeFilter = 'all' | CourseType
interface Term { year: number; semester: number }
interface TermStats { count: number; units: number }
interface OverviewCell extends Term, TermStats {}
interface OverviewRow { semester: number; cells: Array<OverviewCell | null> }
interface TermGroup extends Term, TermStats { courses: Course[] }
interface YearGroup {
  year: number
  terms: TermGroup[]
  count: number
  units: number
  unplaced: boolean
}

const search = ref('')
const typeFilter = ref<TypeFilter>('all')

function queryString(value: unknown): string {
  if (Array.isArray(value)) return String(value[0] ?? '')
  return value == null ? '' : String(value)
}

function termKey(year: number, semester: number): string {
  return `${year}|${semester}`
}

function isPlaced(course: Course): boolean {
  return Number.isInteger(course.yearLevel)
    && course.yearLevel >= 1
    && Number.isInteger(course.semester)
    && course.semester >= 1
    && course.semester <= 3
}

function totalUnits(list: Course[]): number {
  return list.reduce((sum, course) => sum + course.units, 0)
}

function statsOf(list: Course[]): TermStats {
  return { count: list.length, units: totalUnits(list) }
}

/** Every year the prospectus covers: 1st–4th plus any extra year in the data. */
const years = computed(() => {
  const set = new Set<number>([1, 2, 3, 4])
  for (const course of props.courses) {
    if (Number.isInteger(course.yearLevel) && course.yearLevel >= 1) set.add(course.yearLevel)
  }
  return [...set].sort((a, b) => a - b)
})

const placedCourses = computed(() => props.courses.filter(isPlaced))
const unplacedCourses = computed(() => props.courses.filter((course) => !isPlaced(course)))
const summerYears = computed(() =>
  new Set(placedCourses.value.filter((course) => course.semester === 3).map((course) => course.yearLevel)),
)

const coursesByTerm = computed(() => {
  const map = new Map<string, Course[]>()
  for (const course of placedCourses.value) {
    const key = termKey(course.yearLevel, course.semester)
    const list = map.get(key)
    if (list) list.push(course)
    else map.set(key, [course])
  }
  for (const list of map.values()) list.sort(compareCourseCode)
  return map
})

function coursesIn(year: number, semester: number): Course[] {
  return coursesByTerm.value.get(termKey(year, semester)) ?? []
}

function semestersForYear(year: number): number[] {
  return summerYears.value.has(year) ? [1, 2, 3] : [1, 2]
}

/** Eight standard terms, plus summer only for years that actually use it. */
const terms = computed<Term[]>(() =>
  years.value.flatMap((year) =>
    semestersForYear(year).map((semester) => ({ year, semester })),
  ),
)

const totalSubjectCount = computed(() => props.courses.length)
const totalUnitCount = computed(() => totalUnits(props.courses))
const populatedTermCount = computed(() =>
  terms.value.filter((term) => coursesIn(term.year, term.semester).length > 0).length,
)

const unitMismatch = computed(() =>
  props.courses.length > 0
    && props.version?.totalUnits != null
    && totalUnitCount.value !== props.version.totalUnits,
)

const allView = computed(() => queryString(route.query.term) === 'all')
const termFromQuery = computed<Term | null>(() => {
  if (queryString(route.query.year) === '' || queryString(route.query.sem) === '') return null
  const year = Number(queryString(route.query.year))
  const semester = Number(queryString(route.query.sem))
  if (!Number.isInteger(year) || !Number.isInteger(semester)) return null
  return terms.value.find((term) => term.year === year && term.semester === semester) ?? null
})
const selectedTerm = computed<Term | null>(() =>
  allView.value ? null : termFromQuery.value ?? terms.value[0] ?? null,
)
const selectedTermIndex = computed(() =>
  selectedTerm.value
    ? terms.value.findIndex((term) => term.year === selectedTerm.value!.year && term.semester === selectedTerm.value!.semester)
    : -1,
)
const previousTerm = computed<Term | null>(() =>
  selectedTermIndex.value > 0 ? terms.value[selectedTermIndex.value - 1] ?? null : null,
)
const nextTerm = computed<Term | null>(() =>
  selectedTermIndex.value >= 0 ? terms.value[selectedTermIndex.value + 1] ?? null : null,
)

const overview = computed<OverviewRow[]>(() => {
  const rows: OverviewRow[] = [1, 2].map((semester) => ({
    semester,
    cells: years.value.map((year) => {
      const list = coursesIn(year, semester)
      return { year, semester, ...statsOf(list) }
    }),
  }))
  if (summerYears.value.size) {
    rows.push({
      semester: 3,
      cells: years.value.map((year) => {
        if (!summerYears.value.has(year)) return null
        const list = coursesIn(year, 3)
        return { year, semester: 3, ...statsOf(list) }
      }),
    })
  }
  return rows
})

function isSelectedTerm(year: number, semester: number): boolean {
  return !allView.value
    && selectedTerm.value?.year === year
    && selectedTerm.value?.semester === semester
}

const termCourses = computed(() =>
  selectedTerm.value ? coursesIn(selectedTerm.value.year, selectedTerm.value.semester) : [],
)
const termStats = computed(() => statsOf(termCourses.value))

const filtersActive = computed(() => search.value.trim() !== '' || typeFilter.value !== 'all')
const filteredTermCourses = computed(() => termCourses.value.filter(matchesFilters))
const filteredCourses = computed(() => props.courses.filter(matchesFilters))
const visibleTermStats = computed(() =>
  statsOf(filtersActive.value ? filteredTermCourses.value : termCourses.value),
)

function matchesFilters(course: Course): boolean {
  if (typeFilter.value !== 'all' && course.courseType !== typeFilter.value) return false
  const needle = search.value.trim().toLowerCase()
  if (!needle) return true
  return course.code.toLowerCase().includes(needle) || course.title.toLowerCase().includes(needle)
}

const filteredUnplaced = computed(() => filteredCourses.value.filter((course) => !isPlaced(course)))

const allGroups = computed<YearGroup[]>(() => {
  const groups: YearGroup[] = []
  for (const year of years.value) {
    const termGroups = semestersForYear(year).map((semester) => {
      const list = filteredCourses.value.filter(
        (course) => isPlaced(course) && course.yearLevel === year && course.semester === semester,
      )
      return { year, semester, courses: list, ...statsOf(list) }
    }).filter((term) => term.courses.length > 0)

    if (termGroups.length) {
      groups.push({
        year,
        terms: termGroups,
        count: termGroups.reduce((sum, term) => sum + term.count, 0),
        units: termGroups.reduce((sum, term) => sum + term.units, 0),
        unplaced: false,
      })
    }
  }

  if (filteredUnplaced.value.length) {
    const list = filteredUnplaced.value.slice().sort(compareCourseCode)
    groups.push({
      year: 0,
      terms: [{ year: 0, semester: 0, courses: list, ...statsOf(list) }],
      count: list.length,
      units: totalUnits(list),
      unplaced: true,
    })
  }
  return groups
})

const toolbarMeta = computed(() => {
  if (selectedTerm.value) {
    return filtersActive.value
      ? `Showing ${filteredTermCourses.value.length} of ${termCourses.value.length} in this term`
      : `Showing ${termCourses.value.length} of ${totalSubjectCount.value} subjects`
  }
  return `Showing ${filteredCourses.value.length} of ${totalSubjectCount.value} subjects`
})

const gridStyle = computed(() => ({
  gridTemplateColumns: `92px repeat(${years.value.length}, minmax(0, 1fr))`,
}))

const allViewEmpty = computed(() => allGroups.value.length === 0)

function openTerm(term: Term) {
  void router.push({
    query: { view: 'courses', year: String(term.year), sem: String(term.semester) },
  })
}

function showAllTerms() {
  if (allView.value) return
  const current = selectedTerm.value ?? terms.value[0]
  const query: Record<string, string> = { view: 'courses', term: 'all' }
  if (current) {
    query.year = String(current.year)
    query.sem = String(current.semester)
  }
  void router.push({ query })
}

function backToTermView() {
  const target = termFromQuery.value ?? terms.value[0]
  if (target) openTerm(target)
}

function clearFilters() {
  search.value = ''
  typeFilter.value = 'all'
}

function showAllMatching() {
  search.value = search.value.trim()
  showAllTerms()
}

function openCourse(course: Course) {
  emit('open-course', course)
}
</script>

<template>
  <section class="card registry">
    <header class="registry__head">
      <div>
        <h2>{{ version?.code ?? 'Curriculum' }} subject registry</h2>
        <p class="text-muted">
          {{ totalSubjectCount }} subjects · {{ totalUnitCount }} units · {{ populatedTermCount }} terms
        </p>
      </div>
      <div class="registry__badges">
        <span v-if="usingSeed" class="badge badge--muted">Local data — Realtime Database not connected</span>
        <span class="badge badge--muted">{{ allView ? 'All terms' : 'Grouped by term' }}</span>
      </div>
    </header>

    <p v-if="unitMismatch" class="registry-warning" role="alert">
      <AppIcon name="alert" :size="14" />
      Subjects sum to {{ totalUnitCount }} units but this version requires {{ version?.totalUnits }}.
      Re-import the prospectus or fix the subject list.
    </p>

    <p v-if="unplacedCourses.length" class="registry-warning" role="alert">
      <AppIcon name="alert" :size="14" />
      {{ unplacedCourses.length }} {{ unplacedCourses.length === 1 ? 'subject has' : 'subjects have' }}
      an unrecognized year or semester and {{ unplacedCourses.length === 1 ? 'is' : 'are' }} only shown in the all-terms view.
      <button v-if="!allView" type="button" class="warning-link" @click="showAllTerms">View them</button>
    </p>

    <div class="term-overview">
      <div class="term-overview__head">
        <div>
          <span class="term-overview__title">Term overview</span>
          <span class="term-overview__hint">Choose a term to see its subjects.</span>
        </div>
        <button type="button" class="link-btn" @click="allView ? backToTermView() : showAllTerms()">
          {{ allView ? 'Back to term view' : `View all ${totalSubjectCount} subjects` }}
        </button>
      </div>

      <div class="term-grid-scroll">
        <div class="term-grid" :style="gridStyle" role="group" aria-label="Curriculum terms">
          <div aria-hidden="true" />
          <div v-for="year in years" :key="`year-${year}`" class="year-label">{{ yearLabel(year) }}</div>

          <template v-for="row in overview" :key="`row-${row.semester}`">
            <div class="sem-label">{{ semesterLabel(row.semester) }}</div>
            <template v-for="(cell, index) in row.cells" :key="`cell-${row.semester}-${index}`">
              <button
                v-if="cell"
                type="button"
                class="term"
                :class="{
                  'term--selected': isSelectedTerm(cell.year, cell.semester),
                  'term--empty': cell.count === 0,
                }"
                :aria-pressed="isSelectedTerm(cell.year, cell.semester)"
                :aria-label="`${placementLabel(cell.year, cell.semester)}: ${cell.count} ${cell.count === 1 ? 'subject' : 'subjects'}, ${cell.units} ${cell.units === 1 ? 'unit' : 'units'}`"
                @click="openTerm(cell)"
              >
                <span class="term__count">{{ cell.count }} {{ cell.count === 1 ? 'subject' : 'subjects' }}</span>
                <span class="term__units">{{ cell.units }} {{ cell.units === 1 ? 'unit' : 'units' }}</span>
                <AppIcon
                  v-if="isSelectedTerm(cell.year, cell.semester)"
                  name="check"
                  :size="13"
                  class="term__check"
                />
              </button>
              <div v-else class="term-absent" aria-hidden="true" />
            </template>
          </template>
        </div>
      </div>
    </div>

    <div class="registry-toolbar">
      <div class="search-field">
        <span class="search-field__icon"><AppIcon name="search" :size="15" /></span>
        <input
          v-model="search"
          class="input"
          type="search"
          :placeholder="allView ? 'Search all subjects by code or title…' : 'Search this term by code or title…'"
          aria-label="Search subjects by code or title"
        >
      </div>
      <select v-model="typeFilter" class="input type-select" aria-label="Filter by subject type">
        <option value="all">All types</option>
        <option value="core">{{ courseTypeLabel('core') }}</option>
        <option value="ge">{{ courseTypeLabel('ge') }}</option>
        <option value="elective">{{ courseTypeLabel('elective') }}</option>
      </select>
      <span class="toolbar-meta" aria-live="polite">{{ toolbarMeta }}</span>
    </div>

    <div v-if="allView" class="all-view">
      <div v-if="allViewEmpty" class="registry-empty">
        <AppIcon name="book" :size="24" />
        <template v-if="filtersActive">
          <p>No subjects match these filters.</p>
          <button type="button" class="btn btn--secondary btn--sm" @click="clearFilters">Clear filters</button>
        </template>
        <p v-else>No subjects in this version yet. Import a prospectus or add subjects manually.</p>
      </div>

      <section v-for="group in allGroups" :key="`group-${group.year}`" class="year-group">
        <header class="year-group__head">
          <div class="year-group__title">
            <span v-if="!group.unplaced" class="year-badge">{{ group.year }}</span>
            <span v-else class="year-badge year-badge--warning"><AppIcon name="alert" :size="13" /></span>
            <h3>{{ group.unplaced ? 'Unplaced subjects' : yearLabel(group.year) }}</h3>
          </div>
          <span class="year-group__total">{{ group.count }} subjects · {{ group.units }} units</span>
        </header>

        <section v-for="term in group.terms" :key="`term-${group.year}-${term.semester}`" class="term-group">
          <header class="term-group__head">
            <h4>{{ group.unplaced ? 'Review placement' : semesterLabel(term.semester) }}</h4>
            <span>{{ term.count }} subjects · {{ term.units }} units</span>
          </header>
          <SubjectRegistryTable
            :courses="term.courses"
            :is-admin="isAdmin"
            :highlight="highlight"
            @open-course="openCourse"
            @edit-course="emit('edit-course', $event)"
            @remove-course="emit('remove-course', $event)"
          />
        </section>
      </section>
    </div>

    <div v-else-if="selectedTerm" class="term-detail">
      <header class="term-detail__head">
        <div>
          <p class="kicker">Term {{ selectedTermIndex + 1 }} of {{ terms.length }}</p>
          <h3>{{ placementLabel(selectedTerm.year, selectedTerm.semester) }}</h3>
          <p class="term-detail__summary">
            {{ visibleTermStats.count }} subjects · {{ visibleTermStats.units }} units
          </p>
        </div>
        <nav class="term-nav" aria-label="Term navigation">
          <button
            type="button"
            class="btn btn--secondary btn--sm"
            :disabled="!previousTerm"
            @click="previousTerm && openTerm(previousTerm)"
          >
            <AppIcon name="chevronLeft" :size="14" />
            {{ previousTerm ? placementLabel(previousTerm.year, previousTerm.semester) : 'Previous term' }}
          </button>
          <button
            type="button"
            class="btn btn--secondary btn--sm"
            :disabled="!nextTerm"
            @click="nextTerm && openTerm(nextTerm)"
          >
            {{ nextTerm ? placementLabel(nextTerm.year, nextTerm.semester) : 'Next term' }}
            <AppIcon name="chevronRight" :size="14" />
          </button>
        </nav>
      </header>

      <div v-if="!termCourses.length" class="registry-empty">
        <AppIcon name="book" :size="24" />
        <p>No subjects are placed in this term.</p>
        <button type="button" class="btn btn--secondary btn--sm" @click="showAllTerms">View all subjects</button>
      </div>

      <div v-else-if="!filteredTermCourses.length" class="registry-empty">
        <AppIcon name="search" :size="24" />
        <p>No subjects match in this term.</p>
        <div class="empty-actions">
          <button type="button" class="btn btn--secondary btn--sm" @click="showAllMatching">
            Search all {{ totalSubjectCount }} subjects
          </button>
          <button type="button" class="btn btn--ghost btn--sm" @click="clearFilters">Clear filters</button>
        </div>
      </div>

      <SubjectRegistryTable
        v-else
        :courses="filteredTermCourses"
        :is-admin="isAdmin"
        :highlight="highlight"
        @open-course="openCourse"
        @edit-course="emit('edit-course', $event)"
        @remove-course="emit('remove-course', $event)"
      />
    </div>
  </section>
</template>

<style scoped>
.registry { display: flex; flex-direction: column; gap: 18px; }
.registry__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.registry__head h2 { font-size: 1.0625rem; }
.registry__head p { margin-top: 2px; font-size: 0.8125rem; }
.registry__badges { display: flex; align-items: center; justify-content: flex-end; gap: 6px; flex-wrap: wrap; }
.registry-warning {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 14px;
  border: 1px solid var(--color-danger);
  border-radius: var(--radius-md);
  color: var(--color-danger);
  font-size: 0.8125rem;
  line-height: 1.45;
}
.registry-warning :deep(svg) { flex: none; margin-top: 2px; }
.warning-link {
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 2px;
  cursor: pointer;
}
.term-overview {
  padding: 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-2);
}
.term-overview__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 12px;
}
.term-overview__title { font-size: 0.8125rem; font-weight: 600; color: var(--color-heading); }
.term-overview__hint { margin-left: 8px; font-size: 0.75rem; color: var(--color-text-subtle); }
.link-btn {
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-accent-text);
  font-size: 0.8125rem;
  font-weight: 500;
  cursor: pointer;
}
.link-btn:hover { text-decoration: underline; text-underline-offset: 3px; }
.link-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 3px; border-radius: 2px; }
.term-grid-scroll { overflow-x: auto; padding: 2px 2px 4px; }
.term-grid { display: grid; gap: 8px; min-width: 620px; align-items: stretch; }
.year-label {
  padding: 2px 0 4px;
  text-align: center;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-text-subtle);
}
.sem-label {
  display: flex;
  align-items: center;
  padding-right: 4px;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--color-text-subtle);
}
.term {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  min-height: 54px;
  padding: 9px 11px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  transition: background-color var(--dur-micro) var(--ease), border-color var(--dur-micro) var(--ease);
}
.term:hover { border-color: var(--color-border-strong); background: var(--color-surface-muted); }
.term:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.term--empty { border-style: dashed; }
.term--empty .term__count { color: var(--color-text-muted); font-weight: 500; }
.term--selected {
  padding-right: 30px;
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
  box-shadow: inset 0 0 0 1px var(--color-accent);
}
.term--selected .term__count { color: var(--color-heading); }
.term--selected .term__units { color: var(--color-text-muted); }
.term__count { font-size: 0.8125rem; font-weight: 600; line-height: 1.3; color: var(--color-heading); }
.term__units { font-size: 0.6875rem; color: var(--color-text-subtle); }
.term__check { position: absolute; top: 8px; right: 8px; color: var(--color-accent-text); }
.term-absent { min-height: 54px; border: 1px dashed var(--color-border); border-radius: var(--radius-md); }

.registry-toolbar { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.search-field { position: relative; flex: 1 1 240px; min-width: 180px; }
.search-field__icon {
  position: absolute;
  top: 50%;
  left: 12px;
  display: flex;
  transform: translateY(-50%);
  color: var(--color-text-subtle);
  pointer-events: none;
}
.search-field .input { padding-left: 36px; }
.type-select { flex: 0 0 auto; width: auto; min-width: 150px; }
.toolbar-meta { margin-left: auto; font-size: 0.75rem; color: var(--color-text-subtle); white-space: nowrap; }

.term-detail {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}
.term-detail__head {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding: 16px 18px;
  border-bottom: 1px solid var(--color-border);
}
.kicker {
  margin: 0 0 3px;
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-text-subtle);
}
.term-detail h3 { font-size: 1.25rem; }
.term-detail__summary { margin-top: 3px; font-size: 0.8125rem; color: var(--color-text-muted); }
.term-nav { display: flex; gap: 8px; flex-wrap: wrap; }
.term-nav .btn { background: var(--color-surface); }
.term-nav .btn--sm { font-size: 0.75rem; }
.term-detail :deep(.table-scroll) { border-radius: 0 0 var(--radius-lg) var(--radius-lg); }

.registry-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 36px 20px;
  text-align: center;
  color: var(--color-text-subtle);
}
.registry-empty p { margin: 0; font-size: 0.875rem; color: var(--color-text-muted); }
.empty-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: center; }

.all-view { display: flex; flex-direction: column; gap: 18px; }
.year-group { display: flex; flex-direction: column; gap: 14px; }
.year-group__head {
  position: sticky;
  top: calc(var(--topbar-height) + 10px);
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-2);
  box-shadow: var(--shadow-sm);
}
.year-group__title { display: flex; align-items: center; gap: 10px; }
.year-group__head h3 { font-size: 1rem; }
.year-group__total { font-size: 0.75rem; color: var(--color-text-muted); white-space: nowrap; }
.year-badge {
  width: 24px;
  height: 24px;
  display: grid;
  place-items: center;
  border-radius: var(--radius-sm);
  background: var(--color-accent-soft);
  color: var(--color-accent-text);
  font-size: 0.75rem;
  font-weight: 600;
}
.year-badge--warning { background: var(--color-danger-soft); color: var(--color-danger); }
.term-group {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface);
}
.term-group__head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--color-border);
}
.term-group__head h4 { font-size: 0.875rem; font-weight: 600; }
.term-group__head span { font-size: 0.75rem; color: var(--color-text-subtle); white-space: nowrap; }

@media (max-width: 900px) {
  .toolbar-meta { margin-left: 0; }
  .term-detail__head { align-items: flex-start; }
  .term-nav { width: 100%; }
}
@media (max-width: 640px) {
  .registry { padding: 16px; }
  .registry__head { flex-direction: column; }
  .term-overview { padding: 12px; }
  .year-group__head { top: calc(var(--topbar-height) + 4px); }
}
</style>
