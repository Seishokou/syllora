<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import StatCard from '@/components/ui/StatCard.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { useAcademicReviewStore } from '@/stores/academicReview'
import { useSettingsStore } from '@/stores/settings'
import { isFailed, latestAttempts } from '@/lib/standing'
import { reviewListTypeLabel, reviewStatusLabel, reviewStudentCounts } from '@/lib/academicReview'
import { isOverstaying, yearLevelFromEntry, yearLevelLabel, type YearLevel } from '@/lib/academic'
import { studentSignals } from '@/lib/studentSignals'
import type { AcademicReviewList } from '@/types'

const router = useRouter()
const auth = useAuthStore()
const curriculum = useCurriculumStore()
const academicReview = useAcademicReviewStore()
const settings = useSettingsStore()

onMounted(() => {
  if (auth.isAdmin) academicReview.listen()
})

// Display label from the configured academic year (en dash for readability).
const academicYearLabel = computed(() => settings.settings.currentAcademicYear.replace('-', '–'))

const students = computed(() => curriculum.students)
const irregular = computed(() => students.value.filter((s) => s.standing === 'Irregular'))
const openReviewLists = computed(() => academicReview.openLists)
const approvedReviewLists = computed(() => academicReview.approvedLists)
const tutorialGroups = computed(() => academicReview.tutorialGroups)

function reviewCounts(list: AcademicReviewList) {
  return reviewStudentCounts(list)
}

const hotspots = computed(() => {
  const map = new Map<string, number>()
  students.value.forEach((s) => latestAttempts(s.grades).filter(isFailed).forEach((g) => map.set(g.courseCode, (map.get(g.courseCode) ?? 0) + 1)))
  return [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
})
const maxHotspot = computed(() => Math.max(...hotspots.value.map((h) => h[1]), 1))

const yearLevels: YearLevel[] = [1, 2, 3, 4]

const yearStats = computed(() => {
  const map = new Map<YearLevel, { total: number; irregular: number }>()
  for (const level of yearLevels) map.set(level, { total: 0, irregular: 0 })
  students.value.forEach((student) => {
    const level = yearLevelFromEntry(student.entryYear, settings.settings.currentAcademicYear)
    const entry = map.get(level)!
    entry.total += 1
    if (student.standing === 'Irregular') entry.irregular += 1
  })
  return yearLevels.map((level) => ({
    level,
    ...map.get(level)!,
  }))
})

const yearTotals = computed(() => yearStats.value.reduce(
  (totals, entry) => ({
    irregular: totals.irregular + entry.irregular,
    total: totals.total + entry.total,
  }),
  { irregular: 0, total: 0 },
))

const overstayingCount = computed(() => students.value.filter((student) =>
  isOverstaying(student.entryYear, settings.settings.currentAcademicYear),
).length)

function sharePercent(irregular: number, total: number): string {
  return total ? `${Math.round((irregular / total) * 100)}%` : '0%'
}

const attentionStudents = computed(() => students.value
  .filter((student) => student.standing === 'Irregular')
  .map((student) => {
    const courses = curriculum.coursesByVersionId.get(student.curriculumVersionId) ?? []
    return {
      student,
      signals: studentSignals(
        student,
        courses,
        settings.settings.currentAcademicYear,
        settings.settings.defaultTerm,
      ),
    }
  })
  .sort((a, b) =>
    (b.signals.nextBlockedCount - a.signals.nextBlockedCount)
    || (b.signals.totalBlockedCount - a.signals.totalBlockedCount)
    || (b.signals.failedCount - a.signals.failedCount)
    || a.student.studentId.localeCompare(b.student.studentId),
  ),
)

const firstName = computed(() => auth.profile?.displayName?.split(' ')[0] || 'there')

function go(name: string) { router.push({ name }) }
</script>

<template>
  <div>
    <PageHeader
      :eyebrow="auth.isStudent ? 'Student portal' : 'Cohort overview'"
      :title="`Welcome back, ${firstName}`"
      :subtitle="auth.isStudent ? 'Your academic standing and next steps at a glance.' : `Live academic evaluation for AY ${academicYearLabel}.`"
    >
      <template #actions>
        <button v-if="auth.isAdmin" class="btn btn--secondary" @click="go('reports')"><AppIcon name="download" :size="16" /> Export summary</button>
        <button v-if="auth.isAdmin" class="btn btn--primary" @click="go('curriculums')"><AppIcon name="plus" :size="16" /> Manage curriculum</button>
      </template>
    </PageHeader>

    <div class="stats">
      <StatCard label="Total students" :value="students.length" :hint="`AY ${academicYearLabel} cohort · all tracked students`" icon="users" accent="amber" />
      <StatCard label="Irregular standings" :value="irregular.length" hint="with unresolved 5.00" icon="alert" accent="orange" />
      <StatCard v-if="auth.isAdmin" label="Open review lists" :value="openReviewLists.length" :hint="`${approvedReviewLists.length} approved`" icon="file" accent="blue" />
    </div>

    <div class="grid-main">
      <section class="card panel">
        <header class="panel__head">
          <div><h2>Failure hotspots</h2><p class="text-muted">Courses with the most 5.00 grades this cohort</p></div>
          <button class="btn btn--ghost btn--sm" @click="go('reports')">View report <AppIcon name="arrowRight" :size="14" /></button>
        </header>
        <TransitionGroup name="list" tag="ul" class="hotspots">
          <li v-for="(item, index) in hotspots" :key="item[0]" class="hotspot">
            <span class="hotspot__rank">{{ String(index + 1).padStart(2, '0') }}</span>
            <div class="hotspot__body">
              <div class="hotspot__meta"><code>{{ item[0] }}</code><span class="text-muted">{{ item[1] }} failed</span></div>
              <div class="bar"><div class="bar__fill" :style="{ width: `${(item[1] / maxHotspot) * 100}%` }" /></div>
            </div>
          </li>
          <li v-if="!hotspots.length" class="empty">No failure data recorded.</li>
        </TransitionGroup>
      </section>

      <section class="card panel">
        <header class="panel__head"><div><h2>Irregularity by year level</h2><p class="text-muted">Count of irregular students per year level.</p></div></header>
        <table class="year-table">
          <thead>
            <tr>
              <th scope="col">Year level</th>
              <th scope="col">Irregular</th>
              <th scope="col">Total</th>
              <th scope="col">Share</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="entry in yearStats" :key="entry.level">
              <td><code>{{ yearLevelLabel(entry.level) }}</code></td>
              <td class="num">{{ entry.irregular }}</td>
              <td class="num text-subtle">{{ entry.total }}</td>
              <td class="num share">{{ sharePercent(entry.irregular, entry.total) }}</td>
            </tr>
            <tr class="year-total">
              <td>Total</td>
              <td class="num">{{ yearTotals.irregular }}</td>
              <td class="num">{{ yearTotals.total }}</td>
              <td class="num share">{{ sharePercent(yearTotals.irregular, yearTotals.total) }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="overstayingCount" class="year-table__hint">
          Includes {{ overstayingCount }} overstaying student{{ overstayingCount === 1 ? '' : 's' }} counted under 4th year.
        </p>
      </section>
    </div>

    <div class="grid-main">
      <section class="card panel attention">
        <header class="panel__head"><div><h2>Needs attention</h2><p class="text-muted">Irregular students with the most blocked subjects</p></div>
          <button class="btn btn--ghost btn--sm" @click="go('roster')">Open roster <AppIcon name="arrowRight" :size="14" /></button>
        </header>
        <ul class="attention-list">
          <li v-for="entry in attentionStudents.slice(0, 4)" :key="entry.student.studentId">
            <span class="badge badge--danger"><AppIcon name="alert" :size="12" /> Irregular</span>
            <div>
              <strong>{{ entry.student.name }}</strong>
              <small class="text-muted mono">{{ entry.student.studentId }}</small>
              <small
                class="text-muted"
                :title="`${entry.signals.nextBlockedCount} blocked next semester; ${entry.signals.totalBlockedCount} blocked overall.`"
              >
                {{ entry.signals.failedCount }} failed<template v-if="curriculum.courses.length && entry.signals.nextTerm"> · {{ entry.signals.nextBlockedCount }} blocked next sem</template>
              </small>
              <small
                v-if="curriculum.courses.length && entry.signals.totalBlockedCount"
                class="text-muted"
                :title="`${entry.signals.nextBlockedCount} blocked next semester; ${entry.signals.totalBlockedCount} blocked overall.`"
              >
                {{ entry.signals.totalBlockedCount }} blocked overall
              </small>
            </div>
            <button class="btn btn--ghost btn--sm" @click="router.push({ name: 'roster', params: { studentId: entry.student.studentId } })">Review <AppIcon name="chevronRight" :size="14" /></button>
          </li>
          <li v-if="auth.isAdmin" v-for="list in openReviewLists.slice(0, 3)" :key="list.id">
            <span class="badge badge--accent"><AppIcon name="file" :size="12" /> {{ reviewListTypeLabel(list) }}</span>
            <div>
              <strong>{{ list.courseCode }}</strong>
              <small class="text-muted">{{ reviewCounts(list).confirmed }} confirmed · {{ list.term }}</small>
            </div>
            <button class="btn btn--ghost btn--sm" @click="router.push({ name: 'petitions' })">Review <AppIcon name="chevronRight" :size="14" /></button>
          </li>
          <li v-if="!irregular.length && (!auth.isAdmin || !openReviewLists.length)" class="empty">Nothing needs attention right now.</li>
        </ul>
      </section>

      <section v-if="auth.isAdmin" class="card panel">
        <header class="panel__head"><div><h2>Tutorial groups</h2><p class="text-muted">Failed-subject retakes delivered as tutorial sections</p></div>
          <button class="btn btn--ghost btn--sm" @click="go('petitions')">Open academic review <AppIcon name="arrowRight" :size="14" /></button>
        </header>
        <ul v-if="tutorialGroups.length" class="demand">
          <li v-for="list in tutorialGroups.slice(0, 4)" :key="list.id" class="demand-row">
            <code>{{ list.courseCode }}</code>
            <span class="demand-row__term text-muted" :title="list.term">{{ list.term }}</span>
            <strong class="demand-row__count text-accent">{{ reviewCounts(list).confirmed }} confirmed</strong>
            <span
              class="badge demand-row__status"
              :class="list.status === 'APPROVED' ? 'badge--success' : list.status === 'SCHEDULED' ? 'badge--accent' : 'badge--muted'"
            >{{ reviewStatusLabel(list.status) }}</span>
          </li>
        </ul>
        <p v-else class="empty">No tutorial groups yet. Flag a retake list in Academic Review.</p>
      </section>

      <section class="card panel">
        <header class="panel__head"><div><h2>Quick actions</h2><p class="text-muted">Common workflows</p></div></header>
        <div class="quick">
          <button class="quick__item" @click="go('roster')"><span class="quick__icon quick__icon--amber"><AppIcon name="users" :size="18" /></span><span><strong>Analyze students</strong><small>Run cohort-wide standing evaluation</small></span><AppIcon name="chevronRight" :size="16" /></button>
          <button class="quick__item" @click="router.push('/curriculums?view=prospectus')"><span class="quick__icon quick__icon--mint"><AppIcon name="book" :size="18" /></span><span><strong>View prospectus</strong><small>Browse the subject matrix by year</small></span><AppIcon name="chevronRight" :size="16" /></button>
          <button v-if="auth.isAdmin" class="quick__item" @click="go('petitions')"><span class="quick__icon quick__icon--orange"><AppIcon name="file" :size="18" /></span><span><strong>Academic review</strong><small>Requested-to-open and tutorial lists</small></span><AppIcon name="chevronRight" :size="16" /></button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 16px; margin-bottom: 20px; }
.grid-main { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 20px; margin-bottom: 20px; }
.panel__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
.panel__head > div { min-width: 0; }
.panel__head .btn { flex: 0 0 auto; white-space: nowrap; }
.panel__head h2 { font-size: 1rem; }
.panel__head p { font-size: 0.75rem; margin-top: 2px; }
.hotspots, .demand { display: flex; flex-direction: column; gap: 14px; }
.hotspot { display: flex; gap: 12px; align-items: center; }
.hotspot__rank { font-family: var(--font-mono); font-size: 0.75rem; color: var(--color-text-subtle); }
.hotspot__body { flex: 1; }
.hotspot__meta { display: flex; justify-content: space-between; font-size: 0.8125rem; margin-bottom: 6px; }
.hotspot__meta code { font-family: var(--font-mono); color: var(--color-heading); }
.hotspot__meta span { font-size: 0.75rem; }
.bar { height: 6px; border-radius: var(--radius-pill); background: var(--color-surface-muted); overflow: hidden; }
.bar__fill { height: 100%; border-radius: var(--radius-pill); background: linear-gradient(90deg, var(--color-danger), var(--color-accent)); transition: width var(--dur-page) var(--ease); }
.bar--mint .bar__fill { background: var(--color-success); }
.bar--met .bar__fill { background: var(--color-success); }
.year-table { width: 100%; border-collapse: collapse; font-size: 0.8125rem; }
.year-table th { padding: 0 0 8px; text-align: left; color: var(--color-text-subtle); font-size: 0.6875rem; font-weight: 500; letter-spacing: 0.05em; text-transform: uppercase; border-bottom: 1px solid var(--color-border); }
.year-table th:not(:first-child), .year-table td:not(:first-child) { text-align: right; }
.year-table td { padding: 9px 0; border-bottom: 1px solid var(--color-border); }
.year-table code { font-family: var(--font-mono); color: var(--color-text-muted); }
.year-table .num { font-variant-numeric: tabular-nums; white-space: nowrap; }
.year-table .share { color: var(--color-accent-text); }
.year-table .year-total td { padding-top: 11px; border-bottom: 0; border-top: 1px solid var(--color-border-strong); color: var(--color-heading); font-weight: 600; }
.year-table .year-total td:first-child { color: var(--color-heading); }
.year-table__hint { margin-top: 10px; font-size: 0.6875rem; color: var(--color-text-subtle); }
.demand-row { display: grid; grid-template-columns: 76px minmax(0, 1fr) auto auto; grid-template-areas: 'code term count status'; align-items: center; gap: 12px; font-size: 0.8125rem; }
.demand-row code { grid-area: code; font-family: var(--font-mono); white-space: nowrap; }
.demand-row__term { grid-area: term; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.demand-row strong { text-align: right; font-variant-numeric: tabular-nums; }
.demand-row__count { grid-area: count; white-space: nowrap; }
.demand-row__status { grid-area: status; justify-self: end; white-space: nowrap; }
.quick { display: flex; flex-direction: column; gap: 8px; }
.quick__item { width: 100%; display: flex; align-items: center; gap: 12px; padding: 10px; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: var(--color-surface-2); color: var(--color-text-muted); text-align: left; transition: transform 180ms var(--ease), border-color 180ms var(--ease), color 180ms var(--ease); }
.quick__item:hover { border-color: var(--color-accent); color: var(--color-text); transform: translateY(-2px); }
.quick__item:active { transform: translateY(0) scale(0.98); }
.quick__item > span:nth-child(2) { display: flex; flex-direction: column; flex: 1; }
.quick__item strong { font-size: 0.8125rem; color: var(--color-heading); font-weight: 500; }
.quick__item small { font-size: 0.6875rem; }
.quick__icon { width: 34px; height: 34px; display: grid; place-items: center; border-radius: var(--radius-md); }
.quick__icon--amber { background: var(--color-accent-soft); color: var(--color-accent-text); }
.quick__icon--mint { background: var(--color-success-soft); color: var(--color-success); }
.quick__icon--orange { background: var(--color-danger-soft); color: var(--color-danger); }
.attention-list { display: flex; flex-direction: column; gap: 8px; }
.attention-list li { display: flex; align-items: center; gap: 12px; padding: 9px 10px; border-radius: var(--radius-md); background: var(--color-surface-2); }
.attention-list li > div { display: flex; flex-direction: column; flex: 1; }
.attention-list strong { font-size: 0.8125rem; }
.attention-list small { font-size: 0.6875rem; }
.empty { color: var(--color-text-subtle); font-size: 0.8125rem; }
@media (max-width: 1100px) { .stats { grid-template-columns: repeat(2, 1fr); } .grid-main { grid-template-columns: 1fr; } }
@media (max-width: 900px) {
  .panel__head { flex-wrap: wrap; }
  .panel__head .btn { margin-left: auto; }
  .demand-row {
    grid-template-columns: 68px minmax(0, 1fr) auto;
    grid-template-areas: 'code count status' 'code term term';
    row-gap: 6px;
    column-gap: 10px;
  }
}
@media (max-width: 560px) {
  .demand-row { column-gap: 8px; font-size: 0.75rem; }
}
</style>
