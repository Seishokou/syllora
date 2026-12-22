import type { Database } from 'firebase-admin/database'
import type { AdvisorQuery, AdvisorRequest } from '../shared/advisor.js'
import { advisorRequestSchema } from '../shared/advisor.js'
import type {
  AcademicReviewList,
  Course,
  CurriculumVersion,
  Grade,
  ReviewStudent,
  Student,
} from '../shared/domain.js'
import { yearLevelFromEntry, yearLevelLabel, studentStanding } from '../shared/academic.js'
import { isFailed, latestAttempts } from '../shared/standing.js'
import { buildStudentAdvice } from '../shared/studentAdvice.js'
import { buildCohortAdvisorRequest, buildStudentAdvisorRequest } from '../shared/advisorContext.js'
import { containsLikelyCohortIdentity, containsRosterIdentity } from '../shared/advisorPrivacy.js'
import { isLegacyVersionId } from '../shared/curriculumCore.js'

export class AdvisorResolutionError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message: string,
  ) {
    super(message)
    this.name = 'AdvisorResolutionError'
  }
}

export interface AdvisorDataSnapshot {
  settingsApp: unknown
  versions: unknown
  courses: unknown
  students: unknown
  reviewLists: unknown
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {}
}

function readSettings(raw: unknown): { currentAcademicYear: string; defaultTerm: string } {
  const value = asRecord(raw)
  const currentAcademicYear = typeof value.currentAcademicYear === 'string' ? value.currentAcademicYear.trim() : ''
  const defaultTerm = typeof value.defaultTerm === 'string' ? value.defaultTerm.trim() : ''
  if (!currentAcademicYear || !defaultTerm) {
    throw new AdvisorResolutionError(
      'data-unavailable',
      503,
      'Advisor settings are unavailable in the database. Local record answers are still available.',
    )
  }
  return { currentAcademicYear, defaultTerm }
}

function readVersions(raw: unknown): CurriculumVersion[] {
  const versions: CurriculumVersion[] = []
  for (const [key, value] of Object.entries(asRecord(raw))) {
    if (!value || typeof value !== 'object') continue
    const data = value as Record<string, unknown>
    const id = typeof data.id === 'string' && data.id ? data.id : key
    if (isLegacyVersionId(id)) continue
    if (typeof data.code !== 'string' || typeof data.name !== 'string' || typeof data.year !== 'number') continue
    versions.push({
      id,
      code: data.code,
      name: data.name,
      year: data.year,
      ...(typeof data.description === 'string' ? { description: data.description } : {}),
      isActive: data.isActive === true,
      totalUnits: typeof data.totalUnits === 'number' ? data.totalUnits : 0,
    })
  }
  return versions.sort((a, b) => b.year - a.year || a.code.localeCompare(b.code))
}

function selectVersion(
  versions: CurriculumVersion[],
  requestedId: string | undefined,
): CurriculumVersion | null {
  if (requestedId) {
    const requested = versions.find((version) => version.id === requestedId)
    if (requested) return requested
  }
  return versions.find((version) => version.isActive) ?? versions[0] ?? null
}

function readCourses(raw: unknown): Course[] {
  const courses: Course[] = []
  for (const [key, value] of Object.entries(asRecord(raw))) {
    if (!value || typeof value !== 'object') continue
    const data = value as Record<string, unknown>
    const id = typeof data.id === 'string' && data.id ? data.id : key
    const curriculumVersionId = typeof data.curriculumVersionId === 'string' ? data.curriculumVersionId : ''
    if (isLegacyVersionId(curriculumVersionId)) continue
    if (
      typeof data.code !== 'string'
      || typeof data.title !== 'string'
      || !curriculumVersionId
      || typeof data.units !== 'number'
      || typeof data.yearLevel !== 'number'
      || typeof data.semester !== 'number'
    ) continue
    if (data.courseType !== 'core' && data.courseType !== 'ge' && data.courseType !== 'elective') continue
    const prerequisites = Array.isArray(data.prerequisites)
      ? data.prerequisites.filter((entry): entry is string => typeof entry === 'string')
      : []
    courses.push({
      id,
      code: data.code,
      title: data.title,
      units: data.units,
      ...(typeof data.lec === 'number' ? { lec: data.lec } : {}),
      ...(typeof data.lab === 'number' ? { lab: data.lab } : {}),
      ...(Array.isArray(data.notes)
        ? { notes: data.notes.filter((entry): entry is string => typeof entry === 'string') }
        : {}),
      yearLevel: data.yearLevel,
      semester: data.semester,
      curriculumVersionId,
      courseType: data.courseType,
      prerequisites,
    })
  }
  return courses
}

function readStudents(raw: unknown, currentAcademicYear: string): Student[] {
  const students: Student[] = []
  for (const [key, value] of Object.entries(asRecord(raw))) {
    if (!value || typeof value !== 'object') continue
    const data = value as Record<string, unknown>
    const studentId = typeof data.studentId === 'string' && data.studentId ? data.studentId : key
    if (
      typeof data.name !== 'string'
      || typeof data.curriculumVersionId !== 'string'
      || typeof data.entryYear !== 'number'
      || typeof data.cohortYear !== 'string'
      || typeof data.earnedUnits !== 'number'
      || typeof data.requiredUnits !== 'number'
    ) continue
    const grades: Grade[] = Array.isArray(data.grades)
      ? data.grades.filter((entry): entry is Grade => Boolean(entry) && typeof entry === 'object') as Grade[]
      : []
    const standingOverride = data.standingOverride === 'Regular' || data.standingOverride === 'Irregular'
      ? data.standingOverride
      : undefined
    const student: Student = {
      studentId,
      name: data.name,
      curriculumVersionId: data.curriculumVersionId,
      entryYear: data.entryYear,
      cohortYear: data.cohortYear,
      standing: standingOverride ?? 'Regular',
      ...(typeof data.needsAttention === 'string' ? { needsAttention: data.needsAttention } : {}),
      ...(standingOverride ? { standingOverride } : {}),
      gpa: typeof data.gpa === 'number' ? data.gpa : 0,
      earnedUnits: data.earnedUnits,
      requiredUnits: data.requiredUnits,
      grades,
    }
    student.standing = standingOverride ?? studentStanding(student, currentAcademicYear)
    students.push(student)
  }
  return students
}

function readReviewLists(raw: unknown): AcademicReviewList[] {
  const lists: AcademicReviewList[] = []
  for (const [key, value] of Object.entries(asRecord(raw))) {
    if (!value || typeof value !== 'object') continue
    const data = value as Record<string, unknown>
    const id = typeof data.id === 'string' && data.id ? data.id : key
    if (
      typeof data.courseId !== 'string'
      || typeof data.courseCode !== 'string'
      || typeof data.courseTitle !== 'string'
      || typeof data.curriculumVersionId !== 'string'
      || typeof data.term !== 'string'
      || typeof data.termAcademicYear !== 'string'
    ) continue
    if (data.type !== 'retake' && data.type !== 'advance' && data.type !== 'requested') continue
    if (data.status !== 'DRAFT' && data.status !== 'APPROVED' && data.status !== 'SCHEDULED' && data.status !== 'CLOSED') continue
    if (data.termSemester !== 1 && data.termSemester !== 2 && data.termSemester !== 3) continue
    const students = Array.isArray(data.students)
      ? data.students.filter((entry): entry is ReviewStudent => Boolean(entry) && typeof entry === 'object') as ReviewStudent[]
      : []
    lists.push({
      id,
      courseId: data.courseId,
      courseCode: data.courseCode,
      courseTitle: data.courseTitle,
      curriculumVersionId: data.curriculumVersionId,
      type: data.type,
      term: data.term,
      termAcademicYear: data.termAcademicYear,
      termSemester: data.termSemester,
      students,
      tutorialGroup: data.tutorialGroup === true,
      status: data.status,
      createdBy: typeof data.createdBy === 'string' ? data.createdBy : '',
      updatedBy: typeof data.updatedBy === 'string' ? data.updatedBy : '',
    })
  }
  return lists
}

function throwIfIdentityBlocked(
  query: AdvisorQuery,
  students: Student[],
): void {
  const historyTexts = (query.history ?? []).map((message) => message.text)
  const block = () => new AdvisorResolutionError(
    'identity-blocked',
    400,
    'Student identities are kept out of AI requests. Use the local record answers instead.',
  )

  if (query.scope === 'student') {
    if ([query.question, ...historyTexts].some((text) => containsRosterIdentity(text, students, query.studentId))) {
      throw block()
    }
    return
  }

  if ([query.question, ...historyTexts].some((text) => containsRosterIdentity(text, students))) {
    throw block()
  }
  // Records mode also blocks person-like name pairs in the current question,
  // matching the browser. Prior AI history may legitimately contain phrases
  // such as "Mock Gemini answer." and is only checked for real roster identities.
  if (query.mode === 'records' && containsLikelyCohortIdentity(query.question)) {
    throw block()
  }
}

export function buildAdvisorRequestFromSnapshot(
  query: AdvisorQuery,
  snapshot: AdvisorDataSnapshot,
): AdvisorRequest {
  const settings = readSettings(snapshot.settingsApp)
  const versions = readVersions(snapshot.versions)
  const courses = readCourses(snapshot.courses)
  const students = readStudents(snapshot.students, settings.currentAcademicYear)
  const reviewLists = readReviewLists(snapshot.reviewLists)

  let request: AdvisorRequest

  if (query.scope === 'student') {
    const student = students.find((entry) => entry.studentId === query.studentId)
    if (!student) {
      throw new AdvisorResolutionError(
        'student-not-found',
        404,
        'That student was not found in the Advisor database. Local record answers are still available.',
      )
    }
    throwIfIdentityBlocked(query, students)

    const studentVersion = versions.find((version) => version.id === student.curriculumVersionId)
      ?? selectVersion(versions, query.curriculumVersionId)
    const versionCourses = courses.filter(
      (course) => course.curriculumVersionId === student.curriculumVersionId,
    )
    const advice = buildStudentAdvice(
      student,
      versionCourses,
      settings.currentAcademicYear,
      settings.defaultTerm,
    )
    request = buildStudentAdvisorRequest({
      question: query.question,
      mode: query.mode,
      history: query.history,
      student,
      courses: versionCourses,
      version: studentVersion,
      currentAcademicYear: settings.currentAcademicYear,
      currentTerm: settings.defaultTerm,
      advice,
    })
  } else {
    throwIfIdentityBlocked(query, students)

    const version = selectVersion(versions, query.curriculumVersionId)
    const versionCourses = version
      ? courses.filter((course) => course.curriculumVersionId === version.id)
      : []

    const regularCount = students.filter((student) => student.standing === 'Regular').length
    const irregularCount = students.filter((student) => student.standing === 'Irregular').length

    const failureMap = new Map<string, number>()
    students.forEach((student) => {
      latestAttempts(student.grades)
        .filter(isFailed)
        .forEach((grade) => failureMap.set(grade.courseCode, (failureMap.get(grade.courseCode) ?? 0) + 1))
    })
    const failureCounts = [...failureMap.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))

    const yearMap = new Map<string, number>()
    students.forEach((student) => {
      const label = yearLevelLabel(yearLevelFromEntry(student.entryYear, settings.currentAcademicYear))
      yearMap.set(label, (yearMap.get(label) ?? 0) + 1)
    })
    const yearCounts = [...yearMap.entries()]

    const tutorialGroups = reviewLists.filter(
      (list) => list.tutorialGroup && list.status !== 'CLOSED',
    )

    request = buildCohortAdvisorRequest({
      question: query.question,
      mode: query.mode,
      history: query.history,
      courses: versionCourses,
      version,
      currentAcademicYear: settings.currentAcademicYear,
      currentTerm: settings.defaultTerm,
      totalStudents: students.length,
      regularCount,
      irregularCount,
      failureCounts,
      yearCounts,
      tutorialGroups,
      reviewLists,
    })
  }

  const parsed = advisorRequestSchema.safeParse(request)
  if (!parsed.success) {
    throw new AdvisorResolutionError(
      'data-unavailable',
      503,
      'The Advisor data could not be prepared. Local record answers are still available.',
    )
  }
  return parsed.data
}

export async function resolveAdvisorQueryFromRtdb(
  database: Database,
  query: AdvisorQuery,
): Promise<AdvisorRequest> {
  const [settingsSnap, versionsSnap, coursesSnap, studentsSnap, reviewsSnap] = await Promise.all([
    database.ref('/settings/app').get(),
    database.ref('/curriculumVersions').get(),
    database.ref('/courses').get(),
    database.ref('/students').get(),
    database.ref('/academicReviewLists').get(),
  ])
  return buildAdvisorRequestFromSnapshot(query, {
    settingsApp: settingsSnap.val(),
    versions: versionsSnap.val(),
    courses: coursesSnap.val(),
    students: studentsSnap.val(),
    reviewLists: reviewsSnap.val(),
  })
}
