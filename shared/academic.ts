import type { Standing, Student } from './domain.js'
import { REGULAR_SEMESTER_UNIT_LIMIT, SUMMER_UNIT_LIMIT } from './policy.js'
import { isFailed, latestAttempts, parseTerm } from './standing.js'

export { REGULAR_SEMESTER_UNIT_LIMIT, SUMMER_UNIT_LIMIT }

export type YearLevel = 1 | 2 | 3 | 4

/** Start year of an academic-year string like "2024-2025". */
export function academicStartYear(academicYear: string): number {
  return Number(academicYear.match(/\d{4}/)?.[0] ?? '0')
}

/** Year level from matriculation year and the configured current academic year. */
export function yearLevelFromEntry(entryYear: number, currentAcademicYear: string): YearLevel {
  const current = academicStartYear(currentAcademicYear)
  if (!current || !entryYear) return 1
  const raw = current - entryYear + 1
  if (raw < 1) return 1
  return Math.min(raw, 4) as YearLevel
}

/** True when the raw computed year exceeds the 4-year program. */
export function isOverstaying(entryYear: number, currentAcademicYear: string): boolean {
  const current = academicStartYear(currentAcademicYear)
  if (!current || !entryYear) return false
  return current - entryYear + 1 > 4
}

export interface AcademicYearInputResult {
  value?: string
  error?: string
}

/**
 * Normalize manual academic-year input ("2026", "2026-2027", "AY 2026-2027",
 * or en-dash ranges) into the stored YYYY-YYYY format.
 */
export function normalizeAcademicYearInput(raw: string): AcademicYearInputResult {
  const cleaned = raw
    .trim()
    .replace(/^AY\s*/i, '')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\s*-\s*/g, '-')
  if (!cleaned) {
    return { error: 'Current academic year must be formatted like 2025-2026.' }
  }

  const single = cleaned.match(/^(\d{4})$/)
  const range = cleaned.match(/^(\d{4})-(\d{4})$/)
  if (!single && !range) {
    return { error: 'Current academic year must be formatted like 2025-2026.' }
  }

  const start = Number(single ? single[1] : range![1])
  const end = single ? start + 1 : Number(range![2])
  if (!Number.isInteger(start) || !Number.isInteger(end)
    || start < 1900 || start > 2200 || end !== start + 1) {
    return { error: 'Current academic year must be two consecutive four-digit years, e.g. 2025-2026.' }
  }
  return { value: `${start}-${end}` }
}

export function unitLimitForSemester(semester: number): number {
  return semester === 3 ? SUMMER_UNIT_LIMIT : REGULAR_SEMESTER_UNIT_LIMIT
}

export interface SemesterTerm {
  yearLevel: YearLevel
  semester: 1 | 2 | 3
  academicYear: string
  label: string
}

/**
 * The next regular semester after the configured current term.
 * Summer is treated as the end of the current academic year.
 */
export function nextSemesterFor(
  entryYear: number,
  currentAcademicYear: string,
  currentTerm: string,
): SemesterTerm | null {
  const currentLevel = yearLevelFromEntry(entryYear, currentAcademicYear)
  const currentSemester = parseTerm(currentTerm).semester

  if (currentSemester === 1) {
    return {
      yearLevel: currentLevel,
      semester: 2,
      academicYear: currentAcademicYear,
      label: `${yearLevelLabel(currentLevel)} · 2nd Sem`,
    }
  }

  if (currentSemester === 2 || currentSemester === 3) {
    if (currentLevel === 4) return null
    const nextLevel = (currentLevel + 1) as YearLevel
    const start = academicStartYear(currentAcademicYear)
    const academicYear = start ? `${start + 1}-${start + 2}` : currentAcademicYear
    return {
      yearLevel: nextLevel,
      semester: 1,
      academicYear,
      label: `${yearLevelLabel(nextLevel)} · 1st Sem`,
    }
  }

  return null
}

export function yearLevelLabel(level: YearLevel): string {
  const ordinals: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th' }
  return `${ordinals[level] ?? `${level}th`} year`
}

/** Units a student should have earned by a given year level. */
export function expectedUnits(level: YearLevel, requiredUnits: number): number {
  // At the START of year level N, the student should have completed N-1 years.
  const completedYears = level - 1
  return Math.min(Math.round((requiredUnits / 4) * completedYears), requiredUnits)
}

/** Regular = no unresolved 5.00 AND on-schedule unit progression for the year level. */
export function studentStanding(
  student: Pick<Student, 'entryYear' | 'earnedUnits' | 'requiredUnits' | 'grades'>,
  currentAcademicYear: string,
): Standing {
  const level = yearLevelFromEntry(student.entryYear, currentAcademicYear)
  const onSchedule = student.earnedUnits >= expectedUnits(level, student.requiredUnits)
  // Only the latest attempt per course counts; a passed retake supersedes an older 5.00.
  const hasFailure = latestAttempts(student.grades).some(isFailed)
  return !hasFailure && onSchedule ? 'Regular' : 'Irregular'
}
