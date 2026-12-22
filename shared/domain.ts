export type Role = 'admin' | 'faculty' | 'student'

export interface UserProfile {
  uid: string
  email: string | null
  displayName: string
  role: Role
  studentId?: string
  curriculumVersionId?: string
  /** Compressed image data URL stored on this record (no Cloud Storage needed). */
  avatarUrl?: string
  createdAt?: unknown
  updatedAt?: unknown
}

export interface CurriculumVersion {
  id: string
  code: string
  name: string
  year: number
  description?: string
  isActive: boolean
  totalUnits: number
}

export type CourseType = 'core' | 'ge' | 'elective'

export interface Course {
  id: string
  code: string
  title: string
  /** Canonical total units used for curriculum totals. */
  units: number
  /** Lecture hours per week from the prospectus; absent on manual entries. */
  lec?: number
  /** Laboratory hours per week from the prospectus; absent on manual entries. */
  lab?: number
  /** Imported co-requisite / standing / hour notes, verbatim from the PDF. */
  notes?: string[]
  yearLevel: number
  semester: number
  curriculumVersionId: string
  courseType: CourseType
  prerequisites: string[]
}

export type Standing = 'Regular' | 'Irregular'

export type GradeValue = number | 'INC' | 'W' | 'DRP' | 'PENDING'

export interface Grade {
  courseCode: string
  grade: GradeValue
  term: string
  /** Optional normalized fields; derived from `term` when absent. */
  academicYear?: string
  semester?: number
}

export interface Student {
  studentId: string
  name: string
  curriculumVersionId: string
  /** Matriculation academic year (start year), e.g. 2022. Source of truth for year level. */
  entryYear: number
  /** On-time 4-year batch graduation AY derived from entryYear, e.g. "2025-2026". */
  cohortYear: string
  standing: Standing
  /** Manual roster note shown when grade-derived signals are unavailable. */
  needsAttention?: string
  /** Manual/imported students stay Irregular until grades provide a derived standing. */
  standingOverride?: Standing
  gpa: number
  earnedUnits: number
  requiredUnits: number
  grades: Grade[]
}

export type ReviewType = 'retake' | 'advance' | 'requested'
export type ReviewStatus = 'DRAFT' | 'APPROVED' | 'SCHEDULED' | 'CLOSED'
export type ReviewStudentStatus = 'CANDIDATE' | 'CONFIRMED' | 'REMOVED'

export interface ReviewStudent {
  studentId: string
  status: ReviewStudentStatus
  /** Snapshot of the failing grade when the student entered the list. */
  failedGrade?: number | 'INC'
  note?: string
  addedBy?: string
  addedAt?: unknown
  updatedBy?: string
  updatedAt?: unknown
}

/**
 * Professor-managed review list for one subject and term. Active UI types are
 * requested-to-open and tutorial (stored as type retake with tutorialGroup).
 * Legacy retake/advance records remain supported for archived history.
 */
export interface AcademicReviewList {
  id: string
  courseId: string
  courseCode: string
  courseTitle: string
  curriculumVersionId: string
  type: ReviewType
  term: string
  termAcademicYear: string
  termSemester: 1 | 2 | 3
  students: ReviewStudent[]
  tutorialGroup: boolean
  status: ReviewStatus
  /** Increments every time a decided list is reopened for editing. */
  revision?: number
  /** Quorum applied when this list was approved or rejected (tutorial lists are exempt). */
  quorumRequired?: number
  /** Required reason when a below-quorum list is approved instead of rejected. */
  quorumOverrideReason?: string
  reason?: string
  professorNote?: string
  createdBy: string
  createdAt?: unknown
  updatedBy: string
  updatedAt?: unknown
  approvedBy?: string
  approvedAt?: unknown
  closedBy?: string
  closedAt?: unknown
  /** Rejection is stored as CLOSED plus these fields. */
  rejectedBy?: string
  rejectedAt?: unknown
  rejectionReason?: string
}

export interface NavGroup {
  label: string
  accent: string
  items: NavItem[]
}

export interface NavItem {
  label: string
  to: string
  icon: string
  roles?: Role[]
  badge?: string
}
