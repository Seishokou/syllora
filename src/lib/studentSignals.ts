import type { Course, Student } from '@/types'
import { isFailedOrIncomplete, isPassed, latestAttempts } from './standing'
import { nextSemesterFor, type SemesterTerm } from './academic'

export interface StudentSignals {
  /** Failed subjects on the latest attempt per course. */
  failedCount: number
  failedCodes: string[]
  /** Courses that cannot be taken in the immediate next semester. */
  nextBlockedCount: number
  nextBlockedCodes: string[]
  /** All courses blocked anywhere downstream. */
  totalBlockedCount: number
  totalBlockedCodes: string[]
  nextTerm: SemesterTerm | null
}

/**
 * Derive the roster attention signals from the same latest-attempt rules used
 * by the diagnostic profile and the advising engine.
 */
export function studentSignals(
  student: Student,
  courses: Course[],
  currentAcademicYear: string,
  currentTerm: string,
): StudentSignals {
  const latest = latestAttempts(student.grades)
  const failedCodes = latest.filter(isFailedOrIncomplete).map((grade) => grade.courseCode)
  const passedCodes = new Set(latest.filter(isPassed).map((grade) => grade.courseCode))

  const dependents = new Map<string, string[]>()
  courses.forEach((course) => {
    course.prerequisites.forEach((prerequisite) => {
      if (!dependents.has(prerequisite)) dependents.set(prerequisite, [])
      dependents.get(prerequisite)!.push(course.code)
    })
  })

  const blocked = new Set<string>()
  const queue = [...failedCodes]
  while (queue.length) {
    const current = queue.shift()!
    for (const next of dependents.get(current) ?? []) {
      if (next === current || blocked.has(next) || failedCodes.includes(next)) continue
      blocked.add(next)
      queue.push(next)
    }
  }

  const totalBlockedCourses = courses.filter((course) =>
    blocked.has(course.code) &&
    !failedCodes.includes(course.code) &&
    !passedCodes.has(course.code),
  )
  const nextTerm = nextSemesterFor(student.entryYear, currentAcademicYear, currentTerm)
  const nextBlockedCourses = nextTerm
    ? totalBlockedCourses.filter((course) =>
      course.yearLevel === nextTerm.yearLevel && course.semester === nextTerm.semester,
    )
    : []

  return {
    failedCount: failedCodes.length,
    failedCodes,
    nextBlockedCount: nextBlockedCourses.length,
    nextBlockedCodes: nextBlockedCourses.map((course) => course.code),
    totalBlockedCount: totalBlockedCourses.length,
    totalBlockedCodes: totalBlockedCourses.map((course) => course.code),
    nextTerm,
  }
}
