<script setup lang="ts">
import { computed, toRef } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { courseTypeShortLabel } from '@/lib/placement'
import type { Course, Student } from '@/types'
import { useStudentAdvisor } from '@/composables/useStudentAdvisor'

const props = defineProps<{
  student: Student
  courses: Course[]
  currentAcademicYear: string
  currentTerm: string
  canReview?: boolean
}>()
const emit = defineEmits<{
  (e: 'review', payload: { code: string; type: 'requested' | 'tutorial'; semester?: 1 | 2 | 3 }): void
}>()

const {
  unitLimit,
  failedCodes,
  retakes,
  blockedCourses,
  nextBlockedCourses,
  nextTerm,
  nextUnlockedCourses,
  recommendedLoad,
  summerTerm,
  summerUnitLimit,
  summerLoad,
} = useStudentAdvisor(
  toRef(props, 'student'),
  toRef(props, 'courses'),
  toRef(props, 'currentAcademicYear'),
  toRef(props, 'currentTerm'),
)

const hasGrades = computed(() => props.student.grades.length > 0)
</script>

<template>
  <div class="catchup">
    <header class="panel-head">
      <div>
        <h2>Recommended catch-up plan</h2>
        <p class="text-muted">Immediate next semester first; summer retakes are suggested separately.</p>
      </div>
      <span v-if="!hasGrades" class="badge badge--muted"><AppIcon name="info" :size="12" /> No grades</span>
      <span v-else-if="failedCodes.length" class="badge badge--danger"><AppIcon name="alert" :size="12" /> {{ failedCodes.length }} failed / INC</span>
      <span v-else class="badge badge--success"><AppIcon name="check" :size="12" /> On track</span>
    </header>

    <p v-if="!courses.length" class="text-subtle">Course catalog unavailable in this session; blocked and unlocked subjects need Realtime Database course data.</p>

    <div v-if="!hasGrades" class="notice-info">
      <AppIcon name="info" :size="18" />
      <div><strong>No grades recorded yet.</strong><span>Catch-up analysis will populate after grades are added.</span></div>
    </div>
    <div v-else-if="!failedCodes.length" class="notice-success">
      <AppIcon name="check" :size="18" />
      <div><strong>No catch-up needed.</strong><span>No failing or INC grades were found on the latest attempts. You can load upcoming subjects normally.</span></div>
    </div>

    <template v-if="hasGrades">
    <div class="flow">
      <section class="flow-col flow-col--danger">
        <h3><span class="flow-dot flow-dot--danger" /> Retake priority <span class="count">{{ retakes.length }}</span></h3>
        <ul v-if="retakes.length">
          <li v-for="item in retakes" :key="item.code" class="retake-item">
            <div class="retake-main">
              <code>{{ item.code }}</code>
              <span class="text-muted">{{ item.title }}</span>
            </div>
            <div class="retake-meta">
              <span class="badge badge--danger">{{ typeof item.grade === 'number' ? item.grade.toFixed(2) : item.grade }}</span>
              <span class="text-subtle" :title="`${item.nextDownstream} blocked next semester; ${item.downstream} blocked overall`">
                {{ item.nextDownstream }} blocked next sem · {{ item.downstream }} blocked overall
              </span>
              <button v-if="canReview" class="btn btn--ghost btn--sm" @click="emit('review', { code: item.code, type: 'tutorial' })">Review</button>
            </div>
          </li>
        </ul>
        <p v-else class="text-subtle">None</p>
      </section>

      <AppIcon name="arrowRight" :size="18" class="flow-arrow" />

      <section class="flow-col flow-col--accent">
        <h3><span class="flow-dot flow-dot--accent" /> Blocked next semester <span class="count">{{ nextBlockedCourses.length }}</span></h3>
        <p v-if="nextTerm" class="term-hint">{{ nextTerm.label }} · AY {{ nextTerm.academicYear }}</p>
        <ul v-if="nextBlockedCourses.length">
          <li v-for="item in nextBlockedCourses" :key="item.code">
            <code>{{ item.code }}</code>
            <span class="text-subtle">← {{ item.blockedBy.join(', ') }}</span>
          </li>
        </ul>
        <p v-else-if="!courses.length" class="text-subtle">Course catalog unavailable.</p>
        <p v-else-if="!nextTerm" class="text-subtle">No next semester in the 4-year plan.</p>
        <p v-else class="text-subtle">No blocked subjects next semester.</p>
        <p v-if="blockedCourses.length" class="subtle-line">{{ blockedCourses.length }} blocked overall across later semesters.</p>
      </section>

      <AppIcon name="arrowRight" :size="18" class="flow-arrow" />

      <section class="flow-col flow-col--mint">
        <h3><span class="flow-dot flow-dot--mint" /> Unlocked next semester <span class="count">{{ nextUnlockedCourses.length }}</span></h3>
        <p v-if="nextTerm" class="term-hint">{{ nextTerm.label }} · AY {{ nextTerm.academicYear }}</p>
        <ul v-if="nextUnlockedCourses.length">
          <li v-for="course in nextUnlockedCourses" :key="course.id">
            <code>{{ course.code }}</code>
            <span class="text-subtle">{{ course.units }}u · {{ courseTypeShortLabel(course.courseType) }}</span>
            <button v-if="canReview" class="link-btn" @click="emit('review', { code: course.code, type: 'requested' })">Review</button>
          </li>
        </ul>
        <p v-else-if="!courses.length" class="text-subtle">Course catalog unavailable.</p>
        <p v-else-if="!nextTerm" class="text-subtle">No next semester in the 4-year plan.</p>
        <p v-else class="text-subtle">None — retake failed prerequisites first.</p>
      </section>
    </div>

    <section class="card load-card">
      <header class="load-head">
        <div><h3>Suggested next load</h3><p class="text-muted">Retakes first, then next-semester unlocked subjects, up to {{ unitLimit }} units.</p></div>
        <div class="load-head__right">
          <strong class="load-total mono">{{ recommendedLoad.total }} units</strong>
        </div>
      </header>
      <ul v-if="recommendedLoad.items.length" class="load-list">
        <li v-for="item in recommendedLoad.items" :key="item.code">
          <span class="badge" :class="item.kind === 'retake' ? 'badge--danger' : 'badge--success'">{{ item.kind === 'retake' ? 'Retake' : 'New' }}</span>
          <code>{{ item.code }}</code>
          <span class="text-muted">{{ item.title }}</span>
          <strong class="mono">{{ item.units }}u</strong>
        </li>
      </ul>
      <p v-else class="empty">No courses available to recommend.</p>
    </section>

    <section v-if="summerTerm" class="card load-card summer-card">
      <header class="load-head">
        <div>
          <h3>Suggested summer catch-up load</h3>
          <p class="text-muted">{{ summerTerm.label }} · Retakes only · prioritized by blocked courses · up to {{ summerUnitLimit }} units.</p>
        </div>
        <div class="load-head__right">
          <span class="badge badge--accent">{{ summerTerm.label }}</span>
          <strong class="load-total mono">{{ summerLoad.total }} units</strong>
        </div>
      </header>
      <ul v-if="summerLoad.items.length" class="load-list">
        <li v-for="item in summerLoad.items" :key="item.code">
          <span class="badge badge--danger">Retake</span>
          <code>{{ item.code }}</code>
          <span class="text-muted">{{ item.title }}</span>
          <button
            v-if="canReview"
            class="btn btn--ghost btn--sm"
            type="button"
            @click="emit('review', { code: item.code, type: 'tutorial', semester: 3 })"
          >
            Review
          </button>
          <strong class="mono">{{ item.units }}u</strong>
        </li>
      </ul>
      <p v-else class="empty">No failed or INC subjects need a summer retake.</p>
    </section>
    </template>
  </div>
</template>

<style scoped>
.catchup { display: flex; flex-direction: column; gap: 16px; }
.panel-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.panel-head h2 { font-size: 1.0625rem; }
.panel-head p { font-size: 0.75rem; }
.notice-success { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-radius: var(--radius-lg); background: var(--color-success-soft); border: 1px solid var(--color-success); color: var(--color-success); }
.notice-success div { display: flex; flex-direction: column; }
.notice-success strong { font-size: 0.875rem; }
.notice-success span { font-size: 0.75rem; color: var(--color-text-muted); }
.notice-info { display: flex; align-items: center; gap: 12px; padding: 14px 18px; border-radius: var(--radius-lg); background: var(--color-accent-soft); border: 1px solid var(--color-accent); color: var(--color-accent-text); }
.notice-info div { display: flex; flex-direction: column; }
.notice-info strong { font-size: 0.875rem; }
.notice-info span { font-size: 0.75rem; color: var(--color-text-muted); }
.flow { display: grid; grid-template-columns: 1.2fr auto 1fr auto 1fr; gap: 12px; align-items: stretch; }
.flow-col { background: var(--color-surface-2); border: 1px solid var(--color-border); border-radius: var(--radius-md); padding: 14px; min-width: 0; }
.flow-col--danger { border-top: 3px solid var(--color-danger); }
.flow-col--accent { border-top: 3px solid var(--color-accent); }
.flow-col--mint { border-top: 3px solid var(--color-success); }
.flow-col h3 { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; margin-bottom: 8px; }
.term-hint { font-size: 0.6875rem; color: var(--color-accent-text); margin-bottom: 10px; }
.subtle-line { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--color-border); font-size: 0.6875rem; color: var(--color-text-subtle); }
.count { margin-left: auto; font-family: var(--font-mono); font-size: 0.6875rem; color: var(--color-text-subtle); }
.flow-dot { width: 7px; height: 7px; border-radius: var(--radius-pill); }
.flow-dot--danger { background: var(--color-danger); }
.flow-dot--accent { background: var(--color-accent); }
.flow-dot--mint { background: var(--color-success); }
.flow-col ul { display: flex; flex-direction: column; gap: 8px; }
.flow-col li { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 0.75rem; }
.flow-col code { font-family: var(--font-mono); }
.flow-col li span { font-size: 0.6875rem; }
.flow-arrow { color: var(--color-text-subtle); align-self: center; }
.retake-item { flex-direction: column !important; align-items: flex-start !important; gap: 6px !important; padding-bottom: 8px; border-bottom: 1px solid var(--color-border); }
.retake-item:last-child { border-bottom: 0; }
.retake-main { display: flex; flex-direction: column; }
.retake-main span { font-size: 0.6875rem; }
.retake-meta { display: flex; align-items: center; gap: 8px; width: 100%; }
.link-btn { border: 0; background: transparent; color: var(--color-accent-text); font-size: 0.6875rem; padding: 0; cursor: pointer; }
.link-btn:hover { text-decoration: underline; }
.retake-meta .btn { margin-left: auto; padding: 0 8px; min-height: 28px; }
.load-card { padding: 18px; }
.summer-card { border-top: 3px solid var(--color-accent); }
.load-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
.load-head__right { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; justify-content: flex-end; }
.load-head h3 { font-size: 0.9375rem; }
.load-head p { font-size: 0.75rem; }
.load-total { color: var(--color-accent-text); font-size: 1rem; }
.load-list { display: flex; flex-direction: column; gap: 6px; }
.load-list li { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: var(--radius-md); background: var(--color-surface-2); font-size: 0.8125rem; }
.load-list .text-muted { flex: 1; }
.load-list .btn { padding: 0 8px; min-height: 28px; }
.load-list strong { font-size: 0.8125rem; }
.empty { color: var(--color-text-subtle); font-size: 0.8125rem; text-align: center; padding: 20px; }
@media (max-width: 1100px) { .flow { grid-template-columns: 1fr; } .flow-arrow { transform: rotate(90deg); justify-self: center; } }
</style>
