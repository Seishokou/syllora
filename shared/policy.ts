export const REGULAR_SEMESTER_UNIT_LIMIT = 30
export const SUMMER_UNIT_LIMIT = 8
export const PASSING_GRADE_MIN = 1
export const PASSING_GRADE_MAX = 3
export const FAILING_GRADE = 5

export const SYLLORA_POLICY_LINES = [
  `- Passing grade: ${PASSING_GRADE_MIN.toFixed(2)} to ${PASSING_GRADE_MAX.toFixed(2)}. Failing grade: ${FAILING_GRADE.toFixed(2)}. INC, W, and DRP are incomplete or non-numeric marks.`,
  '- Only the latest attempt for a course counts; an older attempt is superseded.',
  '- A student is Regular only when there is no unresolved 5.00 and earned units are on schedule for the year level; otherwise the student is Irregular.',
  `- Regular semesters allow up to ${REGULAR_SEMESTER_UNIT_LIMIT} units; summer allows up to ${SUMMER_UNIT_LIMIT} units.`,
  '- Retakes are prioritized by how many later courses they block: immediate next-semester blocks first, then overall downstream blocks.',
  '- A tutorial is a retake list delivered as a tutorial group, not a separate review type.',
  '- Grade changes and academic-review decisions remain professor/admin actions; the assistant is advisory only.',
] as const
