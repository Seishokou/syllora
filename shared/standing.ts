import type { Grade } from './domain.js'

export interface TermInfo {
  academicYear: string
  semester: number
  key: string
  label: string
}

/** Numeric grade, or null for non-numeric marks (INC / W / DRP). */
export function numericGrade(grade: Grade): number | null {
  return typeof grade.grade === 'number' ? grade.grade : null
}

export function isPassed(grade: Grade): boolean {
  const value = numericGrade(grade)
  return value !== null && value > 0 && value <= 3
}

export function isFailed(grade: Grade): boolean {
  return numericGrade(grade) === 5
}

/** A latest 5.00 or INC attempt still needs retaking or completion. */
export function isFailedOrIncomplete(grade: Grade): boolean {
  return isFailed(grade) || grade.grade === 'INC'
}

/** A subject currently enrolled in, waiting for the final grade. */
export function isPending(grade: Grade): boolean {
  return grade.grade === 'PENDING'
}

export function gradeLabel(grade: Grade): string {
  if (isPending(grade)) return 'Pending'
  return typeof grade.grade === 'number' ? grade.grade.toFixed(2) : grade.grade
}

/** Parse a free-text term ("AY 2024-2025 / 1st Sem", "Summer 2025") into sortable parts. */
export function parseTerm(term: string): TermInfo {
  const rangeMatch = term.match(/(\d{4})\s*[-–]\s*(\d{4})/)
  const singleMatch = term.match(/(\d{4})/)
  const isSummer = /summer/i.test(term)

  let startYear = 0
  let academicYear = term
  if (rangeMatch) {
    startYear = Number(rangeMatch[1])
    academicYear = `${rangeMatch[1]}-${rangeMatch[2]}`
  } else if (singleMatch) {
    const year = Number(singleMatch[1])
    // "Summer 2025" is the summer at the end of AY 2024-2025, so it sorts
    // after that year's 2nd Semester and before AY 2025-2026.
    startYear = isSummer ? year - 1 : year
    academicYear = isSummer ? `${startYear}-${year}` : String(year)
  }

  let semester = 0
  if (isSummer) {
    semester = 3
  } else {
    const semMatch = term.match(/(\d)(?:st|nd|rd|th)\s*sem/i)
    if (semMatch) semester = Number(semMatch[1])
  }

  const key = `${String(startYear).padStart(4, '0')}-${semester}`
  return { academicYear, semester, key, label: term }
}

export function termKey(grade: Grade): string {
  if (grade.academicYear && grade.semester) {
    const year = grade.academicYear.match(/\d{4}/)?.[0] ?? '0000'
    return `${year}-${grade.semester}`
  }
  return parseTerm(grade.term).key
}

/** Keep only the latest attempt per course (retakes supersede earlier grades). */
export function latestAttempts(grades: Grade[]): Grade[] {
  const byCode = new Map<string, Grade>()
  grades.forEach((grade) => {
    const existing = byCode.get(grade.courseCode)
    if (!existing || termKey(grade) >= termKey(existing)) byCode.set(grade.courseCode, grade)
  })
  return [...byCode.values()]
}

/** GPA from the latest attempt per course, ignoring non-numeric marks. */
export function computeGpa(grades: Grade[]): number {
  const numeric = latestAttempts(grades)
    .map(numericGrade)
    .filter((value): value is number => value !== null && value > 0 && value <= 5)
  if (!numeric.length) return 0
  const sum = numeric.reduce((total, value) => total + value, 0)
  return Math.round((sum / numeric.length) * 100) / 100
}
