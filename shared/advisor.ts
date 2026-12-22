import { z } from 'zod'

export const courseTypeSchema = z.enum(['core', 'ge', 'elective'])
export const reviewTypeSchema = z.enum(['retake', 'advance', 'requested'])
export const reviewStatusSchema = z.enum(['DRAFT', 'APPROVED', 'SCHEDULED', 'CLOSED'])

export const courseFactSchema = z.object({
  code: z.string().trim().min(1).max(32),
  title: z.string().trim().min(1).max(200),
  units: z.number().min(0).max(12),
  yearLevel: z.number().int().min(1).max(5),
  semester: z.number().int().min(1).max(3),
  courseType: courseTypeSchema,
  prerequisites: z.array(z.string().trim().min(1).max(32)).max(20),
})

export const yearCountSchema = z.object({
  label: z.string().trim().min(1).max(40),
  count: z.number().int().min(0).max(100000),
})

export const failureCountSchema = z.object({
  code: z.string().trim().min(1).max(32),
  count: z.number().int().min(0).max(100000),
})

export const tutorialGroupFactSchema = z.object({
  courseCode: z.string().trim().min(1).max(32),
  term: z.string().trim().min(1).max(80),
  status: reviewStatusSchema,
  confirmed: z.number().int().min(0).max(100000),
  candidates: z.number().int().min(0).max(100000),
})

export const reviewListFactSchema = z.object({
  courseCode: z.string().trim().min(1).max(32),
  type: reviewTypeSchema,
  tutorialGroup: z.boolean(),
  status: reviewStatusSchema,
  confirmed: z.number().int().min(0).max(100000),
  candidates: z.number().int().min(0).max(100000),
})

export const cohortContextSchema = z.object({
  total: z.number().int().min(0).max(100000),
  regular: z.number().int().min(0).max(100000),
  irregular: z.number().int().min(0).max(100000),
  yearCounts: z.array(yearCountSchema).max(10),
  topFailures: z.array(failureCountSchema).max(20),
  tutorialGroups: z.array(tutorialGroupFactSchema).max(50),
  reviewLists: z.array(reviewListFactSchema).max(100),
})

export const advisorHistoryMessageSchema = z.object({
  role: z.enum(['user', 'assistant']),
  text: z.string().trim().min(1).max(500),
})

export const curriculumContextSchema = z.object({
  version: z.string().trim().min(1).max(160),
  courses: z.array(courseFactSchema).max(200),
})

export const studentGradeFactSchema = z.object({
  courseCode: z.string().trim().min(1).max(32),
  grade: z.union([z.number().min(0).max(100), z.string().trim().min(1).max(16)]),
  term: z.string().trim().min(1).max(80),
})

export const studentRetakeFactSchema = z.object({
  code: z.string().trim().min(1).max(32),
  title: z.string().trim().min(1).max(200),
  units: z.number().min(0).max(12),
  grade: z.union([z.number().min(0).max(5), z.literal('INC')]),
  nextDownstream: z.number().int().min(0).max(1000),
  downstream: z.number().int().min(0).max(1000),
})

export const studentBlockedFactSchema = z.object({
  code: z.string().trim().min(1).max(32),
  title: z.string().trim().min(1).max(200),
  blockedBy: z.array(z.string().trim().min(1).max(32)).max(40),
})

export const studentLoadItemFactSchema = z.object({
  code: z.string().trim().min(1).max(32),
  title: z.string().trim().min(1).max(200),
  units: z.number().min(0).max(12),
  kind: z.enum(['retake', 'new']),
})

export const studentEligibleFactSchema = z.object({
  code: z.string().trim().min(1).max(32),
  title: z.string().trim().min(1).max(200),
  units: z.number().min(0).max(12),
})

export const studentContextSchema = z.object({
  yearLevel: z.string().trim().min(1).max(40),
  standing: z.enum(['Regular', 'Irregular']),
  gpa: z.number().min(0).max(5),
  earnedUnits: z.number().min(0).max(1000),
  requiredUnits: z.number().min(1).max(1000),
  nextTerm: z.object({
    label: z.string().trim().min(1).max(80),
    academicYear: z.string().trim().min(1).max(20),
    semester: z.number().int().min(1).max(3),
  }).nullable(),
  summerTerm: z.object({
    label: z.string().trim().min(1).max(80),
    academicYear: z.string().trim().min(1).max(20),
    semester: z.literal(3),
  }).nullable().optional(),
  summerUnitLimit: z.number().min(0).max(100).optional(),
  latestGrades: z.array(studentGradeFactSchema).max(300),
  pendingCourses: z.array(studentGradeFactSchema).max(100),
  retakes: z.array(studentRetakeFactSchema).max(100),
  blockedNext: z.array(studentBlockedFactSchema).max(100),
  blockedOverall: z.array(studentBlockedFactSchema).max(200),
  eligibleNext: z.array(studentEligibleFactSchema).max(100),
  recommendedLoad: z.object({
    totalUnits: z.number().min(0).max(1000),
    items: z.array(studentLoadItemFactSchema).max(100),
  }),
  summerLoad: z.object({
    totalUnits: z.number().min(0).max(1000),
    items: z.array(studentLoadItemFactSchema).max(100),
  }).optional(),
})

export const ADVISOR_MODES = ['records', 'general'] as const
export const advisorModeSchema = z.enum(ADVISOR_MODES)
export type AdvisorMode = (typeof ADVISOR_MODES)[number]

export const ADVISOR_THINKING_LEVELS = ['minimal', 'low', 'medium', 'high'] as const
export const advisorThinkingLevelSchema = z.enum(ADVISOR_THINKING_LEVELS)
export type AdvisorThinkingLevel = (typeof ADVISOR_THINKING_LEVELS)[number]

export const cohortAdvisorRequestSchema = z.object({
  scope: z.literal('cohort'),
  question: z.string().trim().min(1).max(500),
  /** Records keeps strict grounding + 100-word cap; general allows broader answers + 250 words. */
  mode: advisorModeSchema.default('records'),
  thinkingLevel: advisorThinkingLevelSchema.optional(),
  /** Recent aggregate-safe turns for follow-up questions in cohort/curriculum chat. */
  history: z.array(advisorHistoryMessageSchema).max(6).optional(),
  context: z.object({
    currentAcademicYear: z.string().trim().min(1).max(20),
    currentTerm: z.string().trim().min(1).max(80),
    curriculum: curriculumContextSchema,
    cohort: cohortContextSchema,
  }),
})

export const studentAdvisorRequestSchema = z.object({
  scope: z.literal('student'),
  question: z.string().trim().min(1).max(500),
  mode: advisorModeSchema.default('records'),
  thinkingLevel: advisorThinkingLevelSchema.optional(),
  /** Recent AI-scoped turns from this student's thread for follow-up context. */
  history: z.array(advisorHistoryMessageSchema).max(6).optional(),
  context: z.object({
    currentAcademicYear: z.string().trim().min(1).max(20),
    currentTerm: z.string().trim().min(1).max(80),
    curriculum: curriculumContextSchema,
    /** Anonymized student academic snapshot; never includes name, ID, or email. */
    student: studentContextSchema,
  }),
})

export const advisorRequestSchema = z.discriminatedUnion('scope', [
  cohortAdvisorRequestSchema,
  studentAdvisorRequestSchema,
])

const safeKeySchema = z.string()
  .trim()
  .min(1)
  .max(128)
  .regex(/^[^.$#\[\]/\u0000-\u001f\u007f]+$/, 'Invalid identifier.')

const advisorQueryBase = {
  question: z.string().trim().min(1).max(500),
  /** Records keeps strict grounding + 100-word cap; general allows broader answers + 250 words. */
  mode: advisorModeSchema.default('records'),
  thinkingLevel: advisorThinkingLevelSchema.optional(),
  /** Recent aggregate-safe/student-scoped turns for follow-up context. */
  history: z.array(advisorHistoryMessageSchema).max(6).optional(),
}

/** Wire request from the browser: context is built server-side from RTDB. */
export const cohortAdvisorQuerySchema = z.object({
  scope: z.literal('cohort'),
  ...advisorQueryBase,
  curriculumVersionId: safeKeySchema.optional(),
})

export const studentAdvisorQuerySchema = z.object({
  scope: z.literal('student'),
  ...advisorQueryBase,
  studentId: safeKeySchema,
  curriculumVersionId: safeKeySchema.optional(),
})

export const advisorQuerySchema = z.discriminatedUnion('scope', [
  cohortAdvisorQuerySchema,
  studentAdvisorQuerySchema,
])

export type AdvisorCourseFact = z.infer<typeof courseFactSchema>
export type AdvisorCohortContext = z.infer<typeof cohortContextSchema>
export type AdvisorHistoryMessage = z.infer<typeof advisorHistoryMessageSchema>
export type AdvisorCohortRequest = z.infer<typeof cohortAdvisorRequestSchema>
export type AdvisorStudentRequest = z.infer<typeof studentAdvisorRequestSchema>
export type AdvisorRequest = z.infer<typeof advisorRequestSchema>
export type AdvisorCohortQuery = z.infer<typeof cohortAdvisorQuerySchema>
export type AdvisorStudentQuery = z.infer<typeof studentAdvisorQuerySchema>
export type AdvisorQuery = z.infer<typeof advisorQuerySchema>

export interface AdvisorUsage {
  inputTokens: number
  outputTokens: number
  totalTokens: number
}

export interface AdvisorResponse {
  answer: string
  model: string
  fallback: boolean
  truncated: boolean
  latencyMs: number
  usage: AdvisorUsage
  /** Maximum word limit applied to the answer (100 records, 250 general). */
  wordLimit: number
  /** Effective thinking level used by the model that answered. */
  thinkingLevel: string
}

export type AdvisorStreamEvent =
  | { type: 'delta'; text: string }
  | { type: 'done'; response: AdvisorResponse }
  | { type: 'error'; code: string; message: string }

export interface AdvisorHealth {
  ok: boolean
  geminiConfigured: boolean
  rtdbConfigured: boolean
  ocrSpaceConfigured: boolean
  mode: 'cohort+student'
  geminiModel: string
  geminiFallbackModel: string
  geminiThinkingLevel: string
  geminiFallbackThinkingLevel: string
}
