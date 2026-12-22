import { summarizeGrades } from './gradeImport'
import { isFailed, latestAttempts, parseTerm, termKey } from './standing'
import type { Course, Grade, Standing, Student } from '@/types'

/** Latest failed/INC course codes for a student. */
export function failedSubjectCodesForStudent(student: Pick<Student, 'grades'>): string[] {
  return [...new Set(latestAttempts(student.grades)
    .filter((grade) => isFailed(grade) || grade.grade === 'INC')
    .map((grade) => grade.courseCode))]
}

/** Build the manual failing-grade record used when adding failed subjects. */
export function failureGradeForCourse(courseCode: string, term: string): Grade {
  const termInfo = parseTerm(term)
  return {
    courseCode,
    grade: 5,
    term,
    ...(termInfo.academicYear ? { academicYear: termInfo.academicYear } : {}),
    ...(termInfo.semester ? { semester: termInfo.semester } : {}),
  }
}

export interface UpdatedStudentFailures {
  grades: Grade[]
  gpa: number
  earnedUnits: number
  standing: Standing
  standingOverride?: Standing
  changed: boolean
}

/**
 * Apply an edited failed-subject selection to a student's grade history.
 * - Deselecting a currently failed/INC subject removes its failing/INC attempts
 *   so an older failing attempt does not resurface.
 * - Newly selected subjects get a 5.00 attempt in the configured current term.
 * - The student summary (GPA, earned units, standing) is recalculated from the
 *   resulting grade history using the same rules as the rest of the app.
 */
export function applyFailedSubjectSelection(input: {
  student: Student
  selectedCodes: string[]
  courses: Pick<Course, 'code' | 'units'>[]
  currentTerm: string
  currentAcademicYear: string
}): UpdatedStudentFailures {
  const { student, courses, currentTerm, currentAcademicYear } = input
  const selectedCodes = [...new Set(input.selectedCodes)]
  const selectedSet = new Set(selectedCodes)
  const currentFailedCodes = failedSubjectCodesForStudent(student)
  const currentFailedSet = new Set(currentFailedCodes)
  const removedCodes = new Set(currentFailedCodes.filter((code) => !selectedSet.has(code)))
  const courseCodes = new Set(courses.map((course) => course.code))
  const addedCodes = selectedCodes.filter((code) => !currentFailedSet.has(code) && courseCodes.has(code))

  let nextGrades = student.grades
    .filter((grade) => !(removedCodes.has(grade.courseCode) && (isFailed(grade) || grade.grade === 'INC')))
    .map((grade) => ({ ...grade }))

  for (const code of addedCodes) {
    const failure = failureGradeForCourse(code, currentTerm)
    const failureKey = termKey(failure)
    nextGrades = nextGrades.filter((grade) => !(grade.courseCode === code && termKey(grade) === failureKey))
    nextGrades.push(failure)
  }

  const summary = summarizeGrades(
    nextGrades,
    courses,
    currentAcademicYear,
    student.entryYear,
    student.requiredUnits,
  )

  return {
    grades: nextGrades,
    gpa: summary.gpa,
    earnedUnits: summary.earnedUnits,
    standing: summary.standing,
    ...(nextGrades.length === 0 ? { standingOverride: 'Irregular' as Standing } : {}),
    changed: removedCodes.size > 0 || addedCodes.length > 0,
  }
}
