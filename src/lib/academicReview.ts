import type {
  AcademicReviewList,
  Course,
  ReviewType,
  Student,
} from '@/types'
import { isFailed, isPassed, latestAttempts, parseTerm } from './standing'
import { yearLevelFromEntry } from './academic'
import { normalizeGradeCourseCode } from './gradeImport'
import {
  regularTerm,
  reviewStudentCounts,
  reviewTermOptions,
  type ReviewTerm,
} from '@shared/academicReviewCore'

export { reviewStudentCounts, reviewTermOptions }
export type { ReviewTerm }

export interface ReviewCandidate {
  student: Student
  failedGrade?: number | 'INC'
  /** Professor override warning (for example, an unmet prerequisite on a requested opening). */
  warning?: string
}

/**
 * Terms available for a requested-to-open list: the current regular term (when
 * active), the next regular term(s), and an upcoming Summer term.
 */
export function requestedReviewTermOptions(
  currentAcademicYear: string,
  currentTerm: string,
): ReviewTerm[] {
  const options: ReviewTerm[] = []
  const currentSemester = parseTerm(currentTerm).semester
  if (currentSemester === 1 || currentSemester === 2) {
    options.push(regularTerm(currentAcademicYear, currentSemester))
  }
  for (const term of reviewTermOptions(currentAcademicYear, currentTerm)) {
    if (!options.some((option) => reviewTermKey(option) === reviewTermKey(term))) {
      options.push(term)
    }
  }
  return options
}

export function reviewTermKey(term: ReviewTerm): string {
  return `${term.academicYear}|${term.semester}`
}

export function reviewTermFromKey(options: ReviewTerm[], key: string): ReviewTerm | null {
  return options.find((term) => reviewTermKey(term) === key) ?? null
}

export function reviewListTitle(
  type: ReviewType,
  courseCode: string,
  term: ReviewTerm,
  tutorialGroup = false,
): string {
  const typeLabel = tutorialGroup ? 'Tutorial' : reviewTypeLabel(type)
  return `${typeLabel} ${courseCode} — ${term.label}`
}

export function reviewStatusLabel(status: AcademicReviewList['status']): string {
  return {
    DRAFT: 'Draft',
    APPROVED: 'Approved',
    SCHEDULED: 'Scheduled',
    CLOSED: 'Closed',
  }[status]
}

/** A rejected list is CLOSED with rejection metadata. */
export function reviewIsRejected(
  list: Pick<AcademicReviewList, 'rejectedAt' | 'rejectionReason'>,
): boolean {
  return Boolean(list.rejectedAt || list.rejectionReason)
}

/** "Rejected" for rejected lists, otherwise the stored status label. */
export function reviewDecisionLabel(
  list: Pick<AcademicReviewList, 'status' | 'rejectedAt' | 'rejectionReason'>,
): string {
  return reviewIsRejected(list) ? 'Rejected' : reviewStatusLabel(list.status)
}

export function reviewTypeLabel(type: ReviewType): string {
  if (type === 'retake') return 'Retake'
  if (type === 'advance') return 'Advance'
  return 'Requested to open'
}

/** Display label for a stored list: tutorial is a delivery of retake. */
export function reviewListTypeLabel(list: Pick<AcademicReviewList, 'type' | 'tutorialGroup'>): string {
  return list.tutorialGroup ? 'Tutorial' : reviewTypeLabel(list.type)
}

export type ApprovedReviewKind = 'requested' | 'tutorial'

export interface ApprovedReviewMembership {
  listId: string
  kind: ApprovedReviewKind
  /** Short roster badge label: "Request" or "Tutorial". */
  label: string
  status: 'APPROVED' | 'SCHEDULED'
  statusLabel: string
  term: string
  courseCode: string
  courseTitle: string
}

export function approvedReviewKey(
  courseCode: string,
  studentId: string,
): string {
  return `${normalizeGradeCourseCode(courseCode)}::${studentId}`
}

/**
 * Index confirmed students on approved/scheduled Requested and Tutorial lists.
 * Draft, closed, rejected, unconfirmed, removed, and legacy lists are excluded.
 */
export function buildApprovedReviewIndex(
  lists: AcademicReviewList[],
): Map<string, ApprovedReviewMembership[]> {
  const index = new Map<string, ApprovedReviewMembership[]>()

  for (const list of lists) {
    if (list.status !== 'APPROVED' && list.status !== 'SCHEDULED') continue
    const kind: ApprovedReviewKind | null = list.tutorialGroup
      ? 'tutorial'
      : list.type === 'requested'
        ? 'requested'
        : null
    if (!kind) continue

    for (const entry of list.students) {
      if (entry.status !== 'CONFIRMED') continue
      const key = approvedReviewKey(list.courseCode, entry.studentId)
      const memberships = index.get(key) ?? []
      if (memberships.some((membership) => membership.listId === list.id)) continue
      memberships.push({
        listId: list.id,
        kind,
        label: kind === 'tutorial' ? 'Tutorial' : 'Request',
        status: list.status,
        statusLabel: reviewStatusLabel(list.status),
        term: list.term,
        courseCode: list.courseCode,
        courseTitle: list.courseTitle,
      })
      index.set(key, memberships)
    }
  }

  for (const memberships of index.values()) {
    memberships.sort((a, b) =>
      (a.kind === b.kind ? 0 : a.kind === 'tutorial' ? -1 : 1)
      || a.term.localeCompare(b.term)
      || a.listId.localeCompare(b.listId),
    )
  }

  return index
}

export function approvedReviewsForStudentCourse(
  index: Map<string, ApprovedReviewMembership[]>,
  courseCode: string,
  studentId: string,
): ApprovedReviewMembership[] {
  return index.get(approvedReviewKey(courseCode, studentId)) ?? []
}

/**
 * Effective quorum for a list. Tutorial lists are exempt and return 0.
 * Approved/rejected lists keep the quorum that applied at decision time.
 */
export function reviewQuorumFor(
  list: Pick<AcademicReviewList, 'tutorialGroup' | 'quorumRequired'>,
  defaultQuorum: number,
): number {
  if (list.tutorialGroup) return 0
  return list.quorumRequired ?? defaultQuorum
}

export function reviewBelowQuorum(list: AcademicReviewList, defaultQuorum: number): boolean {
  if (list.tutorialGroup) return false
  const quorum = reviewQuorumFor(list, defaultQuorum)
  return quorum > 0 && reviewStudentCounts(list).confirmed < quorum
}

export function reviewGradeLabel(grade: number | 'INC' | undefined): string {
  if (grade === 'INC') return 'INC'
  if (typeof grade === 'number') return grade.toFixed(2)
  return '—'
}

function latestGradeFor(student: Student, courseCode: string) {
  return latestAttempts(student.grades).find((grade) => grade.courseCode === courseCode)
}

function failedGradeFor(student: Student, courseCode: string): number | 'INC' | undefined {
  const grade = latestGradeFor(student, courseCode)
  if (!grade) return undefined
  if (isFailed(grade)) return 5
  if (grade.grade === 'INC') return 'INC'
  return undefined
}

function isFutureCourse(
  course: Course,
  student: Student,
  currentAcademicYear: string,
  currentTerm: string,
): boolean {
  const currentLevel = yearLevelFromEntry(student.entryYear, currentAcademicYear)
  const currentSemester = parseTerm(currentTerm).semester
  return course.yearLevel > currentLevel
    || (course.yearLevel === currentLevel && course.semester > currentSemester)
}

export interface ReviewEligibility {
  eligible: boolean
  reason?: string
  warning?: string
  failedGrade?: number | 'INC'
}

/**
 * Why a student can or cannot join a subject review list.
 * Used by both candidate generation and the student search picker.
 */
export function reviewEligibilityForStudent(
  student: Student,
  course: Course,
  currentAcademicYear: string,
  currentTerm: string,
  type: ReviewType,
): ReviewEligibility {
  const latest = latestAttempts(student.grades)
  const grade = latest.find((entry) => entry.courseCode === course.code)

  if (type === 'retake') {
    if (!grade) return { eligible: false, reason: `No failing or INC grade in ${course.code}.` }
    if (isPassed(grade)) return { eligible: false, reason: `Already passed ${course.code}.` }
    const failedGrade = failedGradeFor(student, course.code)
    if (failedGrade === undefined) {
      return { eligible: false, reason: `No failing or INC grade in ${course.code}.` }
    }
    return { eligible: true, failedGrade }
  }

  if (type === 'requested') {
    if (grade && isPassed(grade)) return { eligible: false, reason: `Already passed ${course.code}.` }
    const failedGrade = failedGradeFor(student, course.code)
    if (failedGrade === undefined) {
      return { eligible: false, reason: `No failing or INC grade in ${course.code}.` }
    }
    const passedCodes = new Set(latest.filter(isPassed).map((entry) => entry.courseCode))
    const unmet = course.prerequisites.filter((prerequisite) => !passedCodes.has(prerequisite))
    return {
      eligible: true,
      failedGrade,
      ...(unmet.length
        ? {
          warning: `Prerequisite override: ${unmet.join(', ')} not yet passed. The professor's opening reason documents this override.`,
        }
        : {}),
    }
  }

  // Legacy Advance lists remain restricted to the same curriculum version.
  if (student.curriculumVersionId !== course.curriculumVersionId) {
    return { eligible: false, reason: 'Advance lists require the same curriculum version.' }
  }
  if (student.standing !== 'Irregular') {
    return { eligible: false, reason: 'Advance lists are for irregular students only.' }
  }
  if (grade) return { eligible: false, reason: `Already has an attempt in ${course.code}.` }
  if (!isFutureCourse(course, student, currentAcademicYear, currentTerm)) {
    return { eligible: false, reason: `${course.code} is not a future subject for this student.` }
  }

  const passedCodes = new Set(latest.filter(isPassed).map((entry) => entry.courseCode))
  const unmet = course.prerequisites.filter((prerequisite) => !passedCodes.has(prerequisite))
  if (unmet.length) {
    return { eligible: false, reason: `Needs ${unmet.join(', ')} first.` }
  }

  return { eligible: true }
}

/**
 * Students who qualify for a subject review list.
 * Tutorial/retake and Requested: latest grade 5.00 or INC in the subject code
 * (any curriculum version or year level), with unmet prerequisites surfaced as
 * override warnings. Legacy advance: irregular, future course, prerequisites
 * passed, same curriculum, and not already taken.
 */
export function candidateStudentsForCourse(
  course: Course,
  students: Student[],
  currentAcademicYear: string,
  currentTerm: string,
  type: ReviewType,
): ReviewCandidate[] {
  const candidates: ReviewCandidate[] = []

  for (const student of students) {
    const eligibility = reviewEligibilityForStudent(
      student,
      course,
      currentAcademicYear,
      currentTerm,
      type,
    )
    if (!eligibility.eligible) continue
    candidates.push({
      student,
      failedGrade: eligibility.failedGrade,
      ...(eligibility.warning ? { warning: eligibility.warning } : {}),
    })
  }

  return candidates.sort((a, b) => a.student.studentId.localeCompare(b.student.studentId))
}

/** Failed or incomplete subjects on the latest attempt. */
export function failedSubjectsForStudent(student: Student): Array<{ code: string; grade: number | 'INC' }> {
  return latestAttempts(student.grades)
    .filter((grade) => isFailed(grade) || grade.grade === 'INC')
    .map((grade) => ({
      code: grade.courseCode,
      grade: isFailed(grade) ? 5 : 'INC',
    }))
}

/** Validation used before approving a review list. */
export function validateReviewList(
  list: AcademicReviewList,
  courses: Course[],
  students: Student[],
  currentAcademicYear: string,
  currentTerm: string,
): string[] {
  const errors: string[] = []
  const course = courses.find((entry) => entry.id === list.courseId)
  if (!course) errors.push('The subject is not in the active curriculum.')
  if (list.termSemester === 3 && list.type === 'advance') {
    errors.push('Summer review lists are not available for legacy advance lists.')
  }
  if (list.tutorialGroup && list.type !== 'retake') {
    errors.push('Tutorial groups are available for retake lists only.')
  }

  const confirmed = list.students.filter((entry) => entry.status === 'CONFIRMED')
  if (!confirmed.length) errors.push('Confirm at least one student before approving.')

  for (const entry of confirmed) {
    const student = students.find((item) => item.studentId === entry.studentId)
    if (!student) {
      errors.push(`${entry.studentId}: student record not found.`)
      continue
    }

    if (list.type === 'retake') {
      const failedGrade = failedGradeFor(student, list.courseCode)
      if (failedGrade === undefined) {
        errors.push(`${student.name}: no failing or incomplete grade in ${list.courseCode}.`)
      }
    } else if (list.type === 'requested') {
      if (!list.reason?.trim()) {
        errors.push('Add a reason explaining why this subject needs to be opened.')
      }
      if (!course) continue
      const eligibility = reviewEligibilityForStudent(
        student,
        course,
        currentAcademicYear,
        currentTerm,
        'requested',
      )
      if (!eligibility.eligible) {
        errors.push(`${student.name}: ${eligibility.reason ?? `not eligible for ${list.courseCode}.`}`)
      }
    } else {
      if (student.curriculumVersionId !== list.curriculumVersionId) {
        errors.push(`${student.name}: curriculum version does not match this list.`)
        continue
      }
      const grade = latestGradeFor(student, list.courseCode)
      if (grade) {
        errors.push(`${student.name}: already has an attempt in ${list.courseCode}.`)
      }
      if (student.standing !== 'Irregular') {
        errors.push(`${student.name}: advance lists are for irregular students only.`)
      }
      if (course && !course.prerequisites.every((prerequisite) => {
        const latest = latestAttempts(student.grades)
        return latest.some((entryGrade) => entryGrade.courseCode === prerequisite && isPassed(entryGrade))
      })) {
        errors.push(`${student.name}: prerequisites for ${list.courseCode} are not complete.`)
      }
      if (course && !isFutureCourse(course, student, currentAcademicYear, currentTerm)) {
        errors.push(`${student.name}: ${list.courseCode} is not a future subject for this student.`)
      }
    }
  }

  return errors
}
