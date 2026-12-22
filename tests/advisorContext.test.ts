import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AdvisorResolutionError,
  buildAdvisorRequestFromSnapshot,
  type AdvisorDataSnapshot,
} from '../server/advisorData.js'

const versionId = 'cpe-2023'
const term = 'AY 2026-2027 / 1st Sem'

function makeSnapshot(): AdvisorDataSnapshot {
  return {
    settingsApp: { currentAcademicYear: '2026-2027', defaultTerm: term },
    versions: {
      [versionId]: {
        id: versionId,
        code: 'CpE-2023',
        name: 'Computer Engineering (2023 Prospectus)',
        year: 2023,
        isActive: true,
        totalUnits: 6,
      },
    },
    courses: {
      [`${versionId}--cpe211`]: {
        id: `${versionId}--cpe211`,
        code: 'CPE 211',
        title: 'Data Structures',
        units: 3,
        yearLevel: 1,
        semester: 1,
        curriculumVersionId: versionId,
        courseType: 'core',
        prerequisites: [],
      },
      [`${versionId}--cpe221`]: {
        id: `${versionId}--cpe221`,
        code: 'CPE 221',
        title: 'Algorithms',
        units: 3,
        yearLevel: 1,
        semester: 2,
        curriculumVersionId: versionId,
        courseType: 'core',
        prerequisites: ['CPE 211'],
      },
    },
    students: {
      '26-0101': {
        studentId: '26-0101',
        name: 'Jo Tan',
        curriculumVersionId: versionId,
        entryYear: 2026,
        cohortYear: '2029-2030',
        gpa: 0,
        earnedUnits: 0,
        requiredUnits: 6,
        grades: [
          { courseCode: 'CPE 211', grade: 'INC', term, academicYear: '2026-2027', semester: 1 },
        ],
      },
    },
    reviewLists: {},
  }
}

test('student advisor context includes INC retakes and omits identity', () => {
  const request = buildAdvisorRequestFromSnapshot({
    scope: 'student',
    studentId: '26-0101',
    question: 'What should I retake?',
    mode: 'records',
  }, makeSnapshot())

  assert.equal(request.scope, 'student')
  if (request.scope !== 'student') return
  assert.equal(request.context.student.retakes[0]?.code, 'CPE 211')
  assert.equal(request.context.student.retakes[0]?.grade, 'INC')
  assert.deepEqual(request.context.student.blockedNext.map((item) => item.code), ['CPE 221'])
  const serialized = JSON.stringify(request)
  assert.equal(serialized.includes('Jo Tan'), false)
  assert.equal(serialized.includes('26-0101'), false)
})

test('cohort advisor context rejects short roster names but aggregates safely', () => {
  assert.throws(
    () => buildAdvisorRequestFromSnapshot({
      scope: 'cohort',
      question: 'How about Jo Tan?',
      mode: 'records',
    }, makeSnapshot()),
    (error: unknown) => error instanceof AdvisorResolutionError && error.code === 'identity-blocked',
  )

  const request = buildAdvisorRequestFromSnapshot({
    scope: 'cohort',
    question: "Who's irregular?",
    mode: 'records',
  }, makeSnapshot())
  assert.equal(request.scope, 'cohort')
  if (request.scope !== 'cohort') return
  assert.equal(request.context.cohort.total, 1)
  const serialized = JSON.stringify(request)
  assert.equal(serialized.includes('Jo Tan'), false)
  assert.equal(serialized.includes('26-0101'), false)
})
