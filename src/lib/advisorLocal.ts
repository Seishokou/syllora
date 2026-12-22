import type { Course } from '@/types'
import { normalizeGradeCourseCode } from '@/lib/gradeImport'
import { courseTypeLabel, placementLabel } from '@/lib/placement'

export type StudentLocalIntent =
  | 'retakes'
  | 'blocked'
  | 'eligible'
  | 'load'
  | 'standing'
  | 'gpa'
  | 'units'
  | 'graduation'
  | 'course-grade'
  | 'course-info'
  | 'fallback'

export type CohortLocalIntent = 'total' | 'failures' | 'years' | 'standing'

function codeKey(value: string): string {
  return normalizeGradeCourseCode(value).replace(/[^A-Z0-9]/g, '')
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function courseCodePattern(code: string): string {
  return code
    .trim()
    .split(/\s+/)
    .map((part) => escapeRegex(part))
    .join('\\s*-?\\s*')
}

/**
 * Match only real catalog codes against the question, allowing optional spaces
 * or hyphens ("CPE 211", "CPE211", "CPE-211") without swallowing adjacent words.
 */
export function findMentionedCourse(
  text: string,
  courses: Course[],
): { course: Course; code: string; multiple: boolean } | null {
  if (!courses.length) return null
  const sorted = [...courses].sort((a, b) => b.code.length - a.code.length)
  const pattern = new RegExp(`\\b(?:${sorted.map((course) => courseCodePattern(course.code)).join('|')})\\b`, 'gi')
  const matches = [...text.matchAll(pattern)]
  if (!matches.length) return null

  const found: Array<{ course: Course; code: string }> = []
  const seen = new Set<string>()
  for (const match of matches) {
    const key = codeKey(match[0])
    if (!key || seen.has(key)) continue
    const course = courses.find((candidate) => codeKey(candidate.code) === key)
    if (!course) continue
    seen.add(key)
    found.push({ course, code: course.code })
  }
  if (!found.length) return null

  return {
    course: found[0]!.course,
    code: found[0]!.code,
    multiple: found.length > 1,
  }
}

/** Cohort/aggregate intents that must be answered deterministically from local records. */
export function classifyCohortIntent(text: string): CohortLocalIntent | null {
  const q = text.toLowerCase()
  if (/\b(top.*fail|most.*fail|hotspot|who failed|who.*failed|students?.*fail|failed.*students?)/.test(q)) {
    return 'failures'
  }
  if (/\b(by year|year level|per year|year counts)\b/.test(q)) return 'years'
  if (
    /\bhow many\b.*\b(?:irregular|regular)\b/.test(q)
    || /\b(irregular students|regular students|standing distribution)\b/.test(q)
    || /\bwho(?:'s| is| are)?\b.*\b(?:irregular|regular)\b/.test(q)
  ) {
    return 'standing'
  }
  if (/\b(how many students|total students|all students|cohort size|students tracked)\b/.test(q)) {
    return 'total'
  }
  return null
}

/** Deterministic classification for student-scoped questions. */
export function classifyStudentQuestion(
  question: string,
  courses: Course[],
): StudentLocalIntent {
  const q = question.toLowerCase()
  const mentioned = findMentionedCourse(question, courses)
  const course = mentioned && !mentioned.multiple ? mentioned.course : null

  if (/\b(gpa|grade point average|general weighted average|average grade)\b/.test(q)) {
    return 'gpa'
  }

  const asksGradeScale = /\b(?:passing|failing)\s+(?:grade|mark)\b|\bgrade\s+scale\b|\bgrading\s+(?:system|scale)\b/.test(q)

  if (course && !asksGradeScale) {
    if (
      /\b(grade|score|mark|rating|result|status)\b/.test(q)
      || /\b(did i (?:get|take|receive)|have i (?:taken|passed|failed)|passed|failed|pending)\b/.test(q)
    ) {
      return 'course-grade'
    }
    if (
      /\b(prerequisites?|prereqs?|co-?reqs?|units?|titles?|descriptions?|semesters?|years?|which course|what course|course info|course details|when (?:can|should|do) i take|what is|tell me about|offer|offered|about|describe)\b/.test(q)
      || question.trim().split(/\s+/).length <= 3
    ) {
      return 'course-info'
    }
  }
  if (asksGradeScale) return 'fallback'

  if (/\bgraduat(?:e|ion|ing)\b/.test(q)) return 'graduation'
  if (
    /\b(units?|credits?)\b/.test(q)
    && /\b(remain|remaining|left|need|needed|earned|required|still|have|completed)\b/.test(q)
  ) {
    return 'units'
  }
  if (/\b(block(?:ed|s|ing)?|cannot|can't|prevent(?:ed|s)?|locked)\b/.test(q)) return 'blocked'
  if (/\b(retakes?|failed|fail(?:s|ed|ing)?|5\.00|5\.0)\b/.test(q)) return 'retakes'
  if (
    /\bsummer\b/.test(q)
    && /\b(?:take|load|schedule|recommend|suggest|enroll|subject|subjects|course|courses)\b/.test(q)
  ) {
    return 'load'
  }
  if (
    /\b(load|schedule|recommend|suggest)\b/.test(q)
    || (/\bunits?\b/.test(q) && /\b(take|taking|enroll)\b/.test(q))
  ) {
    return 'load'
  }
  if (/\b(take|eligible|allowed|can i|available|enroll)\b/.test(q)) return 'eligible'
  if (/\b(why|irregular|regular|standing|status)\b/.test(q)) return 'standing'
  return 'fallback'
}

export function answerCourseInfo(question: string, courses: Course[]): string {
  const mentioned = findMentionedCourse(question, courses)
  if (!mentioned) return 'I could not find that course code in this curriculum.'
  if (mentioned.multiple) {
    return 'Mention one course code at a time so I can look up its details.'
  }
  const course = mentioned.course
  const prerequisites = course.prerequisites.length ? course.prerequisites.join(', ') : 'none'
  return `${course.code} — ${course.title} · ${course.units} units · ${placementLabel(course.yearLevel, course.semester)} · ${courseTypeLabel(course.courseType)} · Prerequisite(s): ${prerequisites}.`
}
