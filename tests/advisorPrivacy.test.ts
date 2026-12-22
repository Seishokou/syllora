import test from 'node:test'
import assert from 'node:assert/strict'
import {
  anonymizeStudentText,
  containsLikelyCohortIdentity,
  containsRosterIdentity,
} from '../shared/advisorPrivacy.js'

const students = [
  { studentId: '26-0101', name: 'Jo Tan' },
  { studentId: '26-0102', name: 'Ana Li' },
  { studentId: '22-0401', name: 'Cleric Najarro' },
]

test('roster identity blocks short names on word boundaries', () => {
  assert.equal(containsRosterIdentity('How about Jo Tan?', students), true)
  assert.equal(containsRosterIdentity('Tell me about ana', students), true)
  assert.equal(containsRosterIdentity('What is the major load?', students), false)
  assert.equal(containsRosterIdentity('How many students joined?', students), false)
})

test('roster identity blocks student IDs, emails, and other names', () => {
  assert.equal(containsRosterIdentity('Check 22-0401 please', students), true)
  assert.equal(containsRosterIdentity('Email me at staff@example.com', students), true)
  assert.equal(containsRosterIdentity('How many students are tracked?', students), false)
})

test('student scope only excludes the selected student ID', () => {
  assert.equal(containsRosterIdentity('26-0101', students, '26-0101'), false)
  assert.equal(containsRosterIdentity('26-0102', students, '26-0101'), true)
})

test('records-mode person-pair heuristic includes two-letter given names', () => {
  assert.equal(containsLikelyCohortIdentity('Jo Tan'), true)
  assert.equal(containsLikelyCohortIdentity('Cor Jesu College'), false)
  assert.equal(containsLikelyCohortIdentity('What is the Grade Scale?'), false)
})

test('anonymizeStudentText replaces names, IDs, and emails', () => {
  const result = anonymizeStudentText('Jo Tan (26-0101) at jo@example.com failed', students[0]!)
  assert.equal(result.includes('Jo'), false)
  assert.equal(result.includes('26-0101'), false)
  assert.equal(result.includes('jo@example.com'), false)
  assert.match(result, /the student/)
})
