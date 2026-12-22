<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import StatCard from '@/components/ui/StatCard.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import StudentDiagnosticProfile from '@/components/profile/StudentDiagnosticProfile.vue'
import AddStudentModal from '@/components/roster/AddStudentModal.vue'
import ImportStudentsModal from '@/components/roster/ImportStudentsModal.vue'
import EditFailedSubjectsModal from '@/components/roster/EditFailedSubjectsModal.vue'
import RemoveFailedSubjectModal from '@/components/roster/RemoveFailedSubjectModal.vue'
import DeleteStudentsModal from '@/components/roster/DeleteStudentsModal.vue'
import { useAuthStore } from '@/stores/auth'
import { useAcademicReviewStore } from '@/stores/academicReview'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import {
  isOverstaying,
  yearLevelFromEntry,
  yearLevelLabel,
  type YearLevel,
} from '@/lib/academic'
import {
  approvedReviewsForStudentCourse,
  buildApprovedReviewIndex,
  failedSubjectsForStudent,
  reviewGradeLabel,
  type ApprovedReviewMembership,
} from '@/lib/academicReview'
import { coursePlacement } from '@/lib/placement'
import { latestAttempts } from '@/lib/standing'
import { studentSignals } from '@/lib/studentSignals'
import { useTabMotion } from '@/composables/useTabMotion'
import { vMotionIndicator } from '@/directives/motionIndicator'
import type { Standing, Student } from '@/types'

type RosterViewMode = 'columns' | 'students'

interface SubjectGroupStudent {
  student: Student
  studentId: string
  yearLevel: YearLevel
  yearLabel: string
  overstaying: boolean
  grade: number | 'INC'
  gradeLabel: string
  term: string
}

interface SubjectGroup {
  key: string
  curriculumVersionId: string
  curriculumCode: string
  courseCode: string
  courseTitle: string
  meta: string
  totalCount: number
  students: SubjectGroupStudent[]
}

interface RemoveTarget {
  studentId: string
  courseCode: string
  courseTitle: string
  curriculumVersionId: string
}

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const academicReview = useAcademicReviewStore()
const curriculum = useCurriculumStore()
const settings = useSettingsStore()

const viewMode = ref<RosterViewMode>('columns')
const viewOrder: readonly RosterViewMode[] = ['columns', 'students']
const isSubjectView = computed(() => viewMode.value !== 'students')
const viewDirection = useTabMotion(viewMode, viewOrder)
const viewIndicator = {
  selector: '.view-switch__btn--active',
  variant: 'thumb' as const,
  observe: '.view-switch__btn',
}
const search = ref('')
// Professors usually open the roster to act on irregular students first.
const filter = ref<'ALL' | Standing>('Irregular')
const yearFilter = ref<'ALL' | YearLevel>('ALL')
const curriculumFilter = ref('ALL')
const addOpen = ref(false)
const importOpen = ref(false)
const rosterNotice = ref('')
const editStudentId = ref('')
const removeTarget = ref<RemoveTarget | null>(null)
const deleteStudentTarget = ref<Student | null>(null)
const clearStudentsOpen = ref(false)
const deleteModalOpen = computed(() => Boolean(deleteStudentTarget.value) || clearStudentsOpen.value)
const deleteModalMode = computed<'single' | 'all'>(() => deleteStudentTarget.value ? 'single' : 'all')

// When the professor picks a specific year, show every student in that year by
// default. Otherwise the Irregular default would hide Regular classmates and the
// table would not match the year count shown in the dropdown.
watch(yearFilter, (value) => {
  if (value !== 'ALL' && filter.value !== 'ALL') filter.value = 'ALL'
})

function levelOf(student: { entryYear: number }) {
  return yearLevelFromEntry(student.entryYear, settings.settings.currentAcademicYear)
}

function initialsOf(name: string): string {
  return name.trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => part[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase() || '?'
}

function shortTermLabel(term: string): string {
  const normalized = term.trim()
  if (/summer/i.test(normalized)) {
    const year = normalized.match(/\d{4}/)?.[0]
    return year ? `Summer ${year}` : 'Summer'
  }
  const semester = normalized.match(/(1st|2nd)\s*Sem/i)?.[1]
  return semester ? `${semester} Sem` : normalized
}

const selectedStudentId = computed(() => typeof route.params.studentId === 'string' ? route.params.studentId : '')
const selectedStudent = computed(() => selectedStudentId.value
  ? curriculum.students.find((student) => student.studentId === selectedStudentId.value) ?? null
  : null)
const selectedCourses = computed(() => {
  const student = selectedStudent.value
  if (!student) return []
  return curriculum.coursesByVersionId.get(student.curriculumVersionId) ?? []
})
const profileSubtitle = computed(() => {
  const student = selectedStudent.value
  if (!student) return ''
  const version = curriculum.versions.find((v) => v.id === student.curriculumVersionId)?.code ?? student.curriculumVersionId
  const level = yearLevelFromEntry(student.entryYear, settings.settings.currentAcademicYear)
  const overstaying = isOverstaying(student.entryYear, settings.settings.currentAcademicYear)
  const graduationLabel = overstaying
    ? `Batch graduation AY ${student.cohortYear}`
    : `Expected graduation AY ${student.cohortYear}`
  return [
    student.studentId,
    version,
    yearLevelLabel(level),
    ...(overstaying ? ['Overstaying'] : []),
    graduationLabel,
  ].join(' · ')
})

watch([selectedStudent, () => curriculum.loaded], () => {
  if (selectedStudentId.value && curriculum.loaded && !selectedStudent.value) {
    router.replace({ name: 'roster' })
  }
}, { immediate: true })

function openStudent(studentId: string) {
  router.push({ name: 'roster', params: { studentId } })
}

function openReviewForSubject(group: SubjectGroup) {
  router.push({
    name: 'petitions',
    query: {
      course: group.courseCode,
      version: group.curriculumVersionId,
      students: group.students.map((entry) => entry.studentId).join(','),
    },
  })
}

function backToRoster() {
  router.push({ name: 'roster' })
}

function onStudentAdded(student: Student) {
  rosterNotice.value = `${student.name} added as ${student.studentId}.`
  search.value = ''
  yearFilter.value = 'ALL'
  curriculumFilter.value = 'ALL'
  filter.value = 'ALL'
  viewMode.value = 'columns'
  addOpen.value = false
  importOpen.value = false
}

function onStudentsImported(students: Student[]) {
  rosterNotice.value = `${students.length} student${students.length === 1 ? '' : 's'} imported.`
  search.value = ''
  yearFilter.value = 'ALL'
  curriculumFilter.value = 'ALL'
  filter.value = 'ALL'
  viewMode.value = 'students'
  importOpen.value = false
}

const yearLevels: Array<'ALL' | YearLevel> = ['ALL', 1, 2, 3, 4]
const standingFilters = [
  { value: 'ALL', label: 'All' },
  { value: 'Irregular', label: 'Irregular' },
] as const
const segmentIndicator = {
  selector: '.segment--active',
  variant: 'thumb' as const,
  observe: '.segment',
}
const academicYearLabel = computed(() => settings.settings.currentAcademicYear.replace('-', '–'))
const studentsReady = computed(() => curriculum.loaded)

const attentionById = computed(() => {
  const map = new Map<string, ReturnType<typeof studentSignals>>()
  curriculum.students.forEach((student) => {
    if (!student.grades.length) return
    const courses = curriculum.coursesByVersionId.get(student.curriculumVersionId) ?? []
    map.set(student.studentId, studentSignals(
      student,
      courses,
      settings.settings.currentAcademicYear,
      settings.settings.defaultTerm,
    ))
  })
  return map
})

function attentionFor(student: { studentId: string }) {
  return attentionById.value.get(student.studentId) ?? {
    failedCount: 0,
    failedCodes: [],
    nextBlockedCount: 0,
    nextBlockedCodes: [],
    totalBlockedCount: 0,
    totalBlockedCodes: [],
    nextTerm: null,
  }
}

const failedDetailsById = computed(() => {
  const map = new Map<string, ReturnType<typeof failedSubjectsForStudent>>()
  curriculum.students.forEach((student) => {
    map.set(student.studentId, failedSubjectsForStudent(student))
  })
  return map
})

function failedDetailsFor(student: { studentId: string }) {
  return failedDetailsById.value.get(student.studentId) ?? []
}

function attentionTitle(student: { studentId: string }): string {
  const signals = attentionFor(student)
  if (!curriculum.courses.length) return 'Course catalog unavailable in demo mode'
  const failed = signals.failedCodes.length
    ? `Failed / INC: ${signals.failedCodes.join(', ')}.`
    : 'No failed or INC subjects.'
  const next = signals.nextTerm
    ? `${signals.nextBlockedCount} blocked next semester.`
    : 'No next semester plan.'
  return `${failed} ${next} ${signals.totalBlockedCount} blocked overall.`
}

// ---------------------------------------------------------------------------
// Failed-subject dashboard
// ---------------------------------------------------------------------------

const versionCodeById = computed(() => new Map(
  curriculum.versions.map((version) => [version.id, version.code]),
))
const versionOrder = computed(() => new Map(
  curriculum.visibleVersions.map((version, index) => [version.id, index]),
))

const subjectGroups = computed<SubjectGroup[]>(() => {
  const groups = new Map<string, SubjectGroup>()
  const currentAcademicYear = settings.settings.currentAcademicYear

  curriculum.students.forEach((student) => {
    const failed = failedSubjectsForStudent(student)
    if (!failed.length) return

    const versionCourses = curriculum.coursesByVersionId.get(student.curriculumVersionId) ?? []
    const courseByCode = new Map(versionCourses.map((course) => [course.code, course]))
    const latestByCode = new Map(latestAttempts(student.grades).map((grade) => [grade.courseCode, grade]))
    const level = yearLevelFromEntry(student.entryYear, currentAcademicYear)
    const yearLabel = yearLevelLabel(level)
    const overstaying = isOverstaying(student.entryYear, currentAcademicYear)
    const curriculumCode = versionCodeById.value.get(student.curriculumVersionId) ?? student.curriculumVersionId

    failed.forEach((item) => {
      const key = `${student.curriculumVersionId}::${item.code}`
      const course = courseByCode.get(item.code)
      let group = groups.get(key)
      if (!group) {
        const metaParts: string[] = []
        if (course) {
          metaParts.push(`${course.units} unit${course.units === 1 ? '' : 's'}`)
          metaParts.push(coursePlacement(course))
        }
        group = {
          key,
          curriculumVersionId: student.curriculumVersionId,
          curriculumCode,
          courseCode: item.code,
          courseTitle: course?.title ?? item.code,
          meta: metaParts.join(' · '),
          totalCount: 0,
          students: [],
        }
        groups.set(key, group)
      }
      group.students.push({
        student,
        studentId: student.studentId,
        yearLevel: level,
        yearLabel,
        overstaying,
        grade: item.grade,
        gradeLabel: reviewGradeLabel(item.grade),
        term: latestByCode.get(item.code)?.term ?? '—',
      })
    })
  })

  return [...groups.values()]
    .map((group) => ({
      ...group,
      totalCount: group.students.length,
      students: group.students
        .slice()
        .sort((a, b) =>
          a.yearLevel - b.yearLevel
          || a.student.name.localeCompare(b.student.name)
          || a.studentId.localeCompare(b.studentId),
        ),
    }))
    .sort((a, b) =>
      (versionOrder.value.get(a.curriculumVersionId) ?? 99)
      - (versionOrder.value.get(b.curriculumVersionId) ?? 99)
      || a.courseCode.localeCompare(b.courseCode, undefined, { numeric: true, sensitivity: 'base' }),
    )
})

const totalFailedRecords = computed(() =>
  subjectGroups.value.reduce((total, group) => total + group.totalCount, 0),
)
const failedStudentIds = computed(() => new Set(
  subjectGroups.value.flatMap((group) => group.students.map((entry) => entry.studentId)),
))
const studentsWithFailures = computed(() => failedStudentIds.value.size)
const noFailureCount = computed(() => Math.max(0, curriculum.students.length - studentsWithFailures.value))

const filteredSubjectGroups = computed<SubjectGroup[]>(() => {
  const query = search.value.trim().toLowerCase()
  const list: SubjectGroup[] = []
  for (const group of subjectGroups.value) {
    if (curriculumFilter.value !== 'ALL' && group.curriculumVersionId !== curriculumFilter.value) continue
    const courseMatches = !query
      || group.courseCode.toLowerCase().includes(query)
      || group.courseTitle.toLowerCase().includes(query)
      || group.curriculumCode.toLowerCase().includes(query)
    const students = group.students.filter((entry) => {
      if (yearFilter.value !== 'ALL' && entry.yearLevel !== yearFilter.value) return false
      if (courseMatches) return true
      return entry.student.name.toLowerCase().includes(query)
        || entry.studentId.toLowerCase().includes(query)
    })
    if (!students.length) continue
    list.push({ ...group, students })
  }
  return list
})

const filteredRecordCount = computed(() =>
  filteredSubjectGroups.value.reduce((total, group) => total + group.students.length, 0),
)
const subjectFiltersActive = computed(() =>
  Boolean(search.value.trim()) || yearFilter.value !== 'ALL' || curriculumFilter.value !== 'ALL',
)
const activeRosterFilters = computed(() => {
  const labels: string[] = []
  if (search.value.trim()) labels.push(`Search: “${search.value.trim()}”`)
  if (yearFilter.value !== 'ALL') labels.push(yearLevelLabel(yearFilter.value))
  if (isSubjectView.value && curriculumFilter.value !== 'ALL') {
    labels.push(versionCodeById.value.get(curriculumFilter.value) ?? curriculumFilter.value)
  }
  if (!isSubjectView.value && filter.value !== 'ALL') labels.push(`${filter.value} standing`)
  return labels
})
const viewGuide = computed(() => isSubjectView.value
  ? {
      title: 'Students grouped by failed or INC subject',
      description: 'Each column is a subject that needs attention. Open a student card to review their standing, catch-up plan, and next-semester options.',
    }
  : {
      title: 'Complete student roster',
      description: 'Browse every student, filter by year or standing, and open a row to see failed subjects and blocked prerequisites in detail.',
    })

function clearRosterFilters() {
  search.value = ''
  yearFilter.value = 'ALL'
  curriculumFilter.value = 'ALL'
  filter.value = 'ALL'
}

// Approved Requested/Tutorial memberships are admin-readable only (see Realtime Database rules).
const approvedReviewIndex = computed(() => (
  auth.isAdmin
    ? buildApprovedReviewIndex(academicReview.lists)
    : new Map<string, ApprovedReviewMembership[]>()
))

function approvedReviewsFor(group: SubjectGroup, entry: SubjectGroupStudent): ApprovedReviewMembership[] {
  return approvedReviewsForStudentCourse(
    approvedReviewIndex.value,
    group.courseCode,
    entry.studentId,
  )
}

function approvedReviewTitle(approval: ApprovedReviewMembership): string {
  const typeLabel = approval.kind === 'tutorial' ? 'Tutorial' : 'Requested to open'
  return `${approval.courseTitle} · ${typeLabel} · ${approval.statusLabel} · ${approval.term}`
}

function clearSubjectFilters() {
  search.value = ''
  yearFilter.value = 'ALL'
  curriculumFilter.value = 'ALL'
}

// ---------------------------------------------------------------------------
// Vertical-column board scrolling
// ---------------------------------------------------------------------------

const boardRef = ref<HTMLElement | null>(null)
const canScrollBoardLeft = ref(false)
const canScrollBoardRight = ref(false)
let boardResizeObserver: ResizeObserver | null = null

function updateBoardScrollState() {
  const board = boardRef.value
  if (!board) {
    canScrollBoardLeft.value = false
    canScrollBoardRight.value = false
    return
  }
  canScrollBoardLeft.value = board.scrollLeft > 4
  canScrollBoardRight.value = board.scrollLeft + board.clientWidth < board.scrollWidth - 4
}

function observeBoard() {
  boardResizeObserver?.disconnect()
  boardResizeObserver = null
  const board = boardRef.value
  if (!board) {
    updateBoardScrollState()
    return
  }
  if (typeof ResizeObserver !== 'undefined') {
    boardResizeObserver = new ResizeObserver(() => updateBoardScrollState())
    boardResizeObserver.observe(board)
  }
  updateBoardScrollState()
}

function scrollBoard(direction: -1 | 1) {
  const board = boardRef.value
  if (!board) return
  const column = board.querySelector<HTMLElement>('.subject-column')
  const gap = Number.parseFloat(getComputedStyle(board).columnGap || '16') || 16
  const amount = column ? column.getBoundingClientRect().width + gap : board.clientWidth * 0.8
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  board.scrollBy({ left: direction * amount, behavior: reduceMotion ? 'auto' : 'smooth' })
}

watch([viewMode, () => filteredSubjectGroups.value], async () => {
  await nextTick()
  if (viewMode.value !== 'columns') {
    boardResizeObserver?.disconnect()
    boardResizeObserver = null
    updateBoardScrollState()
    return
  }
  const board = boardRef.value
  if (board) board.scrollLeft = 0
  observeBoard()
})

onMounted(() => {
  window.addEventListener('resize', updateBoardScrollState)
  observeBoard()
})

onUnmounted(() => {
  window.removeEventListener('resize', updateBoardScrollState)
  boardResizeObserver?.disconnect()
})

// ---------------------------------------------------------------------------
// Failed-subject CRUD
// ---------------------------------------------------------------------------

const editStudent = computed(() =>
  editStudentId.value
    ? curriculum.students.find((student) => student.studentId === editStudentId.value) ?? null
    : null,
)
const removeStudent = computed(() =>
  removeTarget.value
    ? curriculum.students.find((student) => student.studentId === removeTarget.value!.studentId) ?? null
    : null,
)

function openEditFailures(student: Student) {
  editStudentId.value = student.studentId
}

function onEditOpen(open: boolean) {
  if (!open) editStudentId.value = ''
}

function onFailuresUpdated(student: Student, options?: { deletedStudent?: boolean }) {
  editStudentId.value = ''
  rosterNotice.value = options?.deletedStudent
    ? `${student.name} deleted from the roster after removing the last grade record.`
    : `Failed subjects updated for ${student.name}.`
}

function askRemoveFailure(group: SubjectGroup, entry: SubjectGroupStudent) {
  removeTarget.value = {
    studentId: entry.studentId,
    courseCode: group.courseCode,
    courseTitle: group.courseTitle,
    curriculumVersionId: group.curriculumVersionId,
  }
}

function onRemoveOpen(open: boolean) {
  if (!open) removeTarget.value = null
}

function onFailureRemoved(payload: { student: Student; courseCode: string; deletedStudent?: boolean }) {
  removeTarget.value = null
  rosterNotice.value = payload.deletedStudent
    ? `${payload.courseCode} failure removed and ${payload.student.name} deleted from the roster.`
    : `${payload.courseCode} failure removed for ${payload.student.name}.`
}

function openDeleteStudent(student: Student) {
  deleteStudentTarget.value = student
}

function openClearStudents() {
  clearStudentsOpen.value = true
}

function closeDeleteModal() {
  deleteStudentTarget.value = null
  clearStudentsOpen.value = false
}

function onStudentsDeleted(payload: { mode: 'single' | 'all'; count: number; student?: Student }) {
  deleteStudentTarget.value = null
  clearStudentsOpen.value = false
  search.value = ''
  yearFilter.value = 'ALL'
  filter.value = 'ALL'
  if (payload.mode === 'all') {
    rosterNotice.value = `Cleared ${payload.count} student${payload.count === 1 ? '' : 's'} from the roster.`
  } else {
    rosterNotice.value = payload.student
      ? `Deleted ${payload.student.name} (${payload.student.studentId}).`
      : 'Student deleted.'
  }
}

// ---------------------------------------------------------------------------
// Existing all-students table
// ---------------------------------------------------------------------------

const studentsInYear = computed(() => curriculum.students.filter((s) =>
  yearFilter.value === 'ALL' || yearFilter.value === levelOf(s),
))

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return studentsInYear.value
    .filter((s) => {
      const matchesFilter = filter.value === 'ALL' || s.standing === filter.value
      const matchesSearch = !q || s.studentId.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
      return matchesFilter && matchesSearch
    })
    .slice()
    .sort((a, b) => {
      const order: Record<number, number> = { 1: 0, 2: 1, 3: 2, 4: 3 }
      const la = levelOf(a)
      const lb = levelOf(b)
      const aSignals = attentionFor(a)
      const bSignals = attentionFor(b)
      return ((order[la] ?? 0) - (order[lb] ?? 0))
        || (bSignals.nextBlockedCount - aSignals.nextBlockedCount)
        || (bSignals.totalBlockedCount - aSignals.totalBlockedCount)
        || (bSignals.failedCount - aSignals.failedCount)
        || a.studentId.localeCompare(b.studentId)
    })
})

// Students hidden by the standing filter within the selected year.
const hiddenByStanding = computed(() => {
  if (yearFilter.value === 'ALL' || filter.value === 'ALL') return 0
  return studentsInYear.value.filter((s) => s.standing !== filter.value).length
})
const selectedYearLabel = computed(() =>
  yearFilter.value === 'ALL' ? 'all years' : yearLevelLabel(yearFilter.value),
)

const footerCountLabel = computed(() => {
  const total = studentsInYear.value.length
  const shown = filtered.value.length
  const scope = yearFilter.value === 'ALL' ? '' : ` in ${selectedYearLabel.value}`
  if (shown === total) {
    return `Showing ${shown} student${shown === 1 ? '' : 's'}${scope}`
  }
  return `Showing ${shown} of ${total} student${total === 1 ? '' : 's'}${scope}`
})
</script>

<template>
  <div>
    <PageHeader
      v-if="selectedStudent"
      eyebrow="Student roster · Diagnostic profile"
      :title="selectedStudent.name"
      :subtitle="profileSubtitle"
    >
      <template #actions>
        <button class="btn btn--secondary" @click="backToRoster">
          <AppIcon name="chevronLeft" :size="16" /> Back to roster
        </button>
      </template>
    </PageHeader>
    <PageHeader v-else eyebrow="Academic tracking" title="Student roster" :subtitle="`AY ${academicYearLabel} · student evaluation roster.`">
      <template #actions>
        <button v-if="auth.isAdmin" class="btn btn--primary" @click="addOpen = true"><AppIcon name="plus" :size="16" /> Add student</button>
        <button v-if="auth.isAdmin" class="btn btn--secondary" @click="importOpen = true"><AppIcon name="file" :size="16" /> Import Students</button>
        <button v-if="auth.isAdmin && curriculum.students.length" class="btn btn--danger" type="button" @click="openClearStudents">
          <AppIcon name="trash" :size="16" /> Clear students
        </button>
      </template>
    </PageHeader>

    <StudentDiagnosticProfile
      v-if="selectedStudent"
      :key="selectedStudent.studentId"
      :student="selectedStudent"
      :courses="selectedCourses"
    />

    <template v-else>

    <Transition name="notice">
      <p v-if="rosterNotice" class="notice-success"><AppIcon name="check" :size="15" /> {{ rosterNotice }}</p>
    </Transition>

    <div v-if="studentsReady" class="roster-stats">
      <StatCard label="Students" :value="curriculum.students.length" hint="Total roster" icon="users" accent="amber" />
      <StatCard label="Failed subjects" :value="subjectGroups.length" hint="Subjects needing attention" icon="book" accent="blue" />
      <StatCard label="Failed records" :value="totalFailedRecords" hint="Unresolved latest 5.00 or INC" icon="alert" accent="orange" />
      <StatCard label="Students with failures" :value="studentsWithFailures" :hint="`No failures: ${noFailureCount}`" icon="check" accent="mint" />
    </div>

    <section class="card roster">
      <div class="roster__toolbar">
        <div class="search">
          <AppIcon name="search" :size="17" />
          <input
            v-model="search"
            class="input"
            :placeholder="isSubjectView ? 'Search student, ID, or subject…' : 'Search by Student ID or name…'"
            :aria-label="isSubjectView ? 'Search failed subjects or students' : 'Search roster'"
          />
        </div>
        <div class="roster__filters">
          <div
            class="view-switch"
            role="group"
            aria-label="Roster view"
            v-motion-indicator="viewIndicator"
          >
            <button
              class="view-switch__btn"
              :class="{ 'view-switch__btn--active': viewMode === 'columns' }"
              type="button"
              :aria-pressed="viewMode === 'columns'"
              @click="viewMode = 'columns'"
            >
              By failed subject
            </button>
            <button
              class="view-switch__btn"
              :class="{ 'view-switch__btn--active': viewMode === 'students' }"
              type="button"
              :aria-pressed="viewMode === 'students'"
              @click="viewMode = 'students'"
            >
              Student list
            </button>
          </div>
          <label class="year-filter">Year level
            <select v-model="yearFilter" class="input">
              <option v-for="level in yearLevels" :key="String(level)" :value="level">
                {{ level === 'ALL' ? 'All years' : yearLevelLabel(level) }}
              </option>
            </select>
          </label>
          <label v-if="isSubjectView" class="year-filter">Curriculum
            <select v-model="curriculumFilter" class="input" aria-label="Filter by curriculum">
              <option value="ALL">All curriculum</option>
              <option v-for="version in curriculum.visibleVersions" :key="version.id" :value="version.id">
                {{ version.code }}
              </option>
            </select>
          </label>
          <div
            v-if="viewMode === 'students'"
            class="segments"
            role="group"
            aria-label="Filter by standing"
            v-motion-indicator="segmentIndicator"
          >
            <button v-for="option in standingFilters" :key="option.value" class="segment" :class="{ 'segment--active': filter === option.value }" @click="filter = option.value">
              {{ option.label }}
            </button>
          </div>
        </div>
      </div>

      <div class="roster-guide">
        <div class="roster-guide__copy">
          <strong>{{ viewGuide.title }}</strong>
          <p>{{ viewGuide.description }}</p>
          <div v-if="activeRosterFilters.length" class="roster-guide__filters" aria-label="Active filters">
            <AppIcon name="filter" :size="13" />
            <span v-for="label in activeRosterFilters" :key="label" class="badge badge--muted">{{ label }}</span>
          </div>
        </div>
        <button
          v-if="activeRosterFilters.length"
          class="btn btn--ghost btn--sm"
          type="button"
          @click="clearRosterFilters"
        >
          Clear filters
        </button>
      </div>

      <div class="roster-stage" :class="viewDirection === 'idle' ? '' : `tabs--${viewDirection}`">
      <div v-if="isSubjectView" key="subjects" class="motion-tab-panel">
        <div v-if="!studentsReady" class="roster-loading">
          <AppIcon name="clock" :size="24" />
          <p>Loading student records…</p>
        </div>

        <div v-else-if="!subjectGroups.length" class="empty-state">
          <AppIcon name="book" :size="26" />
          <p>No failed subjects recorded yet. Add a student with failed subjects or import grades to populate this dashboard.</p>
          <button v-if="auth.isAdmin" class="btn btn--primary btn--sm" type="button" @click="addOpen = true">
            <AppIcon name="plus" :size="15" /> Add student
          </button>
        </div>

        <div v-else-if="!filteredSubjectGroups.length" class="empty-state">
          <AppIcon name="filter" :size="26" />
          <p>No failed subjects match the current search or filters.</p>
          <button class="btn btn--secondary btn--sm" type="button" @click="clearSubjectFilters">Clear filters</button>
        </div>

        <template v-else>
          <div class="column-board-wrap">
            <div v-if="filteredSubjectGroups.length > 1" class="board-controls">
              <span class="board-hint"><AppIcon name="info" :size="14" /> {{ filteredSubjectGroups.length }} subjects · scroll sideways or use the arrows</span>
              <div class="board-nav">
                <button
                  class="icon-btn"
                  type="button"
                  aria-label="Scroll subjects left"
                  title="Scroll left"
                  :disabled="!canScrollBoardLeft"
                  @click="scrollBoard(-1)"
                >
                  <AppIcon name="chevronLeft" :size="16" />
                </button>
                <button
                  class="icon-btn"
                  type="button"
                  aria-label="Scroll subjects right"
                  title="Scroll right"
                  :disabled="!canScrollBoardRight"
                  @click="scrollBoard(1)"
                >
                  <AppIcon name="chevronRight" :size="16" />
                </button>
              </div>
            </div>
            <div
              ref="boardRef"
              class="subject-board"
              role="region"
              aria-label="Failed subjects by course"
              tabindex="0"
              @scroll.passive="updateBoardScrollState"
            >
              <article v-for="group in filteredSubjectGroups" :key="group.key" class="subject-column">
                <header class="subject-column__head">
                  <div class="subject-column__top">
                    <div class="subject-column__code-row">
                      <code>{{ group.courseCode }}</code>
                      <span class="badge badge--muted">{{ group.curriculumCode }}</span>
                    </div>
                    <span class="subject-card__count">
                      {{ group.students.length }} student{{ group.students.length === 1 ? '' : 's' }}
                      <template v-if="group.students.length !== group.totalCount"> of {{ group.totalCount }}</template>
                    </span>
                  </div>
                  <h2>{{ group.courseTitle }}</h2>
                  <p v-if="group.meta" class="subject-column__meta">{{ group.meta }}</p>
                  <button
                    v-if="auth.isAdmin"
                    class="btn btn--secondary btn--sm subject-column__review-btn"
                    type="button"
                    :aria-label="`Create academic review list for ${group.courseCode} (${group.curriculumCode}) with ${group.students.length} student${group.students.length === 1 ? '' : 's'}`"
                    @click="openReviewForSubject(group)"
                  >
                    <AppIcon name="plus" :size="14" /> Create review list
                  </button>
                </header>

                <TransitionGroup name="list" tag="ul" class="student-cards">
                  <li
                    v-for="entry in group.students"
                    :key="entry.studentId"
                    class="student-card"
                    :class="{ 'student-card--admin': auth.isAdmin }"
                  >
                    <button
                      class="student-card__main"
                      type="button"
                      :aria-label="`Open diagnostic profile for ${entry.student.name}`"
                      @click="openStudent(entry.studentId)"
                    >
                      <span class="student-card__identity">
                        <span class="student-avatar" aria-hidden="true">{{ initialsOf(entry.student.name) }}</span>
                        <span class="student-card__who">
                          <span class="student-card__name">{{ entry.student.name }}</span>
                          <span class="student-card__id mono">{{ entry.studentId }}</span>
                        </span>
                        <span class="student-card__profile-link">
                          View <AppIcon name="chevronRight" :size="14" class="student-profile-link__arrow" />
                        </span>
                      </span>
                      <span class="student-card__meta">
                        <span class="student-card__badges">
                          <span class="year-badge">{{ entry.yearLabel }}</span>
                          <span v-if="entry.overstaying" class="badge badge--danger">Overstaying</span>
                          <span class="badge badge--danger" title="Latest unresolved grade">Latest: {{ entry.gradeLabel }}</span>
                        </span>
                        <span class="student-card__term" :title="entry.term">{{ shortTermLabel(entry.term) }}</span>
                      </span>
                      <span v-if="approvedReviewsFor(group, entry).length" class="student-card__reviews">
                        <span
                          v-for="approval in approvedReviewsFor(group, entry)"
                          :key="approval.listId"
                          class="badge review-approval-badge"
                          :class="approval.status === 'SCHEDULED' ? 'badge--accent' : 'badge--success'"
                          :title="approvedReviewTitle(approval)"
                        >
                          <AppIcon name="check" :size="12" />
                          {{ approval.label }} approved · {{ shortTermLabel(approval.term) }}
                        </span>
                      </span>
                    </button>
                    <div v-if="auth.isAdmin" class="student-card__actions">
                      <button
                        class="icon-btn"
                        type="button"
                        :aria-label="`Edit failed subjects for ${entry.student.name}`"
                        title="Edit failed subjects"
                        @click="openEditFailures(entry.student)"
                      >
                        <AppIcon name="edit" :size="14" />
                      </button>
                      <button
                        class="icon-btn icon-btn--danger"
                        type="button"
                        :aria-label="`Remove ${group.courseCode} failure for ${entry.student.name}`"
                        title="Remove failed subject"
                        @click="askRemoveFailure(group, entry)"
                      >
                        <AppIcon name="trash" :size="14" />
                      </button>
                    </div>
                  </li>
                </TransitionGroup>
              </article>
            </div>
          </div>
          <footer class="roster__foot">
            <span>
              Showing {{ filteredSubjectGroups.length }} of {{ subjectGroups.length }} subject card{{ subjectGroups.length === 1 ? '' : 's' }}
              · {{ filteredRecordCount }} failed record{{ filteredRecordCount === 1 ? '' : 's' }}
            </span>
            <span class="text-subtle">Click a student card to open the diagnostic profile.</span>
          </footer>
        </template>
      </div>

      <div v-else key="students" class="motion-tab-panel">
        <div v-if="studentsReady && hiddenByStanding" class="filter-hint">
          <AppIcon name="info" :size="16" />
          <span>{{ hiddenByStanding }} student(s) in {{ selectedYearLabel }} are hidden by the {{ filter }} standing filter.</span>
          <button class="btn btn--ghost btn--sm" @click="filter = 'ALL'">Show all</button>
        </div>

        <div v-if="!studentsReady" class="roster-loading">
          <AppIcon name="clock" :size="24" />
          <p>Loading student records…</p>
        </div>

        <div v-else class="table-scroll">
          <table>
            <thead><tr><th>Student ID</th><th>Name</th><th>Year level</th><th>Curriculum</th><th>Failed subjects</th><th /></tr></thead>
            <TransitionGroup name="list" tag="tbody">
              <tr v-for="student in filtered" :key="student.studentId" tabindex="0" @click="openStudent(student.studentId)" @keydown.enter="openStudent(student.studentId)">
                <td><code class="mono">{{ student.studentId }}</code></td>
                <td><strong>{{ student.name }}</strong></td>
                <td>
                  <span class="year-badge">{{ yearLevelLabel(yearLevelFromEntry(student.entryYear, settings.settings.currentAcademicYear)) }}</span>
                  <span v-if="isOverstaying(student.entryYear, settings.settings.currentAcademicYear)" class="badge badge--danger overstay-badge">Overstaying</span>
                </td>
                <td class="text-muted">{{ curriculum.versions.find((v) => v.id === student.curriculumVersionId)?.code ?? student.curriculumVersionId }}</td>
                <td>
                  <div v-if="failedDetailsFor(student).length" class="failed-summary">
                    <span v-for="item in failedDetailsFor(student)" :key="item.code" class="failed-summary__item">
                      {{ item.code }} · {{ reviewGradeLabel(item.grade) }}
                    </span>
                  </div>
                  <template v-if="student.grades.length">
                    <span
                      class="badge attention-badge"
                      :class="curriculum.courses.length && attentionFor(student).nextBlockedCount ? 'badge--danger' : 'badge--accent'"
                      :title="attentionTitle(student)"
                    >
                      {{ attentionFor(student).failedCount }} failed<template v-if="curriculum.courses.length && attentionFor(student).nextTerm"> · {{ attentionFor(student).nextBlockedCount }} blocked next sem</template>
                    </span>
                    <span
                      v-if="curriculum.courses.length && attentionFor(student).totalBlockedCount"
                      class="attention-downstream"
                      :title="attentionTitle(student)"
                    >
                      {{ attentionFor(student).totalBlockedCount }} blocked overall
                    </span>
                  </template>
                  <span v-else class="text-subtle">No failed subjects recorded.</span>
                </td>
                <td>
                  <div class="student-row-actions">
                    <button
                      v-if="auth.isAdmin"
                      class="icon-btn"
                      type="button"
                      :aria-label="`Edit failed subjects for ${student.name}`"
                      title="Edit failed subjects"
                      @click.stop="openEditFailures(student)"
                      @keydown.enter.stop
                      @keydown.space.stop
                    >
                      <AppIcon name="edit" :size="15" />
                    </button>
                    <button
                      v-if="auth.isAdmin"
                      class="icon-btn icon-btn--danger"
                      type="button"
                      :aria-label="`Delete student ${student.name}`"
                      title="Delete student"
                      @click.stop="openDeleteStudent(student)"
                      @keydown.enter.stop
                      @keydown.space.stop
                    >
                      <AppIcon name="trash" :size="15" />
                    </button>
                    <AppIcon name="chevronRight" :size="16" class="text-subtle" />
                  </div>
                </td>
              </tr>
              <tr v-if="!filtered.length">
                <td colspan="6" class="empty">
                  {{ curriculum.students.length ? 'No students match this standing and year combination.' : 'No students yet. Add a student or import a roster.' }}
                </td>
              </tr>
            </TransitionGroup>
          </table>
        </div>
        <footer v-if="studentsReady" class="roster__foot"><span>{{ footerCountLabel }}</span><span class="text-subtle">Click a row to open the diagnostic profile.</span></footer>
      </div>
      </div>
    </section>
    </template>

    <AddStudentModal :open="addOpen" @update:open="addOpen = $event" @created="onStudentAdded" />
    <ImportStudentsModal :open="importOpen" @update:open="importOpen = $event" @imported="onStudentsImported" />
    <EditFailedSubjectsModal
      :open="Boolean(editStudentId)"
      :student="editStudent"
      @update:open="onEditOpen"
      @saved="onFailuresUpdated"
    />
    <RemoveFailedSubjectModal
      :open="Boolean(removeTarget)"
      :student="removeStudent"
      :course-code="removeTarget?.courseCode ?? ''"
      :course-title="removeTarget?.courseTitle ?? ''"
      @update:open="onRemoveOpen"
      @removed="onFailureRemoved"
    />
    <DeleteStudentsModal
      :open="deleteModalOpen"
      :mode="deleteModalMode"
      :student="deleteStudentTarget"
      :student-count="curriculum.students.length"
      @update:open="(open) => { if (!open) closeDeleteModal() }"
      @deleted="onStudentsDeleted"
    />
  </div>
</template>

<style scoped>
.icon-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); cursor: pointer; transition: background-color var(--dur-micro) var(--ease), border-color var(--dur-micro) var(--ease), color var(--dur-micro) var(--ease), transform var(--dur-press) var(--ease-press); }
.icon-btn:hover { background: var(--color-surface); border-color: var(--color-border-strong); color: var(--color-heading); }
.icon-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.icon-btn:active { transform: translateY(1px) scale(0.96); }
.icon-btn--danger:hover { background: var(--color-danger-soft); border-color: var(--color-danger); color: var(--color-danger); }
.student-row-actions { display: flex; align-items: center; justify-content: flex-end; gap: 6px; }
.roster-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 16px; margin-bottom: 20px; }
.roster { padding: 0; overflow: hidden; }
.roster-loading { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 40px 20px; color: var(--color-text-subtle); text-align: center; }
.roster-loading p { font-size: 0.8125rem; }
.roster__toolbar { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; padding: 18px 20px; flex-wrap: wrap; }
.roster-guide { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 20px; border-top: 1px solid var(--color-border); background: var(--color-surface-2); }
.roster-guide__copy { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.roster-guide__copy > strong { color: var(--color-heading); font-size: 0.8125rem; font-weight: 500; }
.roster-guide__copy > p { max-width: 76ch; color: var(--color-text-muted); font-size: 0.75rem; }
.roster-guide__filters { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; margin-top: 5px; color: var(--color-text-subtle); }
.roster-guide > .btn { flex: 0 0 auto; }
.notice-enter-active, .notice-leave-active { transition: opacity var(--dur-component) var(--ease), transform var(--dur-component) var(--ease-glide); }
.notice-enter-from, .notice-leave-to { opacity: 0; transform: translateY(-5px); }
.search { position: relative; flex: 1; min-width: 240px; max-width: 380px; }
.search :deep(svg) { position: absolute; left: 12px; top: 12px; color: var(--color-text-subtle); pointer-events: none; }
.search .input { padding-left: 38px; }
.roster__filters { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.year-filter { display: flex; flex-direction: column; gap: 4px; font-size: 0.6875rem; color: var(--color-text-subtle); }
.year-filter .input { min-width: 140px; }
.view-switch { --indicator-bg: var(--color-surface); --indicator-radius: var(--radius-sm); --indicator-shadow: var(--shadow-sm); display: flex; gap: 2px; padding: 3px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); }
.view-switch__btn { position: relative; z-index: 1; display: flex; align-items: center; min-height: 32px; padding: 6px 12px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--color-text-muted); font-size: 0.8125rem; white-space: nowrap; cursor: pointer; transition: color var(--dur-micro) var(--ease), transform var(--dur-press) var(--ease-press); }
.view-switch__btn:hover { color: var(--color-heading); }
.view-switch__btn--active { background: transparent; color: var(--color-accent-text); font-weight: 500; }
.view-switch__btn:active { transform: translateY(1px) scale(0.97); }
.view-switch__btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.roster-stage { min-width: 0; }
.column-board-wrap { min-width: 0; }
.board-controls { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 20px 0; }
.board-hint { display: inline-flex; align-items: center; gap: 7px; color: var(--color-text-muted); font-size: 0.75rem; }
.board-hint svg { flex: 0 0 auto; color: var(--color-accent-text); }
.board-nav { display: flex; align-items: center; gap: 6px; margin-left: auto; }
.board-nav .icon-btn { width: 36px; height: 36px; }
.board-nav .icon-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.board-nav .icon-btn:disabled:hover { background: transparent; border-color: var(--color-border); color: var(--color-text-muted); }
.subject-board { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(290px, 320px); align-items: start; gap: 16px; padding: 14px 20px 18px; overflow-x: auto; scroll-snap-type: x proximity; scroll-padding-inline: 20px; overscroll-behavior-inline: contain; }
.subject-board:focus-visible { outline: 2px solid var(--color-accent); outline-offset: -3px; }
.subject-column { min-width: 0; border: 1px solid var(--color-border); border-top: 2px solid var(--color-accent); border-radius: var(--radius-md); background: var(--color-surface-2); box-shadow: var(--shadow-sm); overflow: hidden; scroll-snap-align: start; }
.subject-column__head { padding: 14px 16px; border-bottom: 1px solid var(--color-border); }
.subject-column__top { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
.subject-column__code-row { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; min-width: 0; }
.subject-column__code-row code { font-family: var(--font-mono); font-size: 0.9375rem; font-weight: 600; color: var(--color-heading); }
.subject-column__head h2 { margin: 8px 0 0; font-size: 0.875rem; font-weight: 500; color: var(--color-heading); line-height: 1.35; }
.subject-column__meta { margin: 4px 0 0; font-size: 0.6875rem; color: var(--color-text-subtle); }
.subject-column__review-btn { width: 100%; margin-top: 10px; }
.subject-column__review-btn:active:not(:disabled) { transform: translateY(1px) scale(0.99); }
.student-cards { list-style: none; display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 12px; }
.student-card { position: relative; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); transition: border-color var(--dur-micro) var(--ease), box-shadow var(--dur-micro) var(--ease), background-color var(--dur-micro) var(--ease); }
.student-card:hover, .student-card:focus-within { border-color: var(--color-border-strong); box-shadow: var(--shadow-sm); }
.student-card__main { display: flex; flex-direction: column; gap: 10px; width: 100%; padding: 12px; border: 0; border-radius: inherit; background: transparent; color: var(--color-heading); font: inherit; text-align: left; cursor: pointer; }
.student-card__main:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.student-card__identity { display: flex; align-items: center; gap: 10px; min-width: 0; }
.student-card--admin .student-card__identity { padding-right: 68px; }
.student-card__who { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.student-card__name { font-size: 0.875rem; font-weight: 600; line-height: 1.3; color: var(--color-heading); overflow-wrap: anywhere; transition: color var(--dur-micro) var(--ease); }
.student-card__id { font-size: 0.75rem; color: var(--color-text-subtle); }
.student-card__profile-link { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; margin-left: auto; color: var(--color-accent-text); font-size: 0.6875rem; font-weight: 500; }
.student-card__identity .student-profile-link__arrow { flex: 0 0 auto; color: var(--color-accent-text); transition: transform var(--dur-component) var(--ease-glide); }
.student-card__main:hover .student-card__name, .student-card__main:focus-visible .student-card__name { color: var(--color-accent-text); }
.student-card__main:hover .student-avatar, .student-card__main:focus-visible .student-avatar { background: var(--color-accent); color: var(--color-on-accent); }
.student-card__main:hover .student-profile-link__arrow, .student-card__main:focus-visible .student-profile-link__arrow { transform: translateX(3px); }
.student-card__meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; }
.student-card__badges { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.student-card__term { margin-left: auto; font-size: 0.6875rem; color: var(--color-text-subtle); white-space: nowrap; }
.student-card__reviews { display: flex; flex-wrap: wrap; gap: 6px; }
.review-approval-badge { gap: 4px; padding: 2px 8px; font-size: 0.6875rem; line-height: 1.5; white-space: normal; text-align: left; }
.student-card__actions { position: absolute; top: 8px; right: 8px; display: flex; align-items: center; gap: 2px; }
.student-card__actions .icon-btn { width: 30px; height: 30px; }
.subject-card__count { flex: 0 0 auto; display: inline-flex; align-items: center; padding: 3px 9px; border-radius: var(--radius-pill); background: var(--color-danger-soft); border: 1px solid var(--color-danger); color: var(--color-danger); font-size: 0.6875rem; font-weight: 500; white-space: nowrap; }
.student-avatar { width: 32px; height: 32px; flex: 0 0 32px; display: grid; place-items: center; border-radius: var(--radius-pill); background: var(--color-surface-muted); color: var(--color-heading); font-size: 0.75rem; font-weight: 600; letter-spacing: 0.02em; transition: background-color var(--dur-micro) var(--ease), color var(--dur-micro) var(--ease); }
.student-profile-link__arrow { flex: 0 0 auto; color: var(--color-accent-text); transition: transform var(--dur-component) var(--ease-glide); }
.empty-state { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 40px 20px; color: var(--color-text-subtle); text-align: center; }
.empty-state p { max-width: 56ch; font-size: 0.8125rem; }
.year-badge { display: inline-flex; padding: 2px 9px; border-radius: var(--radius-pill); background: var(--color-accent-soft); color: var(--color-accent-text); font-size: 0.75rem; white-space: nowrap; }
.overstay-badge { margin-left: 6px; vertical-align: middle; }
.attention-badge { white-space: nowrap; font-variant-numeric: tabular-nums; }
.attention-downstream { display: block; margin-top: 3px; font-size: 0.6875rem; color: var(--color-text-subtle); white-space: nowrap; }
.failed-summary { display: flex; flex-wrap: wrap; gap: 2px 8px; margin-bottom: 5px; color: var(--color-danger); font-size: 0.6875rem; line-height: 1.4; }
.failed-summary__item { white-space: nowrap; }
.notice-success { display: flex; align-items: center; gap: 8px; color: var(--color-success); font-size: 0.8125rem; margin-bottom: 12px; }
.segments { display: flex; gap: 2px; padding: 3px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); }
.segment { display: flex; align-items: center; min-height: 32px; padding: 6px 12px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--color-text-muted); font-size: 0.8125rem; cursor: pointer; }
.segment--active { background: transparent; color: var(--color-heading); }
.filter-hint { display: flex; align-items: center; gap: 10px; padding: 10px 20px; background: var(--color-accent-soft); border-top: 1px solid var(--color-border); color: var(--color-accent-text); font-size: 0.8125rem; }
.filter-hint span { flex: 1; }
.table-scroll { overflow-x: auto; }
table { width: 100%; min-width: 760px; border-collapse: collapse; font-size: 0.8125rem; }
td:nth-child(2) { white-space: nowrap; }
th { text-align: left; padding: 10px 20px; background: var(--color-surface-2); color: var(--color-text-subtle); font-size: 0.6875rem; letter-spacing: 0.06em; text-transform: uppercase; border-block: 1px solid var(--color-border); }
td { padding: 12px 20px; border-bottom: 1px solid var(--color-border); vertical-align: top; }
td:last-child { vertical-align: middle; }
tbody tr { cursor: pointer; transition: background var(--dur-micro) var(--ease); }
tbody tr:hover, tbody tr:focus-visible { background: var(--color-surface-2); outline: none; }
.empty { text-align: center; color: var(--color-text-subtle); padding: 32px; }
.roster__foot { display: flex; justify-content: space-between; gap: 12px; padding: 14px 20px; font-size: 0.75rem; color: var(--color-text-muted); border-top: 1px solid var(--color-border); flex-wrap: wrap; }
@media (max-width: 760px) {
  .board-controls { display: none; }
  .subject-board { grid-auto-flow: row; grid-auto-columns: auto; grid-template-columns: minmax(0, 1fr); overflow: visible; padding: 14px 16px 18px; scroll-snap-type: none; }
  .student-card__actions .icon-btn { width: 34px; height: 34px; }
  .student-card--admin .student-card__identity { padding-right: 78px; }
}
@media (max-width: 700px) {
  .roster-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .roster__toolbar { align-items: stretch; }
  .roster-guide { align-items: flex-start; padding-inline: 16px; }
  .search { max-width: none; }
}
@media (max-width: 520px) {
  .roster-stats { grid-template-columns: 1fr; }
}
</style>
