import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useStorage } from '@vueuse/core'
import { get, onValue, push, ref as dbRef, remove, set, update } from 'firebase/database'
import { rtdb } from '@/firebase'
import { seedStudents } from '@/data/seed'
import { useSettingsStore } from '@/stores/settings'
import { studentStanding } from '@/lib/academic'
import { normalizeCode, courseNotesFromWarnings } from '@/lib/prospectusCommon'
import { snapshotRecord, withoutUndefined } from '@/lib/rtdb'
import { LEGACY_VERSION_IDS, isLegacyVersionId } from '@shared/curriculumCore'
import type { ParsedCourse } from '@/lib/prospectusParser'
import type { Course, CurriculumVersion, Student, CourseType } from '@/types'

export { LEGACY_VERSION_IDS, isLegacyVersionId }
const LOCAL_MIGRATION_KEY = 'syllora:prospectus-legacy-migration-v1'

function auditKey(): string {
  return push(dbRef(rtdb, 'auditLogs')).key ?? `audit-${Date.now()}`
}

function isoNow(): string {
  return new Date().toISOString()
}

function courseSlug(code: string): string {
  return code.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

export interface ImportCoursesInput {
  /** Existing version ID when the same effective year is already stored. */
  id?: string
  code: string
  name: string
  year: number
  description?: string
  isActive: boolean
  totalUnits: number
  rows: ParsedCourse[]
  /** Replace every subject currently attached to the target version. */
  replace: boolean
  /** Explicit user confirmation when extracted units differ from the stated total. */
  allowUnitMismatch?: boolean
}

export const useCurriculumStore = defineStore('curriculum', () => {
  const settings = useSettingsStore()
  const versions = useStorage<CurriculumVersion[]>('syllora:versions', [])
  const courses = useStorage<Course[]>('syllora:courses', [])
  const selectedVersionId = useStorage<string>('syllora:version', '')
  const rawStudents = ref<Student[]>([...seedStudents])

  // Remove the embedded 2018/2022 matrix data once, even before Firestore loads.
  try {
    if (!localStorage.getItem(LOCAL_MIGRATION_KEY)) {
      versions.value = versions.value.filter((version) => !isLegacyVersionId(version.id))
      courses.value = courses.value.filter((course) => !isLegacyVersionId(course.curriculumVersionId))
      if (isLegacyVersionId(selectedVersionId.value)) selectedVersionId.value = ''
      localStorage.setItem(LOCAL_MIGRATION_KEY, '1')
    }
  } catch {
    // Private browsing / storage disabled — the visible-version filter still hides legacy data.
  }

  // Standing is derived: no unresolved 5.00 AND on-schedule units for the year level.
  // Deduplicate by Student ID because the Firestore listener and a just-finished
  // write can briefly report the same record twice.
  const students = computed<Student[]>(() => {
    const seen = new Set<string>()
    const list: Student[] = []
    for (const student of rawStudents.value) {
      if (seen.has(student.studentId)) continue
      seen.add(student.studentId)
      list.push({
        ...student,
        standing: student.standingOverride ?? studentStanding(student, settings.settings.currentAcademicYear),
      })
    }
    return list
  })

  const loaded = ref(false)
  const loading = ref(false)
  const usingSeed = ref(true)
  const studentsLoaded = ref(false)

  const visibleVersions = computed(() =>
    versions.value
      .filter((version) => !isLegacyVersionId(version.id))
      .sort((a, b) => b.year - a.year || a.code.localeCompare(b.code)),
  )

  function defaultVersionId(): string {
    const list = visibleVersions.value
    if (!list.length) return ''
    return list.find((version) => version.isActive)?.id ?? list[0]!.id
  }

  const selectedVersion = computed(() =>
    visibleVersions.value.find((version) => version.id === selectedVersionId.value)
      ?? visibleVersions.value.find((version) => version.isActive)
      ?? visibleVersions.value[0],
  )

  const activeVersionId = computed(() => selectedVersion.value?.id ?? selectedVersionId.value)
  const versionCourses = computed(() =>
    courses.value.filter((course) => course.curriculumVersionId === activeVersionId.value),
  )
  const coursesByVersionId = computed(() => {
    const grouped = new Map<string, Course[]>()
    courses.value.forEach((course) => {
      const list = grouped.get(course.curriculumVersionId)
      if (list) list.push(course)
      else grouped.set(course.curriculumVersionId, [course])
    })
    return grouped
  })

  // If a stored/legacy version no longer exists, fall back to active → newest.
  watch([versions, selectedVersionId], () => {
    const list = visibleVersions.value
    if (!list.length) return
    if (!list.some((version) => version.id === selectedVersionId.value)) {
      selectedVersionId.value = defaultVersionId()
    }
  }, { immediate: true })

  // Real-time sync subscriptions, started once per app shell.
  let versionsUnsub: (() => void) | null = null
  let coursesUnsub: (() => void) | null = null
  let studentsUnsub: (() => void) | null = null
  let loadPromise: Promise<void> | null = null
  let purgePromise: Promise<boolean> | null = null

  function load(): Promise<void> {
    if (loaded.value) return Promise.resolve()
    if (loadPromise) return loadPromise

    loadPromise = (async () => {
      loading.value = true
      try {
        versionsUnsub?.()
        coursesUnsub?.()
        studentsUnsub?.()

        await new Promise<void>((resolve) => {
          let pending = 3
          const markReady = () => {
            pending -= 1
            if (pending <= 0) resolve()
          }

          versionsUnsub = onValue(
            dbRef(rtdb, 'curriculumVersions'),
            (snapshot) => {
              const record = snapshotRecord(snapshot.val())
              versions.value = Object.entries(record)
                .map(([id, entry]) => ({ id, ...snapshotRecord(entry) }) as unknown as CurriculumVersion)
                .filter((version) => !isLegacyVersionId(version.id))
              usingSeed.value = false
              markReady()
            },
            () => { usingSeed.value = true; markReady() },
          )

          coursesUnsub = onValue(
            dbRef(rtdb, 'courses'),
            (snapshot) => {
              const record = snapshotRecord(snapshot.val())
              courses.value = Object.entries(record)
                .map(([id, entry]) => {
                  const data = snapshotRecord(entry)
                  return {
                    ...data,
                    id,
                    prerequisites: Array.isArray(data.prerequisites) ? data.prerequisites : [],
                  } as unknown as Course
                })
                .filter((course) => !isLegacyVersionId(course.curriculumVersionId))
              usingSeed.value = false
              markReady()
            },
            () => { usingSeed.value = true; markReady() },
          )

          studentsUnsub = onValue(
            dbRef(rtdb, 'students'),
            (snapshot) => {
              const record = snapshotRecord(snapshot.val())
              rawStudents.value = Object.entries(record).map(([studentId, entry]) => {
                const data = snapshotRecord(entry)
                return {
                  ...data,
                  studentId: typeof data.studentId === 'string' && data.studentId ? data.studentId : studentId,
                  grades: Array.isArray(data.grades) ? data.grades : [],
                } as unknown as Student
              })
              studentsLoaded.value = true
              markReady()
            },
            () => {
              // Keep local demo students when students cannot be read.
              markReady()
            },
          )
        })
      } catch {
        // Firestore not reachable — keep cached/local data.
        usingSeed.value = true
      } finally {
        loading.value = false
        loaded.value = true
      }
    })().finally(() => { loadPromise = null })

    return loadPromise
  }

  /** Tear down RTDB listeners when the app shell unmounts (for example on sign-out). */
  function stop() {
    versionsUnsub?.()
    versionsUnsub = null
    coursesUnsub?.()
    coursesUnsub = null
    studentsUnsub?.()
    studentsUnsub = null
    loadPromise = null
    loaded.value = false
    loading.value = false
    studentsLoaded.value = false
    usingSeed.value = true
    rawStudents.value = [...seedStudents]
    if (isLegacyVersionId(selectedVersionId.value)) selectedVersionId.value = ''
  }

  function selectVersion(id: string) {
    selectedVersionId.value = id
  }

  async function syncCourse(course: Course) {
    await set(dbRef(rtdb, `courses/${course.id}`), withoutUndefined(course))
  }
  async function syncStudent(student: Student) {
    await set(dbRef(rtdb, `students/${student.studentId}`), withoutUndefined(student))
  }

  async function updateVersion(id: string, patch: Partial<CurriculumVersion>) {
    const index = versions.value.findIndex((version) => version.id === id)
    if (index < 0) throw new Error('Curriculum version was not found.')
    const merged: CurriculumVersion = { ...versions.value[index]!, ...patch, id }
    const otherActive = patch.isActive === true
      ? versions.value.filter((version) => version.id !== id && version.isActive)
      : []
    const updates: Record<string, unknown> = {
      [`curriculumVersions/${id}`]: withoutUndefined(merged),
    }
    otherActive.forEach((version) => {
      updates[`curriculumVersions/${version.id}`] = withoutUndefined({ ...version, isActive: false })
    })
    await update(dbRef(rtdb), updates)
    versions.value = versions.value.map((version) => {
      if (version.id === id) return merged
      if (patch.isActive === true && version.isActive) return { ...version, isActive: false }
      return version
    })
  }

  async function deleteVersion(id: string) {
    const index = versions.value.findIndex((version) => version.id === id)
    if (index < 0) return false
    const remaining = versions.value.filter((version) => version.id !== id && !isLegacyVersionId(version.id))
    const deletingLastVersion = remaining.length === 0
    const assignedStudents = rawStudents.value.filter((student) => student.curriculumVersionId === id)
    if (deletingLastVersion && assignedStudents.length > 0) {
      const count = assignedStudents.length
      throw new Error(
        `Cannot delete the last curriculum version while ${count} ${count === 1 ? 'student is' : 'students are'} still assigned to it. `
        + `Remove or move ${count === 1 ? 'that student' : 'those students'} first, or import another curriculum version.`,
      )
    }
    const activeRemaining = remaining.find((version) => version.isActive)
    const fallbackVersion = activeRemaining ?? remaining[0] ?? null
    const fallback = fallbackVersion?.id ?? ''
    const needsActiveFallback = Boolean(fallbackVersion) && !activeRemaining
    const doomedCourses = courses.value.filter((course) => course.curriculumVersionId === id)
    const doomedCourseIds = new Set(doomedCourses.map((course) => course.id))
    const fallbackUnits = fallbackVersion && fallbackVersion.totalUnits > 0 ? fallbackVersion.totalUnits : null
    const updatedStudents: Student[] = deletingLastVersion
      ? []
      : assignedStudents.map((student) => ({
          ...student,
          curriculumVersionId: fallback,
          ...(fallbackUnits !== null ? { requiredUnits: fallbackUnits } : {}),
        }))
    const reviewsSnap = await get(dbRef(rtdb, 'academicReviewLists'))
    const doomedReviewListIds = Object.entries(snapshotRecord(reviewsSnap.val()))
      .filter(([, value]) => {
        const list = snapshotRecord(value)
        return list.curriculumVersionId === id
          || (typeof list.courseId === 'string' && doomedCourseIds.has(list.courseId))
      })
      .map(([listId]) => listId)

    const updates: Record<string, unknown> = {
      [`curriculumVersions/${id}`]: null,
    }
    doomedCourses.forEach((course) => {
      updates[`courses/${course.id}`] = null
    })
    doomedReviewListIds.forEach((listId) => {
      updates[`academicReviewLists/${listId}`] = null
    })
    updatedStudents.forEach((student) => {
      updates[`students/${student.studentId}`] = withoutUndefined(studentPayload(student))
    })
    if (needsActiveFallback && fallbackVersion) {
      updates[`curriculumVersions/${fallback}`] = withoutUndefined({ ...fallbackVersion, isActive: true })
    }
    await update(dbRef(rtdb), updates)

    versions.value = versions.value
      .filter((version) => version.id !== id)
      .map((version) => (needsActiveFallback && version.id === fallback ? { ...version, isActive: true } : version))
    courses.value = courses.value.filter((course) => course.curriculumVersionId !== id)
    if (updatedStudents.length) {
      const updatedById = new Map(updatedStudents.map((student) => [student.studentId, student]))
      rawStudents.value = rawStudents.value.map((student) => updatedById.get(student.studentId) ?? student)
    }
    if (selectedVersionId.value === id) selectedVersionId.value = fallback
    return true
  }

  async function addCourse(data: Omit<Course, 'id'>) {
    const code = normalizeCode(data.code)
    if (!code) throw new Error('Course code is required.')
    const duplicate = courses.value.some((course) =>
      course.curriculumVersionId === data.curriculumVersionId
      && normalizeCode(course.code) === code,
    )
    if (duplicate) throw new Error(`Subject ${code} already exists in this curriculum version.`)

    const slug = courseSlug(code)
    const course: Course = {
      ...data,
      code,
      prerequisites: [...new Set(data.prerequisites.map((value) => normalizeCode(value)).filter(Boolean))],
      id: `${data.curriculumVersionId}--${slug || 'course'}-${Date.now()}`,
    }
    await syncCourse(course)
    courses.value.push(course)
    return course
  }

  async function updateCourse(id: string, patch: Partial<Course>) {
    const index = courses.value.findIndex((course) => course.id === id)
    if (index < 0) throw new Error('Subject was not found.')
    const current = courses.value[index]!
    const code = normalizeCode(patch.code ?? current.code)
    if (!code) throw new Error('Course code is required.')
    const versionId = patch.curriculumVersionId ?? current.curriculumVersionId
    const duplicate = courses.value.some((course, courseIndex) =>
      courseIndex !== index
      && course.curriculumVersionId === versionId
      && normalizeCode(course.code) === code,
    )
    if (duplicate) throw new Error(`Subject ${code} already exists in this curriculum version.`)

    const merged: Course = {
      ...current,
      ...patch,
      code,
      prerequisites: patch.prerequisites
        ? [...new Set(patch.prerequisites.map((value) => normalizeCode(value)).filter(Boolean))]
        : current.prerequisites,
      id,
    }
    await syncCourse(merged)
    courses.value = courses.value.map((course) => (course.id === id ? merged : course))
  }

  async function deleteCourse(id: string) {
    await remove(dbRef(rtdb, `courses/${id}`))
    courses.value = courses.value.filter((course) => course.id !== id)
  }

  async function setCourseType(id: string, type: CourseType) {
    await updateCourse(id, { courseType: type })
  }

  async function addStudent(data: Omit<Student, 'standing'>) {
    const student: Student = { ...data, standing: 'Regular' }
    rawStudents.value.push(student)
    try {
      await syncStudent(student)
    } catch (error) {
      rawStudents.value = rawStudents.value.filter((entry) => entry.studentId !== student.studentId)
      throw error
    }
    return student
  }

  /**
   * Update one student. Optional extraUpdates lets callers (for example,
   * failed-subject row cleanup) write related paths in the same atomic RTDB
   * multi-path update so a partial failure cannot leave review lists and the
   * student record out of sync.
   */
  async function updateStudent(
    studentId: string,
    patch: Partial<Student>,
    extraUpdates?: Record<string, unknown>,
  ) {
    const index = rawStudents.value.findIndex((student) => student.studentId === studentId)
    if (index < 0) throw new Error(`Student ID ${studentId} was not found.`)
    const previous = rawStudents.value[index]!
    const merged: Student = { ...previous, ...patch, studentId }
    await update(dbRef(rtdb), {
      ...(extraUpdates ?? {}),
      [`students/${studentId}`]: withoutUndefined(merged),
    })
    rawStudents.value = rawStudents.value.map((student) =>
      student.studentId === studentId ? merged : student,
    )
  }

  /**
   * Remove deleted students' entries from every academic review list in the
   * same atomic RTDB update. Decided lists that lose an active member are
   * reopened as drafts so review state stays consistent.
   */
  async function pruneStudentReviewMemberships(
    deletedIds: Set<string>,
    actorId: string,
    updates: Record<string, unknown>,
  ): Promise<void> {
    if (!deletedIds.size) return
    const listsSnap = await get(dbRef(rtdb, 'academicReviewLists'))
    const now = isoNow()
    for (const [listId, rawList] of Object.entries(snapshotRecord(listsSnap.val()))) {
      const data = snapshotRecord(rawList)
      const entries = Array.isArray(data.students) ? data.students : []
      const removedEntries = entries.filter((entry) => {
        const value = snapshotRecord(entry)
        return typeof value.studentId === 'string' && deletedIds.has(value.studentId)
      })
      if (!removedEntries.length) continue
      const remaining = entries.filter((entry) => {
        const value = snapshotRecord(entry)
        return !(typeof value.studentId === 'string' && deletedIds.has(value.studentId))
      })
      const affectedActiveMembership = removedEntries.some(
        (entry) => snapshotRecord(entry).status !== 'REMOVED',
      )
      const next: Record<string, unknown> = {
        ...data,
        updatedBy: actorId,
        updatedAt: now,
      }
      if (remaining.length) next.students = remaining
      else delete next.students
      if (data.status !== 'DRAFT' && affectedActiveMembership) {
        next.revision = (typeof data.revision === 'number' ? data.revision : 1) + 1
        next.status = 'DRAFT'
        delete next.approvedBy
        delete next.approvedAt
        delete next.closedBy
        delete next.closedAt
        delete next.rejectedBy
        delete next.rejectedAt
        delete next.rejectionReason
        delete next.quorumRequired
        delete next.quorumOverrideReason
      }
      updates[`academicReviewLists/${listId}`] = withoutUndefined(next)
    }
  }

  async function deleteStudent(studentId: string, actorId = 'admin'): Promise<void> {
    if (!rawStudents.value.some((student) => student.studentId === studentId)) {
      throw new Error(`Student ID ${studentId} was not found.`)
    }
    const updates: Record<string, unknown> = {
      [`students/${studentId}`]: null,
    }
    await pruneStudentReviewMemberships(new Set([studentId]), actorId, updates)
    updates[`auditLogs/${auditKey()}`] = withoutUndefined({
      action: 'student_delete',
      actorUid: actorId,
      target: `students/${studentId}`,
      timestamp: isoNow(),
      payload: { studentId },
    })
    await update(dbRef(rtdb), updates)
    rawStudents.value = rawStudents.value.filter((student) => student.studentId !== studentId)
  }

  /** Admin-only destructive cleanup: delete every student record in RTDB. */
  async function deleteAllStudents(actorId: string): Promise<number> {
    const snapshot = await get(dbRef(rtdb, 'students'))
    const remoteIds = Object.keys(snapshotRecord(snapshot.val()))
    const ids = [...new Set([
      ...rawStudents.value.map((student) => student.studentId),
      ...remoteIds,
    ])]
    if (!ids.length) {
      rawStudents.value = []
      return 0
    }
    const updates: Record<string, unknown> = {}
    ids.forEach((id) => {
      updates[`students/${id}`] = null
    })
    await pruneStudentReviewMemberships(new Set(ids), actorId, updates)
    updates[`auditLogs/${auditKey()}`] = withoutUndefined({
      action: 'students_clear',
      actorUid: actorId,
      target: 'students',
      timestamp: isoNow(),
      payload: { count: ids.length, studentIds: ids },
    })
    await update(dbRef(rtdb), updates)
    rawStudents.value = []
    return ids.length
  }

  function studentPayload(student: Student) {
    return {
      studentId: student.studentId,
      name: student.name,
      curriculumVersionId: student.curriculumVersionId,
      entryYear: student.entryYear,
      cohortYear: student.cohortYear,
      standing: student.standing,
      gpa: student.gpa,
      earnedUnits: student.earnedUnits,
      requiredUnits: student.requiredUnits,
      grades: student.grades,
      ...(student.needsAttention?.trim() ? { needsAttention: student.needsAttention.trim() } : {}),
      ...(student.standingOverride ? { standingOverride: student.standingOverride } : {}),
    }
  }

  function appendStudents(students: Student[]) {
    const existingIds = new Set(rawStudents.value.map((student) => student.studentId))
    const additions = students.filter((student) => !existingIds.has(student.studentId))
    if (additions.length) rawStudents.value = [...rawStudents.value, ...additions]
  }

  async function createStudentRecord(student: Student, actorId: string): Promise<Student> {
    if (rawStudents.value.some((entry) => entry.studentId === student.studentId)) {
      throw new Error(`Student ID ${student.studentId} already exists.`)
    }
    const updates: Record<string, unknown> = {
      [`students/${student.studentId}`]: withoutUndefined(studentPayload(student)),
      [`auditLogs/${auditKey()}`]: withoutUndefined({
        action: 'student_create',
        actorUid: actorId,
        target: `students/${student.studentId}`,
        timestamp: isoNow(),
        payload: {
          studentId: student.studentId,
          name: student.name,
          curriculumVersionId: student.curriculumVersionId,
        },
      }),
    }
    await update(dbRef(rtdb), updates)
    appendStudents([student])
    return student
  }

  async function importStudentRecords(students: Student[], actorId: string): Promise<Student[]> {
    if (!students.length) throw new Error('There are no students to import.')
    if (students.length > 450) throw new Error('Import at most 450 students at a time.')
    const existingIds = new Set(rawStudents.value.map((student) => student.studentId))
    const seen = new Set<string>()
    for (const student of students) {
      if (seen.has(student.studentId) || existingIds.has(student.studentId)) {
        throw new Error(`Student ID ${student.studentId} already exists.`)
      }
      seen.add(student.studentId)
    }
    const updates: Record<string, unknown> = {}
    for (const student of students) {
      updates[`students/${student.studentId}`] = withoutUndefined(studentPayload(student))
    }
    updates[`auditLogs/${auditKey()}`] = withoutUndefined({
      action: 'students_import',
      actorUid: actorId,
      target: 'students',
      timestamp: isoNow(),
      payload: {
        count: students.length,
        studentIds: students.map((student) => student.studentId),
      },
    })
    await update(dbRef(rtdb), updates)
    appendStudents(students)
    return students
  }

  function getMatrix(versionId = selectedVersionId.value) {
    const list = courses.value.filter((course) => course.curriculumVersionId === versionId)
    const map = new Map<string, Course[]>()
    for (const course of list) {
      const key = `${course.yearLevel}|${course.semester}`
      if (!map.has(key)) map.set(key, [])
      map.get(key)!.push(course)
    }
    return map
  }

  const yearLevels = computed(() =>
    Array.from(new Set(versionCourses.value.map((course) => course.yearLevel))).sort((a, b) => a - b),
  )

  function buildImportedCourse(versionId: string, row: ParsedCourse): Course {
    const code = normalizeCode(row.code)
    const course: Course = {
      id: `${versionId}--${courseSlug(code) || 'course'}`,
      code,
      title: row.title.trim(),
      units: Number(row.units),
      yearLevel: Number(row.yearLevel),
      semester: Number(row.semester),
      curriculumVersionId: versionId,
      courseType: row.courseType,
      prerequisites: [...new Set(row.prerequisites.map((codeValue) => normalizeCode(codeValue)).filter(Boolean))],
    }

    // Optional fields must be omitted (not set to undefined) — Firestore
    // rejects documents containing undefined values.
    const lec = Number(row.lec)
    const lab = Number(row.lab)
    if (Number.isFinite(lec) && lec >= 0 && lec <= 12) course.lec = lec
    if (Number.isFinite(lab) && lab >= 0 && lab <= 12) course.lab = lab

    const notes = courseNotesFromWarnings(row.warnings)
    if (notes.length) course.notes = notes

    return course
  }

  /**
   * Import a prospectus into one Firestore batch. Matches an existing version
   * by ID first, then by effective year, so re-importing a corrected PDF
   * replaces that year instead of creating a duplicate.
   */
  async function importCourses(input: ImportCoursesInput): Promise<CurriculumVersion> {
    if (!input.rows.length) throw new Error('There are no subjects to import.')
    if (!input.code.trim() || !input.name.trim()) throw new Error('Version code and name are required.')
    const year = Number(input.year)
    if (!Number.isInteger(year) || year < 1900 || year > 2200) {
      throw new Error('Curriculum year must be an integer between 1900 and 2200.')
    }

    const codes = new Set<string>()
    let summedUnits = 0
    for (const row of input.rows) {
      const code = normalizeCode(row.code)
      if (!code) throw new Error('Every subject needs a course code.')
      if (codes.has(code)) throw new Error(`Duplicate course code: ${code}`)
      codes.add(code)
      if (!row.title.trim()) throw new Error(`Subject ${code} has no title.`)
      const units = Number(row.units)
      if (!Number.isFinite(units) || units < 1 || units > 12) {
        throw new Error(`Subject ${code} has invalid units (${row.units}). Units must be 1–12.`)
      }
      const lec = Number(row.lec)
      if (!Number.isFinite(lec) || lec < 0 || lec > 12) {
        throw new Error(`Subject ${code} has invalid lecture hours (${row.lec}). Hours must be 0–12.`)
      }
      const lab = Number(row.lab)
      if (!Number.isFinite(lab) || lab < 0 || lab > 12) {
        throw new Error(`Subject ${code} has invalid laboratory hours (${row.lab}). Hours must be 0–12.`)
      }
      const yearLevel = Number(row.yearLevel)
      const semester = Number(row.semester)
      if (!Number.isInteger(yearLevel) || yearLevel < 1 || yearLevel > 5) {
        throw new Error(`Subject ${code} has an invalid year level.`)
      }
      if (!Number.isInteger(semester) || semester < 1 || semester > 3) {
        throw new Error(`Subject ${code} has an invalid semester.`)
      }
      summedUnits += units
    }

    const statedUnits = Number(input.totalUnits)
    if (!Number.isFinite(statedUnits) || statedUnits < 1) {
      throw new Error('The version total units must be a positive number.')
    }
    if (summedUnits !== statedUnits && !input.allowUnitMismatch) {
      throw new Error(
        `Extracted subjects sum to ${summedUnits} units but the stated total is ${statedUnits}. Fix the rows or explicitly confirm the mismatch.`,
      )
    }

    const existing = await findExistingVersion(input.id, year)
    const versionId = existing?.id ?? stableVersionId(year, input.code)

    const version: CurriculumVersion = {
      id: versionId,
      code: input.code.trim(),
      name: input.name.trim(),
      year,
      description: input.description?.trim() ?? existing?.description ?? '',
      isActive: input.isActive,
      totalUnits: summedUnits,
    }

    const importedCourses = input.rows.map((row) => buildImportedCourse(versionId, row))
    const studentsToSync = [...new Map(
      rawStudents.value
        .filter((student) => student.curriculumVersionId === versionId && Number(student.requiredUnits) !== summedUnits)
        .map((student) => [student.studentId, student]),
    ).values()]
    const updates: Record<string, unknown> = {
      [`curriculumVersions/${versionId}`]: withoutUndefined(version),
    }

    // Same-year re-imports replace the old subject set; older versions are untouched.
    if (input.replace || existing) {
      const coursesSnap = await get(dbRef(rtdb, 'courses'))
      for (const [courseId, value] of Object.entries(snapshotRecord(coursesSnap.val()))) {
        if (snapshotRecord(value).curriculumVersionId === versionId) {
          updates[`courses/${courseId}`] = null
        }
      }
    }
    importedCourses.forEach((course) => {
      updates[`courses/${course.id}`] = withoutUndefined(course)
    })
    for (const student of studentsToSync) {
      const payload = studentPayload({
        ...student,
        requiredUnits: summedUnits,
      })
      updates[`students/${student.studentId}`] = withoutUndefined(payload)
    }

    if (version.isActive) {
      versions.value
        .filter((entry) => entry.isActive && entry.id !== versionId)
        .forEach((entry) => {
          updates[`curriculumVersions/${entry.id}`] = withoutUndefined({ ...entry, isActive: false })
        })
    }

    await update(dbRef(rtdb), updates)

    const existingIndex = versions.value.findIndex((entry) => entry.id === versionId)
    const nextVersions = version.isActive
      ? versions.value.map((entry) => entry.id === versionId ? entry : { ...entry, isActive: false })
      : [...versions.value]
    if (existingIndex >= 0) nextVersions[existingIndex] = version
    else nextVersions.push(version)

    versions.value = nextVersions
    courses.value = courses.value
      .filter((course) => course.curriculumVersionId !== versionId)
      .concat(importedCourses)
    if (studentsToSync.length) {
      const syncedIds = new Set(studentsToSync.map((student) => student.studentId))
      rawStudents.value = rawStudents.value.map((student) =>
        syncedIds.has(student.studentId) && student.curriculumVersionId === versionId
          ? { ...student, requiredUnits: summedUnits }
          : student,
      )
    }
    selectedVersionId.value = versionId
    usingSeed.value = false

    // Physical cleanup can only run after both real versions exist. It is
    // idempotent and never removes an older imported version.
    await maybePurgeLegacy()
    return version
  }

  async function findExistingVersion(id: string | undefined, year: number): Promise<CurriculumVersion | null> {
    if (id) {
      const local = versions.value.find((version) => version.id === id)
      if (local) return local
      const snapshot = await get(dbRef(rtdb, `curriculumVersions/${id}`))
      if (snapshot.exists()) {
        return { id, ...snapshotRecord(snapshot.val()) } as unknown as CurriculumVersion
      }
    }

    const localByYear = versions.value.find(
      (version) => version.year === year && !isLegacyVersionId(version.id),
    )
    if (localByYear) return localByYear

    const snapshot = await get(dbRef(rtdb, 'curriculumVersions'))
    const match = Object.entries(snapshotRecord(snapshot.val()))
      .find(([key, value]) => snapshotRecord(value).year === year && !isLegacyVersionId(key))
    return match ? ({ id: match[0], ...snapshotRecord(match[1]) } as unknown as CurriculumVersion) : null
  }

  function stableVersionId(year: number, code: string): string {
    const base = `cpe-${year}`
    if (!versions.value.some((version) => version.id === base)) return base
    const slug = code.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
    const alternate = `${slug || 'cpe'}-${year}`
    if (!versions.value.some((version) => version.id === alternate)) return alternate
    throw new Error(`A curriculum version for ${year} already exists.`)
  }

  /**
   * Delete the embedded 2018/2022 prospectuses only after both real versions
   * exist. Students on a legacy version are rehomed before their record is
   * touched; grades and earned units are preserved.
   */
  async function maybePurgeLegacy(): Promise<boolean> {
    if (purgePromise) return purgePromise

    purgePromise = (async () => {
      if (!loaded.value || !studentsLoaded.value) return false

      const oldVersion = versions.value.find((version) => version.id === 'cpe-2019')
      const newVersion = versions.value.find((version) => version.id === 'cpe-2023')
      if (!oldVersion || !newVersion) return false

      try {
        const updates: Record<string, unknown> = {}
        LEGACY_VERSION_IDS.forEach((id) => {
          updates[`curriculumVersions/${id}`] = null
        })
        const coursesSnap = await get(dbRef(rtdb, 'courses'))
        for (const [courseId, value] of Object.entries(snapshotRecord(coursesSnap.val()))) {
          if (LEGACY_VERSION_IDS.includes(String(snapshotRecord(value).curriculumVersionId ?? ''))) {
            updates[`courses/${courseId}`] = null
          }
        }

        const updatedStudents = new Map<string, Student>()
        for (const student of rawStudents.value) {
          let targetVersionId = student.curriculumVersionId
          if (targetVersionId === 'cpe-old-2018') targetVersionId = 'cpe-2019'
          else if (targetVersionId === 'cpe-new-2022') targetVersionId = 'cpe-2023'

          const targetVersion = targetVersionId === 'cpe-2019'
            ? oldVersion
            : targetVersionId === 'cpe-2023'
              ? newVersion
              : null
          if (!targetVersion) continue

          const updated: Student = {
            ...student,
            curriculumVersionId: targetVersionId,
            requiredUnits: targetVersion.totalUnits,
          }
          if (
            updated.curriculumVersionId !== student.curriculumVersionId
            || updated.requiredUnits !== student.requiredUnits
          ) {
            updates[`students/${student.studentId}`] = withoutUndefined(updated)
            updatedStudents.set(student.studentId, updated)
          }
        }

        const preferredVersionId = newVersion.isActive
          ? newVersion.id
          : oldVersion.isActive
            ? oldVersion.id
            : newVersion.id

        await update(dbRef(rtdb), updates)

        versions.value = versions.value.filter((version) => !isLegacyVersionId(version.id))
        courses.value = courses.value.filter((course) => !isLegacyVersionId(course.curriculumVersionId))
        rawStudents.value = rawStudents.value.map((student) => updatedStudents.get(student.studentId) ?? student)
        if (isLegacyVersionId(selectedVersionId.value)) selectedVersionId.value = preferredVersionId
        return true
      } catch {
        // Rules/offline: legacy records stay hidden by visibleVersions and will be retried.
        return false
      }
    })().finally(() => { purgePromise = null })

    return purgePromise
  }

  return {
    versions,
    courses,
    students,
    loaded,
    loading,
    usingSeed,
    selectedVersionId,
    selectedVersion,
    visibleVersions,
    versionCourses,
    coursesByVersionId,
    yearLevels,
    load,
    stop,
    selectVersion,
    updateVersion,
    deleteVersion,
    addCourse,
    updateCourse,
    deleteCourse,
    setCourseType,
    addStudent,
    updateStudent,
    deleteStudent,
    deleteAllStudents,
    createStudentRecord,
    importStudentRecords,
    getMatrix,
    importCourses,
    maybePurgeLegacy,
  }
})
