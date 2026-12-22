import type { Course, Grade, GradeValue, Standing } from '@/types'
import { normalizeGradeCourseCode } from '@shared/courseCode'
import { computeGpa, isPassed, latestAttempts } from './standing'
import { studentStanding } from './academic'

export { normalizeGradeCourseCode } from '@shared/courseCode'

export const GRADE_IMPORT_HEADERS = [
  'Student ID',
  'Course Code',
  'Grade',
  'Academic Year',
  'Semester',
] as const

export const MAX_GRADE_ROWS = 30_000

export interface GradeTerm {
  /** Canonical term label stored with the grade, e.g. "AY 2024-2025 / 1st Sem" or "Summer 2025". */
  term: string
  academicYear: string
  semester: 1 | 2 | 3
}

export interface ParsedGradeValue {
  grade?: GradeValue
  error?: string
}

export interface ParsedTerm {
  info?: GradeTerm
  error?: string
}

export function parseGradeValue(raw: unknown): ParsedGradeValue {
  const text = typeof raw === 'number' ? String(raw) : String(raw ?? '').trim()
  if (!text) return { error: 'Grade is required.' }

  const upper = text.toUpperCase().replace(/\s+/g, ' ')

  if (upper === 'INC' || upper === 'W' || upper === 'DRP') {
    return { grade: upper as GradeValue }
  }
  if (upper === 'PENDING' || upper === 'IN PROGRESS' || upper === 'IN-PROGRESS') {
    return { grade: 'PENDING' }
  }

  if (/^\d+(?:\.\d+)?$/.test(upper)) {
    const value = Number(upper)
    if (Number.isFinite(value) && (value === 5 || (value >= 1 && value <= 3))) {
      return { grade: value }
    }
  }

  return { error: 'Grade must be 1.00–3.00, 5.00, INC, W, DRP, or PENDING.' }
}

/** Parse a combined term cell ("AY 2024-2025 / 1st Sem" or "Summer 2025"). */
export function parseTermCell(raw: unknown): ParsedTerm {
  const text = String(raw ?? '').trim().replace(/\s+/g, ' ')
  if (!text) return { error: 'Term is required.' }

  const regular = text.match(/^AY\s*(\d{4})\s*[-–]\s*(\d{4})\s*\/\s*(1st|2nd)\s*Sem(?:ester)?$/i)
  if (regular) {
    const start = Number(regular[1])
    const end = Number(regular[2])
    if (end !== start + 1) return { error: 'Term academic year must be consecutive, e.g. AY 2024-2025.' }
    const semester = regular[3]!.toLowerCase().startsWith('1') ? 1 : 2
    return {
      info: {
        term: `AY ${start}-${end} / ${semester === 1 ? '1st' : '2nd'} Sem`,
        academicYear: `${start}-${end}`,
        semester,
      },
    }
  }

  const summer = text.match(/^Summer\s+(\d{4})$/i)
  if (summer) {
    const year = Number(summer[1])
    return {
      info: {
        term: `Summer ${year}`,
        academicYear: `${year - 1}-${year}`,
        semester: 3,
      },
    }
  }

  return { error: 'Term must be "AY YYYY-YYYY / 1st Sem", "AY YYYY-YYYY / 2nd Sem", or "Summer YYYY".' }
}

export function parseAcademicYear(raw: unknown): { academicYear?: string; error?: string } {
  const text = String(raw ?? '').trim().replace(/[–]/g, '-').replace(/\s+/g, ' ')
  if (!text) return { error: 'Academic Year is required.' }
  const match = text.match(/^(\d{4})\s*-\s*(\d{4})$/)
  if (!match) return { error: 'Academic Year must look like 2024-2025.' }
  const start = Number(match[1])
  const end = Number(match[2])
  if (end !== start + 1) return { error: 'Academic Year must be consecutive, e.g. 2024-2025.' }
  return { academicYear: `${start}-${end}` }
}

export function parseSemester(raw: unknown): { semester?: 1 | 2 | 3; error?: string } {
  const text = String(raw ?? '').trim().toLowerCase().replace(/[._]/g, ' ').replace(/\s+/g, ' ')
  if (!text) return { error: 'Semester is required.' }
  if (/^(?:1|1st|first)(?:\s*(?:sem|semester))?$/.test(text)) return { semester: 1 }
  if (/^(?:2|2nd|second)(?:\s*(?:sem|semester))?$/.test(text)) return { semester: 2 }
  if (/^summer(?:\s*(?:term|sem|semester))?$/.test(text)) return { semester: 3 }
  return { error: 'Semester must be 1st Sem, 2nd Sem, or Summer.' }
}

/** Build the canonical stored term from separate Academic Year and Semester cells. */
export function buildGradeTerm(academicYearRaw: unknown, semesterRaw: unknown): ParsedTerm {
  const year = parseAcademicYear(academicYearRaw)
  if (year.error) return { error: year.error }
  const semester = parseSemester(semesterRaw)
  if (semester.error) return { error: semester.error }
  const ay = year.academicYear!
  const sem = semester.semester!
  if (sem === 3) {
    const end = Number(ay.slice(5, 9))
    return { info: { term: `Summer ${end}`, academicYear: ay, semester: 3 } }
  }
  return {
    info: {
      term: `AY ${ay} / ${sem === 1 ? '1st' : '2nd'} Sem`,
      academicYear: ay,
      semester: sem,
    },
  }
}

export function findCourseForGrade(
  courses: Pick<Course, 'code'>[],
  rawCode: unknown,
): Pick<Course, 'code'> | null {
  const code = normalizeGradeCourseCode(rawCode)
  if (!code) return null
  return courses.find((course) => normalizeGradeCourseCode(course.code) === code) ?? null
}

export interface GradeSummary {
  gpa: number
  earnedUnits: number
  standing: Standing
  gradeCount: number
  passedCount: number
  failedCount: number
  pendingCount: number
  incompleteCount: number
}

/**
 * Derive stored student metrics from the grade history and the student's
 * curriculum courses. Only the latest attempt per course counts.
 */
export function summarizeGrades(
  grades: Grade[],
  courses: Pick<Course, 'code' | 'units'>[],
  currentAcademicYear: string,
  entryYear: number,
  requiredUnits: number,
): GradeSummary {
  const unitsByCode = new Map(courses.map((course) => [normalizeGradeCourseCode(course.code), course.units]))
  const latest = latestAttempts(grades)
  const earnedUnits = latest
    .filter(isPassed)
    .reduce((sum, grade) => sum + (unitsByCode.get(normalizeGradeCourseCode(grade.courseCode)) ?? 0), 0)
  const gpa = computeGpa(grades)
  const standing = studentStanding(
    { entryYear, earnedUnits, requiredUnits, grades },
    currentAcademicYear,
  )

  return {
    gpa,
    earnedUnits,
    standing,
    gradeCount: grades.length,
    passedCount: latest.filter(isPassed).length,
    failedCount: latest.filter((grade) => grade.grade === 5).length,
    pendingCount: latest.filter((grade) => grade.grade === 'PENDING').length,
    incompleteCount: latest.filter((grade) => grade.grade === 'INC' || grade.grade === 'W' || grade.grade === 'DRP').length,
  }
}
