import type { PositionedTextItem, PositionedTextPage } from './positionedText'
import type { ParsedCourse } from './prospectusParser'
import {
  CODE_RE,
  codeCorrection,
  correctPrerequisites,
  correctTitle,
  detectHeading,
  inferCourseType,
  normalizeCode,
  normalizeSpace,
  parsePrerequisiteColumn,
} from './prospectusCommon'

export interface ParsedTotal {
  yearLevel: number
  semester: number
  printedUnits: number | null
  computedUnits: number
  match: boolean
}

/** Recompute per-term extracted units and match flags against the printed totals. */
export function recomputeTermTotals(
  totals: ParsedTotal[],
  rows: Array<Pick<ParsedCourse, 'yearLevel' | 'semester' | 'units'>>,
): ParsedTotal[] {
  const computedByTerm = new Map<string, number>()
  for (const row of rows) {
    const key = `${Number(row.yearLevel)}|${Number(row.semester)}`
    const units = Number(row.units)
    computedByTerm.set(key, (computedByTerm.get(key) ?? 0) + (Number.isFinite(units) ? units : 0))
  }
  return totals.map((total) => {
    const computedUnits = computedByTerm.get(`${total.yearLevel}|${total.semester}`) ?? 0
    return {
      ...total,
      computedUnits,
      match: total.printedUnits != null && total.printedUnits === computedUnits,
    }
  })
}

export interface ProspectusCorrection {
  field: 'code' | 'title' | 'prerequisite'
  from: string
  to: string
  row: number
}

export interface ProspectusParseResult {
  rows: ParsedCourse[]
  totals: ParsedTotal[]
  corrections: ProspectusCorrection[]
  effectiveYear: number | null
  effectiveLabel: string
  totalUnits: number
  warnings: string[]
  source: 'text-layer' | 'ocr'
}

export interface LayoutParseOptions {
  /** When false (snapshot import), missing prerequisites are not flagged. */
  checkPrerequisites?: boolean
}

interface Row {
  y: number
  items: PositionedTextItem[]
}

interface Columns {
  lec?: number
  lab?: number
  units?: number
  prerequisite?: number
}

function median(values: number[]): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

function textOf(row: Row): string {
  return normalizeSpace(row.items.map((item) => item.str).join(' '))
}

function groupRows(items: PositionedTextItem[]): Row[] {
  const heights = items.map((item) => item.height).filter((height) => height > 0)
  const tolerance = Math.max(3, median(heights) * 0.55)
  const rows: Row[] = []

  for (const item of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    let row = rows.find((candidate) => Math.abs(candidate.y - item.y) <= tolerance)
    if (!row) {
      row = { y: item.y, items: [] }
      rows.push(row)
    }
    row.items.push(item)
  }

  return rows
    .sort((a, b) => a.y - b.y)
    .map((row) => ({ ...row, items: row.items.sort((a, b) => a.x - b.x) }))
}

function findCode(items: PositionedTextItem[]): { start: number; end: number; raw: string; code: string } | null {
  for (let start = 0; start < Math.min(items.length, 6); start++) {
    for (let span = 1; span <= 3; span++) {
      const selected = items.slice(start, start + span)
      if (selected.length !== span) continue
      const raw = normalizeSpace(selected.map((item) => item.str).join(' '))
      if (!CODE_RE.test(raw)) continue
      return { start, end: start + span - 1, raw, code: normalizeCode(raw) }
    }
  }
  return null
}

/**
 * Detect table header anchors only from a real header row (at least two of
 * Lec/Lab/Units present). This prevents course-title words such as "Lab" from
 * overwriting the detected column positions.
 */
function detectHeaderColumns(row: Row): Columns | null {
  const found: Columns = {}
  let lec = false
  let lab = false
  let units = false
  for (const item of row.items) {
    const label = item.str.trim().toLowerCase()
    if (/^lec$/.test(label) && !lec) {
      found.lec = item.x
      lec = true
    } else if (/^lab$/.test(label) && !lab) {
      found.lab = item.x
      lab = true
    } else if (/^units?$/.test(label) && !units) {
      found.units = item.x
      units = true
    } else if (/^(?:prerequisites?|prereqs?)$/.test(label) && found.prerequisite == null) {
      found.prerequisite = item.x
    }
  }
  const coreHits = Number(lec) + Number(lab) + Number(units)
  return coreHits >= 2 ? found : null
}

function scaleColumns(columns: Columns, scale: number): void {
  if (!Number.isFinite(scale) || scale <= 0 || scale === 1) return
  if (columns.lec != null) columns.lec *= scale
  if (columns.lab != null) columns.lab *= scale
  if (columns.units != null) columns.units *= scale
  if (columns.prerequisite != null) columns.prerequisite *= scale
}

interface NumericAnchor {
  index: number
  item: PositionedTextItem
}

function findColumnItems(
  items: PositionedTextItem[],
  codeEnd: number,
  columns: Columns,
): { lec: NumericAnchor; lab: NumericAnchor; units: NumericAnchor } | null {
  if (columns.lec == null || columns.lab == null || columns.units == null) return null

  const numeric = items
    .map((item, index) => ({ index, item }))
    .filter(({ index, item }) => index > codeEnd && /^\d{1,2}$/.test(item.str))

  const tolerance = Math.max(18, Math.abs(columns.units - columns.lec) * 0.35)
  const used = new Set<number>()

  function pick(columnX: number): NumericAnchor | null {
    let best: NumericAnchor | null = null
    let bestDistance = Infinity
    for (const candidate of numeric) {
      if (used.has(candidate.index)) continue
      const distance = Math.abs(candidate.item.x - columnX)
      if (distance <= tolerance && distance < bestDistance) {
        best = candidate
        bestDistance = distance
      }
    }
    if (best) used.add(best.index)
    return best
  }

  const lec = pick(columns.lec)
  const lab = pick(columns.lab)
  const units = pick(columns.units)
  if (!lec || !lab || !units) return null
  if (lec.index >= lab.index || lab.index >= units.index) return null
  return { lec, lab, units }
}

function findFallbackColumns(
  items: PositionedTextItem[],
  codeEnd: number,
  pageWidth: number,
): { lec: NumericAnchor; lab: NumericAnchor; units: NumericAnchor } | null {
  const numeric = items
    .map((item, index) => ({ index, item }))
    .filter(({ index, item }) => index > codeEnd && /^\d{1,2}$/.test(item.str))

  if (numeric.length < 3) return null

  const width = pageWidth || Math.max(...items.map((item) => item.x + item.width))
  const middleRight = numeric.filter(
    ({ item }) => item.x >= width * 0.5 && item.x <= width * 0.82,
  )
  const pool = middleRight.length >= 3 ? middleRight : numeric
  if (pool.length < 3) return null

  return { lec: pool[0]!, lab: pool[1]!, units: pool[2]! }
}

function confidenceFor(page: PositionedTextPage, warnings: string[], usedHeaderColumns: boolean): number {
  // OCR.space does not report a confidence score; use a neutral baseline instead of 0.
  let confidence = page.source === 'text-layer'
    ? 1
    : Math.min(1, Math.max(0, (page.confidence ?? 80) / 100))

  if (warnings.some((warning) => warning.includes('not found'))) confidence = Math.min(confidence, 0.69)
  if (warnings.some((warning) => warning.includes('inferred'))) confidence = Math.min(confidence, 0.85)
  if (!usedHeaderColumns) confidence = Math.min(confidence, 0.9)

  return Math.round(confidence * 100) / 100
}

/**
 * Parse a prospectus from positioned text. Works for both a real PDF text
 * layer and Tesseract word boxes because both are normalized to top-down
 * page coordinates.
 */
export function parseProspectusLayout(
  pages: PositionedTextPage[],
  options: LayoutParseOptions = {},
): ProspectusParseResult {
  const checkPrerequisites = options.checkPrerequisites ?? true
  const rows: ParsedCourse[] = []
  const totals: ParsedTotal[] = []
  const corrections: ProspectusCorrection[] = []
  const globalWarnings: string[] = []

  let currentYear = 1
  let currentSemester = 1
  let columns: Columns = {}
  let columnsWidth = 0

  for (const page of pages) {
    const items = page.items ?? []
    if (!items.length) continue
    const pageWidth = page.width || Math.max(0, ...items.map((item) => item.x + item.width))
    if (columnsWidth > 0 && pageWidth > 0 && Math.abs(pageWidth - columnsWidth) > 1) {
      scaleColumns(columns, pageWidth / columnsWidth)
      columnsWidth = pageWidth
    }
    const pageRows = groupRows(items)
    let warnedInferred = false
    let warnedPrerequisite = false

    for (const row of pageRows) {
      const text = textOf(row)
      if (!text) continue

      const heading = detectHeading(text)
      if (heading) {
        if (heading.year) currentYear = heading.year
        if (heading.semester) currentSemester = heading.semester
        continue
      }

      if (/^TOTAL\b/i.test(text)) {
        const numbers = row.items
          .filter((item) => /^\d{1,2}$/.test(item.str))
          .map((item) => Number(item.str))
        totals.push({
          yearLevel: currentYear,
          semester: currentSemester,
          printedUnits: numbers.length ? numbers[numbers.length - 1]! : null,
          computedUnits: 0,
          match: false,
        })
        continue
      }

      const codeMatch = findCode(row.items)
      if (!codeMatch) {
        const detected = detectHeaderColumns(row)
        if (detected) {
          // Keep column anchors across pages (scaled above when page widths
          // differ), and refresh them whenever a new header row appears.
          columns = { ...columns, ...detected }
          if (pageWidth > 0) columnsWidth = pageWidth
        }
        continue
      }

      const headerColumns = findColumnItems(row.items, codeMatch.end, columns)
      const fallbackColumns = headerColumns
        ? null
        : findFallbackColumns(row.items, codeMatch.end, pageWidth)
      const numericColumns = headerColumns ?? fallbackColumns
      if (!numericColumns) continue

      const titleEnd = Math.min(
        numericColumns.lec.index,
        numericColumns.lab.index,
        numericColumns.units.index,
      )
      const titleItems = row.items.slice(codeMatch.end + 1, titleEnd)
      const titleText = normalizeSpace(titleItems.map((item) => item.str).join(' '))
      if (!titleText) continue

      const corrected = correctTitle(titleText)
      const warnings: string[] = []
      if (!headerColumns && !warnedInferred) {
        globalWarnings.push('Column positions were inferred on a page — verify units and prerequisites')
        warnedInferred = true
      }
      if (columns.prerequisite == null && !warnedPrerequisite) {
        globalWarnings.push('Prerequisite column was not detected on a page — prerequisites may be missing')
        warnedPrerequisite = true
      }

      const prereqText = normalizeSpace(
        row.items.slice(numericColumns.units.index + 1).map((item) => item.str).join(' '),
      )
      const prereq = parsePrerequisiteColumn(prereqText)
      warnings.push(...prereq.warnings)
      const fixedPrereq = correctPrerequisites(codeMatch.code, prereq.codes)

      const codeFix = codeCorrection(codeMatch.raw)
      if (codeFix) corrections.push({ ...codeFix, field: 'code', row: rows.length + 1 })
      for (const fix of corrected.corrections) {
        corrections.push({ ...fix, field: 'title', row: rows.length + 1 })
      }
      for (const fix of fixedPrereq.corrections) {
        corrections.push({ ...fix, field: 'prerequisite', row: rows.length + 1 })
      }

      const units = Number(numericColumns.units.item.str)
      if (!Number.isFinite(units) || units < 1 || units > 12) {
        warnings.push('Units are outside the expected 1–12 range')
      }
      if (corrected.title.length < 3) warnings.push('Title looks incomplete')

      rows.push({
        code: codeMatch.code,
        title: corrected.title,
        lec: Number(numericColumns.lec.item.str),
        lab: Number(numericColumns.lab.item.str),
        units,
        yearLevel: currentYear,
        semester: currentSemester,
        courseType: inferCourseType(codeMatch.code, corrected.title),
        prerequisites: fixedPrereq.codes,
        confidence: confidenceFor(page, warnings, Boolean(headerColumns)),
        warnings,
      })
    }
  }

  // Compute per-semester totals and compare with the printed total rows.
  const computedByTerm = new Map<string, number>()
  for (const row of rows) {
    const key = `${row.yearLevel}|${row.semester}`
    computedByTerm.set(key, (computedByTerm.get(key) ?? 0) + row.units)
  }
  for (const total of totals) {
    total.computedUnits = computedByTerm.get(`${total.yearLevel}|${total.semester}`) ?? 0
    total.match = total.printedUnits != null && total.printedUnits === total.computedUnits
    if (!total.match) {
      globalWarnings.push(
        `Y${total.yearLevel} S${total.semester}: extracted ${total.computedUnits} units, printed ${total.printedUnits ?? '—'} units`,
      )
    }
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

  // Duplicate codes are surfaced; the import screen blocks them.
  const seen = new Map<string, number>()
  for (const row of rows) {
    const count = (seen.get(row.code) ?? 0) + 1
    seen.set(row.code, count)
    if (count > 1) row.warnings.push('Duplicate course code in source')
  }

  const effective = detectEffectiveYear(pages)
  const effectiveYear = effective.year
  const effectiveLabel = effective.label

  if (!effectiveYear) globalWarnings.push('Effective school year was not detected from the file')
  if (!rows.length) globalWarnings.push('No course rows were detected')

  const source = pages.some((page) => page.source === 'text-layer') ? 'text-layer' : 'ocr'
  const totalUnits = rows.reduce((sum, row) => sum + row.units, 0)

  return {
    rows,
    totals,
    corrections,
    effectiveYear,
    effectiveLabel,
    totalUnits,
    warnings: globalWarnings,
    source,
  }
}

export function detectEffectiveYear(pages: PositionedTextPage[]): {
  year: number | null
  label: string
} {
  const fullText = pages.map((page) => page.text).join(' ')
  const match = fullText.match(
    /Effective\s+(?:S\.?\s*Y\.?|School\s+Year)\s*[:\-]?\s*(\d{4})\s*[-–—]\s*(\d{2,4})/i,
  )
  return {
    year: match ? Number(match[1]) : null,
    label: match ? normalizeSpace(match[0]) : '',
  }
}

/**
 * Build the same result shape for the plain-text OCR fallback (when Tesseract
 * did not return word boxes). No printed-total rows are available in that mode.
 */
export function buildFallbackResult(
  pages: PositionedTextPage[],
  rows: ParsedCourse[],
  warnings: string[],
): ProspectusParseResult {
  const effective = detectEffectiveYear(pages)
  const nextWarnings = [...warnings]
  if (!effective.year) nextWarnings.push('Effective school year was not detected from the file')
  if (!rows.length) nextWarnings.push('No course rows were detected')

  return {
    rows,
    totals: [],
    corrections: [],
    effectiveYear: effective.year,
    effectiveLabel: effective.label,
    totalUnits: rows.reduce((sum, row) => sum + row.units, 0),
    warnings: nextWarnings,
    source: pages.some((page) => page.source === 'text-layer') ? 'text-layer' : 'ocr',
  }
}
