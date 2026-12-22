import type { AcademicReviewList, Course, CurriculumVersion, Grade, Student } from './domain.js'
import type {
  AdvisorCohortRequest,
  AdvisorHistoryMessage,
  AdvisorMode,
  AdvisorStudentRequest,
} from './advisor.js'
import { reviewStudentCounts } from './academicReviewCore.js'
import { yearLevelFromEntry, yearLevelLabel } from './academic.js'
import { computeGpa, latestAttempts } from './standing.js'
import { normalizeGradeCourseCode } from './courseCode.js'
import { anonymizeStudentText } from './advisorPrivacy.js'
import type { StudentAdviceSnapshot } from './studentAdvice.js'

export { anonymizeStudentText }

export interface CohortAdvisorInput {
  question: string
  mode?: AdvisorMode
  /** Recent aggregate-safe turns only; never student-specific messages. */
  history?: AdvisorHistoryMessage[]
  courses: Course[]
  version: CurriculumVersion | null | undefined
  currentAcademicYear: string
  currentTerm: string
  totalStudents: number
  regularCount: number
  irregularCount: number
  failureCounts: Array<{ code: string; count: number }>
  yearCounts: Array<[string, number]>
  tutorialGroups: AcademicReviewList[]
  reviewLists: AcademicReviewList[]
}

export interface StudentAdvisorInput {
  question: string
  mode?: AdvisorMode
  /** Recent AI-scoped turns from this student's thread. */
  history?: AdvisorHistoryMessage[]
  student: Student
  courses: Course[]
  version: CurriculumVersion | null | undefined
  currentAcademicYear: string
  currentTerm: string
  advice: StudentAdviceSnapshot
}

export function versionLabel(version: CurriculumVersion | null | undefined, fallback = 'Active curriculum'): string {
  return version
    ? `${version.code} — ${version.name} (${version.year})`
    : fallback
}

function courseFacts(courses: Course[]) {
  return courses.slice(0, 200).map((course) => ({
    code: course.code,
    title: course.title,
    units: course.units,
    yearLevel: course.yearLevel,
    semester: course.semester,
    courseType: course.courseType,
    prerequisites: (course.prerequisites ?? []).slice(0, 20),
  }))
}

export function buildHistory(history: AdvisorHistoryMessage[] | undefined): AdvisorHistoryMessage[] {
  return (history ?? [])
    .filter((message) => message.text.trim().length > 0)
    .slice(-6)
    .map((message) => ({
      role: message.role,
      text: message.text.trim().slice(0, 500),
    }))
}

function gradeFact(grade: Grade) {
  return {
    courseCode: normalizeGradeCourseCode(grade.courseCode),
    grade: typeof grade.grade === 'number' ? grade.grade.toFixed(2) : grade.grade,
    term: grade.term,
  }
}

/**
 * Aggregate context only. This deliberately excludes names, student IDs,
 * individual grades, standing, and any other student-specific record.
 */
export function buildCohortAdvisorRequest(input: CohortAdvisorInput): AdvisorCohortRequest {
  const courses = courseFacts(input.courses)

  const tutorialGroups = input.tutorialGroups
    .filter((list) => list.tutorialGroup && list.status !== 'CLOSED')
    .slice(0, 50)
    .map((list) => {
      const counts = reviewStudentCounts(list)
      return {
        courseCode: list.courseCode,
        term: list.term,
        status: list.status,
        confirmed: counts.confirmed,
        candidates: counts.candidates,
      }
    })

  const reviewLists = input.reviewLists
    .filter((list) => list.status !== 'CLOSED')
    .slice(0, 100)
    .map((list) => {
      const counts = reviewStudentCounts(list)
      return {
        courseCode: list.courseCode,
        type: list.type,
        tutorialGroup: list.tutorialGroup,
        status: list.status,
        confirmed: counts.confirmed,
        candidates: counts.candidates,
      }
    })

  const history = buildHistory(input.history)

  return {
    scope: 'cohort',
    question: input.question.trim().slice(0, 500),
    mode: input.mode ?? 'records',
    ...(history.length ? { history } : {}),
    context: {
      currentAcademicYear: input.currentAcademicYear,
      currentTerm: input.currentTerm,
      curriculum: { version: versionLabel(input.version), courses },
      cohort: {
        total: input.totalStudents,
        regular: input.regularCount,
        irregular: input.irregularCount,
        yearCounts: input.yearCounts.map(([label, count]) => ({ label, count })),
        topFailures: input.failureCounts.slice(0, 20),
        tutorialGroups,
        reviewLists,
      },
    },
  }
}

/**
 * Anonymized student context: academic snapshot only, never the student's
 * name, student ID, or email.
 */
export function buildStudentAdvisorRequest(input: StudentAdvisorInput): AdvisorStudentRequest {
  const { student, advice } = input
  const grades = student.grades ?? []
  const latest = latestAttempts(grades)
  const level = yearLevelFromEntry(student.entryYear, input.currentAcademicYear)
  const anonymize = (text: string) => anonymizeStudentText(text, student)
  const history = buildHistory(input.history?.map((message) => ({
    ...message,
    text: anonymize(message.text),
  })))
  const question = anonymize(input.question).trim().slice(0, 500)

  return {
    scope: 'student',
    question,
    mode: input.mode ?? 'records',
    ...(history.length ? { history } : {}),
    context: {
      currentAcademicYear: input.currentAcademicYear,
      currentTerm: input.currentTerm,
      curriculum: {
        version: versionLabel(input.version, 'Student curriculum'),
        courses: courseFacts(input.courses),
      },
      student: {
        yearLevel: yearLevelLabel(level),
        standing: student.standing,
        gpa: computeGpa(grades),
        earnedUnits: student.earnedUnits,
        requiredUnits: student.requiredUnits,
        nextTerm: advice.nextTerm
          ? {
            label: advice.nextTerm.label,
            academicYear: advice.nextTerm.academicYear,
            semester: advice.nextTerm.semester,
          }
          : null,
        summerTerm: advice.summerTerm
          ? {
            label: advice.summerTerm.label,
            academicYear: advice.summerTerm.academicYear,
            semester: 3 as const,
          }
          : null,
        summerUnitLimit: advice.summerUnitLimit,
        latestGrades: latest
          .filter((grade) => grade.grade !== 'PENDING')
          .slice(0, 300)
          .map(gradeFact),
        pendingCourses: latest
          .filter((grade) => grade.grade === 'PENDING')
          .slice(0, 100)
          .map(gradeFact),
        retakes: advice.retakes.slice(0, 100).map((item) => ({
          code: item.code,
          title: item.title,
          units: item.units,
          grade: item.grade,
          nextDownstream: item.nextDownstream,
          downstream: item.downstream,
        })),
        blockedNext: advice.nextBlockedCourses.slice(0, 100).map((item) => ({
          code: item.code,
          title: item.title,
          blockedBy: item.blockedBy.slice(0, 40),
        })),
        blockedOverall: advice.blockedCourses.slice(0, 200).map((item) => ({
          code: item.code,
          title: item.title,
          blockedBy: item.blockedBy.slice(0, 40),
        })),
        eligibleNext: advice.nextUnlockedCourses.slice(0, 100).map((course) => ({
          code: course.code,
          title: course.title,
          units: course.units,
        })),
        recommendedLoad: {
          totalUnits: advice.recommendedLoad.total,
          items: advice.recommendedLoad.items.slice(0, 100).map((item) => ({
            code: item.code,
            title: item.title,
            units: item.units,
            kind: item.kind,
          })),
        },
        summerLoad: {
          totalUnits: advice.summerLoad.total,
          items: advice.summerLoad.items.slice(0, 100).map((item) => ({
            code: item.code,
            title: item.title,
            units: item.units,
            kind: item.kind,
          })),
        },
      },
    },
  }
}
