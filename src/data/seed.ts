import type { Grade, Student } from '@/types'
import { computeGpa, isPassed, latestAttempts, parseTerm } from '@/lib/standing'

type CourseSpec = readonly [code: string, units: number]

interface RosterTerm {
  term: string
  courses: CourseSpec[]
  failed?: string[]
}

interface SummerCourseSpec {
  code: string
  units: number
  grade: number
}

interface SummerSpec {
  term: string
  fromTerm: string
  /** Passing subjects relocated from the regular term into the summer term. */
  move: string[]
  /** Additional summer subjects, e.g. an advance GE. */
  add?: SummerCourseSpec[]
}

interface RosterSpec {
  studentId: string
  name: string
  curriculumVersionId: 'cpe-2023' | 'cpe-2019'
  entryYear: number
  cohortYear: string
  severity: 'mild' | 'severe'
  terms: RosterTerm[]
  summer?: SummerSpec
}

// Exact course codes and units from the imported cpe-2023 prospectus.
const CPE2023_Y1S1: CourseSpec[] = [
  ['CPE 111', 1], ['CPE 112', 2], ['CPE 113', 1], ['ECHEM 111', 4], ['EMATH 100', 3],
  ['EMATH 111', 4], ['GEN ED 4', 3], ['NSTP 1', 3], ['PE 1', 2], ['RS 1', 3],
]
const CPE2023_Y1S2: CourseSpec[] = [
  ['CPE 121', 2], ['EMATH 121', 4], ['EMATH 122', 3], ['EPHYS 121', 4], ['GE E1', 3],
  ['GEN ED 1', 3], ['NSTP 2', 3], ['PE 2', 2], ['RS 2', 3],
]
const CPE2023_Y2S1: CourseSpec[] = [
  ['CPE 211', 2], ['CPE 212', 4], ['EMATH 211', 3], ['ES 211', 3], ['GEN ED 6', 3],
  ['GEN ED 7', 3], ['PE 3', 2], ['RS 3', 3], ['SKLDRV', 1],
]
const CPE2023_Y2S2: CourseSpec[] = [
  ['CPE 221', 4], ['CPE 222', 4], ['CPE 223', 4], ['ES 221', 1], ['GEN ED 5', 3],
  ['GEN ED 8', 3], ['PE 4', 2], ['RS 4', 3],
]
const CPE2023_Y3S1: CourseSpec[] = [
  ['CPE 311', 4], ['CPE 312', 2], ['CPE 313', 3], ['CPE 315', 3], ['CPE 316', 3],
  ['CPE 317', 1], ['CPE 318', 4], ['EMATH 311', 3], ['GE E2', 3],
]

// Exact course codes and units from the imported cpe-2019 prospectus.
const CPE2019_Y1S1: CourseSpec[] = [
  ['CPE 111', 1], ['CPE 112', 2], ['ECHEM 111', 4], ['EMATH 100', 3], ['EMATH 111', 3],
  ['GEN ED 1', 3], ['NSTP 1', 3], ['PE 1', 2], ['RS 1', 3],
]
const CPE2019_Y1S2: CourseSpec[] = [
  ['CPE 121', 2], ['EMATH 121', 3], ['EPHYS 121', 4], ['GE L1', 3], ['GEN ED 4', 3],
  ['NSTP 2', 3], ['PE 2', 2], ['RS 2', 3],
]
const CPE2019_Y2S1: CourseSpec[] = [
  ['CPE 211', 2], ['CPE 212', 4], ['CPE 213', 3], ['EMATH 211', 3], ['ES 211', 3],
  ['ES 212', 1], ['GEN ED 6', 3], ['GEN ED 7', 3], ['PE 3', 2], ['RS 3', 3],
]
const CPE2019_Y2S2: CourseSpec[] = [
  ['CPE 221', 4], ['CPE 222', 4], ['CPE 223', 4], ['EMATH 123', 3], ['GEN ED 5', 3],
  ['GEN ED 8', 3], ['PE 4', 2], ['RS 4', 3], ['SKLDRV', 1],
]
const CPE2019_Y3S1: CourseSpec[] = [
  ['CPE 311', 4], ['CPE 312', 3], ['CPE 313', 3], ['CPE 314', 1], ['CPE 315', 3],
  ['CPE 316', 3], ['CPE 317', 1], ['GE L2', 3], ['GE L3', 3], ['GEN ED 2', 3],
]
const CPE2019_Y3S2: CourseSpec[] = [
  ['CPE 321', 3], ['CPE 322', 4], ['CPE 323', 4], ['CPE 324', 2], ['CPE 325', 2],
  ['CPE 326', 2], ['ES 321', 3], ['GEN ED 3', 3], ['GEN ED 9', 3],
]
const CPE2019_Y4S1: CourseSpec[] = [
  ['CPE 411', 4], ['CPE 412', 4], ['CPE 413', 3], ['CPE 414', 4], ['CPE 415', 4],
  ['CPE 416', 3], ['CPE 417', 3],
]
const CPE2019_Y4S1_ELIGIBLE = CPE2019_Y4S1.filter(([code]) =>
  ['CPE 413', 'CPE 415', 'CPE 416', 'CPE 417'].includes(code),
)

function buildStudent(spec: RosterSpec): Student {
  let passIndex = 0
  const grades: Grade[] = []
  const unitsByCode = new Map<string, number>()

  for (const term of spec.terms) {
    for (const [code, units] of term.courses) {
      unitsByCode.set(code, units)
      const failed = term.failed?.includes(code) ?? false
      if (failed) {
        grades.push({ courseCode: code, grade: 5, term: term.term })
        continue
      }
      const pattern = spec.severity === 'mild' ? [1.5, 1.75] : [2, 2.25, 2.5]
      grades.push({
        courseCode: code,
        grade: pattern[passIndex % pattern.length]!,
        term: term.term,
      })
      passIndex += 1
    }
  }

  const summer = spec.summer
  if (summer) {
    const summerInfo = parseTerm(summer.term)
    if (summerInfo.semester !== 3) {
      throw new Error(`${spec.studentId}: ${summer.term} is not a Summer term`)
    }

    for (const code of summer.move) {
      const grade = grades.find((entry) => entry.courseCode === code && entry.term === summer.fromTerm)
      if (!grade) {
        throw new Error(`${spec.studentId}: ${code} is not in ${summer.fromTerm}`)
      }
      if (grade.grade === 5) {
        throw new Error(`${spec.studentId}: ${code} is failed and cannot move to Summer`)
      }
      grade.term = summer.term
      grade.academicYear = summerInfo.academicYear
      grade.semester = 3
    }

    for (const entry of summer.add ?? []) {
      unitsByCode.set(entry.code, entry.units)
      grades.push({
        courseCode: entry.code,
        grade: entry.grade,
        term: summer.term,
        academicYear: summerInfo.academicYear,
        semester: 3,
      })
    }

    const summerGrades = grades.filter((grade) => grade.term === summer.term)
    const summerUnits = summerGrades.reduce(
      (sum, grade) => sum + (unitsByCode.get(grade.courseCode) ?? 0),
      0,
    )
    if (summerGrades.length !== 2) {
      throw new Error(`${spec.studentId}: Summer must contain exactly 2 subjects`)
    }
    if (summerUnits > 8) {
      throw new Error(`${spec.studentId}: Summer load is ${summerUnits} units (max 8)`)
    }
  }

  const latest = latestAttempts(grades)
  const earnedUnits = latest
    .filter(isPassed)
    .reduce((sum, grade) => sum + (unitsByCode.get(grade.courseCode) ?? 0), 0)

  return {
    studentId: spec.studentId,
    name: spec.name,
    curriculumVersionId: spec.curriculumVersionId,
    entryYear: spec.entryYear,
    cohortYear: spec.cohortYear,
    standing: 'Irregular',
    gpa: computeGpa(grades),
    earnedUnits,
    requiredUnits: spec.curriculumVersionId === 'cpe-2023' ? 189 : 185,
    grades,
  }
}

// entryYear is the matriculation academic year (start year), recorded explicitly.
// The ID prefix is not parsed at runtime. Current AY is 2025-2026.
const roster: RosterSpec[] = [
  {
    studentId: '25-0101', name: 'Alyssa Cruz', curriculumVersionId: 'cpe-2023',
    entryYear: 2025, cohortYear: '2028-2029', severity: 'mild',
    terms: [{ term: 'AY 2025-2026 / 1st Sem', courses: CPE2023_Y1S1, failed: ['GEN ED 4'] }],
    summer: {
      term: 'Summer 2025',
      fromTerm: 'AY 2025-2026 / 1st Sem',
      move: ['ECHEM 111'],
      add: [{ code: 'GEN ED 1', units: 3, grade: 1.75 }],
    },
  },
  {
    studentId: '25-0102', name: 'Bryan Lim', curriculumVersionId: 'cpe-2023',
    entryYear: 2025, cohortYear: '2028-2029', severity: 'severe',
    terms: [{ term: 'AY 2025-2026 / 1st Sem', courses: CPE2023_Y1S1, failed: ['EMATH 111', 'CPE 112'] }],
    summer: {
      term: 'Summer 2025',
      fromTerm: 'AY 2025-2026 / 1st Sem',
      move: ['ECHEM 111', 'GEN ED 4'],
    },
  },
  {
    studentId: '24-0201', name: 'Carla Santos', curriculumVersionId: 'cpe-2023',
    entryYear: 2024, cohortYear: '2027-2028', severity: 'mild',
    terms: [
      { term: 'AY 2024-2025 / 1st Sem', courses: CPE2023_Y1S1 },
      { term: 'AY 2024-2025 / 2nd Sem', courses: CPE2023_Y1S2 },
      { term: 'AY 2025-2026 / 1st Sem', courses: CPE2023_Y2S1, failed: ['ES 211'] },
    ],
    summer: {
      term: 'Summer 2025',
      fromTerm: 'AY 2025-2026 / 1st Sem',
      move: ['CPE 212', 'GEN ED 6'],
    },
  },
  {
    studentId: '24-0202', name: 'Daniel Reyes', curriculumVersionId: 'cpe-2023',
    entryYear: 2024, cohortYear: '2027-2028', severity: 'severe',
    terms: [
      { term: 'AY 2024-2025 / 1st Sem', courses: CPE2023_Y1S1 },
      { term: 'AY 2024-2025 / 2nd Sem', courses: CPE2023_Y1S2 },
      { term: 'AY 2025-2026 / 1st Sem', courses: CPE2023_Y2S1, failed: ['CPE 211', 'EMATH 211'] },
    ],
    summer: {
      term: 'Summer 2025',
      fromTerm: 'AY 2025-2026 / 1st Sem',
      move: ['CPE 212', 'GEN ED 6'],
    },
  },
  {
    studentId: '23-0301', name: 'Erika Tan', curriculumVersionId: 'cpe-2023',
    entryYear: 2023, cohortYear: '2026-2027', severity: 'mild',
    terms: [
      { term: 'AY 2023-2024 / 1st Sem', courses: CPE2023_Y1S1 },
      { term: 'AY 2023-2024 / 2nd Sem', courses: CPE2023_Y1S2 },
      { term: 'AY 2024-2025 / 1st Sem', courses: CPE2023_Y2S1 },
      { term: 'AY 2024-2025 / 2nd Sem', courses: CPE2023_Y2S2 },
      { term: 'AY 2025-2026 / 1st Sem', courses: CPE2023_Y3S1, failed: ['GE E2'] },
    ],
    summer: {
      term: 'Summer 2025',
      fromTerm: 'AY 2025-2026 / 1st Sem',
      move: ['CPE 311'],
      add: [{ code: 'GEN ED 9', units: 3, grade: 1.75 }],
    },
  },
  {
    studentId: '23-0302', name: 'Franco Dela Cruz', curriculumVersionId: 'cpe-2023',
    entryYear: 2023, cohortYear: '2026-2027', severity: 'severe',
    terms: [
      { term: 'AY 2023-2024 / 1st Sem', courses: CPE2023_Y1S1 },
      { term: 'AY 2023-2024 / 2nd Sem', courses: CPE2023_Y1S2 },
      { term: 'AY 2024-2025 / 1st Sem', courses: CPE2023_Y2S1 },
      { term: 'AY 2024-2025 / 2nd Sem', courses: CPE2023_Y2S2 },
      { term: 'AY 2025-2026 / 1st Sem', courses: CPE2023_Y3S1, failed: ['CPE 311', 'CPE 313'] },
    ],
    summer: {
      term: 'Summer 2025',
      fromTerm: 'AY 2025-2026 / 1st Sem',
      move: ['CPE 318', 'GE E2'],
    },
  },
  {
    studentId: '22-0401', name: 'Gabriela Lopez', curriculumVersionId: 'cpe-2019',
    entryYear: 2022, cohortYear: '2025-2026', severity: 'mild',
    terms: [
      { term: 'AY 2022-2023 / 1st Sem', courses: CPE2019_Y1S1 },
      { term: 'AY 2022-2023 / 2nd Sem', courses: CPE2019_Y1S2 },
      { term: 'AY 2023-2024 / 1st Sem', courses: CPE2019_Y2S1 },
      { term: 'AY 2023-2024 / 2nd Sem', courses: CPE2019_Y2S2 },
      { term: 'AY 2024-2025 / 1st Sem', courses: CPE2019_Y3S1 },
      { term: 'AY 2024-2025 / 2nd Sem', courses: CPE2019_Y3S2 },
      { term: 'AY 2025-2026 / 1st Sem', courses: CPE2019_Y4S1, failed: ['CPE 416'] },
    ],
    summer: {
      term: 'Summer 2025',
      fromTerm: 'AY 2025-2026 / 1st Sem',
      move: ['CPE 411', 'CPE 417'],
    },
  },
  {
    studentId: '22-0402', name: 'Harold Garcia', curriculumVersionId: 'cpe-2019',
    entryYear: 2022, cohortYear: '2025-2026', severity: 'severe',
    terms: [
      { term: 'AY 2022-2023 / 1st Sem', courses: CPE2019_Y1S1 },
      { term: 'AY 2022-2023 / 2nd Sem', courses: CPE2019_Y1S2 },
      { term: 'AY 2023-2024 / 1st Sem', courses: CPE2019_Y2S1 },
      { term: 'AY 2023-2024 / 2nd Sem', courses: CPE2019_Y2S2 },
      { term: 'AY 2024-2025 / 1st Sem', courses: CPE2019_Y3S1 },
      { term: 'AY 2024-2025 / 2nd Sem', courses: CPE2019_Y3S2, failed: ['CPE 323', 'CPE 324'] },
      { term: 'AY 2025-2026 / 1st Sem', courses: CPE2019_Y4S1_ELIGIBLE },
    ],
    summer: {
      term: 'Summer 2025',
      fromTerm: 'AY 2025-2026 / 1st Sem',
      move: ['CPE 415', 'CPE 416'],
    },
  },
]

export const seedStudents: Student[] = roster.map(buildStudent)
