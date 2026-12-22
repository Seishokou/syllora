import type { Course, CourseType } from '@/types'

export const SEMESTER_OPTIONS = [
  { value: 1, label: '1st Semester' },
  { value: 2, label: '2nd Semester' },
  { value: 3, label: 'Summer' },
] as const

/** Ordinal for a curriculum year, e.g. 1 -> "1st". */
export function ordinal(value: number): string {
  const mod100 = value % 100
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`
  switch (value % 10) {
    case 1: return `${value}st`
    case 2: return `${value}nd`
    case 3: return `${value}rd`
    default: return `${value}th`
  }
}

/** Plain-language year label, e.g. "1st Year". */
export function yearLabel(year: number): string {
  return `${ordinal(year)} Year`
}

/** Plain-language semester label, e.g. "2nd Semester" or "Summer". */
export function semesterLabel(semester: number): string {
  if (semester === 1) return '1st Semester'
  if (semester === 2) return '2nd Semester'
  if (semester === 3) return 'Summer'
  return `Semester ${semester}`
}

/** Full placement in plain words, e.g. "1st Year · 2nd Semester". */
export function placementLabel(year: number, semester: number): string {
  return `${yearLabel(year)} · ${semesterLabel(semester)}`
}

/** Placement for a stored course. */
export function coursePlacement(course: Pick<Course, 'yearLevel' | 'semester'>): string {
  return placementLabel(course.yearLevel, course.semester)
}

/** Human-readable subject type. Option A display labels: Core shows as Major, GE as Minor. */
export function courseTypeLabel(type: CourseType): string {
  if (type === 'ge') return 'Minor subject (General Education)'
  if (type === 'elective') return 'Elective'
  return 'Major subject (Core)'
}

/** Short subject type for dense table badges. */
export function courseTypeShortLabel(type: CourseType): string {
  if (type === 'ge') return 'Minor'
  if (type === 'elective') return 'Elective'
  return 'Major'
}

/** Stable, code-first ordering for subjects inside a term. */
export function compareCourseCode(a: Pick<Course, 'code'>, b: Pick<Course, 'code'>): number {
  return a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' })
}
