import type { Student } from './domain.js'

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Strips a student's name, ID, and any email address from free-form text
 * before it is sent to Gemini.
 */
export function anonymizeStudentText(
  text: string,
  student: Pick<Student, 'name' | 'studentId'>,
): string {
  let result = text.replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email]')
  const fullName = student.name.trim()
  const nameParts = fullName.split(/\s+/).filter((part) => part.length >= 2)
  const identifiers = [student.studentId.trim(), fullName, ...nameParts].filter(Boolean)
  for (const identifier of new Set(identifiers)) {
    result = result.replace(new RegExp(escapeRegExp(identifier), 'gi'), 'the student')
  }
  return result
}

function containsNamePart(text: string, part: string): boolean {
  const needle = part.trim().toLowerCase()
  if (!needle) return false
  try {
    // Match as a whole word so short names (for example "Jo") are still blocked
    // without matching fragments of unrelated words.
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(needle)}(?=$|[^\\p{L}\\p{N}])`, 'u').test(text)
  } catch {
    return text.includes(needle)
  }
}

/**
 * True when text contains any roster identity (name, student ID, or email)
 * other than the explicitly allowed selected student.
 */
export function containsRosterIdentity(
  text: string,
  students: Array<Pick<Student, 'studentId' | 'name'>>,
  excludeStudentId?: string,
): boolean {
  const q = text.toLowerCase()
  if (!excludeStudentId && /[\w.+-]+@[\w-]+\.[\w.-]+/.test(text)) return true
  const studentIdMatches = text.match(/\b\d{2}-\d{4}\b/g) ?? []
  if (studentIdMatches.some((id) => id !== excludeStudentId)) return true
  return students.some((student) => {
    if (excludeStudentId && student.studentId === excludeStudentId) return false
    if (student.studentId && q.includes(student.studentId.toLowerCase())) return true
    return student.name
      .toLowerCase()
      .split(/\s+/)
      .filter((part) => part.length >= 2)
      .some((part) => containsNamePart(q, part))
  })
}

/** Stricter cleanup for records-mode cohort questions: block person-like name pairs. */
export function containsLikelyCohortIdentity(text: string): boolean {
  const personMatch = text.match(/\b[A-Z][a-z]+\s+[A-Z][a-z]+\b/)
  if (!personMatch) return false
  return !/^(Cor Jesu|Computer Engineering|Academic Review|Academic Calendar|General AI|Grade Scale|New Curriculum|Old Curriculum)$/i.test(personMatch[0])
}
