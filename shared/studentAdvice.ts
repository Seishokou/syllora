import type { Course, CourseType, Grade, Student } from './domain.js'
import { isFailedOrIncomplete, isPassed, latestAttempts, numericGrade } from './standing.js'
import { nextSemesterFor, unitLimitForSemester, type SemesterTerm } from './academic.js'
import { reviewTermOptions, type ReviewTerm } from './academicReviewCore.js'

export interface RetakeItem {
  code: string
  title: string
  units: number
  grade: number | 'INC'
  /** Blocked courses from this failed/INC prerequisite across the whole curriculum. */
  downstream: number
  /** Blocked courses in the immediate next semester from this failed prerequisite. */
  nextDownstream: number
}

export interface BlockedItem {
  code: string
  title: string
  /** Failed prerequisite roots that cause this block. */
  blockedBy: string[]
}

export interface LoadItem {
  code: string
  title: string
  units: number
  kind: 'retake' | 'new'
}

export interface StudentAdviceSnapshot {
  unitLimit: number
  failedCodes: string[]
  retakes: RetakeItem[]
  blockedCourses: BlockedItem[]
  nextBlockedCourses: BlockedItem[]
  nextTerm: SemesterTerm | null
  summerTerm: ReviewTerm | null
  summerUnitLimit: number
  nextUnlockedCourses: Course[]
  recommendedLoad: { items: LoadItem[]; total: number }
  summerLoad: { items: LoadItem[]; total: number }
}

export interface StudentAdvice extends StudentAdviceSnapshot {
  latest: Grade[]
  failedGrades: Grade[]
  passedCodes: string[]
  takenCodes: Set<string>
  unlockedCourses: Course[]
}

function buildLoad(candidates: LoadItem[], limit: number): { items: LoadItem[]; total: number } {
  const items: LoadItem[] = []
  let total = 0
  for (const item of candidates) {
    if (total + item.units > limit) continue
    items.push(item)
    total += item.units
  }
  return { items, total }
}

/**
 * Pure rule-based advising engine shared by the browser and the API server.
 * Derives retakes, blocked subjects, eligible subjects, and a suggested load
 * from a student's latest grades and the prerequisite graph of their curriculum.
 */
export function buildStudentAdvice(
  student: Student,
  courses: Course[],
  currentAcademicYear: string,
  currentTerm: string,
): StudentAdvice {
  const grades = student.grades ?? []
  const latest = latestAttempts(grades)
  const failedGrades = latest.filter(isFailedOrIncomplete)
  const failedCodes = failedGrades.map((grade) => grade.courseCode)
  const passedCodes = latest.filter(isPassed).map((grade) => grade.courseCode)
  const takenCodes = new Set(latest.map((grade) => grade.courseCode))

  const courseByCode = new Map(courses.map((course) => [course.code, course]))

  /** Reverse dependency map: prerequisite code -> courses that require it. */
  const dependents = new Map<string, string[]>()
  courses.forEach((course) => {
    ;(course.prerequisites ?? []).forEach((prerequisite) => {
      if (!dependents.has(prerequisite)) dependents.set(prerequisite, [])
      dependents.get(prerequisite)!.push(course.code)
    })
  })

  /** All courses transitively downstream of a given code. */
  function downstreamOf(code: string): Set<string> {
    const result = new Set<string>()
    const queue = [code]
    while (queue.length) {
      const current = queue.shift()!
      for (const next of dependents.get(current) ?? []) {
        if (next === code || result.has(next)) continue
        result.add(next)
        queue.push(next)
      }
    }
    return result
  }

  const blockedCodes = new Set<string>()
  failedCodes.forEach((code) => downstreamOf(code).forEach((dependent) => blockedCodes.add(dependent)))

  /** Failed root(s) responsible for each blocked course. */
  const blockedRoots = new Map<string, Set<string>>()
  failedCodes.forEach((code) => {
    downstreamOf(code).forEach((dependent) => {
      if (!blockedRoots.has(dependent)) blockedRoots.set(dependent, new Set())
      blockedRoots.get(dependent)!.add(code)
    })
  })

  const blockedCourses: BlockedItem[] = courses
    .filter((course) =>
      blockedCodes.has(course.code) &&
      !failedCodes.includes(course.code) &&
      !passedCodes.includes(course.code),
    )
    .map((course) => {
      const roots = [...(blockedRoots.get(course.code) ?? [])]
      return {
        code: course.code,
        title: course.title,
        blockedBy: roots.length
          ? roots
          : (course.prerequisites ?? []).filter((prerequisite) =>
            failedCodes.includes(prerequisite) || blockedCodes.has(prerequisite),
          ),
      }
    })
    .sort((a, b) => a.code.localeCompare(b.code))

  const nextTerm = nextSemesterFor(student.entryYear, currentAcademicYear, currentTerm)
  const unitLimit = nextTerm ? unitLimitForSemester(nextTerm.semester) : 30
  const summerTerm = reviewTermOptions(currentAcademicYear, currentTerm)
    .find((term) => term.semester === 3) ?? null
  const summerUnitLimit = unitLimitForSemester(3)

  const nextBlockedCourses: BlockedItem[] = nextTerm
    ? blockedCourses.filter((item) => {
      const course = courseByCode.get(item.code)
      return course?.yearLevel === nextTerm.yearLevel && course?.semester === nextTerm.semester
    })
    : []

  /** Unlocked, not-yet-taken subjects across the curriculum. */
  const unlockedCourses: Course[] = courses
    .filter((course) =>
      !takenCodes.has(course.code) &&
      !failedCodes.includes(course.code) &&
      (course.prerequisites ?? []).every((prerequisite) => passedCodes.includes(prerequisite)),
    )
    .sort((a, b) => {
      const order: Record<CourseType, number> = { core: 0, ge: 1, elective: 2 }
      return order[a.courseType] - order[b.courseType] || a.yearLevel - b.yearLevel || a.semester - b.semester
    })

  const nextUnlockedCourses: Course[] = nextTerm
    ? unlockedCourses.filter((course) =>
      course.yearLevel === nextTerm.yearLevel && course.semester === nextTerm.semester,
    )
    : []

  const retakes: RetakeItem[] = failedGrades
    .map((grade) => {
      const course = courseByCode.get(grade.courseCode)
      const downstream = downstreamOf(grade.courseCode)
      return {
        code: grade.courseCode,
        title: course?.title ?? 'Course not in active prospectus',
        units: course?.units ?? 3,
        grade: numericGrade(grade) ?? ('INC' as const),
        downstream: blockedCourses.filter((item) => downstream.has(item.code)).length,
        nextDownstream: nextBlockedCourses.filter((item) => downstream.has(item.code)).length,
      }
    })
    .sort((a, b) =>
      (b.nextDownstream - a.nextDownstream) ||
      (b.downstream - a.downstream) ||
      a.code.localeCompare(b.code),
    )

  const retakeLoadItems: LoadItem[] = retakes.map((retake) => ({
    code: retake.code,
    title: retake.title,
    units: retake.units,
    kind: 'retake' as const,
  }))

  const recommendedLoad = buildLoad([
    ...retakeLoadItems,
    ...nextUnlockedCourses.map((course) => ({
      code: course.code,
      title: course.title,
      units: course.units,
      kind: 'new' as const,
    })),
  ], unitLimit)

  /** Summer catch-up is retake-only by policy and capped at the summer unit limit. */
  const summerLoad = summerTerm
    ? buildLoad(retakeLoadItems, summerUnitLimit)
    : { items: [] as LoadItem[], total: 0 }

  return {
    unitLimit,
    latest,
    failedGrades,
    failedCodes,
    passedCodes,
    takenCodes,
    nextTerm,
    summerTerm,
    summerUnitLimit,
    retakes,
    blockedCourses,
    nextBlockedCourses,
    unlockedCourses,
    nextUnlockedCourses,
    recommendedLoad,
    summerLoad,
  }
}
