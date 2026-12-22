import test from 'node:test'
import assert from 'node:assert/strict'
import {
  approvedReviewsForStudentCourse,
  buildApprovedReviewIndex,
  candidateStudentsForCourse,
  reviewEligibilityForStudent,
  validateReviewList,
} from '../src/lib/academicReview.ts'
import type { AcademicReviewList, Course, Student } from '../shared/domain.ts'

const currentYear = '2026-2027'
const currentTerm = 'AY 2026-2027 / 1st Sem'

function course(overrides: Partial<Course> & Pick<Course, 'code' | 'curriculumVersionId'>): Course {
  return {
    id: `${overrides.curriculumVersionId}--${overrides.code.toLowerCase().replace(/\s+/g, '')}`,
    title: `${overrides.code} title`,
    units: 3,
    yearLevel: 4,
    semester: 1,
    courseType: 'core',
    prerequisites: [],
    ...overrides,
  }
}

function student(
  overrides: Partial<Student> & Pick<Student, 'studentId' | 'name' | 'curriculumVersionId'>,
): Student {
  return {
    entryYear: 2022,
    cohortYear: '2025-2026',
    standing: 'Irregular',
    gpa: 5,
    earnedUnits: 0,
    requiredUnits: 185,
    grades: [],
    ...overrides,
  }
}

const cpe4112023 = course({
  code: 'CPE 411',
  curriculumVersionId: 'cpe-2023',
  units: 1,
  prerequisites: ['CPE 323'],
})
const cpe4112019 = course({
  code: 'CPE 411',
  curriculumVersionId: 'cpe-2019',
  units: 4,
})
const allCourses = [cpe4112023, cpe4112019]

const failed2019 = student({
  studentId: '22-0402',
  name: 'Jana Estelloso',
  curriculumVersionId: 'cpe-2019',
  grades: [
    { courseCode: 'CPE 411', grade: 5, term: currentTerm, academicYear: currentYear, semester: 1 },
  ],
})
const failed2023 = student({
  studentId: '23-0401',
  name: 'Anthony Stark',
  curriculumVersionId: 'cpe-2023',
  grades: [
    { courseCode: 'CPE 411', grade: 5, term: currentTerm, academicYear: currentYear, semester: 1 },
  ],
})
const passed2019 = student({
  studentId: '22-0403',
  name: 'Passed Student',
  curriculumVersionId: 'cpe-2019',
  standing: 'Regular',
  grades: [
    { courseCode: 'CPE 411', grade: 2, term: currentTerm, academicYear: currentYear, semester: 1 },
  ],
})
const new2019 = student({
  studentId: '22-0404',
  name: 'New Student',
  curriculumVersionId: 'cpe-2019',
  standing: 'Regular',
  grades: [],
})
const allStudents = [failed2019, failed2023, passed2019, new2019]

function makeList(overrides: Partial<AcademicReviewList>): AcademicReviewList {
  return {
    id: 'review-test',
    courseId: cpe4112023.id,
    courseCode: 'CPE 411',
    courseTitle: 'CPE 411 title',
    curriculumVersionId: 'cpe-2023',
    type: 'requested',
    term: 'AY 2026-2027 / 2nd Sem',
    termAcademicYear: '2026-2027',
    termSemester: 2,
    students: [],
    tutorialGroup: false,
    status: 'DRAFT',
    revision: 1,
    reason: 'Retake / reopen',
    createdBy: 'admin',
    updatedBy: 'admin',
    ...overrides,
  }
}

test('cross-curriculum failed students are eligible for requested and tutorial/retake lists', () => {
  const retakeEligibility = reviewEligibilityForStudent(failed2019, cpe4112023, currentYear, currentTerm, 'retake')
  assert.equal(retakeEligibility.eligible, true)
  assert.equal(retakeEligibility.failedGrade, 5)

  const requestedEligibility = reviewEligibilityForStudent(failed2019, cpe4112023, currentYear, currentTerm, 'requested')
  assert.equal(requestedEligibility.eligible, true)
  assert.equal(requestedEligibility.failedGrade, 5)
  assert.match(requestedEligibility.warning ?? '', /Prerequisite override: CPE 323/)

  const tutorialCandidates = candidateStudentsForCourse(
    cpe4112023,
    allStudents,
    currentYear,
    currentTerm,
    'retake',
  )
  assert.deepEqual(
    tutorialCandidates.map((item) => item.student.studentId).sort(),
    ['22-0402', '23-0401'],
  )
})

test('passed and never-attempted students are ineligible for requested lists', () => {
  const passedRequested = reviewEligibilityForStudent(passed2019, cpe4112023, currentYear, currentTerm, 'requested')
  assert.equal(passedRequested.eligible, false)
  assert.match(passedRequested.reason ?? '', /Already passed CPE 411/)

  const passedRetake = reviewEligibilityForStudent(passed2019, cpe4112023, currentYear, currentTerm, 'retake')
  assert.equal(passedRetake.eligible, false)

  const newRequested = reviewEligibilityForStudent(new2019, cpe4112023, currentYear, currentTerm, 'requested')
  assert.equal(newRequested.eligible, false)
  assert.match(newRequested.reason ?? '', /No failing or INC grade in CPE 411/)

  const newRetake = reviewEligibilityForStudent(new2019, cpe4112023, currentYear, currentTerm, 'retake')
  assert.equal(newRetake.eligible, false)

  const requestedCandidates = candidateStudentsForCourse(
    cpe4112023,
    allStudents,
    currentYear,
    currentTerm,
    'requested',
  )
  assert.deepEqual(
    requestedCandidates.map((item) => item.student.studentId).sort(),
    ['22-0402', '23-0401'],
  )
})

test('validateReviewList accepts cross-curriculum requested and tutorial members', () => {
  const requestedList = makeList({
    students: [{ studentId: failed2019.studentId, status: 'CONFIRMED', failedGrade: 5 }],
  })
  assert.deepEqual(validateReviewList(requestedList, allCourses, allStudents, currentYear, currentTerm), [])

  const tutorialList = makeList({
    type: 'retake',
    tutorialGroup: true,
    students: [{ studentId: failed2019.studentId, status: 'CONFIRMED', failedGrade: 5 }],
  })
  assert.deepEqual(validateReviewList(tutorialList, allCourses, allStudents, currentYear, currentTerm), [])

  const invalidRequestedList = makeList({
    students: [{ studentId: new2019.studentId, status: 'CONFIRMED' }],
  })
  const invalidErrors = validateReviewList(invalidRequestedList, allCourses, allStudents, currentYear, currentTerm)
  assert.ok(invalidErrors.some((message) => message.includes(`${new2019.name}: No failing or INC grade in CPE 411`)))
})

test('legacy advance lists still reject a different curriculum version', () => {
  const advanceList = makeList({
    type: 'advance',
    termAcademicYear: '2027-2028',
    termSemester: 1,
    students: [{ studentId: failed2019.studentId, status: 'CONFIRMED' }],
  })
  const errors = validateReviewList(advanceList, allCourses, allStudents, currentYear, currentTerm)
  assert.ok(errors.some((message) => message.includes('curriculum version does not match this list')))
})

test('approved review index resolves cross-curriculum memberships by course code and student', () => {
  const list = makeList({
    status: 'APPROVED',
    students: [{ studentId: failed2019.studentId, status: 'CONFIRMED', failedGrade: 5 }],
  })
  const index = buildApprovedReviewIndex([list])
  const memberships = approvedReviewsForStudentCourse(index, 'CPE 411', failed2019.studentId)
  assert.equal(memberships.length, 1)
  assert.equal(memberships[0]?.label, 'Request')
  assert.equal(memberships[0]?.courseCode, 'CPE 411')
  assert.deepEqual(approvedReviewsForStudentCourse(index, 'CPE 411', failed2023.studentId), [])
})
