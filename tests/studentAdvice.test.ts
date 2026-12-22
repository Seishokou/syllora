import test from 'node:test'
import assert from 'node:assert/strict'
import { buildStudentAdvice } from '../shared/studentAdvice.js'
import { isFailedOrIncomplete } from '../shared/standing.js'
import { studentStanding } from '../shared/academic.js'
import type { Course, Grade, Student } from '../shared/domain.js'

const versionId = 'cpe-2023'

function course(code: string, yearLevel: number, semester: number, prerequisites: string[] = []): Course {
  return {
    id: `${versionId}--${code.toLowerCase().replace(/\s+/g, '-')}`,
    code,
    title: `${code} title`,
    units: 3,
    yearLevel,
    semester,
    curriculumVersionId: versionId,
    courseType: 'core',
    prerequisites,
  }
}

const courses: Course[] = [
  course('CPE 211', 1, 1),
  course('CPE 212', 1, 1),
  course('CPE 221', 1, 2, ['CPE 211']),
  course('CPE 222', 1, 2, ['CPE 212']),
  course('CPE 223', 1, 2),
  course('CPE 311', 2, 1, ['CPE 221']),
  course('GEN 101', 1, 1),
]

function student(grades: Grade[]): Student {
  return {
    studentId: '26-0101',
    name: 'Jo Tan',
    curriculumVersionId: versionId,
    entryYear: 2026,
    cohortYear: '2029-2030',
    standing: 'Regular',
    gpa: 0,
    earnedUnits: 0,
    requiredUnits: 30,
    grades,
  }
}

const term = 'AY 2026-2027 / 1st Sem'
const academicYear = '2026-2027'

test('INC and 5.00 both create retakes, blocked subjects, and catch-up loads', () => {
  const record = student([
    { courseCode: 'CPE 211', grade: 'INC', term, academicYear, semester: 1 },
    { courseCode: 'CPE 212', grade: 5, term, academicYear, semester: 1 },
    { courseCode: 'GEN 101', grade: 1.5, term, academicYear, semester: 1 },
  ])
  const advice = buildStudentAdvice(record, courses, academicYear, term)

  assert.deepEqual(new Set(advice.failedCodes), new Set(['CPE 211', 'CPE 212']))
  const incRetake = advice.retakes.find((item) => item.code === 'CPE 211')
  const failedRetake = advice.retakes.find((item) => item.code === 'CPE 212')
  assert.equal(incRetake?.grade, 'INC')
  assert.equal(failedRetake?.grade, 5)
  assert.equal(incRetake?.nextDownstream, 1)
  assert.equal(incRetake?.downstream, 2)

  assert.deepEqual(new Set(advice.nextBlockedCourses.map((item) => item.code)), new Set(['CPE 221', 'CPE 222']))
  assert.deepEqual(new Set(advice.blockedCourses.map((item) => item.code)), new Set(['CPE 221', 'CPE 222', 'CPE 311']))
  assert.deepEqual(advice.nextUnlockedCourses.map((item) => item.code), ['CPE 223'])
  assert.deepEqual(advice.recommendedLoad.items.map((item) => item.code), ['CPE 211', 'CPE 212', 'CPE 223'])
  assert.equal(advice.recommendedLoad.total, 9)
  assert.deepEqual(advice.summerLoad.items.map((item) => item.code), ['CPE 211', 'CPE 212'])
  assert.equal(advice.summerLoad.total, 6)
  assert.equal(advice.summerTerm?.semester, 3)
})

test('a passed retake supersedes an earlier failure', () => {
  const record = student([
    { courseCode: 'CPE 211', grade: 5, term: 'AY 2025-2026 / 2nd Sem', academicYear: '2025-2026', semester: 2 },
    { courseCode: 'CPE 211', grade: 2, term, academicYear, semester: 1 },
  ])
  const advice = buildStudentAdvice(record, courses, academicYear, term)
  assert.deepEqual(advice.failedCodes, [])
  assert.equal(advice.retakes.length, 0)
  assert.equal(advice.blockedCourses.length, 0)
})

test('standing stays 5.00-based while INC is still unresolved for advising', () => {
  const incOnly = { courseCode: 'CPE 211', grade: 'INC' as const, term, academicYear, semester: 1 }
  const record = student([incOnly])
  assert.equal(isFailedOrIncomplete(incOnly), true)
  assert.equal(studentStanding(record, academicYear), 'Regular')

  const failed = student([{ courseCode: 'CPE 211', grade: 5, term, academicYear, semester: 1 }])
  assert.equal(studentStanding(failed, academicYear), 'Irregular')
})
