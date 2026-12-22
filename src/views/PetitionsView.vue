<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import PageHeader from '@/components/ui/PageHeader.vue'
import StatCard from '@/components/ui/StatCard.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useAcademicReviewStore } from '@/stores/academicReview'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import {
  candidateStudentsForCourse,
  failedSubjectsForStudent,
  reviewEligibilityForStudent,
  reviewGradeLabel,
  reviewBelowQuorum,
  reviewDecisionLabel,
  reviewIsRejected,
  requestedReviewTermOptions,
  reviewListTitle,
  reviewListTypeLabel,
  reviewQuorumFor,
  reviewStatusLabel,
  reviewStudentCounts,
  reviewTermFromKey,
  reviewTermKey,
  reviewTermOptions,
  validateReviewList,
  type ReviewCandidate,
  type ReviewTerm,
} from '@/lib/academicReview'
import { isOverstaying, yearLevelFromEntry, yearLevelLabel, type YearLevel } from '@/lib/academic'
import { coursePlacement } from '@/lib/placement'
import { studentSignals } from '@/lib/studentSignals'
import { normalizeCode } from '@/lib/prospectusCommon'
import { isFailed, isPassed, latestAttempts } from '@/lib/standing'
import { useTabMotion } from '@/composables/useTabMotion'
import { vMotionIndicator } from '@/directives/motionIndicator'
import type {
  AcademicReviewList,
  Course,
  ReviewStatus,
  ReviewStudentStatus,
  ReviewType,
  Student,
} from '@/types'

type Tab = 'requested' | 'tutorial' | 'students' | 'closed'
type ReviewTypeChoice = 'requested' | 'tutorial'

interface StudentFailedSubject {
  code: string
  grade: number | 'INC'
  title: string
  term: string
}

interface StudentReviewMembership {
  id: string
  courseCode: string
  courseTitle: string
  term: string
  listStatus: ReviewStatus
  membershipStatus: ReviewStudentStatus
}

interface StudentBlockedCourse {
  code: string
  title: string
}

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const curriculum = useCurriculumStore()
const settings = useSettingsStore()
const review = useAcademicReviewStore()

const activeTab = ref<Tab>('requested')
const tabOrder: readonly Tab[] = ['requested', 'tutorial', 'students', 'closed']
const tabDirection = useTabMotion(activeTab, tabOrder)
const tabIndicator = {
  selector: '[data-state="active"]',
  variant: 'underline' as const,
  observe: '[role="tab"]',
}
const statusFilter = ref<'ALL' | ReviewStatus>('ALL')
const termFilter = ref('ALL')
const yearFilter = ref<'ALL' | YearLevel>('ALL')
const search = ref('')
const detailId = ref('')
const expandedStudentId = ref('')
const createOpen = ref(false)
const notice = ref('')
const error = ref('')
const focusStudentId = ref('')
const focusSelectionApplied = ref(false)
const subjectQuery = ref('')
const subjectOpen = ref(false)
const subjectPicker = ref<HTMLElement | null>(null)
const selectedStudentIds = ref<string[]>([])
const studentQuery = ref('')
const detailStudentQuery = ref('')
const rejectOpen = ref(false)
const rejectReason = ref('')

const listTabs = [
  { value: 'requested' as const, label: 'Requested', icon: 'file' },
  { value: 'tutorial' as const, label: 'Tutorial', icon: 'book' },
]
const activeTabGuide = computed(() => ({
  requested: {
    title: 'Requested subject openings',
    description: 'Request a subject outside its regular offering, confirm participating students, then approve and schedule it. Quorum and prerequisite overrides still apply.',
  },
  tutorial: {
    title: 'Tutorial groups for failed or INC subjects',
    description: 'Organize eligible students into a professor-managed tutorial group, confirm membership, and track approval through scheduling and completion.',
  },
  students: {
    title: 'Review status by student',
    description: 'Check each student’s failed or INC subjects, active review memberships, and subjects blocked by unmet prerequisites.',
  },
  closed: {
    title: 'Closed and rejected lists',
    description: 'Review completed lists and recorded rejection reasons. Reopen or edit only when the existing review rules allow it.',
  },
}[activeTab.value]))
const createButtonLabel = computed(() => activeTab.value === 'tutorial'
  ? 'Create tutorial list'
  : 'Create requested list')

const statusOptions = ['DRAFT', 'APPROVED', 'SCHEDULED'] as const

const terms = computed(() => reviewTermOptions(
  settings.settings.currentAcademicYear,
  settings.settings.defaultTerm,
))
const requestedTerms = computed(() => requestedReviewTermOptions(
  settings.settings.currentAcademicYear,
  settings.settings.defaultTerm,
))

function termsForType(type: ReviewType): ReviewTerm[] {
  if (type === 'requested') return requestedTerms.value
  if (type === 'advance') return terms.value.filter((term) => term.semester !== 3)
  return terms.value
}

const studentsReady = computed(() => curriculum.loaded && review.loaded)

const studentById = computed(() => new Map(curriculum.students.map((student) => [student.studentId, student])))

function studentFor(studentId: string): Student | null {
  return studentById.value.get(studentId) ?? null
}

function studentName(studentId: string): string {
  return studentFor(studentId)?.name ?? (studentsReady.value ? studentId : 'Loading…')
}

function studentYear(student: Student): string {
  return yearLevelLabel(yearLevelFromEntry(student.entryYear, settings.settings.currentAcademicYear))
}

function studentYearById(studentId: string): string {
  const student = studentFor(studentId)
  return student ? studentYear(student) : ''
}

function versionCodeForStudent(student: Student): string {
  return curriculum.versions.find((version) => version.id === student.curriculumVersionId)?.code
    ?? student.curriculumVersionId
}

function studentVersionCodeById(studentId: string): string {
  const student = studentFor(studentId)
  return student ? versionCodeForStudent(student) : ''
}

function listCourse(list: AcademicReviewList): Course | null {
  return curriculum.courses.find((course) => course.id === list.courseId)
    ?? curriculum.courses.find((course) =>
      course.code === list.courseCode && course.curriculumVersionId === list.curriculumVersionId,
    )
    ?? null
}

function versionLabel(course: Course): string {
  return curriculum.visibleVersions.find((version) => version.id === course.curriculumVersionId)?.code
    ?? course.curriculumVersionId
}

function courseYearLabel(course: Course): string {
  return yearLevelLabel(course.yearLevel as YearLevel)
}

const subjectVersionOrder = computed(() => new Map(
  curriculum.visibleVersions.map((version, index) => [version.id, index]),
))

const filteredCourses = computed(() => {
  const query = subjectQuery.value.trim().toLowerCase()
  return curriculum.courses
    .filter((course) =>
      !query
      || course.code.toLowerCase().includes(query)
      || course.title.toLowerCase().includes(query)
      || versionLabel(course).toLowerCase().includes(query),
    )
    .sort((a, b) =>
      (subjectVersionOrder.value.get(a.curriculumVersionId) ?? 99)
      - (subjectVersionOrder.value.get(b.curriculumVersionId) ?? 99)
      || a.code.localeCompare(b.code),
    )
})

function countsFor(list: AcademicReviewList) {
  return reviewStudentCounts(list)
}

function statusBadge(status: ReviewStatus): string {
  return {
    DRAFT: 'badge--muted',
    APPROVED: 'badge--success',
    SCHEDULED: 'badge--accent',
    CLOSED: 'badge--muted',
  }[status]
}

function typeBadge(type: ReviewType): string {
  if (type === 'retake') return 'badge--danger'
  if (type === 'advance') return 'badge--accent'
  return 'badge--muted'
}

function listTypeBadge(list: AcademicReviewList): string {
  return list.tutorialGroup ? 'badge--accent' : typeBadge(list.type)
}

const defaultQuorum = computed(() => settings.settings.reviewQuorum ?? 10)

function quorumFor(list: AcademicReviewList): number {
  return reviewQuorumFor(list, defaultQuorum.value)
}

function belowQuorum(list: AcademicReviewList): boolean {
  return reviewBelowQuorum(list, defaultQuorum.value)
}

function isRejected(list: AcademicReviewList): boolean {
  return reviewIsRejected(list)
}

function listStatusLabel(list: AcademicReviewList): string {
  return reviewDecisionLabel(list)
}

function listStatusBadge(list: AcademicReviewList): string {
  return isRejected(list) ? 'badge--danger' : statusBadge(list.status)
}

function reviewNextAction(list: AcademicReviewList): string {
  if (list.status === 'CLOSED' || list.status === 'SCHEDULED') return 'View details'
  if (list.status === 'APPROVED') return 'Mark scheduled'
  return countsFor(list).candidates ? 'Review students' : 'Review approval'
}

function studentStatusLabel(status: ReviewStudentStatus): string {
  return {
    CANDIDATE: 'Candidate',
    CONFIRMED: 'Confirmed',
    REMOVED: 'Removed',
  }[status]
}

function studentStatusBadge(status: ReviewStudentStatus): string {
  return {
    CANDIDATE: 'badge--muted',
    CONFIRMED: 'badge--success',
    REMOVED: 'badge--danger',
  }[status]
}

function formatDate(value: unknown): string {
  if (!value) return '—'
  if (value instanceof Date) return value.toLocaleDateString()
  if (typeof value === 'string') {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString()
  }
  if (typeof value === 'object' && 'toDate' in value && typeof value.toDate === 'function') {
    return value.toDate().toLocaleDateString()
  }
  return '—'
}

function timestampIso(value: unknown): string {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'object' && 'toDate' in value) {
    const date = (value as { toDate: () => Date }).toDate()
    return date instanceof Date ? date.toISOString() : ''
  }
  return ''
}

// ---------------------------------------------------------------------------
// Filters and summaries
// ---------------------------------------------------------------------------

const listTermOptions = computed(() => {
  const values = new Set<string>()
  review.lists.forEach((list) => values.add(list.term))
  terms.value.forEach((term) => values.add(term.label))
  requestedTerms.value.forEach((term) => values.add(term.label))
  return [...values].sort()
})

const filteredLists = computed(() => {
  const query = search.value.trim().toLowerCase()
  return review.lists
    .filter((list) => {
      if (activeTab.value === 'closed') {
        if (list.status !== 'CLOSED') return false
      } else {
        if (list.status === 'CLOSED') return false
        if (activeTab.value === 'tutorial') {
          if (!list.tutorialGroup) return false
        } else if (activeTab.value === 'requested') {
          if (list.type !== 'requested') return false
        }
        if (statusFilter.value !== 'ALL' && list.status !== statusFilter.value) return false
      }
      if (termFilter.value !== 'ALL' && list.term !== termFilter.value) return false
      if (yearFilter.value !== 'ALL') {
        const course = listCourse(list)
        if (!course || course.yearLevel !== yearFilter.value) return false
      }
      if (query) {
        const students = list.students.map((entry) => studentName(entry.studentId)).join(' ').toLowerCase()
        if (!list.courseCode.toLowerCase().includes(query)
          && !list.courseTitle.toLowerCase().includes(query)
          && !students.includes(query)) return false
      }
      return true
    })
    .sort((a, b) => a.courseCode.localeCompare(b.courseCode) || a.term.localeCompare(b.term))
})

const openLists = computed(() => review.lists.filter((list) =>
  list.status === 'DRAFT' || list.status === 'APPROVED',
))
const approvedLists = computed(() => review.lists.filter((list) =>
  list.status === 'APPROVED' || list.status === 'SCHEDULED',
))
const tutorialGroups = computed(() => review.lists.filter((list) => list.tutorialGroup && list.status !== 'CLOSED'))
const requestedOpenCount = computed(() => review.lists.filter((list) => list.type === 'requested' && list.status !== 'CLOSED').length)
const coveredStudents = computed(() => new Set(
  review.lists
    .filter((list) => list.status !== 'CLOSED')
    .flatMap((list) =>
      list.students.filter((entry) => entry.status !== 'REMOVED').map((entry) => entry.studentId),
    ),
).size)

// ---------------------------------------------------------------------------
// Student view
// ---------------------------------------------------------------------------

const studentScope = computed(() => curriculum.students.filter((student) =>
  failedSubjectsForStudent(student).length > 0
  || review.lists.some((list) =>
    list.status !== 'CLOSED'
    && list.students.some((entry) => entry.studentId === student.studentId && entry.status !== 'REMOVED'),
  ),
))

const studentRows = computed(() => {
  const query = search.value.trim().toLowerCase()
  return studentScope.value
    .filter((student) => {
      if (yearFilter.value === 'ALL') return true
      return yearLevelFromEntry(student.entryYear, settings.settings.currentAcademicYear) === yearFilter.value
    })
    .map((student) => {
      const versionCourses = curriculum.coursesByVersionId.get(student.curriculumVersionId) ?? []
      const courseByCode = new Map(versionCourses.map((course) => [course.code, course]))
      const latestByCode = new Map(latestAttempts(student.grades).map((grade) => [grade.courseCode, grade]))

      const failed: StudentFailedSubject[] = failedSubjectsForStudent(student)
        .map((item) => ({
          ...item,
          title: courseByCode.get(item.code)?.title ?? item.code,
          term: latestByCode.get(item.code)?.term ?? '—',
        }))
        .sort((a, b) => a.code.localeCompare(b.code))

      const listsFor = review.lists.filter((list) =>
        list.status !== 'CLOSED'
        && list.students.some((entry) => entry.studentId === student.studentId && entry.status !== 'REMOVED'),
      )
      const toReviewMembership = (list: AcademicReviewList): StudentReviewMembership => {
        const entry = list.students.find((item) =>
          item.studentId === student.studentId && item.status !== 'REMOVED',
        )
        return {
          id: list.id,
          courseCode: list.courseCode,
          courseTitle: list.courseTitle || courseByCode.get(list.courseCode)?.title || list.courseCode,
          term: list.term,
          listStatus: list.status,
          membershipStatus: entry?.status ?? 'CANDIDATE',
        }
      }
      const sortReviewItems = (a: StudentReviewMembership, b: StudentReviewMembership) =>
        a.courseCode.localeCompare(b.courseCode) || a.term.localeCompare(b.term)
      const requestedLists = listsFor
        .filter((list) => list.type === 'requested')
        .map(toReviewMembership)
        .sort(sortReviewItems)
      const tutorial = listsFor
        .filter((list) => list.tutorialGroup)
        .map(toReviewMembership)
        .sort(sortReviewItems)

      const signals = studentSignals(
        student,
        versionCourses,
        settings.settings.currentAcademicYear,
        settings.settings.defaultTerm,
      )
      const toBlockedCourses = (codes: string[]): StudentBlockedCourse[] =>
        [...new Set(codes)]
          .map((code) => ({ code, title: courseByCode.get(code)?.title ?? code }))
          .sort((a, b) => a.code.localeCompare(b.code))

      return {
        student,
        yearLabel: studentYear(student),
        curriculumCode: versionCodeForStudent(student),
        overstaying: isOverstaying(student.entryYear, settings.settings.currentAcademicYear),
        failed,
        requestedLists,
        tutorial,
        blockedNext: toBlockedCourses(signals.nextBlockedCodes),
        blockedOverall: toBlockedCourses(signals.totalBlockedCodes),
      }
    })
    .filter((row) => {
      if (!query) return true
      const haystack = [
        row.student.name,
        row.student.studentId,
        row.curriculumCode,
        ...row.failed.flatMap((item) => [item.code, item.title]),
        ...row.requestedLists.flatMap((item) => [item.courseCode, item.courseTitle]),
        ...row.tutorial.flatMap((item) => [item.courseCode, item.courseTitle]),
        ...row.blockedNext.flatMap((item) => [item.code, item.title]),
        ...row.blockedOverall.flatMap((item) => [item.code, item.title]),
      ]
      return haystack.some((value) => value.toLowerCase().includes(query))
    })
    .sort((a, b) =>
      b.failed.length - a.failed.length
      || a.student.studentId.localeCompare(b.student.studentId),
    )
})

function tabCount(tab: Tab): number {
  if (tab === 'requested') return requestedOpenCount.value
  if (tab === 'tutorial') return tutorialGroups.value.length
  if (tab === 'students') return studentScope.value.length
  return review.lists.filter((list) => list.status === 'CLOSED').length
}

// ---------------------------------------------------------------------------
// Create list
// ---------------------------------------------------------------------------

const draft = reactive({
  courseId: '',
  type: 'requested' as ReviewType,
  termKey: '',
  tutorialGroup: false,
  reason: '',
  professorNote: '',
})

const typeChoice = computed<ReviewTypeChoice>({
  get: () => draft.type === 'retake' && draft.tutorialGroup ? 'tutorial' : 'requested',
  set: (value) => {
    if (value === 'tutorial') {
      draft.type = 'retake'
      draft.tutorialGroup = true
    } else {
      draft.type = 'requested'
      draft.tutorialGroup = false
    }
  },
})

const selectedCourse = computed(() => curriculum.courses.find((course) => course.id === draft.courseId) ?? null)
const availableTerms = computed(() => termsForType(draft.type))
const draftTerm = computed(() => reviewTermFromKey(availableTerms.value, draft.termKey))
const focusStudent = computed(() => focusStudentId.value ? studentFor(focusStudentId.value) : null)

function targetConflictForStudent(studentId: string) {
  const course = selectedCourse.value
  const term = draftTerm.value
  if (!course || !term) return null
  return review.conflictingActiveListForStudent(
    studentId,
    course.code,
    term.academicYear,
    term.semester,
  )
}

function conflictReason(conflict: AcademicReviewList): string {
  return `Already in the ${reviewListTypeLabel(conflict)} list for this subject and term.`
}

const draftCandidates = computed(() => {
  const course = selectedCourse.value
  if (!course) return []
  const candidates = candidateStudentsForCourse(
    course,
    curriculum.students,
    settings.settings.currentAcademicYear,
    settings.settings.defaultTerm,
    draft.type,
  )
  if (!draftTerm.value) return candidates
  const term = draftTerm.value
  return candidates.filter((candidate) => !review.conflictingActiveListForStudent(
    candidate.student.studentId,
    course.code,
    term.academicYear,
    term.semester,
  ))
})
const draftExisting = computed(() => {
  if (!selectedCourse.value || !draftTerm.value) return null
  return review.listForCourseTermType(
    selectedCourse.value.id,
    draft.type,
    draftTerm.value.academicYear,
    draftTerm.value.semester,
    draft.tutorialGroup,
  )
})

function selectSubject(course: Course) {
  draft.courseId = course.id
  subjectQuery.value = ''
  subjectOpen.value = false
  error.value = ''
  selectedStudentIds.value = []
  studentQuery.value = ''
}

function clearSubject() {
  draft.courseId = ''
  selectedStudentIds.value = []
  studentQuery.value = ''
  subjectQuery.value = ''
  subjectOpen.value = true
}

const draftCandidateByStudentId = computed(() => new Map(
  draftCandidates.value.map((candidate) => [candidate.student.studentId, candidate]),
))

const selectedCandidates = computed<ReviewCandidate[]>(() =>
  selectedStudentIds.value
    .map((studentId) => draftCandidateByStudentId.value.get(studentId))
    .filter((candidate): candidate is ReviewCandidate => Boolean(candidate)),
)

function isStudentSelected(studentId: string): boolean {
  return selectedStudentIds.value.includes(studentId)
}

function toggleStudent(studentId: string, checked: boolean) {
  if (checked) {
    if (!selectedStudentIds.value.includes(studentId)) selectedStudentIds.value.push(studentId)
  } else {
    selectedStudentIds.value = selectedStudentIds.value.filter((id) => id !== studentId)
  }
}

function onStudentCheck(studentId: string, event: Event) {
  toggleStudent(studentId, (event.target as HTMLInputElement).checked)
}

function selectAllEligible() {
  selectedStudentIds.value = draftCandidates.value.map((candidate) => candidate.student.studentId)
}

function clearSelected() {
  selectedStudentIds.value = []
}

const eligibleSearchRows = computed(() => {
  const query = studentQuery.value.trim().toLowerCase()
  const courseVersionId = selectedCourse.value?.curriculumVersionId
  return draftCandidates.value
    .filter((candidate) =>
      !query
      || candidate.student.name.toLowerCase().includes(query)
      || candidate.student.studentId.toLowerCase().includes(query),
    )
    .map((candidate) => ({
      student: candidate.student,
      failedGrade: candidate.failedGrade,
      warning: candidate.warning,
      selected: selectedStudentIds.value.includes(candidate.student.studentId),
      curriculumCode: versionCodeForStudent(candidate.student),
      differentCurriculum: Boolean(courseVersionId && candidate.student.curriculumVersionId !== courseVersionId),
    }))
    .sort((a, b) =>
      Number(b.failedGrade !== undefined) - Number(a.failedGrade !== undefined)
      || a.student.name.localeCompare(b.student.name),
    )
})

const ineligibleSearchRows = computed(() => {
  const query = studentQuery.value.trim().toLowerCase()
  const course = selectedCourse.value
  if (!query || !course) return []
  const eligibleIds = new Set(draftCandidates.value.map((candidate) => candidate.student.studentId))
  return curriculum.students
    .filter((student) => !eligibleIds.has(student.studentId))
    .filter((student) =>
      student.name.toLowerCase().includes(query)
      || student.studentId.toLowerCase().includes(query),
    )
    .map((student) => {
      const eligibility = reviewEligibilityForStudent(
        student,
        course,
        settings.settings.currentAcademicYear,
        settings.settings.defaultTerm,
        draft.type,
      )
      const conflict = targetConflictForStudent(student.studentId)
      return {
        student,
        curriculumCode: versionCodeForStudent(student),
        eligibility: conflict
          ? { eligible: false, reason: conflictReason(conflict) }
          : eligibility,
      }
    })
    .sort((a, b) => a.student.name.localeCompare(b.student.name))
})

const selectedDifferentCurriculumCount = computed(() => {
  const courseVersionId = selectedCourse.value?.curriculumVersionId
  if (!courseVersionId) return 0
  return selectedCandidates.value.filter((candidate) =>
    candidate.student.curriculumVersionId !== courseVersionId,
  ).length
})

watch(
  [() => draft.type, () => draft.tutorialGroup, () => draft.termKey],
  () => {
    const eligibleIds = new Set(draftCandidates.value.map((candidate) => candidate.student.studentId))
    selectedStudentIds.value = selectedStudentIds.value.filter((id) => eligibleIds.has(id))
  },
)

watch(
  [() => createOpen.value, () => focusStudentId.value, () => draftCandidates.value],
  ([open, focusId, candidates]) => {
    if (!open || !focusId || focusSelectionApplied.value) return
    if (candidates.some((candidate) => candidate.student.studentId === focusId)) {
      selectedStudentIds.value = [focusId]
      focusSelectionApplied.value = true
    }
  },
)

watch(() => [draft.type, draft.tutorialGroup], ([type]) => {
  if (type !== 'retake') draft.tutorialGroup = false
  const options = termsForType(type as ReviewType)
  if (!options.some((term) => reviewTermKey(term) === draft.termKey)) {
    draft.termKey = options[0] ? reviewTermKey(options[0]) : ''
  }
})

watch(activeTab, (tab) => {
  if (tab === 'closed' || tab === 'students') statusFilter.value = 'ALL'
  rejectOpen.value = false
  rejectReason.value = ''
  expandedStudentId.value = ''
})

watch(detailId, () => {
  rejectOpen.value = false
  rejectReason.value = ''
})

function resetCreateDraft() {
  draft.courseId = ''
  draft.type = 'requested'
  draft.termKey = termsForType('requested')[0] ? reviewTermKey(termsForType('requested')[0]!) : ''
  draft.tutorialGroup = false
  draft.reason = ''
  draft.professorNote = ''
  focusStudentId.value = ''
  focusSelectionApplied.value = false
  subjectQuery.value = ''
  subjectOpen.value = false
  selectedStudentIds.value = []
  studentQuery.value = ''
}

function normalizeCreateType(value: unknown): ReviewTypeChoice {
  return value === 'tutorial' || value === 'retake' ? 'tutorial' : 'requested'
}

function openCreate(prefill?: { code?: string; type?: ReviewTypeChoice; studentId?: string; studentIds?: string[]; versionId?: string; semester?: number }) {
  error.value = ''
  notice.value = ''
  resetCreateDraft()
  if (prefill?.type === 'tutorial') {
    draft.type = 'retake'
    draft.tutorialGroup = true
  } else {
    draft.type = 'requested'
    draft.tutorialGroup = false
  }
  if (prefill?.studentId) focusStudentId.value = prefill.studentId
  const options = termsForType(draft.type)
  const preferredTerm = prefill?.semester
    ? options.find((term) => term.semester === prefill.semester)
    : undefined
  draft.termKey = preferredTerm
    ? reviewTermKey(preferredTerm)
    : options[0] ? reviewTermKey(options[0]) : ''
  if (prefill?.code) {
    const focus = prefill.studentId ? studentFor(prefill.studentId) : null
    const versionId = prefill.versionId ?? focus?.curriculumVersionId ?? curriculum.selectedVersion?.id
    const course = curriculum.courses.find((entry) =>
      entry.code === prefill.code && entry.curriculumVersionId === versionId,
    ) ?? curriculum.courses.find((entry) => entry.code === prefill.code)
    if (course) draft.courseId = course.id
  }
  if (draftExisting.value) {
    detailId.value = draftExisting.value.id
    createOpen.value = false
    notice.value = `Opened the existing ${reviewListTypeLabel(draftExisting.value)} list for ${draftExisting.value.courseCode}.`
    return
  }
  if (prefill?.studentId && draftCandidates.value.some((candidate) => candidate.student.studentId === prefill.studentId)) {
    selectedStudentIds.value = [prefill.studentId]
    focusSelectionApplied.value = true
  } else if (prefill?.studentIds?.length) {
    const requestedIds = new Set(prefill.studentIds)
    selectedStudentIds.value = draftCandidates.value
      .filter((candidate) => requestedIds.has(candidate.student.studentId))
      .map((candidate) => candidate.student.studentId)
  }
  createOpen.value = true
}

function openCreateForActiveTab() {
  openCreate({ type: activeTab.value === 'tutorial' ? 'tutorial' : 'requested' })
}

function applyRoutePrefill() {
  const tab = route.query.tab
  if (typeof tab === 'string') {
    const mappedTab: Tab | null = tab === 'retake' ? 'tutorial'
      : tab === 'advance' ? 'requested'
        : tab === 'requested' || tab === 'tutorial' || tab === 'students' || tab === 'closed'
          ? tab
          : null
    if (mappedTab) activeTab.value = mappedTab
  }
  const code = route.query.course
  if (typeof code === 'string' && code) {
    const semesterRaw = route.query.semester
    const semester = typeof semesterRaw === 'string' && ['1', '2', '3'].includes(semesterRaw)
      ? Number(semesterRaw)
      : undefined
    openCreate({
      code,
      type: normalizeCreateType(route.query.type),
      studentId: typeof route.query.student === 'string' ? route.query.student : undefined,
      studentIds: typeof route.query.students === 'string'
        ? route.query.students.split(',').map((studentId) => studentId.trim()).filter(Boolean)
        : undefined,
      versionId: typeof route.query.version === 'string' ? route.query.version : undefined,
      semester,
    })
  }
}

async function submitCreate() {
  error.value = ''
  if (!selectedCourse.value || !draftTerm.value) {
    error.value = 'Select a subject and term.'
    return
  }
  if (draft.type === 'requested' && !draft.reason.trim()) {
    error.value = 'Enter a reason explaining why this subject needs to be opened.'
    return
  }
  if (draftExisting.value) {
    detailId.value = draftExisting.value.id
    createOpen.value = false
    notice.value = `Opened the existing ${reviewListTypeLabel(draftExisting.value)} list for ${selectedCourse.value.code}.`
    return
  }
  if (!selectedCandidates.value.length) {
    error.value = 'Select at least one eligible student for this list.'
    return
  }
  const list = await review.createList({
    course: selectedCourse.value,
    type: draft.type,
    term: draftTerm.value,
    candidates: selectedCandidates.value,
    tutorialGroup: draft.tutorialGroup,
    reason: draft.reason,
    professorNote: draft.professorNote,
    actorId: auth.user?.uid ?? 'admin',
  })
  if (!list) {
    error.value = review.error || 'Could not create this review list in Realtime Database.'
    return
  }
  createOpen.value = false
  detailId.value = list.id
  notice.value = `Draft created for ${list.courseCode} (${list.term}). Review and confirm the students.`
}

// ---------------------------------------------------------------------------
// Detail
// ---------------------------------------------------------------------------

const detailList = computed(() => review.lists.find((list) => list.id === detailId.value) ?? null)
const detailCourse = computed(() => detailList.value ? listCourse(detailList.value) : null)

function studentDiffersFromList(studentId: string): boolean {
  const student = studentFor(studentId)
  return Boolean(student && detailList.value && student.curriculumVersionId !== detailList.value.curriculumVersionId)
}
const detailCounts = computed(() => detailList.value
  ? reviewStudentCounts(detailList.value)
  : { confirmed: 0, candidates: 0, removed: 0, total: 0 })
const detailPrereqRows = computed(() => {
  const list = detailList.value
  const course = detailCourse.value
  if (!list || !course || list.type !== 'requested') return []
  const confirmedStudents = list.students
    .filter((entry) => entry.status === 'CONFIRMED')
    .map((entry) => studentFor(entry.studentId))
    .filter((student): student is Student => Boolean(student))
  return course.prerequisites.map((code) => ({
    code,
    passedByAll: confirmedStudents.length > 0 && confirmedStudents.every((student) =>
      latestAttempts(student.grades).some((grade) => grade.courseCode === code && isPassed(grade)),
    ),
  }))
})
const canEdit = computed(() => detailList.value?.status === 'DRAFT')
const detailDraft = reactive({
  reason: '',
  professorNote: '',
  tutorialGroup: false,
  quorumOverrideReason: '',
})

const detailQuorum = computed(() => detailList.value ? quorumFor(detailList.value) : 0)
const detailBelowQuorum = computed(() => detailList.value ? belowQuorum(detailList.value) : false)

watch(detailList, (list) => {
  if (!list) return
  detailDraft.reason = list.reason ?? ''
  detailDraft.professorNote = list.professorNote ?? ''
  detailDraft.tutorialGroup = list.tutorialGroup
  detailDraft.quorumOverrideReason = list.quorumOverrideReason ?? ''
  detailStudentQuery.value = ''
  rejectOpen.value = false
  rejectReason.value = ''
}, { immediate: true })

function failedCourseGrade(student: Student, courseCode: string): { grade: number | 'INC'; term: string } | undefined {
  const normalized = normalizeCode(courseCode)
  const latest = latestAttempts(student.grades).find(
    (entry) => normalizeCode(entry.courseCode) === normalized,
  )
  if (!latest) return undefined
  if (isFailed(latest)) return { grade: 5, term: latest.term }
  if (latest.grade === 'INC') return { grade: 'INC', term: latest.term }
  return undefined
}

const detailStudentCandidates = computed(() => {
  const list = detailList.value
  const course = detailCourse.value
  if (!list || !course) return []
  const existing = new Set(list.students.map((entry) => entry.studentId))
  return curriculum.students
    .filter((student) => !existing.has(student.studentId))
    .map((student) => {
      const eligibility = reviewEligibilityForStudent(
        student,
        course,
        settings.settings.currentAcademicYear,
        settings.settings.defaultTerm,
        list.type,
      )
      const conflict = review.conflictingActiveListForStudent(
        student.studentId,
        list.courseCode,
        list.termAcademicYear,
        list.termSemester,
        list.id,
      )
      const failed = failedCourseGrade(student, course.code)
      return {
        student,
        eligibility: conflict
          ? { eligible: false, reason: conflictReason(conflict) }
          : eligibility,
        failedGrade: failed?.grade,
        failedTerm: failed?.term,
        recommended: Boolean(failed),
        curriculumCode: versionCodeForStudent(student),
        differentCurriculum: student.curriculumVersionId !== course.curriculumVersionId,
      }
    })
})

const detailStudentRows = computed(() => {
  const query = detailStudentQuery.value.trim().toLowerCase()
  return detailStudentCandidates.value.filter((row) =>
    !query
    || row.student.name.toLowerCase().includes(query)
    || row.student.studentId.toLowerCase().includes(query),
  )
})

function sortDetailRows<T extends { student: Student; eligibility: { eligible: boolean } }>(rows: T[]): T[] {
  return [...rows].sort((a, b) =>
    Number(b.eligibility.eligible) - Number(a.eligibility.eligible)
    || a.student.name.localeCompare(b.student.name),
  )
}

const recommendedStudentRows = computed(() =>
  sortDetailRows(detailStudentRows.value.filter((row) => row.recommended)),
)
const otherStudentRows = computed(() =>
  sortDetailRows(detailStudentRows.value.filter((row) => !row.recommended)),
)
const showOtherStudentRows = computed(() => {
  const list = detailList.value
  return Boolean(list && !(list.type === 'retake' && list.tutorialGroup))
})
const detailEmptyMessage = computed(() => {
  if (detailStudentQuery.value.trim()) return 'No students match this search.'
  if (detailList.value?.tutorialGroup) return 'No students have a failing/INC grade in this subject.'
  return 'No students are available to add to this list.'
})

function deliveryChangeErrors(list: AcademicReviewList, targetTutorialGroup: boolean): string[] {
  const errors: string[] = []
  if (targetTutorialGroup === list.tutorialGroup) return errors
  if (list.type !== 'retake') {
    errors.push('Tutorial delivery applies to tutorial lists only.')
    return errors
  }

  const duplicate = review.listForCourseTermType(
    list.courseId,
    list.type,
    list.termAcademicYear,
    list.termSemester,
    targetTutorialGroup,
    list.id,
  )
  if (duplicate) {
    errors.push(`A ${targetTutorialGroup ? 'tutorial group' : 'regular retake list'} already exists for this subject and term.`)
    return errors
  }

  for (const entry of list.students) {
    if (entry.status === 'REMOVED') continue
    const conflict = review.conflictingListForStudent(
      entry.studentId,
      list.courseCode,
      list.type,
      list.termAcademicYear,
      list.termSemester,
      targetTutorialGroup,
      list.id,
    )
    if (conflict) {
      errors.push(`${studentName(entry.studentId)} is already in the ${conflict.tutorialGroup ? 'tutorial group' : 'regular retake list'} for this subject and term.`)
    }
  }
  return errors
}

function openDetail(id: string) {
  detailId.value = id
  error.value = ''
  notice.value = ''
  rejectOpen.value = false
  rejectReason.value = ''
}

async function saveDetail() {
  const list = detailList.value
  if (!list || !canEdit.value) return
  const actor = auth.user?.uid ?? 'admin'
  const targetTutorialGroup = detailDraft.tutorialGroup
  const deliveryErrors = deliveryChangeErrors(list, targetTutorialGroup)
  if (deliveryErrors.length) {
    error.value = deliveryErrors[0] + (deliveryErrors.length > 1 ? ` (+${deliveryErrors.length - 1} more)` : '')
    return
  }
  error.value = ''
  const saved = await review.updateList(list.id, {
    reason: detailDraft.reason,
    professorNote: detailDraft.professorNote,
    quorumOverrideReason: detailDraft.quorumOverrideReason,
  }, actor)
  if (!saved) {
    error.value = review.error || 'Could not save these review notes.'
    return
  }
  if (targetTutorialGroup !== list.tutorialGroup) {
    const changed = await review.setTutorialGroup(list.id, targetTutorialGroup, actor)
    if (!changed) {
      error.value = review.error || 'Could not change the delivery.'
      return
    }
  }
  notice.value = 'Review notes saved.'
}

async function addCandidate(studentId: string) {
  if (!detailList.value || !studentId) return
  const row = detailStudentCandidates.value.find((entry) => entry.student.studentId === studentId)
  if (!row?.eligibility.eligible) return
  error.value = ''
  const ok = await review.addStudent(
    detailList.value.id,
    row.student.studentId,
    row.eligibility.failedGrade,
    auth.user?.uid ?? 'admin',
  )
  if (ok) {
    notice.value = `${row.student.name} added to the list.`
    detailStudentQuery.value = ''
  } else {
    error.value = review.error || 'Could not add this student. The list may no longer be editable.'
  }
}

async function confirmStudent(studentId: string) {
  if (!detailList.value) return
  error.value = ''
  if (!(await review.setStudentStatus(detailList.value.id, studentId, 'CONFIRMED', auth.user?.uid ?? 'admin'))) {
    error.value = review.error || 'Could not confirm this student.'
  }
}

async function removeStudent(studentId: string) {
  if (!detailList.value) return
  error.value = ''
  if (!(await review.setStudentStatus(detailList.value.id, studentId, 'REMOVED', auth.user?.uid ?? 'admin'))) {
    error.value = review.error || 'Could not remove this student.'
  }
}

async function restoreStudent(studentId: string) {
  if (!detailList.value) return
  error.value = ''
  if (!(await review.setStudentStatus(detailList.value.id, studentId, 'CANDIDATE', auth.user?.uid ?? 'admin'))) {
    error.value = review.error || 'Could not restore this student.'
  }
}

async function approveDetail() {
  const list = detailList.value
  if (!list) return
  error.value = ''
  const actor = auth.user?.uid ?? 'admin'
  const targetTutorialGroup = detailDraft.tutorialGroup
  const deliveryErrors = deliveryChangeErrors(list, targetTutorialGroup)
  if (deliveryErrors.length) {
    error.value = deliveryErrors[0] + (deliveryErrors.length > 1 ? ` (+${deliveryErrors.length - 1} more)` : '')
    return
  }
  if (targetTutorialGroup !== list.tutorialGroup) {
    const changed = await review.setTutorialGroup(list.id, targetTutorialGroup, actor)
    if (!changed) {
      error.value = review.error || 'Could not change the delivery.'
      return
    }
  }
  const errors = validateReviewList(
    list,
    curriculum.courses,
    curriculum.students,
    settings.settings.currentAcademicYear,
    settings.settings.defaultTerm,
  )
  if (errors.length) {
    error.value = errors[0] + (errors.length > 1 ? ` (+${errors.length - 1} more)` : '')
    return
  }

  const quorum = list.tutorialGroup ? 0 : quorumFor(list)
  const below = quorum > 0 && detailCounts.value.confirmed < quorum
  if (below && !detailDraft.quorumOverrideReason.trim()) {
    error.value = `This list is below the ${quorum}-student quorum. Add an override reason or reject the subject.`
    return
  }

  if (await review.approveList(list.id, actor, {
    quorum,
    overrideReason: detailDraft.quorumOverrideReason,
  })) {
    notice.value = below
      ? `${list.courseCode} review list approved with a quorum override.`
      : `${list.courseCode} review list approved.`
  } else {
    error.value = review.error || 'Could not approve this list.'
  }
}

async function scheduleDetail() {
  if (!detailList.value) return
  error.value = ''
  const code = detailList.value.courseCode
  if (await review.scheduleList(detailList.value.id, auth.user?.uid ?? 'admin')) {
    notice.value = `${code} marked as scheduled.`
  } else {
    error.value = review.error || 'Could not mark this list as scheduled.'
  }
}

function startReject() {
  const list = detailList.value
  if (!list) return
  error.value = ''
  const quorum = quorumFor(list)
  rejectReason.value = !list.tutorialGroup && detailCounts.value.confirmed < quorum
    ? `Below the ${quorum}-student quorum.`
    : ''
  rejectOpen.value = true
}

function cancelReject() {
  rejectOpen.value = false
  rejectReason.value = ''
}

async function confirmReject() {
  const list = detailList.value
  if (!list) return
  error.value = ''
  const reason = rejectReason.value.trim()
  if (!reason) {
    error.value = 'Enter a reason for rejecting this subject.'
    return
  }
  const code = list.courseCode
  if (!(await review.rejectList(list.id, reason, auth.user?.uid ?? 'admin', { quorum: quorumFor(list) }))) {
    error.value = review.error || 'Could not reject this list.'
    return
  }
  rejectOpen.value = false
  rejectReason.value = ''
  detailId.value = ''
  activeTab.value = 'closed'
  notice.value = `${code} rejected and moved to Closed.`
}

async function reopenDetail() {
  const list = detailList.value
  if (!list) return
  error.value = ''
  if (!list.tutorialGroup && (list.type === 'retake' || list.type === 'advance')) {
    error.value = 'Legacy Retake and Advance lists are archived and cannot be reopened. Create a Tutorial or Requested list instead.'
    return
  }
  const code = list.courseCode
  const label = reviewListTypeLabel(list)
  const confirmed = window.confirm(
    `Edit ${label} ${code}? This returns the list to Draft, clears its approval or decision, increments the revision, and unlocks adding or removing students.`,
  )
  if (!confirmed) return
  const targetTab: Tab = list.tutorialGroup ? 'tutorial' : 'requested'
  if (await review.reopenList(list.id, auth.user?.uid ?? 'admin')) {
    activeTab.value = targetTab
    detailDraft.quorumOverrideReason = ''
    notice.value = `${code} reopened as a draft (revision ${list.revision ?? 1}).`
    error.value = ''
  } else {
    error.value = review.error || 'Could not reopen this list.'
  }
}

async function deleteDetail() {
  const list = detailList.value
  if (!list) return
  if (!window.confirm(`Delete the ${list.courseCode} review list?`)) return
  error.value = ''
  const deleted = await review.deleteList(list.id, auth.user?.uid ?? 'admin')
  if (deleted) {
    detailId.value = ''
    notice.value = 'Review list deleted.'
  } else {
    error.value = review.error || 'Could not delete this review list.'
  }
}

// ---------------------------------------------------------------------------
// Export and routing
// ---------------------------------------------------------------------------

function csvCell(value: string | number): string {
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function downloadCsv(filename: string, rows: Array<Array<string | number>>) {
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function exportStudentCsv() {
  const rows: Array<Array<string | number>> = [
    [
      'student_id', 'student_name', 'year_level', 'curriculum', 'standing',
      'failed_inc_subjects', 'requested_lists', 'tutorial_groups',
      'blocked_next_semester', 'blocked_overall',
    ],
    ...studentRows.value.map((row) => [
      row.student.studentId,
      row.student.name,
      row.overstaying ? `${row.yearLabel} (Overstaying)` : row.yearLabel,
      row.curriculumCode,
      row.student.standing,
      row.failed.map((item) => `${item.code} | ${item.title} | ${reviewGradeLabel(item.grade)}`).join('; '),
      row.requestedLists.map((item) =>
        `${item.courseCode} | ${item.courseTitle} | ${reviewStatusLabel(item.listStatus)} | ${studentStatusLabel(item.membershipStatus)} | ${item.term}`,
      ).join('; '),
      row.tutorial.map((item) =>
        `${item.courseCode} | ${item.courseTitle} | ${reviewStatusLabel(item.listStatus)} | ${studentStatusLabel(item.membershipStatus)} | ${item.term}`,
      ).join('; '),
      row.blockedNext.map((item) => `${item.code} | ${item.title}`).join('; '),
      row.blockedOverall.map((item) => `${item.code} | ${item.title}`).join('; '),
    ]),
  ]
  downloadCsv('academic-review-students.csv', rows)
}

function exportCsv() {
  if (activeTab.value === 'students') {
    exportStudentCsv()
    return
  }
  const rows: Array<Array<string | number>> = [
    [
      'course_code', 'course_title', 'type', 'delivery', 'term', 'list_status',
      'quorum_required', 'quorum_override_reason', 'decision', 'rejection_reason', 'rejected_at',
      'student_id', 'student_name', 'year_level', 'failed_grade', 'student_status', 'note',
    ],
    ...filteredLists.value.flatMap((list) => list.students.map((entry) => {
      const student = studentFor(entry.studentId)
      return [
        list.courseCode,
        list.courseTitle,
        reviewListTypeLabel(list),
        list.tutorialGroup ? 'Tutorial' : 'Regular',
        list.term,
        reviewStatusLabel(list.status),
        list.tutorialGroup ? '' : String(quorumFor(list)),
        list.quorumOverrideReason ?? '',
        reviewDecisionLabel(list),
        list.rejectionReason ?? '',
        timestampIso(list.rejectedAt),
        entry.studentId,
        student?.name ?? entry.studentId,
        student ? studentYear(student) : '',
        entry.failedGrade !== undefined ? reviewGradeLabel(entry.failedGrade) : '',
        studentStatusLabel(entry.status),
        entry.note ?? '',
      ]
    })),
  ]
  downloadCsv('academic-review.csv', rows)
}

const studentFiltersActive = computed(() => Boolean(search.value.trim()) || yearFilter.value !== 'ALL')

function clearStudentFilters() {
  search.value = ''
  yearFilter.value = 'ALL'
}

function openStudent(studentId: string) {
  router.push({ name: 'roster', params: { studentId } })
}

function toggleStudentProof(studentId: string) {
  expandedStudentId.value = expandedStudentId.value === studentId ? '' : studentId
}

function closeSubjectPickerOnOutsideClick(event: MouseEvent) {
  if (!subjectPicker.value?.contains(event.target as Node)) subjectOpen.value = false
}

onMounted(() => {
  review.listen()
  applyRoutePrefill()
  document.addEventListener('click', closeSubjectPickerOnOutsideClick)
})

onUnmounted(() => {
  document.removeEventListener('click', closeSubjectPickerOnOutsideClick)
})

watch(
  () => [route.query.course, route.query.type, route.query.tab, route.query.student, route.query.students, route.query.version, route.query.semester],
  () => {
    if (route.query.course) applyRoutePrefill()
  },
)

watch(() => curriculum.courses.length, () => {
  if (route.query.course && !draft.courseId && createOpen.value) applyRoutePrefill()
})
</script>

<template>
  <div>
    <PageHeader
      eyebrow="Administrator review"
      title="Academic Review"
      subtitle="Professor-managed requested-to-open and tutorial lists."
    >
      <template #actions>
        <button
          v-if="auth.isAdmin"
          class="btn btn--secondary"
          type="button"
          :title="activeTab === 'students' ? 'Export visible students as CSV' : 'Export current list view as CSV'"
          @click="exportCsv"
        >
          <AppIcon name="download" :size="16" />
          {{ activeTab === 'students' ? 'Export students CSV' : 'Export lists CSV' }}
        </button>
        <button v-if="auth.isAdmin" class="btn btn--primary" @click="openCreateForActiveTab()">
          <AppIcon name="plus" :size="16" /> {{ createButtonLabel }}
        </button>
      </template>
    </PageHeader>

    <p v-if="notice" class="notice-success"><AppIcon name="check" :size="15" /> {{ notice }}</p>
    <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>
    <p v-if="review.error && review.error !== error && review.usingSeed" class="error" role="alert">
      <AppIcon name="alert" :size="14" /> {{ review.error }}
    </p>

    <div v-if="!auth.isAdmin" class="card empty-state">
      <AppIcon name="lock" :size="26" />
      <p>Administrator access is required for academic review lists.</p>
    </div>

    <template v-else>
      <div class="stats">
        <StatCard label="Open lists" :value="openLists.length" hint="Draft or approved" icon="file" accent="amber" />
        <StatCard label="Approved / scheduled" :value="approvedLists.length" hint="Approved or marked scheduled" icon="check" accent="mint" />
        <StatCard label="Requested openings" :value="requestedOpenCount" hint="Subjects requested to open" icon="file" accent="blue" />
        <StatCard label="Tutorial groups" :value="tutorialGroups.length" hint="Failed-subject retakes delivered as tutorials" icon="book" accent="blue" />
        <StatCard label="Students covered" :value="coveredStudents" hint="In an active review list" icon="users" accent="orange" />
      </div>

      <div class="toolbar">
        <input
          v-model="search"
          class="input toolbar__search"
          type="search"
          :placeholder="activeTab === 'students' ? 'Search student, ID, or subject' : 'Search subject or student'"
          :aria-label="activeTab === 'students' ? 'Search students by name, ID, or subject' : 'Search academic review lists'"
        />
        <select v-if="activeTab !== 'closed' && activeTab !== 'students'" v-model="statusFilter" class="input toolbar__filter" aria-label="Filter by status">
          <option value="ALL">All statuses</option>
          <option v-for="status in statusOptions" :key="status" :value="status">
            {{ reviewStatusLabel(status) }}
          </option>
        </select>
        <select v-if="activeTab !== 'students'" v-model="termFilter" class="input toolbar__filter" aria-label="Filter by term">
          <option value="ALL">All terms</option>
          <option v-for="term in listTermOptions" :key="term" :value="term">{{ term }}</option>
        </select>
        <select v-model="yearFilter" class="input toolbar__filter" aria-label="Filter by year level">
          <option value="ALL">All year levels</option>
          <option :value="1">1st year</option>
          <option :value="2">2nd year</option>
          <option :value="3">3rd year</option>
          <option :value="4">4th year</option>
        </select>
      </div>

      <TabsRoot v-model="activeTab" class="tabs" :class="tabDirection === 'idle' ? '' : `tabs--${tabDirection}`">
        <TabsList class="tabs__list" aria-label="Academic review sections" v-motion-indicator="tabIndicator">
          <TabsTrigger v-for="tab in listTabs" :key="tab.value" class="tabs__trigger" :value="tab.value">
            <AppIcon :name="tab.icon" :size="16" /> {{ tab.label }}
            <span class="tabs__count" :aria-label="`${tabCount(tab.value)} lists`">{{ tabCount(tab.value) }}</span>
          </TabsTrigger>
          <TabsTrigger class="tabs__trigger" value="students">
            <AppIcon name="users" :size="16" /> By student
            <span class="tabs__count" :aria-label="`${tabCount('students')} students`">{{ tabCount('students') }}</span>
          </TabsTrigger>
          <TabsTrigger class="tabs__trigger" value="closed">
            <AppIcon name="file" :size="16" /> Closed
            <span class="tabs__count" :aria-label="`${tabCount('closed')} lists`">{{ tabCount('closed') }}</span>
          </TabsTrigger>
        </TabsList>

        <div :key="activeTab" class="tab-guide">
          <AppIcon :name="activeTab === 'students' ? 'users' : activeTab === 'tutorial' ? 'book' : 'file'" :size="17" />
          <div>
            <strong>{{ activeTabGuide.title }}</strong>
            <p>{{ activeTabGuide.description }}</p>
          </div>
        </div>

        <TabsContent v-for="tab in listTabs" :key="tab.value" :value="tab.value" class="tabs__content">
          <div v-if="!filteredLists.length" class="card empty-state">
            <AppIcon name="file" :size="26" />
            <p>No {{ tab.label.toLowerCase() }} lists match the current filters.</p>
            <button class="btn btn--primary btn--sm" @click="openCreate({ type: tab.value })">Create a list</button>
          </div>

          <TransitionGroup v-else name="review-list" tag="div" class="review-grid">
            <article
              v-for="list in filteredLists"
              :key="list.id"
              class="card review-card"
              tabindex="0"
              role="button"
              :aria-label="`Open ${reviewListTitle(list.type, list.courseCode, { academicYear: list.termAcademicYear, semester: list.termSemester, label: list.term }, list.tutorialGroup)}`"
              @click="openDetail(list.id)"
              @keydown.enter="openDetail(list.id)"
              @keydown.space.prevent="openDetail(list.id)"
            >
              <header class="review-card__head">
                <div class="review-card__tags">
                  <code>{{ list.courseCode }}</code>
                  <span class="badge" :class="listTypeBadge(list)">{{ reviewListTypeLabel(list) }}</span>
                </div>
                <span class="badge" :class="listStatusBadge(list)">{{ listStatusLabel(list) }}</span>
              </header>
              <h3>{{ list.courseTitle }}</h3>
              <p class="text-muted term-line"><AppIcon name="clock" :size="13" /> {{ list.term }}</p>
              <div class="review-card__counts">
                <strong>{{ countsFor(list).confirmed }}</strong>
                <span v-if="list.tutorialGroup">confirmed · professor decision</span>
                <span v-else>of {{ quorumFor(list) }} confirmed</span>
                <span v-if="countsFor(list).candidates" class="text-subtle">· {{ countsFor(list).candidates }} awaiting confirmation</span>
              </div>
              <p v-if="!list.tutorialGroup && belowQuorum(list)" class="quorum-flag">
                <AppIcon name="alert" :size="13" />
                {{ list.quorumOverrideReason ? 'Below quorum · override recorded' : 'Below quorum' }}
              </p>
              <p v-if="list.professorNote" class="review-card__note">{{ list.professorNote }}</p>
              <footer class="review-card__foot">
                <span class="text-subtle">Updated {{ formatDate(list.updatedAt) }}</span>
                <span class="text-accent">{{ reviewNextAction(list) }} <AppIcon name="arrowRight" :size="14" /></span>
              </footer>
            </article>
          </TransitionGroup>
        </TabsContent>

        <TabsContent value="students" class="tabs__content">
          <section class="card">
            <header class="panel-head">
              <div>
                <h2>Students in review</h2>
                <p class="text-muted">Students with failed/INC subjects or active requested/tutorial lists.</p>
              </div>
              <span class="badge badge--muted">
                {{ studentsReady ? `Showing ${studentRows.length} of ${studentScope.length} students` : 'Loading…' }}
              </span>
            </header>

            <div v-if="!studentsReady" class="empty-state">
              <AppIcon name="clock" :size="26" />
              <p>Loading student records…</p>
            </div>

            <div v-else-if="!studentRows.length" class="empty-state">
              <AppIcon name="users" :size="26" />
              <p>{{ studentFiltersActive ? 'No students match your search or year filter.' : 'No students with failed/INC subjects or active review lists to show.' }}</p>
              <button v-if="studentFiltersActive" class="btn btn--secondary btn--sm" type="button" @click="clearStudentFilters">Clear filters</button>
            </div>

            <div v-else class="table-scroll">
              <table class="student-table">
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Year</th>
                    <th>Failed / INC</th>
                    <th>Requested</th>
                    <th>Tutorial</th>
                    <th>Blocked next / overall</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  <template v-for="row in studentRows" :key="row.student.studentId">
                    <tr>
                      <td>
                        <strong>{{ row.student.name }}</strong>
                        <span class="mono text-subtle student-id">{{ row.student.studentId }}</span>
                      </td>
                      <td>{{ row.yearLabel }}</td>
                      <td>
                        <div v-if="row.failed.length" class="list-tags">
                          <span
                            v-for="item in row.failed"
                            :key="item.code"
                            class="badge badge--danger"
                            :title="`${item.title} · ${item.term}`"
                          >
                            {{ item.code }} · {{ reviewGradeLabel(item.grade) }}
                          </span>
                        </div>
                        <span v-else class="text-subtle">—</span>
                      </td>
                      <td>
                        <div v-if="row.requestedLists.length" class="list-tags">
                          <span
                            v-for="item in row.requestedLists"
                            :key="item.id"
                            class="badge badge--muted"
                            :title="`${item.courseTitle} · ${reviewStatusLabel(item.listStatus)} · ${studentStatusLabel(item.membershipStatus)} · ${item.term}`"
                          >
                            {{ item.courseCode }}
                          </span>
                        </div>
                        <span v-else class="text-subtle">—</span>
                      </td>
                      <td>
                        <span v-if="row.tutorial.length" class="badge badge--accent">
                          {{ row.tutorial.length }} group{{ row.tutorial.length > 1 ? 's' : '' }}
                        </span>
                        <span v-else class="text-subtle">—</span>
                      </td>
                      <td>
                        <span
                          v-if="row.blockedNext.length || row.blockedOverall.length"
                          class="mono"
                          :title="`Next semester: ${row.blockedNext.map((item) => item.code).join(', ') || 'none'} · Overall: ${row.blockedOverall.map((item) => item.code).join(', ') || 'none'}`"
                        >
                          {{ row.blockedNext.length }} / {{ row.blockedOverall.length }}
                        </span>
                        <span v-else class="text-subtle">—</span>
                      </td>
                      <td class="actions-cell">
                        <div class="actions-cell__buttons">
                          <button
                            class="btn btn--ghost btn--sm"
                            type="button"
                            :aria-label="`${expandedStudentId === row.student.studentId ? 'Hide' : 'View'} review details for ${row.student.name}`"
                            :aria-expanded="expandedStudentId === row.student.studentId"
                            :aria-controls="`proof-${row.student.studentId}`"
                            @click="toggleStudentProof(row.student.studentId)"
                          >
                            Details
                            <AppIcon :name="expandedStudentId === row.student.studentId ? 'chevronDown' : 'chevronRight'" :size="14" />
                          </button>
                          <button
                            class="btn btn--ghost btn--sm"
                            type="button"
                            :aria-label="`View profile for ${row.student.name}`"
                            @click="openStudent(row.student.studentId)"
                          >
                            Profile <AppIcon name="arrowRight" :size="14" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    <Transition name="proof">
                    <tr
                      v-if="expandedStudentId === row.student.studentId"
                      :id="`proof-${row.student.studentId}`"
                      class="proof-row"
                    >
                      <td colspan="7">
                        <div class="proof-grid">
                          <section class="proof-section">
                            <h4>Failed / INC subjects</h4>
                            <div v-if="row.failed.length" class="list-tags">
                              <span
                                v-for="item in row.failed"
                                :key="item.code"
                                class="badge badge--danger"
                                :title="`${item.title} · ${item.term}`"
                              >
                                {{ item.code }} · {{ reviewGradeLabel(item.grade) }}
                              </span>
                            </div>
                            <p v-else class="proof-empty">No failed or INC subjects.</p>
                          </section>

                          <section class="proof-section">
                            <h4>Requested opening lists <span class="proof-count">{{ row.requestedLists.length }}</span></h4>
                            <div v-if="row.requestedLists.length" class="list-tags">
                              <span
                                v-for="item in row.requestedLists"
                                :key="item.id"
                                class="badge badge--muted"
                                :title="`${item.courseTitle} · ${studentStatusLabel(item.membershipStatus)}`"
                              >
                                {{ item.courseCode }} · {{ reviewStatusLabel(item.listStatus) }} · {{ item.term }}
                              </span>
                            </div>
                            <p v-else class="proof-empty">No active requested-to-open list.</p>
                          </section>

                          <section class="proof-section">
                            <h4>Blocked by current failures</h4>
                            <p v-if="row.blockedNext.length" class="proof-text">
                              <strong>Next semester:</strong>
                              {{ row.blockedNext.map((item) => item.title).join(', ') }}
                            </p>
                            <p v-if="row.blockedOverall.length" class="proof-text">
                              <strong>Overall:</strong>
                              {{ row.blockedOverall.map((item) => item.title).join(', ') }}
                            </p>
                            <p v-if="!row.blockedNext.length && !row.blockedOverall.length" class="proof-empty">
                              No blocked subjects from the current failures.
                            </p>
                          </section>

                          <section class="proof-section">
                            <h4>Tutorial groups</h4>
                            <div v-if="row.tutorial.length" class="list-tags">
                              <span
                                v-for="item in row.tutorial"
                                :key="item.id"
                                class="badge badge--accent"
                                :title="`${item.courseTitle} · ${studentStatusLabel(item.membershipStatus)}`"
                              >
                                {{ item.courseCode }} · {{ reviewStatusLabel(item.listStatus) }} · {{ item.term }}
                              </span>
                            </div>
                            <p v-else class="proof-empty">No active tutorial group.</p>
                          </section>
                        </div>
                      </td>
                    </tr>
                    </Transition>
                  </template>
                </tbody>
              </table>
            </div>
          </section>
        </TabsContent>

        <TabsContent value="closed" class="tabs__content">
          <div v-if="!filteredLists.length" class="card empty-state">
            <AppIcon name="file" :size="26" />
            <p>No closed or rejected lists match the current filters.</p>
          </div>

          <TransitionGroup v-else name="review-list" tag="div" class="review-grid">
            <article
              v-for="list in filteredLists"
              :key="list.id"
              class="card review-card"
              tabindex="0"
              role="button"
              :aria-label="`Open ${reviewListTitle(list.type, list.courseCode, { academicYear: list.termAcademicYear, semester: list.termSemester, label: list.term }, list.tutorialGroup)}`"
              @click="openDetail(list.id)"
              @keydown.enter="openDetail(list.id)"
              @keydown.space.prevent="openDetail(list.id)"
            >
              <header class="review-card__head">
                <div class="review-card__tags">
                  <code>{{ list.courseCode }}</code>
                  <span class="badge" :class="listTypeBadge(list)">{{ reviewListTypeLabel(list) }}</span>
                </div>
                <span class="badge" :class="listStatusBadge(list)">{{ listStatusLabel(list) }}</span>
              </header>
              <h3>{{ list.courseTitle }}</h3>
              <p class="text-muted term-line"><AppIcon name="clock" :size="13" /> {{ list.term }}</p>
              <div class="review-card__counts">
                <strong>{{ countsFor(list).confirmed }}</strong>
                <span v-if="list.tutorialGroup">confirmed · professor decision</span>
                <span v-else>of {{ quorumFor(list) }} confirmed</span>
                <span v-if="countsFor(list).candidates" class="text-subtle">· {{ countsFor(list).candidates }} awaiting confirmation</span>
              </div>
              <p v-if="isRejected(list) && list.rejectionReason" class="rejection-note">
                <AppIcon name="alert" :size="13" /> {{ list.rejectionReason }}
              </p>
              <p v-else-if="list.professorNote" class="review-card__note">{{ list.professorNote }}</p>
              <footer class="review-card__foot">
                <span class="text-subtle">
                  {{ isRejected(list) ? 'Rejected' : 'Closed' }}
                  {{ formatDate(isRejected(list) ? list.rejectedAt : list.closedAt) }}
                </span>
                <span class="text-accent">{{ reviewNextAction(list) }} <AppIcon name="arrowRight" :size="14" /></span>
              </footer>
            </article>
          </TransitionGroup>
        </TabsContent>
      </TabsRoot>
    </template>

    <!-- Create list modal -->
    <Teleport to="body">
      <Transition name="modal">
        <div v-if="createOpen" class="modal-backdrop" @click.self="createOpen = false">
          <div class="modal card" role="dialog" aria-modal="true" aria-label="Create academic review list">
            <header class="modal__head">
              <div>
                <h2>Create review list</h2>
                <p class="text-muted">Search for a subject, choose the eligible students, then create a draft.</p>
              </div>
              <button class="icon-btn" type="button" aria-label="Close" @click="createOpen = false"><AppIcon name="x" :size="18" /></button>
            </header>

            <form @submit.prevent="submitCreate">
              <div class="create-step-heading">
                <span class="create-step-heading__number">1</span>
                <div><h3>Choose a subject</h3><p>Search the curriculum and select the subject that needs review.</p></div>
              </div>
              <div ref="subjectPicker" class="field subject-field">
                <label for="review-subject-search">Subject</label>
                <div v-if="selectedCourse" class="selected-subject">
                  <div class="selected-subject__main">
                    <code>{{ selectedCourse.code }}</code>
                    <strong>{{ selectedCourse.title }}</strong>
                    <span class="badge badge--muted">{{ versionLabel(selectedCourse) }}</span>
                  </div>
                  <button type="button" class="link-btn" @click="clearSubject">Change</button>
                </div>
                <div v-else class="combobox">
                  <input
                    id="review-subject-search"
                    v-model="subjectQuery"
                    class="input"
                    type="search"
                    placeholder="Search by course code or title"
                    autocomplete="off"
                    aria-autocomplete="list"
                    @focus="subjectOpen = true"
                    @input="subjectOpen = true"
                    @keydown.esc="subjectOpen = false"
                  />
                  <div v-if="subjectOpen" class="combobox__menu" role="listbox" aria-label="Matching subjects">
                    <button
                      v-for="course in filteredCourses"
                      :key="course.id"
                      type="button"
                      class="combobox__option"
                      role="option"
                      @click="selectSubject(course)"
                    >
                      <span><code>{{ course.code }}</code> — {{ course.title }}</span>
                      <span class="badge badge--muted">{{ versionLabel(course) }}</span>
                    </button>
                    <p v-if="!filteredCourses.length" class="combobox__empty">No subjects match.</p>
                  </div>
                </div>
                <p v-if="selectedCourse" class="hint">
                  {{ versionLabel(selectedCourse) }} · {{ selectedCourse.units }} units ·
                  {{ courseYearLabel(selectedCourse) }} ·
                  {{ selectedCourse.semester === 1 ? '1st' : selectedCourse.semester === 2 ? '2nd' : 'Summer' }} Sem
                </p>
              </div>

              <div class="create-step-heading">
                <span class="create-step-heading__number">2</span>
                <div><h3>Set the review details</h3><p>Choose the list type and term, then document the opening reason and internal notes.</p></div>
              </div>
              <div class="form-grid">
                <label class="field">Type
                  <select v-model="typeChoice" class="input">
                    <option value="requested">Requested to open</option>
                    <option value="tutorial">Tutorial</option>
                  </select>
                </label>
                <label class="field">Term
                  <select v-model="draft.termKey" class="input">
                    <option v-for="term in availableTerms" :key="reviewTermKey(term)" :value="reviewTermKey(term)">
                      {{ term.label }}
                    </option>
                  </select>
                </label>
              </div>

              <p v-if="typeChoice === 'tutorial'" class="hint">
                Tutorial lists are for failed or INC subjects (latest attempt) and can be scheduled in a regular term or Summer (8-unit retake limit).
              </p>
              <p v-else class="hint">
                Requested to open is for a subject that must be offered outside its regular term or for a small group of students. Only students whose latest grade in this subject is 5.00 or INC can be selected, across year levels and curricula. Prerequisites not yet passed are allowed with a professor override. Summer is available.
                <template v-if="selectedCourse && draftTerm">
                  Home placement: {{ coursePlacement(selectedCourse) }} · Requested term: {{ draftTerm.label }}.
                </template>
                A reason is required; below-quorum approval ({{ defaultQuorum }} confirmed) needs an override reason.
              </p>

              <label class="field">{{ typeChoice === 'requested' ? 'Reason (required)' : 'Reason' }}
                <textarea
                  v-model="draft.reason"
                  class="input"
                  rows="2"
                  :placeholder="typeChoice === 'requested' ? 'Why does this subject need to be opened?' : 'Why is this review list needed?'"
                />
              </label>
              <label class="field">Professor note
                <textarea v-model="draft.professorNote" class="input" rows="2" placeholder="Internal note for this review" />
              </label>

              <div v-if="selectedCourse" class="create-step-heading">
                <span class="create-step-heading__number">3</span>
                <div><h3>Select eligible students</h3><p>Choose at least one student. Only students whose latest grade in the selected subject is 5.00 or INC are shown as eligible, across year levels and curricula. Conflicts and prerequisite overrides are shown before you create the draft.</p></div>
              </div>
              <section v-if="selectedCourse" class="student-picker">
                <div class="student-picker__head">
                  <h3>Students <span class="text-muted">{{ selectedCandidates.length }} selected</span></h3>
                  <div class="student-picker__actions">
                    <button type="button" class="btn btn--ghost btn--sm" @click="selectAllEligible">Select all eligible</button>
                    <button type="button" class="btn btn--ghost btn--sm" :disabled="!selectedCandidates.length" @click="clearSelected">Clear</button>
                  </div>
                </div>

                <label class="field">Find a student
                  <input v-model="studentQuery" class="input" type="search" placeholder="Search by name or student ID" />
                </label>

                <div v-if="eligibleSearchRows.length" class="student-search-list">
                  <label
                    v-for="row in eligibleSearchRows"
                    :key="row.student.studentId"
                    class="student-search-row"
                    :class="{ 'student-search-row--selected': row.selected }"
                  >
                    <input type="checkbox" :checked="row.selected" @change="onStudentCheck(row.student.studentId, $event)" />
                    <span class="student-search-row__main">
                      <strong>{{ row.student.name }}</strong>
                      <span class="mono text-subtle">{{ row.student.studentId }}</span>
                      <span class="text-subtle">{{ studentYear(row.student) }}</span>
                      <span class="badge badge--muted">{{ row.curriculumCode }}</span>
                      <span v-if="row.differentCurriculum" class="badge badge--accent">Different curriculum</span>
                    </span>
                    <span v-if="row.failedGrade !== undefined" class="badge badge--danger">{{ reviewGradeLabel(row.failedGrade) }}</span>
                    <span
                      v-if="row.warning"
                      class="badge badge--accent"
                      :title="row.warning"
                    >Prerequisite override</span>
                  </label>
                </div>
                <p v-else class="text-subtle">No eligible students match this search.</p>

                <div v-if="studentQuery && ineligibleSearchRows.length" class="student-search-ineligible">
                  <p class="text-subtle">Not eligible</p>
                  <div
                    v-for="row in ineligibleSearchRows"
                    :key="row.student.studentId"
                    class="student-search-row student-search-row--disabled"
                  >
                    <span class="student-search-row__main">
                      <strong>{{ row.student.name }}</strong>
                      <span class="mono text-subtle">{{ row.student.studentId }}</span>
                      <span class="badge badge--muted">{{ row.curriculumCode }}</span>
                    </span>
                    <span class="text-subtle">{{ row.eligibility.reason }}</span>
                  </div>
                </div>

                <p v-if="selectedDifferentCurriculumCount" class="hint">
                  Includes {{ selectedDifferentCurriculumCount }} student{{ selectedDifferentCurriculumCount === 1 ? '' : 's' }} from a different curriculum. Their own curriculum record and requirements stay unchanged.
                </p>
                <p v-if="selectedCandidates.some((candidate) => candidate.warning)" class="hint">
                  Prerequisite override: one or more selected students have not yet passed a prerequisite. The required opening reason documents this override.
                </p>
                <p v-if="draftExisting" class="text-subtle">
                  A list already exists for this subject, type, and term. Submitting will open it.
                </p>
              </section>

              <p v-if="focusStudent" class="text-subtle">
                Focused student: {{ focusStudent.name }} ({{ focusStudent.studentId }})
              </p>
              <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>

              <footer class="modal__foot">
                <button class="btn btn--secondary" type="button" @click="createOpen = false">Cancel</button>
                <button class="btn btn--primary" type="submit" :disabled="!selectedCourse || !draftTerm || !selectedCandidates.length">
                  {{ typeChoice === 'tutorial' ? 'Create tutorial draft' : 'Create requested draft' }}
                </button>
              </footer>
            </form>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- Detail modal -->
    <Teleport to="body">
      <Transition name="modal">
        <div v-if="detailList" class="modal-backdrop" @click.self="detailId = ''">
          <div class="modal card modal--detail" role="dialog" aria-modal="true" :aria-label="detailList.courseCode">
            <header class="modal__head">
              <div>
                <div class="review-card__tags">
                  <code class="detail-code">{{ detailList.courseCode }}</code>
                  <span class="badge" :class="listTypeBadge(detailList)">{{ reviewListTypeLabel(detailList) }}</span>
                  <span class="badge" :class="listStatusBadge(detailList)">{{ listStatusLabel(detailList) }}</span>
                </div>
                <h2>{{ detailList.courseTitle }}</h2>
                <p class="text-muted">{{ detailList.term }}</p>
              </div>
              <button class="icon-btn" type="button" aria-label="Close" @click="detailId = ''"><AppIcon name="x" :size="18" /></button>
            </header>

            <div class="detail-meta">
              <span class="text-muted">
                <AppIcon name="users" :size="14" />
                {{ detailCounts.confirmed }}<template v-if="!detailList.tutorialGroup"> / {{ detailQuorum }}</template>
                confirmed · {{ detailCounts.candidates }} candidates
              </span>
              <span v-if="detailList.approvedBy" class="text-success"><AppIcon name="check" :size="14" /> Approved</span>
              <span class="text-subtle">Revision {{ detailList.revision ?? 1 }}</span>
              <span class="text-subtle">Updated {{ formatDate(detailList.updatedAt) }}</span>
            </div>

            <section v-if="detailList.type === 'requested' && detailCourse" class="requested-plan">
              <div class="requested-plan__head">
                <AppIcon name="file" :size="18" />
                <div>
                  <strong>Requested opening plan</strong>
                  <p>This subject is being requested outside its regular curriculum placement or for a small group of students.</p>
                </div>
              </div>
              <dl class="requested-plan__grid">
                <div>
                  <dt>Curriculum placement</dt>
                  <dd>{{ coursePlacement(detailCourse) }} · {{ versionLabel(detailCourse) }}</dd>
                </div>
                <div>
                  <dt>Requested offering</dt>
                  <dd>{{ detailList.term }}</dd>
                </div>
                <div>
                  <dt>Prerequisites</dt>
                  <dd>
                    <template v-if="detailPrereqRows.length">
                      <span
                        v-for="prereq in detailPrereqRows"
                        :key="prereq.code"
                        class="badge"
                        :class="detailCounts.confirmed === 0 ? 'badge--muted' : prereq.passedByAll ? 'badge--success' : 'badge--danger'"
                      >
                        {{ prereq.code }} · {{ detailCounts.confirmed === 0 ? 'pending verification' : prereq.passedByAll ? 'passed' : 'not verified' }}
                      </span>
                    </template>
                    <span v-else class="text-subtle">No prerequisites</span>
                  </dd>
                </div>
                <div>
                  <dt>Confirmed students</dt>
                  <dd>{{ detailCounts.confirmed }} / {{ quorumFor(detailList) }} quorum · {{ detailCounts.candidates }} candidates</dd>
                </div>
              </dl>
              <p v-if="!detailPrereqRows.length && detailCourse.prerequisites.length" class="requested-plan__note">
                Confirm a student to verify prerequisite completion.
              </p>
              <p v-else-if="detailCourse.prerequisites.length && detailPrereqRows.some((prereq) => !prereq.passedByAll)" class="requested-plan__note">
                Prerequisite override: a confirmed student has not yet passed every prerequisite shown above. The professor's opening reason documents this override.
              </p>
              <p class="requested-plan__note">
                Explain the reason below. If the list is below the {{ quorumFor(detailList) }}-student quorum, record an override reason before approval.
              </p>
            </section>

            <p v-if="detailList.status === 'APPROVED' || detailList.status === 'SCHEDULED'" class="locked-note">
              <AppIcon name="lock" :size="14" />
              Approved lists are locked. Use <strong>Edit list</strong> to add or remove students.
            </p>
            <p v-if="!detailList.tutorialGroup && (detailList.type === 'retake' || detailList.type === 'advance')" class="locked-note">
              <AppIcon name="lock" :size="14" />
              Legacy {{ detailList.type === 'retake' ? 'Retake' : 'Advance' }} lists are archived and cannot be reopened. Create a Tutorial or Requested list for new review work.
            </p>

            <div v-if="isRejected(detailList)" class="decision-banner">
              <AppIcon name="alert" :size="18" />
              <div>
                <strong>Rejected subject</strong>
                <p>{{ detailList.rejectionReason || 'No rejection reason recorded.' }}</p>
                <span>Rejected {{ formatDate(detailList.rejectedAt) }}</span>
              </div>
            </div>
            <div v-else-if="detailList.status === 'CLOSED'" class="decision-banner decision-banner--muted">
              <AppIcon name="check" :size="18" />
              <div>
                <strong>Closed list</strong>
                <p>This list is no longer part of active review work.</p>
                <span>Closed {{ formatDate(detailList.closedAt) }}</span>
              </div>
            </div>

            <section v-if="detailList.status !== 'CLOSED' && !detailList.tutorialGroup && detailBelowQuorum" class="quorum-panel">
              <div class="quorum-panel__head">
                <AppIcon name="alert" :size="18" />
                <div>
                  <strong>Below the {{ detailQuorum }}-student quorum</strong>
                  <p v-if="canEdit">
                    {{ detailCounts.confirmed }} of {{ detailQuorum }} students confirmed.
                    <template v-if="detailCounts.confirmed">Add an override reason to approve, or reject the subject.</template>
                    <template v-else>Confirm at least one student before approving, or reject the subject.</template>
                  </p>
                  <p v-else>This list was approved below quorum.</p>
                </div>
              </div>
              <p v-if="!canEdit && detailList.quorumOverrideReason" class="quorum-panel__reason">
                <strong>Override reason:</strong> {{ detailList.quorumOverrideReason }}
              </p>
              <p v-else-if="!canEdit" class="quorum-panel__reason">No override reason was recorded.</p>
              <label v-if="canEdit" class="field">Override reason (required)
                <textarea v-model="detailDraft.quorumOverrideReason" class="input" rows="2" placeholder="Why is this list approved below the quorum?" />
              </label>
            </section>

            <section class="detail-section">
              <h3>Students</h3>
              <ul class="review-students">
                <li v-for="entry in detailList.students" :key="entry.studentId" :class="{ 'is-removed': entry.status === 'REMOVED' }">
                  <div class="review-student__main">
                    <strong>{{ studentName(entry.studentId) }}</strong>
                    <span class="mono text-subtle">{{ entry.studentId }}</span>
                    <span v-if="studentYearById(entry.studentId)" class="text-subtle">{{ studentYearById(entry.studentId) }}</span>
                    <span v-if="studentVersionCodeById(entry.studentId)" class="badge badge--muted">{{ studentVersionCodeById(entry.studentId) }}</span>
                    <span v-if="studentDiffersFromList(entry.studentId)" class="badge badge--accent">Different curriculum</span>
                    <span class="badge" :class="studentStatusBadge(entry.status)">{{ studentStatusLabel(entry.status) }}</span>
                    <span v-if="entry.failedGrade !== undefined" class="text-subtle">Grade {{ reviewGradeLabel(entry.failedGrade) }}</span>
                  </div>
                  <div class="review-student__actions">
                    <template v-if="canEdit">
                      <button v-if="entry.status === 'CANDIDATE'" class="btn btn--primary btn--sm" @click="confirmStudent(entry.studentId)">Confirm</button>
                      <button v-if="entry.status !== 'REMOVED'" class="btn btn--secondary btn--sm" @click="removeStudent(entry.studentId)">Remove</button>
                      <button v-if="entry.status === 'REMOVED'" class="btn btn--secondary btn--sm" @click="restoreStudent(entry.studentId)">Restore</button>
                    </template>
                    <button class="btn btn--ghost btn--sm" @click="openStudent(entry.studentId)">Profile</button>
                  </div>
                </li>
                <li v-if="!detailList.students.length" class="text-subtle">No students in this list.</li>
              </ul>
            </section>

            <section v-if="canEdit" class="detail-section">
              <h3>Add a student</h3>
              <label class="field">Find a student
                <input v-model="detailStudentQuery" class="input" type="search" placeholder="Search by name or student ID" />
              </label>

              <div v-if="recommendedStudentRows.length" class="student-recommendations">
                <div class="student-recommendations__head">
                  <h4>Recommended — failed/INC in {{ detailList.courseCode }}</h4>
                  <span class="badge badge--danger">{{ recommendedStudentRows.length }} recommended</span>
                </div>
                <p class="text-subtle">Students whose latest attempt failed this subject, across all year levels and curricula.</p>
                <div class="student-search-list student-search-list--detail">
                  <div
                    v-for="row in recommendedStudentRows"
                    :key="row.student.studentId"
                    class="student-search-row"
                    :class="{ 'student-search-row--disabled': !row.eligibility.eligible }"
                  >
                    <span class="student-search-row__main">
                      <strong>{{ row.student.name }}</strong>
                      <span class="mono text-subtle">{{ row.student.studentId }}</span>
                      <span class="text-subtle">{{ studentYear(row.student) }}</span>
                      <span class="badge badge--muted">{{ row.curriculumCode }}</span>
                      <span v-if="row.differentCurriculum" class="badge badge--accent">Different curriculum</span>
                      <span v-if="row.failedGrade !== undefined" class="badge badge--danger">{{ reviewGradeLabel(row.failedGrade) }}</span>
                      <span v-if="row.failedTerm" class="text-subtle">{{ row.failedTerm }}</span>
                      <span
                        v-if="row.eligibility.eligible && row.eligibility.warning"
                        class="badge badge--accent"
                        :title="row.eligibility.warning"
                      >Prerequisite override</span>
                      <span v-if="!row.eligibility.eligible" class="text-subtle">{{ row.eligibility.reason }}</span>
                    </span>
                    <button
                      class="btn btn--secondary btn--sm"
                      :disabled="!row.eligibility.eligible"
                      @click="addCandidate(row.student.studentId)"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>

              <template v-if="showOtherStudentRows && otherStudentRows.length">
                <div class="student-recommendations__head student-recommendations__head--other">
                  <h4>Other students</h4>
                  <span class="badge badge--muted">{{ otherStudentRows.length }}</span>
                </div>
                <div class="student-search-list student-search-list--detail">
                  <div
                    v-for="row in otherStudentRows"
                    :key="row.student.studentId"
                    class="student-search-row"
                    :class="{ 'student-search-row--disabled': !row.eligibility.eligible }"
                  >
                    <span class="student-search-row__main">
                      <strong>{{ row.student.name }}</strong>
                      <span class="mono text-subtle">{{ row.student.studentId }}</span>
                      <span class="text-subtle">{{ studentYear(row.student) }}</span>
                      <span class="badge badge--muted">{{ row.curriculumCode }}</span>
                      <span v-if="row.differentCurriculum" class="badge badge--accent">Different curriculum</span>
                      <span v-if="row.eligibility.eligible && row.eligibility.failedGrade !== undefined" class="badge badge--danger">
                        {{ reviewGradeLabel(row.eligibility.failedGrade) }}
                      </span>
                      <span v-if="!row.eligibility.eligible" class="text-subtle">{{ row.eligibility.reason }}</span>
                      <span
                        v-else-if="row.eligibility.warning"
                        class="badge badge--accent"
                        :title="row.eligibility.warning"
                      >Prerequisite override</span>
                      <span v-else-if="row.eligibility.eligible" class="badge badge--success">Eligible</span>
                    </span>
                    <button
                      class="btn btn--secondary btn--sm"
                      :disabled="!row.eligibility.eligible"
                      @click="addCandidate(row.student.studentId)"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </template>

              <p v-if="!detailStudentRows.length" class="text-subtle">{{ detailEmptyMessage }}</p>
            </section>

            <section class="detail-section">
              <h3>Review notes</h3>
              <label class="field">{{ detailList.type === 'requested' ? 'Reason for opening (required)' : 'Reason' }}
                <textarea
                  v-model="detailDraft.reason"
                  class="input"
                  rows="2"
                  :disabled="!canEdit"
                  :placeholder="detailList.type === 'requested' ? 'Why does this subject need to be opened?' : 'Why this list exists'"
                />
              </label>
              <label class="field">Professor note
                <textarea v-model="detailDraft.professorNote" class="input" rows="2" :disabled="!canEdit" placeholder="Internal note" />
              </label>
              <p v-if="detailList.tutorialGroup" class="text-subtle">Delivery: Tutorial group (failed/INC subject retake).</p>
              <button v-if="canEdit" class="btn btn--secondary btn--sm" @click="saveDetail">Save notes</button>
            </section>

            <section v-if="rejectOpen" class="detail-section reject-panel">
              <h3>Reject subject</h3>
              <p class="text-muted">Rejecting moves this list to Closed as Rejected and removes it from active review work.</p>
              <label class="field">Reason (required)
                <textarea v-model="rejectReason" class="input" rows="2" placeholder="Why is this subject not being offered?" />
              </label>
              <div class="reject-panel__actions">
                <button class="btn btn--danger btn--sm" @click="confirmReject">Reject subject</button>
                <button class="btn btn--secondary btn--sm" @click="cancelReject">Cancel</button>
              </div>
            </section>

            <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>

            <footer class="modal__foot">
              <button v-if="detailList.status === 'DRAFT'" class="btn btn--primary btn--sm" :disabled="!detailCounts.confirmed" @click="approveDetail">
                <AppIcon name="check" :size="14" /> {{ detailBelowQuorum ? 'Approve with override' : 'Approve list' }}
              </button>
              <button v-if="(detailList.status === 'DRAFT' || detailList.status === 'APPROVED') && !rejectOpen" class="btn btn--secondary btn--sm" @click="startReject">
                Reject subject
              </button>
              <button v-if="detailList.status === 'APPROVED'" class="btn btn--secondary btn--sm" @click="scheduleDetail">Mark scheduled</button>
              <button
                v-if="detailList.status !== 'DRAFT' && (detailList.tutorialGroup || detailList.type === 'requested')"
                class="btn btn--secondary btn--sm"
                @click="reopenDetail"
              >
                <AppIcon name="edit" :size="14" /> Edit list
              </button>
              <button v-if="detailList.status === 'DRAFT' || detailList.status === 'CLOSED'" class="btn btn--danger btn--sm review-danger-action" @click="deleteDetail">Delete list</button>
            </footer>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 16px; margin-bottom: 20px; }
.toolbar { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 16px; }
.toolbar__search { flex: 1 1 220px; min-width: 180px; }
.toolbar__filter { width: auto; min-width: 140px; }
.tabs { display: flex; flex-direction: column; gap: 16px; }
.tabs__list { display: flex; gap: 4px; border-bottom: 1px solid var(--color-border); overflow-x: auto; }
.tabs__trigger { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--color-text-muted); font-size: 0.8125rem; white-space: nowrap; }
.tabs__trigger[data-state='active'] { color: var(--color-accent-text); font-weight: 500; }
.tabs__count { display: inline-flex; align-items: center; justify-content: center; min-width: 20px; min-height: 20px; padding: 1px 6px; border-radius: var(--radius-pill); background: var(--color-surface-muted); color: var(--color-text-muted); font-size: 0.6875rem; font-weight: 500; transition: background-color var(--dur-micro) var(--ease), color var(--dur-micro) var(--ease), transform var(--dur-component) var(--ease-glide); }
.tabs__trigger[data-state='active'] .tabs__count { background: var(--color-accent-soft); color: var(--color-accent-text); }
.tabs__content { outline: none; }
.tab-guide { display: flex; align-items: flex-start; gap: 10px; margin-top: -6px; padding: 12px 14px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface-2); animation: guide-in var(--dur-component) var(--ease-glide) both; }
.tab-guide > svg { flex: 0 0 auto; margin-top: 1px; color: var(--color-accent-text); }
.tab-guide strong { display: block; color: var(--color-heading); font-size: 0.8125rem; font-weight: 500; }
.tab-guide p { max-width: 82ch; margin-top: 2px; color: var(--color-text-muted); font-size: 0.75rem; }
@keyframes guide-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
.review-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 16px; }
.review-card { display: flex; flex-direction: column; gap: 10px; cursor: pointer; outline: none; transition: transform var(--dur-micro) var(--ease), box-shadow var(--dur-micro) var(--ease); }
.review-card:hover { transform: translateY(-2px); box-shadow: var(--shadow-md); }
.review-card:focus-visible { box-shadow: 0 0 0 2px var(--color-accent); }
.review-list-enter-active, .review-list-leave-active, .review-list-move { transition: opacity var(--dur-component) var(--ease), transform var(--dur-component) var(--ease-glide); }
.review-list-enter-from, .review-list-leave-to { opacity: 0; transform: translateY(8px) scale(0.99); }
.review-list-leave-active { position: absolute; }
.review-card__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.review-card__tags { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.review-card__tags code { font-family: var(--font-mono); font-size: 1rem; font-weight: 600; }
.review-card h3 { font-size: 0.9375rem; }
.term-line { display: flex; align-items: center; gap: 6px; font-size: 0.75rem; }
.review-card__counts { display: flex; align-items: baseline; gap: 6px; font-size: 0.8125rem; }
.review-card__counts strong { font-size: 1.5rem; font-variant-numeric: tabular-nums; }
.review-card__note { font-size: 0.75rem; color: var(--color-text-muted); }
.quorum-flag { display: flex; align-items: center; gap: 5px; font-size: 0.6875rem; color: var(--color-danger); }
.rejection-note { display: flex; align-items: flex-start; gap: 5px; font-size: 0.75rem; color: var(--color-danger); }
.review-card__foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding-top: 8px; border-top: 1px solid var(--color-border); font-size: 0.6875rem; }
.review-card__foot span { display: inline-flex; align-items: center; gap: 4px; }
.notice-success { display: flex; align-items: center; gap: 8px; color: var(--color-success); font-size: 0.8125rem; margin-bottom: 12px; }
.error { display: flex; align-items: center; gap: 8px; color: var(--color-danger); font-size: 0.8125rem; margin-bottom: 12px; }
.empty-state { display: flex; flex-direction: column; align-items: center; gap: 12px; padding: 40px; color: var(--color-text-subtle); text-align: center; }
.panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 16px; }
.panel-head h2 { font-size: 1rem; }
.panel-head p { font-size: 0.75rem; }
.student-table { width: 100%; min-width: 1080px; border-collapse: collapse; font-size: 0.8125rem; }
.student-table th { text-align: left; padding: 8px 10px; background: var(--color-surface-2); color: var(--color-text-subtle); font-size: 0.6875rem; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid var(--color-border); }
.student-table td { padding: 10px; border-bottom: 1px solid var(--color-border); vertical-align: top; }
.student-table tbody tr:last-child td { border-bottom: 0; }
.student-id { display: block; font-size: 0.6875rem; margin-top: 2px; }
.list-tags { display: flex; flex-wrap: wrap; gap: 4px; }
.actions-cell { white-space: nowrap; text-align: right; }
.actions-cell__buttons { display: flex; justify-content: flex-end; gap: 6px; flex-wrap: wrap; }
.proof-row td { padding: 0; background: var(--color-surface-2); }
.proof-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; padding: 16px 18px; }
.proof-enter-active, .proof-leave-active { transition: opacity var(--dur-component) var(--ease); }
.proof-enter-active .proof-grid, .proof-leave-active .proof-grid { transition: opacity var(--dur-component) var(--ease), transform var(--dur-component) var(--ease-glide); }
.proof-enter-from, .proof-leave-to, .proof-enter-from .proof-grid, .proof-leave-to .proof-grid { opacity: 0; }
.proof-enter-from .proof-grid, .proof-leave-to .proof-grid { transform: translateY(-6px); }
.proof-section h4 { display: flex; align-items: center; gap: 6px; margin-bottom: 8px; color: var(--color-heading); font-size: 0.75rem; letter-spacing: 0.05em; text-transform: uppercase; }
.proof-count { display: inline-flex; min-width: 20px; justify-content: center; padding: 1px 6px; border-radius: var(--radius-pill); background: var(--color-surface-muted); color: var(--color-text-muted); font-size: 0.6875rem; letter-spacing: 0; }
.proof-text { margin-bottom: 6px; color: var(--color-text-muted); font-size: 0.75rem; line-height: 1.5; }
.proof-text strong { color: var(--color-heading); font-weight: 500; }
.proof-empty { color: var(--color-text-subtle); font-size: 0.75rem; }
.proof-list { display: flex; flex-direction: column; gap: 8px; max-height: 240px; overflow-y: auto; padding-right: 4px; }
.proof-course { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 8px; padding-bottom: 7px; border-bottom: 1px solid var(--color-border); font-size: 0.75rem; }
.proof-course:last-child { border-bottom: 0; padding-bottom: 0; }
.proof-course code { color: var(--color-heading); font-weight: 500; }
.proof-meta { color: var(--color-text-subtle); font-size: 0.6875rem; white-space: nowrap; }
.proof-prereq { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; flex-basis: 100%; color: var(--color-text-subtle); font-size: 0.6875rem; }
.table-scroll { overflow-x: auto; }
@media (max-width: 900px) { .proof-grid { grid-template-columns: 1fr; } }
.modal-backdrop { position: fixed; inset: 0; z-index: 150; display: grid; place-items: center; background: rgba(5, 8, 10, 0.72); backdrop-filter: blur(4px); padding: 16px; }
.modal { width: min(620px, 100%); max-height: 88vh; overflow-y: auto; }
.modal--detail { width: min(760px, 100%); }
.modal__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--color-border); }
.modal__head h2 { font-size: 1.0625rem; }
.modal__head p { font-size: 0.75rem; margin-top: 2px; }
.modal form { display: flex; flex-direction: column; gap: 16px; padding-top: 18px; }
.create-step-heading { display: flex; align-items: flex-start; gap: 10px; padding-top: 2px; }
.create-step-heading__number { display: grid; place-items: center; flex: 0 0 24px; width: 24px; height: 24px; border-radius: var(--radius-pill); background: var(--color-accent-soft); color: var(--color-accent-text); font-size: 0.75rem; font-weight: 600; }
.create-step-heading h3 { color: var(--color-heading); font-size: 0.875rem; font-weight: 500; }
.create-step-heading p { margin-top: 2px; color: var(--color-text-muted); font-size: 0.75rem; }
.modal__foot { display: flex; justify-content: flex-end; gap: 10px; padding-top: 16px; margin-top: 4px; border-top: 1px solid var(--color-border); flex-wrap: wrap; }
.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.icon-btn { flex: 0 0 32px; width: 32px; height: 32px; aspect-ratio: 1; display: grid; place-items: center; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); }
.icon-btn:hover { background: var(--color-danger-soft); border-color: var(--color-danger); color: var(--color-danger); }
.icon-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.check-row { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; color: var(--color-text); }
.check-row input { width: 16px; height: 16px; accent-color: var(--color-accent); }
.subject-field { position: relative; }
.hint { font-size: 0.75rem; color: var(--color-text-subtle); }
.selected-subject { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 10px 12px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); flex-wrap: wrap; }
.selected-subject__main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.selected-subject__main code { font-family: var(--font-mono); font-weight: 600; }
.selected-subject__main strong { font-size: 0.8125rem; }
.link-btn { border: 0; background: transparent; color: var(--color-accent-text); font-size: 0.75rem; padding: 0; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.combobox { position: relative; }
.combobox__menu { position: absolute; z-index: 20; top: calc(100% + 4px); left: 0; right: 0; max-height: 260px; overflow-y: auto; background: var(--color-surface); border: 1px solid var(--color-border-strong); border-radius: var(--radius-md); box-shadow: var(--shadow-md); }
.combobox__option { display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%; padding: 9px 10px; border: 0; border-bottom: 1px solid var(--color-border); background: transparent; color: var(--color-text); text-align: left; font-size: 0.8125rem; cursor: pointer; }
.combobox__option:last-of-type { border-bottom: 0; }
.combobox__option:hover, .combobox__option:focus-visible { background: var(--color-surface-2); outline: none; }
.combobox__option code { font-family: var(--font-mono); font-weight: 600; }
.combobox__empty { padding: 10px; font-size: 0.75rem; color: var(--color-text-subtle); }
.student-picker { padding: 12px 14px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); display: flex; flex-direction: column; gap: 10px; }
.student-picker__head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.student-picker__head h3 { font-size: 0.875rem; }
.student-picker__actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.student-search-list { display: flex; flex-direction: column; gap: 6px; max-height: 240px; overflow-y: auto; }
.student-recommendations { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.student-recommendations__head { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
.student-recommendations__head h4 { font-size: 0.8125rem; color: var(--color-heading); }
.student-recommendations__head--other { margin-top: 14px; }
.student-recommendations > p { margin: 0; font-size: 0.75rem; }
.student-search-list--detail { max-height: 200px; }
.student-search-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border-radius: var(--radius-md); background: var(--color-surface); border: 1px solid var(--color-border); font-size: 0.8125rem; flex-wrap: wrap; transition: background-color var(--dur-micro) var(--ease), border-color var(--dur-micro) var(--ease), transform var(--dur-press) var(--ease-press); }
label.student-search-row:active { transform: scale(0.995); }
label.student-search-row { cursor: pointer; }
.student-search-row--selected { border-color: var(--color-accent); background: var(--color-accent-soft); }
.student-search-row--disabled { opacity: 0.75; background: var(--color-surface-muted); }
.student-search-row input[type='checkbox'] { width: 16px; height: 16px; accent-color: var(--color-accent); }
.student-search-row__main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; flex: 1; min-width: 0; }
.student-search-row__main strong { font-size: 0.8125rem; }
.student-search-ineligible { display: flex; flex-direction: column; gap: 6px; margin-top: 4px; }
.detail-code { font-family: var(--font-mono); font-weight: 600; color: var(--color-accent-text); }
.detail-meta { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; padding: 12px 0; font-size: 0.75rem; }
.detail-meta span { display: inline-flex; align-items: center; gap: 5px; }
.locked-note { display: flex; align-items: center; gap: 8px; padding: 10px 12px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); color: var(--color-text-muted); font-size: 0.75rem; }
.locked-note strong { color: var(--color-text); font-weight: 500; }
.decision-banner { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; margin-bottom: 12px; border-radius: var(--radius-md); background: var(--color-danger-soft); border: 1px solid var(--color-danger); color: var(--color-danger); }
.decision-banner > svg { flex: 0 0 auto; margin-top: 1px; }
.decision-banner strong { font-size: 0.8125rem; }
.decision-banner p { margin-top: 3px; font-size: 0.75rem; color: var(--color-text); }
.decision-banner span { display: block; margin-top: 4px; font-size: 0.6875rem; }
.decision-banner--muted { background: var(--color-surface-2); border-color: var(--color-border-strong); color: var(--color-text-muted); }
.quorum-panel { padding: 12px 14px; margin-bottom: 12px; border-radius: var(--radius-md); background: var(--color-danger-soft); border: 1px solid var(--color-danger); }
.quorum-panel__head { display: flex; align-items: flex-start; gap: 10px; }
.quorum-panel__head > svg { flex: 0 0 auto; margin-top: 1px; color: var(--color-danger); }
.quorum-panel strong { font-size: 0.8125rem; }
.quorum-panel p, .quorum-panel__reason { margin-top: 4px; font-size: 0.75rem; color: var(--color-text-muted); }
.quorum-panel__reason { color: var(--color-text); }
.quorum-panel .field { margin-top: 10px; }
.requested-plan { padding: 14px; margin: 0 0 12px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border-strong); display: flex; flex-direction: column; gap: 10px; }
.requested-plan__head { display: flex; align-items: flex-start; gap: 10px; }
.requested-plan__head > svg { flex: 0 0 auto; margin-top: 1px; color: var(--color-accent-text); }
.requested-plan__head strong { font-size: 0.8125rem; color: var(--color-heading); }
.requested-plan__head p { margin-top: 2px; font-size: 0.75rem; color: var(--color-text-muted); }
.requested-plan__grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 16px; }
.requested-plan__grid div { min-width: 0; }
.requested-plan__grid dt { font-size: 0.6875rem; color: var(--color-text-subtle); text-transform: uppercase; letter-spacing: 0.05em; }
.requested-plan__grid dd { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 3px; font-size: 0.8125rem; color: var(--color-text); }
.requested-plan__note { font-size: 0.75rem; color: var(--color-text-muted); }
.reject-panel { padding: 14px; border: 1px solid var(--color-danger); border-radius: var(--radius-md); background: var(--color-danger-soft); }
.reject-panel h3 { color: var(--color-danger); }
.reject-panel__actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 10px; }
.detail-section { margin-top: 18px; }
.detail-section h3 { font-size: 0.875rem; margin-bottom: 10px; }
.review-students { display: flex; flex-direction: column; gap: 8px; }
.review-students li { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 12px; border-radius: var(--radius-md); background: var(--color-surface-2); font-size: 0.8125rem; flex-wrap: wrap; }
.review-students li.is-removed { opacity: 0.55; }
.review-student__main { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.review-student__main strong { font-size: 0.8125rem; }
.review-student__actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.review-danger-action { margin-left: auto; }
@media (prefers-reduced-motion: reduce) {
  .tab-guide { animation: none; }
  .review-list-enter-active, .review-list-leave-active, .review-list-move,
  .proof-enter-active, .proof-leave-active, .proof-enter-active .proof-grid, .proof-leave-active .proof-grid,
  .tabs__count, .student-search-row { transition: none; }
}
@media (max-width: 1100px) { .stats { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 700px) {
  .stats { grid-template-columns: 1fr; }
  .form-grid { grid-template-columns: 1fr; }
  .requested-plan__grid { grid-template-columns: 1fr; }
  .student-picker__head { align-items: flex-start; }
}
@media print {
  .toolbar, .tabs__list, .modal-backdrop { display: none; }
  .review-card { break-inside: avoid; }
}
</style>
