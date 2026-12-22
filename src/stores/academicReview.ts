import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useStorage } from '@vueuse/core'
import { get, onValue, push, ref as dbRef, remove, set, update } from 'firebase/database'
import { rtdb } from '@/firebase'
import type {
  AcademicReviewList,
  Course,
  ReviewStudentStatus,
  ReviewType,
} from '@/types'
import { reviewListTypeLabel, type ReviewCandidate, type ReviewTerm } from '@/lib/academicReview'
import { normalizeCode } from '@/lib/prospectusCommon'
import { snapshotRecord, withoutUndefined } from '@/lib/rtdb'

export interface CreateReviewListInput {
  course: Course
  type: ReviewType
  term: ReviewTerm
  candidates: ReviewCandidate[]
  tutorialGroup: boolean
  reason?: string
  professorNote?: string
  actorId: string
}

export interface ApproveReviewListOptions {
  quorum?: number
  overrideReason?: string
}

export interface RejectReviewListOptions {
  quorum?: number
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '')
}

function cloneList(list: AcademicReviewList): AcademicReviewList {
  return JSON.parse(JSON.stringify(list)) as AcademicReviewList
}

function isoNow(): string {
  return new Date().toISOString()
}

export const useAcademicReviewStore = defineStore('academicReview', () => {
  const lists = useStorage<AcademicReviewList[]>('syllora:academic-review-lists', [])
  const loaded = ref(false)
  const usingSeed = ref(true)
  const saving = ref(false)
  const error = ref('')
  let unsubscribe: (() => void) | null = null

  function listen() {
    if (unsubscribe || loaded.value) return
    try {
      unsubscribe = onValue(
        dbRef(rtdb, 'academicReviewLists'),
        (snapshot) => {
          const record = snapshotRecord(snapshot.val())
          lists.value = Object.entries(record).map(([id, entry]) => {
            const data = snapshotRecord(entry)
            return {
              ...data,
              id,
              students: Array.isArray(data.students) ? data.students : [],
            } as unknown as AcademicReviewList
          })
          loaded.value = true
          usingSeed.value = false
          error.value = ''
        },
        (cause) => {
          loaded.value = true
          usingSeed.value = true
          error.value = `Could not load academic review lists: ${cause.message}`
        },
      )
    } catch (cause) {
      loaded.value = true
      usingSeed.value = true
      error.value = `Could not load academic review lists: ${(cause as Error).message}`
    }
  }

  function stop() {
    unsubscribe?.()
    unsubscribe = null
    loaded.value = false
    usingSeed.value = true
    saving.value = false
    error.value = ''
    lists.value = []
  }

  /** Persist a list; returns false and records the error when the database rejects the write. */
  async function syncList(list: AcademicReviewList): Promise<boolean> {
    saving.value = true
    error.value = ''
    try {
      // Replace the record so cleared optional fields (approval, rejection,
      // quorum override) are removed instead of lingering in the database.
      await set(dbRef(rtdb, `academicReviewLists/${list.id}`), withoutUndefined(list))
      return true
    } catch (cause) {
      error.value = `Could not save this review list to Realtime Database: ${(cause as Error).message}`
      return false
    } finally {
      saving.value = false
    }
  }

  function restoreList(snapshot: AcademicReviewList) {
    const index = lists.value.findIndex((entry) => entry.id === snapshot.id)
    if (index >= 0) lists.value[index] = snapshot
  }

  function writeAudit(action: string, actorId: string, list: AcademicReviewList) {
    const auditRef = push(dbRef(rtdb, 'auditLogs'))
    void set(auditRef, withoutUndefined({
      action,
      actorUid: actorId,
      target: `academicReviewLists/${list.id}`,
      timestamp: isoNow(),
      payload: {
        courseCode: list.courseCode,
        type: list.type,
        term: list.term,
        status: list.status,
        revision: list.revision ?? 1,
        rejected: Boolean(list.rejectedAt),
        ...(list.rejectionReason ? { rejectionReason: list.rejectionReason } : {}),
        studentIds: list.students
          .filter((entry) => entry.status !== 'REMOVED')
          .map((entry) => entry.studentId),
      },
    })).catch(() => { /* audit is best-effort */ })
  }

  function touch(list: AcademicReviewList, actorId: string) {
    list.updatedBy = actorId
    list.updatedAt = new Date().toISOString()
  }

  function listForCourseTermType(
    courseId: string,
    type: ReviewType,
    termAcademicYear: string,
    termSemester: number,
    tutorialGroup?: boolean,
    excludeId?: string,
  ): AcademicReviewList | null {
    return lists.value.find((list) =>
      list.courseId === courseId
      && list.type === type
      && list.termAcademicYear === termAcademicYear
      && list.termSemester === termSemester
      && (tutorialGroup === undefined || list.tutorialGroup === tutorialGroup)
      && list.id !== excludeId
      && list.status !== 'CLOSED',
    ) ?? null
  }

  /**
   * A student cannot be in both the regular retake list and the tutorial group
   * for the same subject code and term, including across curriculum versions.
   * Returns the conflicting list, if any.
   */
  function conflictingListForStudent(
    studentId: string,
    courseCode: string,
    type: ReviewType,
    termAcademicYear: string,
    termSemester: number,
    tutorialGroup: boolean,
    excludeListId?: string,
  ): AcademicReviewList | null {
    if (type !== 'retake') return null
    const normalized = normalizeCode(courseCode)
    return lists.value.find((list) =>
      list.id !== excludeListId
      && normalizeCode(list.courseCode) === normalized
      && list.type === 'retake'
      && list.termAcademicYear === termAcademicYear
      && list.termSemester === termSemester
      && list.tutorialGroup !== tutorialGroup
      && list.status !== 'CLOSED'
      && list.students.some((entry) => entry.studentId === studentId && entry.status !== 'REMOVED'),
    ) ?? null
  }

  /** Any active Requested/Tutorial/retake list containing this student for the same subject code and term. */
  function conflictingActiveListForStudent(
    studentId: string,
    courseCode: string,
    termAcademicYear: string,
    termSemester: number,
    excludeListId?: string,
  ): AcademicReviewList | null {
    const normalized = normalizeCode(courseCode)
    return lists.value.find((list) =>
      list.id !== excludeListId
      && normalizeCode(list.courseCode) === normalized
      && list.termAcademicYear === termAcademicYear
      && list.termSemester === termSemester
      && list.status !== 'CLOSED'
      && list.students.some((entry) => entry.studentId === studentId && entry.status !== 'REMOVED'),
    ) ?? null
  }

  function listsForStudent(studentId: string): AcademicReviewList[] {
    return lists.value
      .filter((list) => list.students.some((entry) => entry.studentId === studentId && entry.status !== 'REMOVED'))
      .sort((a, b) => a.courseCode.localeCompare(b.courseCode))
  }

  async function createList(input: CreateReviewListInput): Promise<AcademicReviewList | null> {
    const now = new Date().toISOString()
    const list: AcademicReviewList = {
      id: `review-${slug(input.course.code)}-${input.type}-${input.term.semester}-${Date.now()}`,
      courseId: input.course.id,
      courseCode: input.course.code,
      courseTitle: input.course.title,
      curriculumVersionId: input.course.curriculumVersionId,
      type: input.type,
      term: input.term.label,
      termAcademicYear: input.term.academicYear,
      termSemester: input.term.semester,
      students: input.candidates.map((candidate) => ({
        studentId: candidate.student.studentId,
        status: 'CANDIDATE',
        failedGrade: candidate.failedGrade,
        addedBy: input.actorId,
        addedAt: now,
        updatedBy: input.actorId,
        updatedAt: now,
      })),
      tutorialGroup: input.type === 'retake' ? input.tutorialGroup : false,
      status: 'DRAFT',
      revision: 1,
      reason: input.reason?.trim() || undefined,
      professorNote: input.professorNote?.trim() || undefined,
      createdBy: input.actorId,
      createdAt: now,
      updatedBy: input.actorId,
      updatedAt: now,
    }
    lists.value = [list, ...lists.value]
    const saved = await syncList(list)
    if (!saved) {
      lists.value = lists.value.filter((entry) => entry.id !== list.id)
      return null
    }
    writeAudit('academic_review_create', input.actorId, list)
    return list
  }

  async function addStudent(
    listId: string,
    studentId: string,
    failedGrade: number | 'INC' | undefined,
    actorId: string,
  ): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status !== 'DRAFT') return false
    const conflict = conflictingActiveListForStudent(
      studentId,
      list.courseCode,
      list.termAcademicYear,
      list.termSemester,
      list.id,
    )
    if (conflict) {
      error.value = `This student is already in the ${reviewListTypeLabel(conflict)} list for this subject and term.`
      return false
    }
    const existing = list.students.find((entry) => entry.studentId === studentId)
    if (existing && existing.status !== 'REMOVED') return false
    const before = cloneList(list)
    if (existing) {
      existing.status = 'CANDIDATE'
      existing.failedGrade = failedGrade
      existing.updatedBy = actorId
      existing.updatedAt = new Date().toISOString()
    } else {
      list.students.push({
        studentId,
        status: 'CANDIDATE',
        failedGrade,
        addedBy: actorId,
        addedAt: new Date().toISOString(),
        updatedBy: actorId,
        updatedAt: new Date().toISOString(),
      })
    }
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit('academic_review_add_student', actorId, list)
    return true
  }

  async function setStudentStatus(
    listId: string,
    studentId: string,
    status: ReviewStudentStatus,
    actorId: string,
  ): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status !== 'DRAFT') return false
    const student = list.students.find((entry) => entry.studentId === studentId)
    if (!student) return false
    const before = cloneList(list)
    student.status = status
    student.updatedBy = actorId
    student.updatedAt = new Date().toISOString()
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit(`academic_review_student_${status.toLowerCase()}`, actorId, list)
    return true
  }

  async function setTutorialGroup(listId: string, value: boolean, actorId: string): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status !== 'DRAFT' || list.type !== 'retake') return false
    if (value === list.tutorialGroup) return true

    const duplicate = listForCourseTermType(
      list.courseId,
      list.type,
      list.termAcademicYear,
      list.termSemester,
      value,
      list.id,
    )
    if (duplicate) {
      error.value = `A ${value ? 'tutorial group' : 'regular retake list'} already exists for this subject and term.`
      return false
    }

    for (const entry of list.students) {
      if (entry.status === 'REMOVED') continue
      const conflict = conflictingListForStudent(
        entry.studentId,
        list.courseCode,
        list.type,
        list.termAcademicYear,
        list.termSemester,
        value,
        list.id,
      )
      if (conflict) {
        error.value = `Student ${entry.studentId} is already in the ${conflict.tutorialGroup ? 'tutorial group' : 'regular retake list'} for this subject and term.`
        return false
      }
    }

    const before = cloneList(list)
    list.tutorialGroup = value
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit(value ? 'academic_review_tutorial_on' : 'academic_review_tutorial_off', actorId, list)
    return true
  }

  async function updateList(
    listId: string,
    patch: Pick<Partial<AcademicReviewList>, 'reason' | 'professorNote' | 'quorumOverrideReason'>,
    actorId: string,
  ): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status !== 'DRAFT') return false
    const before = cloneList(list)
    if (patch.reason !== undefined) list.reason = patch.reason.trim() || undefined
    if (patch.professorNote !== undefined) list.professorNote = patch.professorNote.trim() || undefined
    if (patch.quorumOverrideReason !== undefined) {
      list.quorumOverrideReason = patch.quorumOverrideReason.trim() || undefined
    }
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit('academic_review_update', actorId, list)
    return true
  }

  async function approveList(
    listId: string,
    actorId: string,
    options: ApproveReviewListOptions = {},
  ): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status !== 'DRAFT') return false
    const confirmed = list.students.filter((entry) => entry.status === 'CONFIRMED').length
    if (!confirmed) {
      error.value = 'Confirm at least one student before approving the list.'
      return false
    }

    const quorum = list.tutorialGroup ? 0 : options.quorum ?? list.quorumRequired ?? 10
    const belowQuorum = quorum > 0 && confirmed < quorum
    const overrideReason = options.overrideReason?.trim() ?? ''
    if (belowQuorum && !overrideReason) {
      error.value = `This list is below the ${quorum}-student quorum. Add an override reason or reject the subject.`
      return false
    }

    const before = cloneList(list)
    list.quorumRequired = list.tutorialGroup ? undefined : quorum
    list.quorumOverrideReason = belowQuorum ? overrideReason : undefined
    list.status = 'APPROVED'
    list.approvedBy = actorId
    list.approvedAt = new Date().toISOString()
    list.rejectedBy = undefined
    list.rejectedAt = undefined
    list.rejectionReason = undefined
    list.closedBy = undefined
    list.closedAt = undefined
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit('academic_review_approve', actorId, list)
    return true
  }

  async function scheduleList(listId: string, actorId: string): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status !== 'APPROVED') return false
    const before = cloneList(list)
    list.status = 'SCHEDULED'
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit('academic_review_schedule', actorId, list)
    return true
  }

  async function closeList(listId: string, actorId: string): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status === 'CLOSED') return false
    const before = cloneList(list)
    list.status = 'CLOSED'
    list.closedBy = actorId
    list.closedAt = new Date().toISOString()
    list.rejectedBy = undefined
    list.rejectedAt = undefined
    list.rejectionReason = undefined
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit('academic_review_close', actorId, list)
    return true
  }

  async function rejectList(
    listId: string,
    reason: string,
    actorId: string,
    options: RejectReviewListOptions = {},
  ): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status === 'CLOSED') return false
    const rejectionReason = reason.trim()
    if (!rejectionReason) {
      error.value = 'Enter a reason for rejecting this subject.'
      return false
    }

    const before = cloneList(list)
    if (!list.tutorialGroup) {
      const quorum = options.quorum ?? list.quorumRequired ?? 10
      if (quorum > 0) list.quorumRequired = quorum
    }
    list.status = 'CLOSED'
    list.rejectedBy = actorId
    list.rejectedAt = new Date().toISOString()
    list.rejectionReason = rejectionReason
    list.approvedBy = undefined
    list.approvedAt = undefined
    list.closedBy = undefined
    list.closedAt = undefined
    list.quorumOverrideReason = undefined
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit('academic_review_reject', actorId, list)
    return true
  }

  async function reopenList(listId: string, actorId: string): Promise<boolean> {
    const list = lists.value.find((entry) => entry.id === listId)
    if (!list || list.status === 'DRAFT') return false

    const deliveryLabel = list.tutorialGroup
      ? 'tutorial group'
      : list.type === 'retake'
        ? 'regular retake list'
        : list.type === 'advance'
          ? 'advance list'
          : 'requested-opening list'
    const duplicate = listForCourseTermType(
      list.courseId,
      list.type,
      list.termAcademicYear,
      list.termSemester,
      list.tutorialGroup,
      list.id,
    )
    if (duplicate) {
      error.value = `A ${deliveryLabel} already exists for this subject and term. Edit that list instead.`
      return false
    }
    for (const entry of list.students) {
      if (entry.status === 'REMOVED') continue
      const conflict = conflictingActiveListForStudent(
        entry.studentId,
        list.courseCode,
        list.termAcademicYear,
        list.termSemester,
        list.id,
      )
      if (conflict) {
        error.value = `Student ${entry.studentId} is already in the ${reviewListTypeLabel(conflict)} list for this subject and term.`
        return false
      }
    }

    const before = cloneList(list)
    list.revision = (list.revision ?? 1) + 1
    list.status = 'DRAFT'
    list.approvedBy = undefined
    list.approvedAt = undefined
    list.closedBy = undefined
    list.closedAt = undefined
    list.rejectedBy = undefined
    list.rejectedAt = undefined
    list.rejectionReason = undefined
    list.quorumRequired = undefined
    list.quorumOverrideReason = undefined
    touch(list, actorId)
    if (!(await syncList(list))) {
      restoreList(before)
      return false
    }
    writeAudit('academic_review_reopen', actorId, list)
    return true
  }

  async function deleteList(listId: string, actorId?: string): Promise<boolean> {
    const existing = lists.value.find((entry) => entry.id === listId)
    if (!existing) return false
    saving.value = true
    error.value = ''
    try {
      await remove(dbRef(rtdb, `academicReviewLists/${listId}`))
    } catch (cause) {
      error.value = `Could not delete this review list from Realtime Database: ${(cause as Error).message}`
      return false
    } finally {
      saving.value = false
    }
    lists.value = lists.value.filter((entry) => entry.id !== listId)
    if (actorId) writeAudit('academic_review_delete', actorId, existing)
    return true
  }

  /**
   * Build the RTDB multi-path updates that remove a student from active review
   * lists for the given failed/INC courses. Callers combine these with the
   * student write in one atomic update; nothing is written here.
   */
  function buildCourseRemovalUpdates(input: {
    studentId: string
    courseCodes: string[]
    actorId: string
  }): Record<string, unknown> {
    const updates: Record<string, unknown> = {}
    const normalizedCodes = new Set(input.courseCodes.map(normalizeCode).filter(Boolean))
    if (!normalizedCodes.size) return updates
    const now = isoNow()

    for (const list of lists.value) {
      if (
        list.status === 'CLOSED'
        || !normalizedCodes.has(normalizeCode(list.courseCode))
      ) continue
      const activeEntry = list.students.find((entry) =>
        entry.studentId === input.studentId && entry.status !== 'REMOVED',
      )
      if (!activeEntry) continue

      const next = cloneList(list)
      if (next.status !== 'DRAFT') {
        const duplicate = listForCourseTermType(
          list.courseId,
          list.type,
          list.termAcademicYear,
          list.termSemester,
          list.tutorialGroup,
          list.id,
        )
        if (duplicate) {
          throw new Error(`A ${reviewListTypeLabel(list)} list already exists for ${list.courseCode} and ${list.term}; cannot update review lists safely.`)
        }
        for (const entry of next.students) {
          if (entry.status === 'REMOVED') continue
          const conflict = conflictingActiveListForStudent(
            entry.studentId,
            list.courseCode,
            list.termAcademicYear,
            list.termSemester,
            list.id,
          )
          if (conflict) {
            throw new Error(`Student ${entry.studentId} is already in the ${reviewListTypeLabel(conflict)} list for ${list.courseCode} and ${list.term}; cannot update review lists safely.`)
          }
        }
        next.revision = (next.revision ?? 1) + 1
        next.status = 'DRAFT'
        next.approvedBy = undefined
        next.approvedAt = undefined
        next.closedBy = undefined
        next.closedAt = undefined
        next.rejectedBy = undefined
        next.rejectedAt = undefined
        next.rejectionReason = undefined
        next.quorumRequired = undefined
        next.quorumOverrideReason = undefined
      }

      const nextEntry = next.students.find((entry) => entry.studentId === input.studentId)
      if (!nextEntry) continue
      nextEntry.status = 'REMOVED'
      nextEntry.updatedBy = input.actorId
      nextEntry.updatedAt = now
      next.updatedBy = input.actorId
      next.updatedAt = now

      updates[`academicReviewLists/${list.id}`] = withoutUndefined(next)
      const auditId = push(dbRef(rtdb, 'auditLogs')).key ?? `audit-${Date.now()}-${list.id}`
      updates[`auditLogs/${auditId}`] = withoutUndefined({
        action: 'academic_review_student_removed',
        actorUid: input.actorId,
        target: `academicReviewLists/${list.id}`,
        timestamp: now,
        payload: {
          courseCode: list.courseCode,
          studentId: input.studentId,
          status: next.status,
          revision: next.revision ?? 1,
        },
      })
    }

    return updates
  }

  /** Admin-only destructive cleanup: delete every academic review list record. */
  async function deleteAllLists(actorId: string): Promise<number> {
    const snapshot = await get(dbRef(rtdb, 'academicReviewLists'))
    const ids = [...new Set([
      ...lists.value.map((list) => list.id),
      ...Object.keys(snapshotRecord(snapshot.val())),
    ])]
    if (!ids.length) {
      lists.value = []
      return 0
    }
    saving.value = true
    error.value = ''
    try {
      const updates: Record<string, unknown> = {}
      ids.forEach((id) => {
        updates[`academicReviewLists/${id}`] = null
      })
      const auditRef = push(dbRef(rtdb, 'auditLogs'))
      updates[`auditLogs/${auditRef.key}`] = withoutUndefined({
        action: 'academic_review_clear',
        actorUid: actorId,
        target: 'academicReviewLists',
        timestamp: isoNow(),
        payload: { count: ids.length, listIds: ids },
      })
      await update(dbRef(rtdb), updates)
      lists.value = []
      return ids.length
    } catch (cause) {
      error.value = `Could not clear review lists: ${(cause as Error).message}`
      throw cause
    } finally {
      saving.value = false
    }
  }

  const openLists = computed(() =>
    lists.value.filter((list) => list.status === 'DRAFT' || list.status === 'APPROVED'),
  )
  const approvedLists = computed(() =>
    lists.value.filter((list) => list.status === 'APPROVED' || list.status === 'SCHEDULED'),
  )
  const tutorialGroups = computed(() =>
    lists.value.filter((list) => list.tutorialGroup && list.status !== 'CLOSED'),
  )
  const closedLists = computed(() =>
    lists.value.filter((list) => list.status === 'CLOSED'),
  )

  return {
    lists,
    openLists,
    approvedLists,
    tutorialGroups,
    closedLists,
    loaded,
    usingSeed,
    saving,
    error,
    listen,
    stop,
    createList,
    addStudent,
    setStudentStatus,
    setTutorialGroup,
    updateList,
    approveList,
    scheduleList,
    closeList,
    rejectList,
    reopenList,
    deleteList,
    deleteAllLists,
    buildCourseRemovalUpdates,
    listForCourseTermType,
    conflictingListForStudent,
    conflictingActiveListForStudent,
    listsForStudent,
  }
})
