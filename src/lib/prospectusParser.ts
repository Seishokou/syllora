import type { CourseType } from '@/types'
import type { PositionedTextPage } from './positionedText'
import {
  CODE_AT_START_RE,
  CODE_RE,
  codeCorrection,
  correctPrerequisites,
  correctTitle,
  detectHeading,
  findUnitsTriple,
  inferCourseType,
  normalizeCode,
  normalizeSpace,
  parsePrerequisiteColumn,
} from './prospectusCommon'

export interface ParsedCourse {
  code: string
  title: string
  /** Lecture hours per week from the PDF. */
  lec: number
  /** Laboratory hours per week from the PDF. */
  lab: number
  units: number
  yearLevel: number
  semester: number
  courseType: CourseType
  prerequisites: string[]
  confidence: number
  warnings: string[]
}

export interface ParseOptions {
  /** When false (snapshot import), prerequisites not in this file are not flagged. */
  checkPrerequisites?: boolean
}

/**
 * Last-resort parser for OCR text without word coordinates. Digital PDFs and
 * normal OCR use positioned layout parsing; this path keeps imports working
 * when Tesseract returns only plain text.
 */
export function parseProspectusText(
  pages: PositionedTextPage[],
  options: ParseOptions = {},
): ParsedCourse[] {
  const checkPrerequisites = options.checkPrerequisites ?? true
  const ocrConfidence = pages.length
    ? pages.reduce((sum, page) => sum + (page.confidence ?? 80), 0) / pages.length / 100
    : 0.8

  const lines: string[] = pages
    .flatMap((page) => page.text.split(/\r?\n/))
    .map((line) => normalizeSpace(line))
    .filter(Boolean)

  const rows: ParsedCourse[] = []
  let currentYear = 1
  let currentSemester = 1

  for (let i = 0; i < lines.length; i++) {
    const line: string = lines[i] ?? ''
    const heading = detectHeading(line)
    if (heading) {
      if (heading.year) currentYear = heading.year
      if (heading.semester) currentSemester = heading.semester
      continue
    }
    if (/^TOTAL\b/i.test(line)) continue

    const codeMatch = line.match(CODE_AT_START_RE)
    if (!codeMatch) continue

    const rawCode = codeMatch[1] ?? ''
    const code = normalizeCode(rawCode)
    let rest = line.slice(codeMatch[0].length).trim()

    // OCR sometimes puts the code on its own line — pull the title from the next line.
    const nextLine: string = lines[i + 1] ?? ''
    if (!rest && nextLine && !CODE_AT_START_RE.test(nextLine) && !detectHeading(nextLine)) {
      rest = nextLine
      i++
    }
    if (!rest) continue

    const triple = findUnitsTriple(rest)
    if (!triple) continue

    const titleRaw = normalizeSpace(rest.slice(0, triple.start))
    const prerequisitesRaw = normalizeSpace(rest.slice(triple.end))
    const corrected = correctTitle(titleRaw)
    const prerequisites = parsePrerequisiteColumn(prerequisitesRaw)
    const fixedPrereq = correctPrerequisites(code, prerequisites.codes)

    const warnings: string[] = [...prerequisites.warnings]
    const codeFix = codeCorrection(rawCode)
    if (codeFix) warnings.push(`Corrected code ${codeFix.from} → ${codeFix.to}`)
    for (const fix of corrected.corrections) {
      warnings.push(`Corrected title "${fix.from}" → "${fix.to}"`)
    }
    for (const fix of fixedPrereq.corrections) {
      warnings.push(`Corrected prerequisite ${fix.from} → ${fix.to}`)
    }

    let title = corrected.title
    if (!title) {
      title = '(untitled subject)'
      warnings.push('Title could not be extracted')
    } else if (title.length < 3) {
      warnings.push('Title looks incomplete')
    }

    const units = triple.units
    if (units < 1 || units > 12) warnings.push('Units are outside the expected 1–12 range')
    if (!CODE_RE.test(rawCode)) warnings.push('Unrecognized course code format')

    const fieldConfidence = Math.min(
      CODE_RE.test(rawCode) ? 0.95 : 0.5,
      title !== '(untitled subject)' ? 0.9 : 0.4,
      units >= 1 && units <= 12 ? 0.95 : 0.6,
    )
    const confidence = Math.round(
      Math.min(fieldConfidence * (0.55 + 0.45 * ocrConfidence), 0.85) * 100,
    ) / 100

    rows.push({
      code,
      title,
      lec: triple.lec,
      lab: triple.lab,
      units,
      yearLevel: currentYear,
      semester: currentSemester,
      courseType: inferCourseType(code, title),
      prerequisites: fixedPrereq.codes,
      confidence,
      warnings,
    })
  }

  // Missing prerequisite references are warnings, never automatic edits.
  if (checkPrerequisites) {
    const codes = new Set(rows.map((row) => row.code))
    for (const row of rows) {
      for (const prerequisite of row.prerequisites) {
        if (codes.has(prerequisite)) continue
        row.warnings.push(`Prerequisite ${prerequisite} not found in extracted subjects`)
        row.confidence = Math.min(row.confidence, 0.69)
      }
    }
  }

  const seen = new Map<string, number>()
  for (const row of rows) {
    const count = (seen.get(row.code) ?? 0) + 1
    seen.set(row.code, count)
    if (count > 1) row.warnings.push('Duplicate course code in source')
  }

  return rows
}
