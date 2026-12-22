<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import AppIcon from '@/components/ui/AppIcon.vue'
import CatchupTab from '@/components/profile/CatchupTab.vue'
import { useSettingsStore } from '@/stores/settings'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import {
  gradeLabel,
  isFailedOrIncomplete,
  isPassed,
  isPending,
  latestAttempts,
} from '@/lib/standing'
import { isOverstaying, yearLevelFromEntry, yearLevelLabel, type YearLevel } from '@/lib/academic'
import { parseGradeValue, summarizeGrades } from '@/lib/gradeImport'
import { courseTypeShortLabel } from '@/lib/placement'
import { studentSignals } from '@/lib/studentSignals'
import { useStudentAdvisor } from '@/composables/useStudentAdvisor'
import { useTabMotion } from '@/composables/useTabMotion'
import { vMotionIndicator } from '@/directives/motionIndicator'
import type { Course, Grade, Student } from '@/types'

const props = defineProps<{
  student: Student
  courses: Course[]
}>()

const route = useRoute()
const router = useRouter()
const settings = useSettingsStore()
const auth = useAuthStore()
const curriculum = useCurriculumStore()

const student = computed(() => props.student)
const versionCourses = computed(() => props.courses)
const hasGrades = computed(() => student.value.grades.length > 0)
const pendingGrades = computed(() => student.value.grades.filter(isPending))

const gradeDrafts = reactive<Record<string, string>>({})
const gradeErrors = reactive<Record<string, string>>({})
const savingGradeKey = ref('')

function gradeRowKey(grade: Pick<Grade, 'courseCode' | 'term'>): string {
  return `${grade.courseCode}|${grade.term}`
}

function onGradeDraftInput(key: string, event: Event): void {
  gradeDrafts[key] = (event.target as HTMLInputElement).value
  gradeErrors[key] = ''
}

async function postPendingGrade(grade: Grade): Promise<void> {
  const key = gradeRowKey(grade)
  if (savingGradeKey.value) return
  const parsed = parseGradeValue(gradeDrafts[key] ?? '')
  if (parsed.error || parsed.grade === undefined || parsed.grade === 'PENDING') {
    gradeErrors[key] = parsed.error ?? 'Enter the final grade (1.00–3.00, 5.00, INC, W, or DRP).'
    return
  }
  savingGradeKey.value = key
  gradeErrors[key] = ''
  try {
    const nextGrades = student.value.grades.map((entry) =>
      entry.courseCode === grade.courseCode && entry.term === grade.term
        ? { ...entry, grade: parsed.grade! }
        : entry,
    )
    const summary = summarizeGrades(
      nextGrades,
      versionCourses.value.map((course) => ({ code: course.code, units: course.units })),
      settings.settings.currentAcademicYear,
      student.value.entryYear,
      student.value.requiredUnits,
    )
    await curriculum.updateStudent(student.value.studentId, {
      grades: nextGrades,
      gpa: summary.gpa,
      earnedUnits: summary.earnedUnits,
      standing: summary.standing,
      standingOverride: undefined,
    })
    delete gradeDrafts[key]
  } catch (cause) {
    gradeErrors[key] = cause instanceof Error ? cause.message : 'Could not save the final grade.'
  } finally {
    savingGradeKey.value = ''
  }
}

type ProfileTab = 'overview' | 'catchup'
const activeTab = ref<ProfileTab>('overview')
const allowedTabs: ProfileTab[] = ['overview', 'catchup']
const tabDirection = useTabMotion(activeTab, allowedTabs)
const tabIndicator = {
  selector: '[data-state="active"]',
  variant: 'underline' as const,
  observe: '[role="tab"]',
}

watch(() => route.query.tab, (value) => {
  // Legacy links: "enrollment" and the removed Transcript tab now land on Overview.
  if (typeof value === 'string' && (value === 'enrollment' || value === 'transcript')) {
    activeTab.value = 'overview'
    const query = { ...route.query }
    delete query.tab
    router.replace({ query })
    return
  }
  if (typeof value !== 'string' || !allowedTabs.includes(value as ProfileTab)) return
  activeTab.value = value as ProfileTab
}, { immediate: true })

watch(activeTab, (tab) => {
  const current = typeof route.query.tab === 'string' ? route.query.tab : 'overview'
  if (current === tab) return
  const query = { ...route.query }
  if (tab === 'overview') delete query.tab
  else query.tab = tab
  router.replace({ query })
})

const yearLevel = computed(() => yearLevelFromEntry(student.value.entryYear, settings.settings.currentAcademicYear))
const overstaying = computed(() => isOverstaying(student.value.entryYear, settings.settings.currentAcademicYear))
const currentAcademicYear = computed(() => settings.settings.currentAcademicYear)
const currentTerm = computed(() => settings.settings.defaultTerm)

const latest = computed(() => latestAttempts(student.value.grades))
const unresolvedGrades = computed(() => latest.value.filter(isFailedOrIncomplete))
const passedCodes = computed(() => latest.value.filter(isPassed).map((g) => g.courseCode))
const failedCodes = computed(() => unresolvedGrades.value.map((g) => g.courseCode))

const eligibleCourses = computed(() => versionCourses.value.filter((c) =>
  !failedCodes.value.includes(c.code) &&
  !passedCodes.value.includes(c.code) &&
  c.prerequisites.every((p) => passedCodes.value.includes(p)),
))
const signals = computed(() => studentSignals(
  student.value,
  versionCourses.value,
  settings.settings.currentAcademicYear,
  settings.settings.defaultTerm,
))
const nextEligibleCourses = computed(() => {
  const term = signals.value.nextTerm
  if (!term) return []
  return eligibleCourses.value.filter((course) =>
    course.yearLevel === term.yearLevel && course.semester === term.semester,
  )
})

const {
  nextTerm,
  summerTerm,
  retakes,
  nextBlockedCourses,
  nextUnlockedCourses,
  recommendedLoad,
  summerLoad,
} = useStudentAdvisor(student, versionCourses, currentAcademicYear, currentTerm)

function unitLabel(units: number): string {
  return `${units} ${units === 1 ? 'unit' : 'units'}`
}

function semesterLabel(semester: number): string {
  if (semester === 1) return '1st Sem'
  if (semester === 2) return '2nd Sem'
  return 'Summer'
}

function regularOfferingLabel(course: Course): string {
  return `${yearLevelLabel(course.yearLevel as YearLevel)} · ${semesterLabel(course.semester)}`
}

const failedEvaluationRows = computed(() => {
  const retakeByCode = new Map(retakes.value.map((item) => [item.code, item]))
  const courseByCode = new Map(versionCourses.value.map((course) => [course.code, course]))
  return unresolvedGrades.value.map((grade) => {
    const code = grade.courseCode
    const course = courseByCode.get(code)
    const retake = retakeByCode.get(code)
    const nextBlocked = nextBlockedCourses.value.filter((item) => item.blockedBy.includes(code))
    const offeredNext = Boolean(
      course
      && nextTerm.value
      && course.yearLevel === nextTerm.value.yearLevel
      && course.semester === nextTerm.value.semester,
    )
    const title = course?.title
      ?? (versionCourses.value.length ? 'Course not in the active prospectus' : 'Course catalog unavailable')
    let suggestionNote = ''
    if (!nextTerm.value) {
      suggestionNote = 'No next semester in the 4-year plan — check the Catch-up plan.'
    } else if (!course) {
      suggestionNote = versionCourses.value.length
        ? 'Course not in the active prospectus — confirm offering manually.'
        : 'Course catalog unavailable.'
    } else if (offeredNext) {
      suggestionNote = `Regularly offered in ${nextTerm.value.label}.`
    } else {
      suggestionNote = `Not regularly offered in ${nextTerm.value.label} — coordinate opening through Academic Review.`
    }
    return {
      grade,
      code,
      title,
      units: course?.units ?? retake?.units ?? 3,
      regularOffering: course ? regularOfferingLabel(course) : null,
      nextBlockedCodes: nextBlocked.map((item) => item.code),
      blocksOverall: retake?.downstream ?? 0,
      offeredNext,
      needsOpening: Boolean(nextTerm.value && course && !offeredNext),
      suggestedAction: nextTerm.value ? 'Retake next semester' : 'Retake when offered',
      suggestionNote,
    }
  })
})

const needsOpeningCodes = computed(() => new Set(
  failedEvaluationRows.value.filter((row) => row.needsOpening).map((row) => row.code),
))

const nextBlockedPrerequisiteCodes = computed(() => [
  ...new Set(nextBlockedCourses.value.flatMap((item) => item.blockedBy)),
])

function openReview(payload: { code: string; type: 'requested' | 'tutorial'; semester?: 1 | 2 | 3 }) {
  router.push({
    name: 'petitions',
    query: {
      course: payload.code,
      type: payload.type,
      student: student.value.studentId,
      ...(payload.semester ? { semester: String(payload.semester) } : {}),
    },
  })
}
function openReviewFirst() {
  const code = failedCodes.value[0]
  if (code) openReview({ code, type: 'tutorial' })
  else router.push({ name: 'petitions' })
}
function openRequestedOpening(code: string) {
  router.push({
    name: 'petitions',
    query: { course: code, type: 'requested', student: student.value.studentId },
  })
}
</script>

<template>
  <div class="profile-grid">
    <aside class="card summary">
      <div class="summary__head">
        <div class="avatar">{{ student.name.split(' ').map((p) => p[0]).join('').slice(0, 2) }}</div>
        <div><h2>{{ student.name }}</h2><p class="text-muted mono">{{ student.studentId }}</p></div>
      </div>
      <div class="summary__tags">
        <span class="badge badge--accent">{{ yearLevelLabel(yearLevel) }}</span>
        <span v-if="overstaying" class="badge badge--danger"><AppIcon name="alert" :size="13" /> Overstaying</span>
        <span class="badge" :class="student.standing === 'Regular' ? 'badge--success' : 'badge--danger'">
          <AppIcon :name="student.standing === 'Regular' ? 'check' : 'alert'" :size="13" /> {{ student.standing }}
        </span>
      </div>
      <p v-if="student.needsAttention" class="manual-needs">
        <AppIcon name="info" :size="14" />
        <span>{{ student.needsAttention }}</span>
      </p>

      <div class="summary__stats">
        <div><strong :class="hasGrades ? 'text-danger' : 'text-subtle'">{{ hasGrades ? failedCodes.length : '—' }}</strong><span>Failed / INC</span></div>
        <div><strong :class="hasGrades ? 'text-accent' : 'text-subtle'">{{ hasGrades ? signals.nextBlockedCount : '—' }}</strong><span>Next sem</span></div>
        <div><strong :class="hasGrades ? 'text-danger' : 'text-subtle'">{{ hasGrades ? signals.totalBlockedCount : '—' }}</strong><span>Blocked overall</span></div>
        <div><strong :class="hasGrades ? 'text-success' : 'text-subtle'">{{ hasGrades ? nextEligibleCourses.length : '—' }}</strong><span>Eligible</span></div>
      </div>

      <button v-if="auth.isAdmin" class="btn btn--secondary btn--block" @click="openReviewFirst()">
        <AppIcon name="file" :size="16" /> Add to academic review
      </button>
    </aside>

    <div class="profile-main">
      <TabsRoot v-model="activeTab" class="tabs" :class="tabDirection === 'idle' ? '' : `tabs--${tabDirection}`">
        <TabsList class="tabs__list" aria-label="Diagnostic sections" v-motion-indicator="tabIndicator">
          <TabsTrigger class="tabs__trigger" value="overview"><AppIcon name="grid" :size="16" /> Overview</TabsTrigger>
          <TabsTrigger class="tabs__trigger" value="catchup"><AppIcon name="git" :size="16" /> Catch-up plan</TabsTrigger>
        </TabsList>

        <TabsContent class="tabs__content" value="overview">
          <section v-if="!hasGrades" class="card no-grades">
            <AppIcon name="info" :size="20" />
            <div>
              <strong>No grades recorded yet.</strong>
              <p>This student was added manually. Grade-based evaluation and next-semester suggestions will populate when grades are available.</p>
            </div>
          </section>

          <section v-if="hasGrades" class="card failed-eval-card">
            <header class="panel-head">
              <div>
                <h2>Failed / INC subjects to clear</h2>
                <p class="text-muted">Latest attempts only. These are the subjects that need attention first.</p>
              </div>
              <span class="badge badge--danger">{{ unresolvedGrades.length }} failed / INC</span>
            </header>
            <ul class="failed-list">
              <li v-for="row in failedEvaluationRows" :key="row.code" class="failed-row">
                <div class="fail-main">
                  <div class="fail-title">
                    <code>{{ row.code }}</code>
                    <span class="fail-name">{{ row.title }}</span>
                  </div>
                  <div class="fail-meta">
                    <span>{{ unitLabel(row.units) }}</span>
                    <span v-if="row.regularOffering">{{ row.regularOffering }}</span>
                    <span class="grade-badge">{{ gradeLabel(row.grade) }}</span>
                    <span class="text-subtle">{{ row.grade.term }}</span>
                  </div>
                </div>
                <div class="fail-impact">
                  <template v-if="row.nextBlockedCodes.length">
                    <span><strong>Blocks next semester:</strong> {{ row.nextBlockedCodes.join(', ') }}</span>
                    <span v-if="row.blocksOverall" class="fail-impact__sub"><strong>{{ row.blocksOverall }}</strong> blocked overall across later semesters</span>
                  </template>
                  <template v-else-if="row.blocksOverall">
                    <span>No blocked subjects next semester</span>
                    <span class="fail-impact__sub"><strong>{{ row.blocksOverall }}</strong> blocked overall across later semesters</span>
                  </template>
                  <span v-else class="text-subtle">No blocked subjects recorded downstream</span>
                </div>
                <div class="fail-action">
                  <span class="suggestion-pill">↻ Suggested: {{ row.suggestedAction }}</span>
                  <span class="suggestion-note" :class="{ 'suggestion-note--accent': row.needsOpening }">{{ row.suggestionNote }}</span>
                </div>
              </li>
              <li v-if="!failedEvaluationRows.length" class="empty">No failing or INC grades recorded.</li>
            </ul>
          </section>

          <section v-if="pendingGrades.length" class="card pending-card">
            <header class="panel-head">
              <div>
                <h2>In progress</h2>
                <p class="text-muted">Currently enrolled subjects awaiting final grades. They are excluded from pass/fail status and prerequisite checks until a final grade is posted.</p>
              </div>
              <span class="badge badge--accent">{{ pendingGrades.length }} pending</span>
            </header>
            <ul class="pending-list">
              <li v-for="grade in pendingGrades" :key="gradeRowKey(grade)">
                <div class="pending-main">
                  <code>{{ grade.courseCode }}</code>
                  <span class="text-muted">{{ versionCourses.find((course) => course.code === grade.courseCode)?.title ?? 'Course not in the curriculum' }}</span>
                  <span class="text-subtle term">{{ grade.term }}</span>
                </div>
                <div v-if="auth.isAdmin" class="pending-actions">
                  <input
                    class="input pending-input"
                    type="text"
                    placeholder="Final grade"
                    :aria-label="`Final grade for ${grade.courseCode}`"
                    :value="gradeDrafts[gradeRowKey(grade)] ?? ''"
                    @input="onGradeDraftInput(gradeRowKey(grade), $event)"
                  />
                  <button
                    class="btn btn--secondary btn--sm"
                    type="button"
                    :disabled="Boolean(savingGradeKey)"
                    @click="postPendingGrade(grade)"
                  >
                    {{ savingGradeKey === gradeRowKey(grade) ? 'Saving…' : 'Post grade' }}
                  </button>
                  <button
                    class="btn btn--ghost btn--sm"
                    type="button"
                    @click="openRequestedOpening(grade.courseCode)"
                  >
                    Requested opening
                  </button>
                </div>
                <span v-else class="badge badge--accent">In progress</span>
                <p v-if="gradeErrors[gradeRowKey(grade)]" class="error pending-error" role="alert">{{ gradeErrors[gradeRowKey(grade)] }}</p>
              </li>
            </ul>
          </section>

          <section v-if="hasGrades" class="card glance-card">
            <header class="panel-head">
              <div>
                <h2>Next semester at a glance</h2>
                <p class="text-muted">A supportive starting point for the advising conversation — not a race or unit target.</p>
              </div>
              <span class="side-note">{{ nextTerm ? `${nextTerm.label} · AY ${nextTerm.academicYear}` : 'No next semester in the 4-year plan' }}</span>
            </header>
            <div class="glance-grid">
              <div class="glance-col">
                <h3><span class="glance-dot glance-dot--success" /> {{ nextTerm ? 'Suggested next semester' : 'Remaining retakes' }}</h3>
                <ul v-if="recommendedLoad.items.length" class="glance-list">
                  <li v-for="item in recommendedLoad.items" :key="item.code">
                    <div class="glance-item-head">
                      <code>{{ item.code }}</code>
                      <span class="badge" :class="item.kind === 'retake' ? 'badge--danger' : 'badge--success'">{{ item.kind === 'retake' ? 'Retake' : 'New' }}</span>
                    </div>
                    <span class="glance-sub">{{ unitLabel(item.units) }} · {{ item.kind === 'retake' ? (needsOpeningCodes.has(item.code) ? 'needs opening' : 'retake') : 'unlocked' }}</span>
                  </li>
                </ul>
                <p v-else-if="!versionCourses.length" class="glance-empty">Course catalog unavailable.</p>
                <p v-else-if="!nextTerm" class="glance-empty">No next semester in the 4-year plan.</p>
                <p v-else class="glance-empty">No subjects available to suggest.</p>
                <p v-if="recommendedLoad.items.length" class="glance-total"><strong>{{ unitLabel(recommendedLoad.total) }}</strong> suggested</p>
              </div>

              <div class="glance-col">
                <h3><span class="glance-dot glance-dot--danger" /> Blocked next semester</h3>
                <ul v-if="nextBlockedCourses.length" class="glance-list">
                  <li v-for="item in nextBlockedCourses" :key="item.code">
                    <div class="glance-item-head"><code>{{ item.code }}</code></div>
                    <span class="glance-sub">← {{ item.blockedBy.join(', ') }} prerequisite</span>
                  </li>
                </ul>
                <p v-else-if="!versionCourses.length" class="glance-empty">Course catalog unavailable.</p>
                <p v-else-if="!nextTerm" class="glance-empty">No next semester in the 4-year plan.</p>
                <p v-else class="glance-empty">No blocked subjects next semester.</p>
                <p v-if="nextBlockedCourses.length && nextBlockedPrerequisiteCodes.length" class="glance-total">Pass <strong>{{ nextBlockedPrerequisiteCodes.join(', ') }}</strong> to clear</p>
              </div>

              <div class="glance-col">
                <h3><span class="glance-dot glance-dot--accent" /> Unlocked next semester</h3>
                <ul v-if="nextUnlockedCourses.length" class="glance-list">
                  <li v-for="course in nextUnlockedCourses" :key="course.id">
                    <div class="glance-item-head"><code>{{ course.code }}</code></div>
                    <span class="glance-sub">{{ unitLabel(course.units) }} · {{ courseTypeShortLabel(course.courseType) }}</span>
                  </li>
                </ul>
                <p v-else-if="!versionCourses.length" class="glance-empty">Course catalog unavailable.</p>
                <p v-else-if="!nextTerm" class="glance-empty">No next semester in the 4-year plan.</p>
                <p v-else class="glance-empty">No unlocked subjects scheduled for next semester.</p>
                <p v-if="nextUnlockedCourses.length" class="glance-total"><strong>{{ nextUnlockedCourses.length }}</strong> available subject{{ nextUnlockedCourses.length === 1 ? '' : 's' }}</p>
              </div>

              <div class="glance-col">
                <h3><span class="glance-dot glance-dot--info" /> Summer catch-up</h3>
                <template v-if="summerTerm">
                  <ul v-if="summerLoad.items.length" class="glance-list">
                    <li v-for="item in summerLoad.items" :key="item.code">
                      <div class="glance-item-head"><code>{{ item.code }}</code></div>
                      <span class="glance-sub">Retake · {{ unitLabel(item.units) }}</span>
                    </li>
                  </ul>
                  <p v-else class="glance-empty">No failed or INC subjects need a summer retake.</p>
                  <p v-if="summerLoad.items.length" class="glance-total"><strong>{{ summerTerm.label }}</strong> · retake only</p>
                </template>
                <p v-else class="glance-empty">No summer catch-up option from the current term.</p>
              </div>
            </div>
            <div class="glance-foot">
              <span>Based on failed/INC subjects and curriculum prerequisites.</span>
              <button class="btn btn--ghost btn--sm" type="button" @click="activeTab = 'catchup'">Open full Catch-up plan <AppIcon name="arrowRight" :size="14" /></button>
            </div>
          </section>

          <section class="card why-card">
            <h2>Standing rationale</h2>
            <p class="text-muted">
              <template v-if="!hasGrades">Manual roster entry — no grades recorded yet.</template>
              <template v-else-if="failedCodes.length">
                {{ student.standing }} — {{ failedCodes.length }} failed/INC subject{{ failedCodes.length === 1 ? '' : 's' }} ({{ failedCodes.join(', ') }}).
                <template v-if="signals.nextBlockedCount">
                  Clearing {{ failedCodes.length === 1 ? 'it' : 'them' }} removes the block on {{ signals.nextBlockedCodes.join(', ') }} next semester.
                </template>
                <template v-else-if="signals.totalBlockedCount">
                  Clearing {{ failedCodes.length === 1 ? 'it' : 'them' }} unlocks {{ signals.totalBlockedCount }} downstream subject{{ signals.totalBlockedCount === 1 ? '' : 's' }}.
                </template>
                <template v-else>
                  Passing {{ failedCodes.length === 1 ? 'it' : 'them' }} clears the remaining failed subject requirement{{ failedCodes.length === 1 ? '' : 's' }}.
                </template>
              </template>
              <template v-else-if="student.standing === 'Irregular'">
                Irregular — no failing or INC grades are currently recorded. Use the Catch-up plan to review the remaining subjects.
              </template>
              <template v-else>
                Regular — no unresolved failed or INC subjects. Use the Catch-up plan to review upcoming subjects.
              </template>
            </p>
            <div class="why-links">
              <button class="btn btn--ghost btn--sm" @click="router.push('/curriculums?view=prospectus')">View prospectus <AppIcon name="arrowRight" :size="14" /></button>
            </div>
          </section>
        </TabsContent>

        <TabsContent class="tabs__content" value="catchup">
          <CatchupTab
            :student="student"
            :courses="versionCourses"
            :current-academic-year="settings.settings.currentAcademicYear"
            :current-term="settings.settings.defaultTerm"
            :can-review="auth.isAdmin"
            @review="openReview"
          />
        </TabsContent>
      </TabsRoot>
    </div>
  </div>
</template>

<style scoped>
.profile-grid { display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 20px; align-items: start; }
.summary { display: flex; flex-direction: column; gap: 16px; }
.summary__tags { display: flex; gap: 8px; flex-wrap: wrap; }
.manual-needs { display: flex; align-items: flex-start; gap: 6px; padding: 10px 12px; border-radius: var(--radius-md); background: var(--color-accent-soft); color: var(--color-accent-text); font-size: 0.75rem; line-height: 1.4; }
.manual-needs svg { flex: 0 0 auto; margin-top: 1px; }
.no-grades { display: flex; align-items: flex-start; gap: 12px; }
.no-grades svg { color: var(--color-accent-text); flex: 0 0 auto; }
.no-grades strong { font-size: 0.875rem; }
.no-grades p { font-size: 0.75rem; margin-top: 3px; }
.summary__head { display: flex; align-items: center; gap: 12px; }
.summary__head h2 { font-size: 1.0625rem; }
.summary__head p { font-size: 0.75rem; }
.avatar { width: 46px; height: 46px; flex: 0 0 46px; display: grid; place-items: center; border-radius: var(--radius-pill); background: var(--color-accent-soft); color: var(--color-accent-text); font-weight: 600; }
.summary__stats { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.summary__stats div { display: flex; flex-direction: column; align-items: center; padding: 10px 4px; border-radius: var(--radius-md); background: var(--color-surface-2); }
.summary__stats strong { font-size: 1.125rem; }
.summary__stats span { font-size: 0.6875rem; color: var(--color-text-subtle); }
.btn--block { width: 100%; }
.profile-main { min-width: 0; }
.tabs { display: flex; flex-direction: column; gap: 16px; }
.tabs__list { display: flex; gap: 4px; border-bottom: 1px solid var(--color-border); overflow-x: auto; }
.tabs__trigger { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--color-text-muted); font-size: 0.8125rem; white-space: nowrap; }
.tabs__trigger:hover { color: var(--color-text); }
.tabs__trigger[data-state='active'] { color: var(--color-accent-text); font-weight: 500; }
.tabs__content { outline: none; }
.tabs__content[data-state='active'] { display: flex; flex-direction: column; gap: 16px; }
.tabs__content[data-state='inactive'] { display: none; }
.tabs__content:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; border-radius: var(--radius-md); }
.panel-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 16px; }
.panel-head h2 { font-size: 1rem; }
.panel-head p { font-size: 0.75rem; }
.side-note { font-size: 0.75rem; color: var(--color-text-subtle); padding-top: 2px; text-align: right; }
.failed-eval-card .panel-head, .glance-card .panel-head { flex-wrap: wrap; }
.failed-list { display: flex; flex-direction: column; gap: 8px; }
.failed-row { display: grid; grid-template-columns: minmax(0, 1.1fr) minmax(150px, 0.9fr) minmax(190px, 230px); gap: 12px; align-items: center; padding: 12px 14px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); border-left: 3px solid var(--color-danger); }
.fail-main { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.fail-title { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.fail-title code { font-family: var(--font-mono); font-size: 0.8125rem; font-weight: 600; color: var(--color-heading); }
.fail-name { font-size: 0.8125rem; font-weight: 500; color: var(--color-text); }
.fail-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 0.6875rem; color: var(--color-text-subtle); }
.grade-badge { font-family: var(--font-mono); font-size: 0.6875rem; font-weight: 600; color: var(--color-danger); border: 1px solid var(--color-danger); border-radius: var(--radius-pill); padding: 0 6px; line-height: 1.5; }
.fail-impact { display: flex; flex-direction: column; gap: 2px; font-size: 0.75rem; color: var(--color-text-muted); line-height: 1.45; }
.fail-impact strong { color: var(--color-text); font-weight: 500; }
.fail-impact__sub { font-size: 0.6875rem; color: var(--color-text-subtle); }
.fail-action { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.suggestion-pill { display: inline-flex; align-items: center; justify-content: center; gap: 6px; padding: 6px 8px; border-radius: var(--radius-md); border: 1px solid var(--color-accent); background: var(--color-accent-soft); color: var(--color-accent-text); font-size: 0.75rem; font-weight: 500; line-height: 1.3; text-align: center; }
.suggestion-note { font-size: 0.6875rem; color: var(--color-text-subtle); line-height: 1.4; padding: 0 2px; }
.suggestion-note--accent { color: var(--color-accent-text); }
.glance-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.glance-col { min-width: 0; padding: 12px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); }
.glance-col h3 { display: flex; align-items: center; gap: 6px; margin: 0 0 8px; font-size: 0.6875rem; font-weight: 500; letter-spacing: 0.05em; text-transform: uppercase; color: var(--color-text-subtle); line-height: 1.3; }
.glance-dot { width: 7px; height: 7px; border-radius: var(--radius-pill); flex: 0 0 7px; background: var(--color-text-subtle); }
.glance-dot--success { background: var(--color-success); }
.glance-dot--danger { background: var(--color-danger); }
.glance-dot--accent { background: var(--color-accent); }
.glance-dot--info { background: var(--color-info); }
.glance-list { display: flex; flex-direction: column; gap: 6px; }
.glance-list li { display: flex; flex-direction: column; gap: 2px; }
.glance-item-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.glance-item-head code { font-family: var(--font-mono); font-size: 0.75rem; font-weight: 600; color: var(--color-heading); }
.glance-item-head .badge { padding: 1px 7px; font-size: 0.625rem; border-width: 1px; }
.glance-sub { font-size: 0.6875rem; color: var(--color-text-subtle); line-height: 1.4; }
.glance-empty { margin: 0; font-size: 0.75rem; color: var(--color-text-subtle); line-height: 1.45; }
.glance-total { margin: 8px 0 0; padding-top: 6px; border-top: 1px solid var(--color-border); font-size: 0.6875rem; color: var(--color-text-muted); }
.glance-total strong { color: var(--color-text); font-weight: 500; }
.glance-foot { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-top: 10px; font-size: 0.75rem; color: var(--color-text-subtle); flex-wrap: wrap; }
.pending-list { display: flex; flex-direction: column; gap: 8px; }
.pending-list li { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: var(--radius-md); background: var(--color-surface-2); border-left: 3px solid var(--color-accent); flex-wrap: wrap; }
.pending-main { display: flex; flex-direction: column; flex: 1; min-width: 180px; }
.pending-main code { font-family: var(--font-mono); font-weight: 600; }
.pending-main span { font-size: 0.75rem; }
.pending-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.pending-input { width: 120px; min-height: 36px; padding: 6px 10px; }
.pending-error { flex-basis: 100%; margin: 0; color: var(--color-danger); font-size: 0.75rem; }
.term { font-size: 0.6875rem; }
.empty { color: var(--color-text-subtle); font-size: 0.8125rem; text-align: center; padding: 20px; }
.why-card h2 { font-size: 1rem; margin-bottom: 6px; }
.why-card p { font-size: 0.8125rem; }
.why-links { display: flex; gap: 8px; margin-top: 12px; flex-wrap: wrap; }
@media (max-width: 1300px) {
  .failed-row { grid-template-columns: 1fr; gap: 8px; }
  .glance-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 1100px) { .profile-grid { grid-template-columns: 1fr; } }
@media (max-width: 520px) { .glance-grid { grid-template-columns: 1fr; } }
</style>
