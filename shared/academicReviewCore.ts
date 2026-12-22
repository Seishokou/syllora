import type { AcademicReviewList } from './domain.js'
import { parseTerm } from './standing.js'

export interface ReviewTerm {
  academicYear: string
  semester: 1 | 2 | 3
  label: string
}

export function regularTerm(academicYear: string, semester: 1 | 2): ReviewTerm {
  return {
    academicYear,
    semester,
    label: `AY ${academicYear} / ${semester === 1 ? '1st' : '2nd'} Sem`,
  }
}

/**
 * Review terms available from the configured current term.
 * Retake may use the next regular term or Summer; advance may use regular only.
 */
export function reviewTermOptions(currentAcademicYear: string, currentTerm: string): ReviewTerm[] {
  const startYear = Number(currentAcademicYear.match(/\d{4}/)?.[0] ?? 0)
  const currentSemester = parseTerm(currentTerm).semester
  const nextAcademicYear = startYear ? `${startYear + 1}-${startYear + 2}` : currentAcademicYear
  const summer: ReviewTerm = {
    academicYear: currentAcademicYear,
    semester: 3,
    label: startYear ? `Summer ${startYear + 1}` : 'Summer',
  }

  if (currentSemester === 1) {
    return [regularTerm(currentAcademicYear, 2), summer]
  }
  if (currentSemester === 2) {
    return [summer, regularTerm(nextAcademicYear, 1)]
  }
  if (currentSemester === 3) {
    return [regularTerm(nextAcademicYear, 1)]
  }
  return [regularTerm(currentAcademicYear, 2), summer]
}

export function reviewStudentCounts(list: AcademicReviewList): {
  confirmed: number
  candidates: number
  removed: number
  total: number
} {
  const confirmed = list.students.filter((entry) => entry.status === 'CONFIRMED').length
  const candidates = list.students.filter((entry) => entry.status === 'CANDIDATE').length
  const removed = list.students.filter((entry) => entry.status === 'REMOVED').length
  return { confirmed, candidates, removed, total: confirmed + candidates }
}
