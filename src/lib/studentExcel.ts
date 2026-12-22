import { readSheet } from 'read-excel-file/browser'
import writeExcelFile, { type Row } from 'write-excel-file/browser'
import type { Course, CurriculumVersion, Grade, Student } from '@/types'
import {
  MAX_IMPORT_ROWS,
  buildRosterStudent,
  formatAcademicYear,
  matchCurriculumVersion,
  normalizeYearLevel,
  yearLevelInputLabel,
} from './studentRoster'
import { yearLevelFromEntry } from './academic'
import {
  GRADE_IMPORT_HEADERS,
  MAX_GRADE_ROWS,
  buildGradeTerm,
  findCourseForGrade,
  normalizeGradeCourseCode,
  parseGradeValue,
  parseTermCell,
  summarizeGrades,
  type GradeSummary,
  type GradeTerm,
} from './gradeImport'
import { termKey } from './standing'

const MAX_FILE_BYTES = 5 * 1024 * 1024

type StudentField = 'studentId' | 'name' | 'yearLevel' | 'curriculum' | 'entryYear'

const STUDENT_FIELD_ALIASES: Record<StudentField, string[]> = {
  studentId: ['studentid', 'studentidoptional', 'id', 'studentno', 'studentnumber'],
  name: ['name', 'studentname', 'fullname', 'student'],
  yearLevel: ['yearlevel', 'year', 'level', 'yearlvl'],
  curriculum: ['curriculum', 'curriculumversion', 'program', 'course', 'curriculumcode'],
  entryYear: [
    'entryyear', 'matriculationyear', 'yearentered', 'entry',
    'schoolyearstarted', 'schoolyear', 'startedschoolyear', 'entryschoolyear',
    'startingschoolyear', 'academicyearstarted',
  ],
}

export const STUDENT_IMPORT_HEADERS = [
  'Name',
  'School Year Started',
  'Curriculum',
] as const

export const STUDENT_REQUIRED_HEADERS = STUDENT_IMPORT_HEADERS

type GradeField = 'studentId' | 'courseCode' | 'grade' | 'academicYear' | 'semester' | 'term'

const GRADE_FIELD_ALIASES: Record<GradeField, string[]> = {
  studentId: ['studentid', 'id', 'studentno', 'studentnumber'],
  courseCode: ['coursecode', 'course', 'subjectcode', 'subject', 'code'],
  grade: ['grade', 'finalgrade', 'rating'],
  academicYear: ['academicyear', 'schoolyear', 'ay'],
  semester: ['semester', 'sem'],
  term: ['term'],
}

const GRADE_REQUIRED_FIELDS: GradeField[] = ['studentId', 'courseCode', 'grade']

export interface StudentImportRow {
  rowNumber: number
  studentId: string
  studentIdGenerated: boolean
  name: string
  yearLevel: string
  curriculum: string
  entryYear: number | null
  schoolYearStarted: string
  gradeCount: number
  gradeRowCount: number
  summary: GradeSummary | null
  errors: string[]
  student: Student | null
}

export interface GradeSheetError {
  rowNumber: number
  message: string
}

export interface StudentImportResult {
  sourceName: string
  rows: StudentImportRow[]
  globalErrors: string[]
  gradeErrors: GradeSheetError[]
  hasGradeSheet: boolean
  gradeRowCount: number
  validCount: number
  errorCount: number
}

function normalizedHeader(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')
}

function cellText(value: unknown): string {
  if (value == null) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).trim()
}

function mapHeaderRow<T extends string>(
  row: unknown[],
  aliases: Record<T, string[]>,
): Partial<Record<T, number>> {
  const map: Partial<Record<T, number>> = {}
  row.forEach((cell, index) => {
    const key = normalizedHeader(cell)
    if (!key) return
    for (const field of Object.keys(aliases) as T[]) {
      if (map[field] === undefined && aliases[field].includes(key)) {
        map[field] = index
      }
    }
  })
  return map
}

function findHeader<T extends string>(
  rows: unknown[][],
  aliases: Record<T, string[]>,
): { index: number; map: Partial<Record<T, number>> } | null {
  let best: { index: number; map: Partial<Record<T, number>>; score: number } | null = null
  const limit = Math.min(rows.length, 10)
  for (let index = 0; index < limit; index++) {
    const map = mapHeaderRow(rows[index] ?? [], aliases)
    const score = Object.keys(map).length
    if (!best || score > best.score) best = { index, map, score }
  }
  return best ? { index: best.index, map: best.map } : null
}

function parseCsv(text: string): string[][] {
  const source = text.replace(/^\ufeff/, '')
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false

  for (let index = 0; index < source.length; index++) {
    const char = source[index]!
    if (quoted) {
      if (char === '"') {
        if (source[index + 1] === '"') {
          field += '"'
          index += 1
        } else {
          quoted = false
        }
      } else {
        field += char
      }
      continue
    }

    if (char === '"') quoted = true
    else if (char === ',') {
      row.push(field)
      field = ''
    } else if (char === '\n') {
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else if (char !== '\r') {
      field += char
    }
  }

  if (field.length || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function blankResult(sourceName: string, message: string): StudentImportResult {
  return {
    sourceName,
    rows: [],
    globalErrors: [message],
    gradeErrors: [],
    hasGradeSheet: false,
    gradeRowCount: 0,
    validCount: 0,
    errorCount: 0,
  }
}

interface ParsedGradeRow {
  rowNumber: number
  studentId: string
  courseCodeRaw: string
  gradeRaw: unknown
  termInfo: GradeTerm | null
  parseErrors: string[]
}

function parseGradeSheet(
  grid: unknown[][],
  sourceName: string,
): { rows: ParsedGradeRow[]; errors: string[] } {
  const errors: string[] = []
  const rows: ParsedGradeRow[] = []
  const header = findHeader(grid, GRADE_FIELD_ALIASES)
  if (!header) {
    return { rows, errors: ['The Grades sheet has no header row in the first 10 rows.'] }
  }

  const map = header.map
  const missing = GRADE_REQUIRED_FIELDS.filter((field) => map[field] === undefined)
  const hasSeparateTerm = map.academicYear !== undefined && map.semester !== undefined
  const hasCombinedTerm = map.term !== undefined
  if (!hasSeparateTerm && !hasCombinedTerm) {
    missing.push('academicYear', 'semester')
  }
  if (missing.length) {
    const gradeLabels: Record<GradeField, string> = {
      studentId: 'Student ID',
      courseCode: 'Course Code',
      grade: 'Grade',
      academicYear: 'Academic Year',
      semester: 'Semester',
      term: 'Term',
    }
    return {
      rows,
      errors: [
        `Grades sheet in ${sourceName} is missing required column(s): ${missing.map((field) => gradeLabels[field]).join(', ')}. Expected headers: ${GRADE_IMPORT_HEADERS.join(', ')} (or a single Term column).`,
      ],
    }
  }

  const dataRows = grid
    .slice(header.index + 1)
    .filter((row) => row.some((cell) => cellText(cell) !== ''))

  if (dataRows.length > MAX_GRADE_ROWS) {
    return {
      rows,
      errors: [`The Grades sheet has ${dataRows.length} rows. Import at most ${MAX_GRADE_ROWS} grade rows at a time.`],
    }
  }

  dataRows.forEach((row, index) => {
    const valueAt = (field: GradeField): unknown => {
      const column = map[field]
      return column === undefined ? '' : row[column]
    }
    const rowNumber = header.index + 2 + index
    const studentId = cellText(valueAt('studentId'))
    const courseCodeRaw = cellText(valueAt('courseCode'))
    const gradeRaw = valueAt('grade')
    const parseErrors: string[] = []

    if (!studentId) parseErrors.push('Student ID is required on the Grades sheet.')
    if (!courseCodeRaw) parseErrors.push('Course Code is required.')

    const gradeResult = parseGradeValue(gradeRaw)
    if (gradeResult.error) parseErrors.push(gradeResult.error)

    let termInfo: GradeTerm | null = null
    const ayRaw = valueAt('academicYear')
    const semRaw = valueAt('semester')
    const combinedRaw = valueAt('term')
    const ayText = cellText(ayRaw)
    const semText = cellText(semRaw)
    const combinedText = cellText(combinedRaw)

    let termResult
    if (hasSeparateTerm && (ayText || semText || !hasCombinedTerm)) {
      termResult = buildGradeTerm(ayRaw, semRaw)
    } else if (hasCombinedTerm) {
      termResult = parseTermCell(combinedRaw)
    } else {
      termResult = buildGradeTerm(ayRaw, semRaw)
    }
    if (termResult.error) parseErrors.push(termResult.error)
    else termInfo = termResult.info ?? null

    rows.push({
      rowNumber,
      studentId,
      courseCodeRaw,
      gradeRaw,
      termInfo,
      parseErrors,
    })
  })

  return { rows, errors }
}

interface StudentSheetRow {
  rowNumber: number
  name: string
  yearText: string
  curriculumRaw: string
  customId: string
  entryRaw: unknown
}

function parseStudentSheet(grid: unknown[][]): {
  rows: StudentSheetRow[]
  error?: string
} {
  const header = findHeader(grid, STUDENT_FIELD_ALIASES)
  if (!header) return { rows: [], error: 'No header row was found in the Students sheet.' }

  const requiredBase: StudentField[] = ['name', 'curriculum']
  const missing = requiredBase.filter((field) => header.map[field] === undefined)
  const hasYearSource = header.map.entryYear !== undefined || header.map.yearLevel !== undefined
  if (missing.length || !hasYearSource) {
    const labels: Record<StudentField, string> = {
      studentId: 'Student ID',
      name: 'Name',
      yearLevel: 'Year Level',
      curriculum: 'Curriculum',
      entryYear: 'School Year Started',
    }
    const missingLabels = missing.map((field) => labels[field])
    if (!hasYearSource) missingLabels.push('School Year Started (or legacy Year Level)')
    return {
      rows: [],
      error: `Missing required column(s): ${missingLabels.join(', ')}. Expected headers: ${STUDENT_IMPORT_HEADERS.join(', ')} (legacy Student ID, Year Level, and Entry Year columns are also accepted).`,
    }
  }

  const dataRows = grid
    .slice(header.index + 1)
    .filter((row) => row.some((cell) => cellText(cell) !== ''))

  if (!dataRows.length) return { rows: [], error: 'No student rows were found below the header row.' }
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      rows: [],
      error: `This file has ${dataRows.length} students. Import at most ${MAX_IMPORT_ROWS} students at a time.`,
    }
  }

  const valueAt = (row: unknown[], field: StudentField): unknown => {
    const column = header.map[field]
    return column === undefined ? '' : row[column]
  }

  const rows = dataRows.map((row, index) => ({
    rowNumber: header.index + 2 + index,
    name: cellText(valueAt(row, 'name')),
    yearText: cellText(valueAt(row, 'yearLevel')),
    curriculumRaw: cellText(valueAt(row, 'curriculum')),
    customId: cellText(valueAt(row, 'studentId')),
    entryRaw: valueAt(row, 'entryYear'),
  }))
  return { rows }
}

async function loadWorkbook(file: File): Promise<{
  studentsGrid: unknown[][]
  gradesGrid: unknown[][] | null
  isWorkbook: boolean
}> {
  if (/\.xlsx$/i.test(file.name)) {
    const firstGrid = (await readSheet(file)).map((row) => row.map((cell) => cell ?? ''))
    let studentsGrid = firstGrid
    try {
      const named = await readSheet(file, 'Students')
      studentsGrid = named.map((row) => row.map((cell) => cell ?? ''))
    } catch {
      // Older workbooks and CSV-style exports may not have a named Students sheet.
    }
    let gradesGrid: unknown[][] | null = null
    try {
      const named = await readSheet(file, 'Grades')
      gradesGrid = named.map((row) => row.map((cell) => cell ?? ''))
    } catch {
      gradesGrid = null
    }
    return { studentsGrid, gradesGrid, isWorkbook: true }
  }
  if (/\.csv$/i.test(file.name)) {
    const grid = parseCsv(await file.text())
    return { studentsGrid: grid, gradesGrid: null, isWorkbook: false }
  }
  throw new Error('Use an .xlsx or .csv file. Save older .xls files as .xlsx first.')
}

export async function parseStudentFile(
  file: File,
  versions: CurriculumVersion[],
  courses: Course[],
  existingStudents: Student[],
  currentAcademicYear: string,
): Promise<StudentImportResult> {
  if (file.size > MAX_FILE_BYTES) {
    return blankResult(file.name, 'The file is larger than 5 MB. Split it into a smaller file.')
  }
  if (!/\.(xlsx|csv)$/i.test(file.name)) {
    return blankResult(file.name, 'Use an .xlsx or .csv file. Save older .xls files as .xlsx first.')
  }

  let workbook: Awaited<ReturnType<typeof loadWorkbook>>
  try {
    workbook = await loadWorkbook(file)
  } catch (cause) {
    const message = (cause as Error).message
    if (message.startsWith('Use an .xlsx or .csv')) return blankResult(file.name, message)
    return blankResult(file.name, `Could not read the spreadsheet: ${message}`)
  }

  const studentSheet = parseStudentSheet(workbook.studentsGrid)
  if (studentSheet.error) return blankResult(file.name, studentSheet.error)

  const gradeSheet = workbook.gradesGrid
    ? parseGradeSheet(workbook.gradesGrid, file.name)
    : { rows: [] as ParsedGradeRow[], errors: [] as string[] }
  if (gradeSheet.errors.length) {
    return {
      ...blankResult(file.name, gradeSheet.errors[0]!),
      globalErrors: gradeSheet.errors,
      hasGradeSheet: Boolean(workbook.gradesGrid),
    }
  }

  const gradeRows = gradeSheet.rows
  const studentIds = new Set(studentSheet.rows.map((row) => row.customId).filter(Boolean))
  const gradeRowsByStudent = new Map<string, ParsedGradeRow[]>()
  const gradeErrors: GradeSheetError[] = []

  if (gradeRows.length && studentIds.size === 0) {
    // A students-only workbook (no Student ID column) cannot link Grades rows:
    // IDs are generated later, so there is nothing for a Grades row to match.
    gradeErrors.push({
      rowNumber: gradeRows[0]!.rowNumber,
      message: 'The file has a Grades sheet, but the Students sheet has no Student ID values. Add a Student ID column to Students and match each Grades row to a listed Student ID, or remove the Grades sheet to add students only with auto-generated IDs.',
    })
  } else {
    for (const gradeRow of gradeRows) {
      if (!gradeRow.studentId) {
        gradeErrors.push({
          rowNumber: gradeRow.rowNumber,
          message: `Grades row ${gradeRow.rowNumber}: ${gradeRow.parseErrors.join(' ')}`,
        })
        continue
      }
      if (!studentIds.has(gradeRow.studentId)) {
        gradeErrors.push({
          rowNumber: gradeRow.rowNumber,
          message: `Grades row ${gradeRow.rowNumber}: Student ID "${gradeRow.studentId}" is not listed on the Students sheet.`,
        })
        continue
      }
      if (!gradeRowsByStudent.has(gradeRow.studentId)) gradeRowsByStudent.set(gradeRow.studentId, [])
      gradeRowsByStudent.get(gradeRow.studentId)!.push(gradeRow)
    }
  }

  const usedIds = new Set(existingStudents.map((student) => student.studentId))
  const rows: StudentImportRow[] = []

  for (const studentRow of studentSheet.rows) {
    const version = matchCurriculumVersion(studentRow.curriculumRaw, versions)
    const versionCourses = version
      ? courses.filter((course) => course.curriculumVersionId === version.id)
      : []
    const linkedGradeRows = studentRow.customId
      ? (gradeRowsByStudent.get(studentRow.customId) ?? [])
      : []
    const gradeMessages: string[] = []
    const grades: Grade[] = []
    const seenAttempts = new Set<string>()

    for (const gradeRow of linkedGradeRows) {
      const prefix = `Grades row ${gradeRow.rowNumber}: `
      for (const parseError of gradeRow.parseErrors) {
        gradeMessages.push(`${prefix}${parseError}`)
      }

      if (!version) {
        gradeMessages.push(`${prefix}Student curriculum is not recognized, so the course code cannot be checked.`)
        continue
      }
      const course = findCourseForGrade(versionCourses, gradeRow.courseCodeRaw)
      if (!course) {
        gradeMessages.push(`${prefix}Course code "${gradeRow.courseCodeRaw || '—'}" is not in ${version.code}. Use an exact code from the Course Codes sheet.`)
        continue
      }
      const gradeResult = parseGradeValue(gradeRow.gradeRaw)
      if (gradeResult.error || gradeResult.grade === undefined || !gradeRow.termInfo) continue

      const attemptKey = `${normalizeGradeCourseCode(course.code)}|${gradeRow.termInfo.term}`
      if (seenAttempts.has(attemptKey)) {
        gradeMessages.push(`${prefix}Duplicate attempt for ${course.code} in ${gradeRow.termInfo.term}. Remove the extra row.`)
        continue
      }
      seenAttempts.add(attemptKey)
      grades.push({
        courseCode: course.code,
        grade: gradeResult.grade,
        term: gradeRow.termInfo.term,
        academicYear: gradeRow.termInfo.academicYear,
        semester: gradeRow.termInfo.semester,
      })
    }

    grades.sort((a, b) => termKey(a).localeCompare(termKey(b)) || a.courseCode.localeCompare(b.courseCode))

    const build = buildRosterStudent({
      name: studentRow.name,
      yearLevel: studentRow.yearText,
      curriculumVersion: version,
      needsAttention: '',
      requireAttention: false,
      studentId: studentRow.customId,
      currentAcademicYear,
      existingIds: usedIds,
      entryYear: studentRow.entryRaw,
      grades,
      courses: versionCourses,
    })

    if (studentRow.customId && !usedIds.has(studentRow.customId)) usedIds.add(studentRow.customId)
    if (build.student) usedIds.add(build.student.studentId)

    const errors = [...build.errors, ...gradeMessages]
    if (!errors.length && !build.student) errors.push('This row could not be converted into a student record.')

    const normalizedYear = build.student
      ? yearLevelFromEntry(build.student.entryYear, currentAcademicYear)
      : normalizeYearLevel(studentRow.yearText)
    const rawEntryYear = typeof studentRow.entryRaw === 'string' || typeof studentRow.entryRaw === 'number'
      ? String(studentRow.entryRaw).trim()
      : ''
    const schoolYearStarted = build.student
      ? formatAcademicYear(build.student.entryYear)
      : rawEntryYear
    const summary = build.student && grades.length
      ? summarizeGrades(
        grades,
        versionCourses,
        currentAcademicYear,
        build.student.entryYear,
        build.student.requiredUnits,
      )
      : null

    rows.push({
      rowNumber: studentRow.rowNumber,
      studentId: build.student?.studentId || studentRow.customId || '—',
      studentIdGenerated: Boolean(build.student && !studentRow.customId),
      name: studentRow.name || '—',
      yearLevel: normalizedYear ? yearLevelInputLabel(normalizedYear) : (studentRow.yearText || '—'),
      curriculum: version?.code ?? (studentRow.curriculumRaw || '—'),
      entryYear: build.student?.entryYear ?? null,
      schoolYearStarted: schoolYearStarted || '—',
      gradeCount: grades.length,
      gradeRowCount: linkedGradeRows.length,
      summary,
      errors,
      student: errors.length ? null : build.student,
    })
  }

  const validCount = rows.filter((row) => row.errors.length === 0 && row.student).length
  return {
    sourceName: file.name,
    rows,
    globalErrors: [],
    gradeErrors,
    hasGradeSheet: Boolean(workbook.gradesGrid),
    gradeRowCount: gradeRows.length,
    validCount,
    errorCount: rows.length - validCount,
  }
}

type TemplateCell = string | number | {
  value: string | number
  fontWeight?: 'bold'
  backgroundColor?: string
  wrap?: boolean
}

function headerRow(values: string[]): TemplateCell[] {
  return values.map((value) => ({
    value,
    fontWeight: 'bold' as const,
    backgroundColor: '#E8EAED',
    wrap: true,
  }))
}

export async function downloadStudentTemplate(
  versions: CurriculumVersion[] = [],
  courses: Course[] = [],
  currentAcademicYear = '',
): Promise<void> {
  const visibleIds = new Set(versions.map((version) => version.id))
  const versionCode = new Map(versions.map((version) => [version.id, version.code]))
  const parsedCurrentStart = Number(currentAcademicYear.match(/\d{4}/)?.[0] ?? 0)
  const currentStart = parsedCurrentStart >= 1900 && parsedCurrentStart <= 2200 ? parsedCurrentStart : 2025
  const currentYearStarted = formatAcademicYear(currentStart)
  const previousStart = currentStart - 1
  const previousYearStarted = formatAcademicYear(previousStart)
  const exampleCurriculum = versions[0]?.code ?? 'CpE-2023'
  const visibleCourses = courses
    .filter((course) => visibleIds.has(course.curriculumVersionId))
    .slice()
    .sort((a, b) =>
      versions.findIndex((version) => version.id === a.curriculumVersionId)
      - versions.findIndex((version) => version.id === b.curriculumVersionId)
      || a.yearLevel - b.yearLevel
      || a.semester - b.semester
      || a.code.localeCompare(b.code),
    )

  const instructions: TemplateCell[][] = [
    [{ value: 'Syllora Import Students template', fontWeight: 'bold' }],
    [{ value: 'Quick start', fontWeight: 'bold' }],
    ['1. Open the Students sheet and fill one student per row below the header row. Do not rename the Students sheet.'],
    ['2. Enter Name, School Year Started, and Curriculum. Do not add a Student ID — Syllora generates it automatically and shows the assigned ID in the preview before import.'],
    [`3. School Year Started — enter only the school year the student started, e.g. ${previousYearStarted} or ${currentStart}. The current year level is calculated automatically.`],
    ['4. Save as .xlsx and upload it in Student roster → Import Students.'],
    [''],
    [{ value: 'This template is students-only', fontWeight: 'bold' }],
    ['No students, grades, or failed subjects are pre-filled. Adding students with this template does not record any subjects or failed grades; assign Behind Subjects later from the All students view if needed.'],
    ['Need to import grade history too? Use an advanced workbook with a Student ID column on Students and a Grades sheet with one row per subject attempt; legacy workbooks with those sheets are still supported.'],
    [''],
    [{ value: 'Accepted School Year Started values', fontWeight: 'bold' }],
    [`${previousYearStarted}  |  ${previousStart}  |  AY ${previousYearStarted}  (recommended)`],
    ['Do not enter labels such as "AY 2025-2026 — 1st year now"; the year level is calculated automatically. Copied labels are also accepted if they begin with a valid school year.'],
    [''],
    [{ value: 'Example Students sheet rows (reference only)', fontWeight: 'bold' }],
    ['Juan Dela Cruz', previousYearStarted, exampleCurriculum],
    ['Maria Santos', currentYearStarted, exampleCurriculum],
    ['Student IDs are generated automatically and shown in the Import Students preview before the file is imported.'],
    [''],
    [{ value: 'Students sheet columns', fontWeight: 'bold' }],
    ['Name — required, 80 characters or fewer.'],
    ['School Year Started — required; school year the student started, e.g. 2025-2026 or 2025. The current year level is calculated automatically from this and the current academic year.'],
    ['Curriculum — exact code, e.g. CpE-2023 or CpE-2019. See the Course Codes sheet for curriculum codes and courses.'],
    ['Student ID — not needed in this template. Syllora generates it automatically from School Year Started and the current year level. If an older workbook includes a Student ID column, supplied IDs are kept and blank IDs are auto-generated for students without grade rows.'],
    ['Legacy columns: Student ID, Year Level, and Entry Year are still accepted for older workbooks. When School Year Started/Entry Year is present, it controls the computed current year level.'],
    [''],
    [{ value: 'Optional grade-history import (advanced)', fontWeight: 'bold' }],
    ['This template has no Grades sheet. To import subject attempts too, include a Student ID column on Students and add a Grades sheet with columns: Student ID, Course Code, Grade, Academic Year, Semester (or a single Term column).'],
    ['Each Grades row must match an explicit Student ID listed on the Students sheet. Auto-generated IDs cannot be linked from a separate Grades sheet in the same file.'],
    ['Grade — 1.00–3.00 (passed), 5.00 (failed), INC, W, DRP, or PENDING (currently enrolled, no final grade yet).'],
    ['Academic Year — four-digit range, e.g. 2024-2025. Semester — 1st Sem, 2nd Sem, or Summer.'],
    ['For Summer, use the academic year just completed: Summer 2025 = Academic Year 2024-2025 + Semester Summer.'],
    ['Retakes: add another row for the same Course Code with the later term. The latest term counts. Do not include blank-grade rows for subjects not yet taken.'],
    [''],
    [{ value: 'Notes', fontWeight: 'bold' }],
    ['The Instructions and Course Codes sheets are reference only and are ignored by the importer. Only the Students sheet (and an optional Grades sheet, if present) is imported.'],
    ['Any row error blocks the entire import. No students are written until every row is valid.'],
  ]

  const studentsData: TemplateCell[][] = [
    [{ value: `Fill one student per row below: Name, School Year Started, and Curriculum. Student ID is generated automatically. Example School Year Started: ${previousYearStarted} or ${currentStart}. Do not rename the header row.`, fontWeight: 'bold' }],
    headerRow([...STUDENT_IMPORT_HEADERS]),
  ]

  const courseCodeData: TemplateCell[][] = [
    headerRow(['Curriculum', 'Course Code', 'Title', 'Units', 'Year Level', 'Semester', 'Prerequisites']),
    ...visibleCourses.map((course): TemplateCell[] => [
      versionCode.get(course.curriculumVersionId) ?? course.curriculumVersionId,
      course.code,
      course.title,
      course.units,
      course.yearLevel === 1 ? '1st year' : course.yearLevel === 2 ? '2nd year' : course.yearLevel === 3 ? '3rd year' : `${course.yearLevel}th year`,
      course.semester === 1 ? '1st Sem' : course.semester === 2 ? '2nd Sem' : 'Summer',
      course.prerequisites.join(', '),
    ]),
  ]

  const blob = await writeExcelFile([
    { sheet: 'Instructions', data: instructions as Row[], columns: [{ width: 120 }] },
    {
      sheet: 'Students',
      data: studentsData as Row[],
      columns: [{ width: 28 }, { width: 22 }, { width: 16 }],
      showGridLines: true,
      stickyRowsCount: 2,
    },
    {
      sheet: 'Course Codes',
      data: courseCodeData as Row[],
      columns: [{ width: 12 }, { width: 16 }, { width: 42 }, { width: 8 }, { width: 11 }, { width: 10 }, { width: 28 }],
      showGridLines: true,
      stickyRowsCount: 1,
    },
  ], { fontFamily: 'Calibri', fontSize: 11 }).toBlob()

  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'syllora-student-import-template.xlsx'
  link.click()
  URL.revokeObjectURL(url)
}
