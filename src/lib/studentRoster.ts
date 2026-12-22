import { academicStartYear, yearLevelFromEntry, yearLevelLabel } from './academic'
import { summarizeGrades } from './gradeImport'
import type { Course, CurriculumVersion, Grade, Standing, Student } from '@/types'

export const MAX_IMPORT_ROWS = 450
export const MAX_NAME_LENGTH = 80
export const MAX_ATTENTION_LENGTH = 240
export const MAX_STUDENT_ID_LENGTH = 32

export interface RosterStudentInput {
  name: string
  /** Legacy year level input; used only when no explicit school year started is provided. */
  yearLevel?: unknown
  curriculumVersion: CurriculumVersion | null
  needsAttention?: string
  /** When false, callers that capture failed subjects instead of a note do not require Needs Attention. */
  requireAttention?: boolean
  studentId?: string
  currentAcademicYear: string
  existingIds: Iterable<string>
  /** School year started (e.g. 2025, 2025-2026, AY 2025-2026); overrides year-level derivation. */
  entryYear?: unknown
  /** Existing grade history (including PENDING current enrollments). */
  grades?: Grade[]
  /** Courses of the student's curriculum, used to derive earned units and standing. */
  courses?: Pick<Course, 'code' | 'units'>[]
}

export interface RosterStudentBuild {
  student: Student | null
  errors: string[]
}

export function normalizeYearLevel(value: unknown): 1 | 2 | 3 | 4 | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 1 && value <= 4 ? value as 1 | 2 | 3 | 4 : null
  }

  const text = String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/\s+student$/, '')

  if (!text) return null

  const numeric = Number(text)
  if (Number.isInteger(numeric) && numeric >= 1 && numeric <= 4) {
    return numeric as 1 | 2 | 3 | 4
  }

  const ordinal = text.match(/^([1-4])(?:st|nd|rd|th)(?:\s*year)?$/)
  if (ordinal) return Number(ordinal[1]) as 1 | 2 | 3 | 4

  const year = text.match(/^(?:year|year level|level)\s*([1-4])$/)
  if (year) return Number(year[1]) as 1 | 2 | 3 | 4

  const words: Record<string, 1 | 2 | 3 | 4> = {
    first: 1,
    second: 2,
    third: 3,
    fourth: 4,
  }
  const firstWord = text.split(' ')[0] ?? ''
  return words[firstWord] ?? null
}

export function yearLevelInputLabel(value: unknown): string {
  const level = normalizeYearLevel(value)
  return level ? yearLevelLabel(level) : ''
}

function normalizedKey(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function matchCurriculumVersion(
  value: unknown,
  versions: CurriculumVersion[],
): CurriculumVersion | null {
  const key = normalizedKey(value)
  if (!key) return null

  const exact = versions.find((version) =>
    normalizedKey(version.code) === key
    || normalizedKey(version.name) === key
    || normalizedKey(version.year) === key,
  )
  if (exact) return exact

  const candidates = versions.filter((version) => {
    const code = normalizedKey(version.code)
    return code.includes(key) || key.includes(code)
  })
  return candidates.length === 1 ? candidates[0]! : null
}

export function deriveEntryYear(yearLevel: 1 | 2 | 3 | 4, currentAcademicYear: string): number {
  const current = academicStartYear(currentAcademicYear)
  if (!current) throw new Error('The current academic year is not configured correctly.')
  return current - (yearLevel - 1)
}

/** On-time 4-year batch graduation AY from matriculation year. */
export function deriveCohortYear(entryYear: number): string {
  return `${entryYear + 3}-${entryYear + 4}`
}

/** Format a start year as an academic year label, e.g. 2025 -> "2025-2026". */
export function formatAcademicYear(startYear: number): string {
  return `${startYear}-${startYear + 1}`
}

export function validateStudentId(value: string): string | null {
  const id = value.trim()
  if (!id) return 'Student ID is required.'
  if (id.length > MAX_STUDENT_ID_LENGTH) {
    return `Student ID must be ${MAX_STUDENT_ID_LENGTH} characters or fewer.`
  }
  if (!/^[A-Za-z0-9-]+$/.test(id)) {
    return 'Student ID may contain only letters, numbers, and hyphens.'
  }
  return null
}

export function generateStudentId(
  yearLevel: 1 | 2 | 3 | 4,
  entryYear: number,
  existingIds: Iterable<string>,
): string {
  const ids = new Set(existingIds)
  const prefix = String(entryYear).slice(-2)
  const level = String(yearLevel).padStart(2, '0')
  const pattern = new RegExp(`^${prefix}-${level}(\\d{2,3})$`)

  let highest = 0
  for (const id of ids) {
    const match = id.match(pattern)
    if (match) highest = Math.max(highest, Number(match[1]))
  }

  let sequence = highest + 1
  let candidate = `${prefix}-${level}${String(sequence).padStart(2, '0')}`
  while (ids.has(candidate)) {
    sequence += 1
    candidate = `${prefix}-${level}${String(sequence).padStart(2, '0')}`
  }
  return candidate
}

function parseEntryYear(value: unknown): { provided: boolean; year: number | null } {
  if (value == null || String(value).trim() === '') return { provided: false, year: null }

  let numeric: number
  if (typeof value === 'number') {
    numeric = value
  } else {
    const text = String(value).trim()
    const match = text.match(/^(?:AY\s*)?(\d{4})(?:\s*[-–—]\s*(\d{2,4}))?(.*)$/i)
    if (!match) return { provided: true, year: null }
    const remainder = (match[3] ?? '').trim()
    // Allow copied Add-student labels such as "AY 2025-2026 — 1st year now"
    // while still rejecting unrelated garbage or a second numeric year/range.
    if (remainder) {
      const delimiterMatch = remainder.match(/^[-–—(·•/]\s*(.*)$/)
      if (!delimiterMatch) return { provided: true, year: null }
      const tail = (delimiterMatch[1] ?? '').trim()
      if (!tail) return { provided: true, year: null }
      if (/^\d{2,4}(?:\D|$)/.test(tail) && !/^\d(?:st|nd|rd|th)\b/i.test(tail)) {
        return { provided: true, year: null }
      }
    }
    const start = Number(match[1])
    if (match[2]) {
      const rawEnd = match[2]
      const endShort = Number(rawEnd)
      const end = rawEnd.length === 2
        ? Math.floor(start / 100) * 100 + endShort + (endShort <= start % 100 ? 100 : 0)
        : endShort
      if (end !== start + 1) return { provided: true, year: null }
    }
    numeric = start
  }

  if (!Number.isInteger(numeric) || numeric < 1900 || numeric > 2200) {
    return { provided: true, year: null }
  }
  return { provided: true, year: numeric }
}

export function buildRosterStudent(input: RosterStudentInput): RosterStudentBuild {
  const errors: string[] = []
  const existingIds = new Set(input.existingIds)
  const name = input.name.trim().replace(/\s+/g, ' ')
  const needsAttention = (input.needsAttention ?? '').trim().replace(/\s+/g, ' ')
  const grades = (input.grades ?? []).map((grade) => ({ ...grade }))
  const hasGrades = grades.length > 0

  if (!name) errors.push('Name is required.')
  else if (name.length > MAX_NAME_LENGTH) {
    errors.push(`Name must be ${MAX_NAME_LENGTH} characters or fewer.`)
  }

  if (!input.curriculumVersion) errors.push('Select a curriculum version.')

  if (input.requireAttention !== false && !needsAttention && !hasGrades) {
    errors.push('Needs Attention is required.')
  } else if (needsAttention.length > MAX_ATTENTION_LENGTH) {
    errors.push(`Needs Attention must be ${MAX_ATTENTION_LENGTH} characters or fewer.`)
  }

  const explicitEntry = parseEntryYear(input.entryYear)
  if (explicitEntry.provided && explicitEntry.year === null) {
    errors.push('School year started must be a school year like 2024-2025 or 2025. Enter only the school year — the year level is calculated automatically.')
  }

  let yearLevel: 1 | 2 | 3 | 4 | null = null
  let derivedEntryYear: number | null = null
  if (explicitEntry.year !== null) {
    // School year started is the source of truth: calculate the current year level from it.
    yearLevel = yearLevelFromEntry(explicitEntry.year, input.currentAcademicYear)
  } else if (!explicitEntry.provided) {
    // Backward compatibility for legacy callers/workbooks using manual Year Level.
    yearLevel = normalizeYearLevel(input.yearLevel)
    if (!yearLevel) errors.push('School year started is required.')
    else {
      try {
        derivedEntryYear = deriveEntryYear(yearLevel, input.currentAcademicYear)
      } catch (cause) {
        errors.push((cause as Error).message)
      }
    }
  }
  const entryYear = explicitEntry.year ?? derivedEntryYear

  const currentStartYear = academicStartYear(input.currentAcademicYear)
  if (entryYear !== null && currentStartYear && entryYear > currentStartYear) {
    errors.push(`School year started cannot be later than the current academic year (${formatAcademicYear(currentStartYear)}).`)
  }

  let studentId = input.studentId?.trim() ?? ''
  if (studentId) {
    const idError = validateStudentId(studentId)
    if (idError) errors.push(idError)
    else if (existingIds.has(studentId)) errors.push(`Student ID ${studentId} already exists.`)
  } else if (yearLevel && entryYear) {
    studentId = generateStudentId(yearLevel, entryYear, existingIds)
  }

  if (errors.length || !yearLevel || !input.curriculumVersion || !entryYear) {
    return { student: null, errors }
  }

  const requiredUnits = input.curriculumVersion.totalUnits
  const summary = hasGrades
    ? summarizeGrades(
      grades,
      input.courses ?? [],
      input.currentAcademicYear,
      entryYear,
      requiredUnits,
    )
    : null

  const student: Student = {
    studentId,
    name,
    curriculumVersionId: input.curriculumVersion.id,
    entryYear,
    cohortYear: deriveCohortYear(entryYear),
    standing: (summary?.standing ?? 'Irregular') as Standing,
    ...(summary ? {} : { standingOverride: 'Irregular' as Standing }),
    ...(needsAttention ? { needsAttention } : {}),
    gpa: summary?.gpa ?? 0,
    earnedUnits: summary?.earnedUnits ?? 0,
    requiredUnits,
    grades,
  }

  return { student, errors: [] }
}
