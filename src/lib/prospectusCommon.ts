import type { CourseType } from '@/types'
import { normalizeCode, normalizeSpace } from '@shared/courseCode'

export { normalizeCode, normalizeSpace } from '@shared/courseCode'

/**
 * Course codes used by the two CpE prospectuses:
 * - CpE 111 / EMath 100 / EChem 111
 * - RS 1 / PE 1 / NSTP 1 / FL 1
 * - Gen Ed 4 / Gend Ed 3 / GE E1 / GE L1
 * - SklDRv (no digits)
 */
export const CODE_RE = /^(?:(?:[A-Za-z]{1,6})(?:\s+[A-Za-z]{1,3})?\s?\d{1,4}[A-Za-z]?|SklDRv)$/i

/** Code scanner for prerequisite cells and plain-text fallback. */
export const ANY_CODE_RE = /\b[A-Za-z]{1,6}(?:\s+[A-Za-z]{1,3})?\s?\d{1,4}[A-Za-z]?\b/g

/** Code at the start of a line, allowing bullets/page numbers before it. */
export const CODE_AT_START_RE = new RegExp(
  `^[\\s\\d•·\\-–—*.)|]*((?:[A-Za-z]{1,6}(?:\\s+[A-Za-z]{1,3})?\\s?\\d{1,4}[A-Za-z]?|SklDRv))\\b`,
  'i',
)

export const BLACKLIST = /^(TOTAL|COURSE|CAT|NO|DESCRIPTION|LEC|LAB|UNITS|PREREQUISITE|PAGE|OF|FIRST|SECOND|THIRD|FOURTH|FIFTH|YEAR|SEMESTER|HOURS)$/i

const YEAR_WORDS: Record<string, number> = {
  FIRST: 1,
  '1ST': 1,
  SECOND: 2,
  '2ND': 2,
  THIRD: 3,
  '3RD': 3,
  FOURTH: 4,
  '4TH': 4,
  FIFTH: 5,
  '5TH': 5,
}

const SEM_WORDS: Record<string, number> = {
  FIRST: 1,
  '1ST': 1,
  SECOND: 2,
  '2ND': 2,
  SUMMER: 3,
}

export function detectHeading(text: string): { year?: number; semester?: number } | null {
  const upper = text.toUpperCase().replace(/\s+/g, ' ')
  const yearMatch = upper.match(/\b(FIRST|SECOND|THIRD|FOURTH|FIFTH|1ST|2ND|3RD|4TH|5TH)\s+YEAR\b/)
  const semMatch = upper.match(/\b(FIRST|SECOND|SUMMER|1ST|2ND)\s+SEMESTER\b/)
  if (!yearMatch && !semMatch) return null
  return {
    year: yearMatch ? YEAR_WORDS[yearMatch[1] ?? ''] : undefined,
    semester: semMatch ? SEM_WORDS[semMatch[1] ?? ''] : undefined,
  }
}

/**
 * Curated, phrase-level corrections only. Nothing is fuzzy-corrected; every
 * change is shown in the import review screen.
 */
const TITLE_CORRECTIONS: Array<[RegExp, string]> = [
  [/Science,\s*Technology\s+and\s+Soceity/gi, 'Science, Technology and Society'],
  [/Christian\s+Discipleship:\s*Steawardship\s*&\s*Morality/gi, 'Christian Discipleship: Stewardship & Morality'],
  [/Emerging\s+Technolcgies\s+in\s+CpE/gi, 'Emerging Technologies in CpE'],
  [/CpE\s+Laws\s+and\s+Professiona\s+Pratice/gi, 'CpE Laws and Professional Practice'],
  [/CpE\s+Laws\s+and\s+Professional\s+Pratice/gi, 'CpE Laws and Professional Practice'],
  [/Basic\s+Skill\s+In\s+Driving/gi, 'Basic Skill in Driving'],
  [/CpE\s+Practice\s+Design\s+1/gi, 'CpE Practice and Design 1'],
]

export function codeCorrection(original: string): { from: string; to: string } | null {
  const upper = normalizeSpace(original).toUpperCase()
  const normalized = normalizeCode(original)
  return upper !== normalized ? { from: upper, to: normalized } : null
}

export function correctTitle(title: string): {
  title: string
  corrections: Array<{ from: string; to: string }>
} {
  let next = normalizeSpace(title)
  const corrections: Array<{ from: string; to: string }> = []

  for (const [pattern, replacement] of TITLE_CORRECTIONS) {
    const matches = [...next.matchAll(pattern)]
    if (!matches.length) continue
    for (const match of matches) {
      // Only report a correction when the text actually changes.
      if (match[0] !== replacement) corrections.push({ from: match[0], to: replacement })
    }
    next = next.replace(pattern, replacement)
  }

  return { title: normalizeSpace(next), corrections }
}

/**
 * Curated prerequisite-code corrections for source-document typos.
 * The 2023 prospectus lists the retired 2019 code EMath 123 for CpE 312
 * Methods of Research; the 2023 curriculum renamed Engineering Data Analysis
 * to EMath 311.
 */
const PREREQUISITE_CORRECTIONS: Record<string, Record<string, string>> = {
  'CPE 312': { 'EMATH 123': 'EMATH 311' },
}

export function correctPrerequisites(courseCode: string, codes: string[]): {
  codes: string[]
  corrections: Array<{ from: string; to: string }>
} {
  const map = PREREQUISITE_CORRECTIONS[normalizeCode(courseCode)]
  if (!map) return { codes: [...codes], corrections: [] }

  const corrections: Array<{ from: string; to: string }> = []
  const next = codes.map((raw) => {
    const code = normalizeCode(raw)
    const replacement = map[code]
    if (!replacement) return code
    corrections.push({ from: code, to: replacement })
    return replacement
  })
  return { codes: [...new Set(next)], corrections }
}

export function inferCourseType(code: string, title: string): CourseType {
  const normalizedCode = normalizeCode(code)
  if (/^GEN\s*ED\b/.test(normalizedCode) || /^GE\b/.test(normalizedCode)) return 'ge'
  if (/\b(elective|cognate|option)\b/i.test(title)) return 'elective'
  return 'core'
}

export function extractCodes(text: string): string[] {
  const found = [...text.matchAll(ANY_CODE_RE)].map((match) => normalizeCode(match[0]))
  return [...new Set(found.filter((code) => !BLACKLIST.test(code) && !/^\d+$/.test(code)))]
}

export interface PrerequisiteParse {
  codes: string[]
  warnings: string[]
}

/**
 * Row warnings that describe durable subject notes (co-requisite, standing,
 * or hour requirements) rather than one-off extraction corrections.
 */
export function courseNotesFromWarnings(warnings: string[]): string[] {
  return [...new Set(
    warnings
      .filter((warning) => /^(?:Standing note:|Note:|Co-requisite\s)/i.test(warning))
      .map((warning) => warning.trim())
      .filter(Boolean),
  )]
}

/**
 * Keep only hard course-code prerequisites. Co-requisites, standing notes,
 * and hour notes are reported as row warnings so the import review can show
 * them; the import then stores those warnings as Course.notes.
 */
export function parsePrerequisiteColumn(raw: string): PrerequisiteParse {
  const codes: string[] = []
  const warnings: string[] = []
  const text = normalizeSpace(raw)
  if (!text) return { codes, warnings }

  const segments = text.split(/[;,]/).map((segment) => normalizeSpace(segment)).filter(Boolean)

  for (const segment of segments) {
    if (/\bco-?req(?:uisite)?\b/i.test(segment)) {
      const cleaned = segment.replace(/\bco-?req(?:uisite)?\b\s*:?\s*/i, '')
      const coCodes = extractCodes(cleaned)
      warnings.push(
        `Co-requisite ${coCodes.length ? coCodes.join(', ') : cleaned || segment} is not stored as a prerequisite`,
      )
      continue
    }

    const found = extractCodes(segment)
    if (found.length) codes.push(...found)

    if (/\bstanding\b/i.test(segment)) {
      warnings.push(`Standing note: ${segment}`)
    } else if (/\bhours?\b/i.test(segment)) {
      warnings.push(`Note: ${segment}`)
    } else if (!found.length) {
      warnings.push(`Unparsed prerequisite note: ${segment}`)
    }
  }

  return { codes: [...new Set(codes)], warnings }
}

export interface UnitsTriple {
  /** Offset where the three numeric cells start. */
  start: number
  /** Offset just after the units cell. */
  end: number
  lec: number
  lab: number
  units: number
}

interface NumericToken {
  start: number
  end: number
  value: number
}

/**
 * Locate the Lec / Lab / Units cells in a plain-text row. The last complete
 * triple of standalone 1–2 digit numbers is used, so titles such as
 * "Calculus 1" and prerequisite codes such as "CPE 323" are not consumed.
 */
export function findUnitsTriple(text: string): UnitsTriple | null {
  const tokens: NumericToken[] = []
  const tokenRe = /\d{1,2}/g

  for (const match of text.matchAll(tokenRe)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    const before = start > 0 ? text[start - 1] : ''
    const after = end < text.length ? text[end] : ''
    if (before && !/[\s;,()[\]]/.test(before)) continue
    if (after && !/[\s;,()[\]]/.test(after)) continue
    tokens.push({ start, end, value: Number(match[0]) })
  }

  let chosen: UnitsTriple | null = null
  for (let i = 0; i <= tokens.length - 3; i++) {
    const lec = tokens[i]!
    const lab = tokens[i + 1]!
    const units = tokens[i + 2]!
    if (!/^\s*$/.test(text.slice(lec.end, lab.start))) continue
    if (!/^\s*$/.test(text.slice(lab.end, units.start))) continue
    if (lec.value > 12 || lab.value > 12 || units.value > 12) continue
    if (units.value < 1) continue
    chosen = { start: lec.start, end: units.end, lec: lec.value, lab: lab.value, units: units.value }
  }
  return chosen
}
