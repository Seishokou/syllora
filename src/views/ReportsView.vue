<script setup lang="ts">
import { computed } from 'vue'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import { useAcademicReviewStore } from '@/stores/academicReview'
import { useAuthStore } from '@/stores/auth'
import { isFailed, latestAttempts } from '@/lib/standing'
import {
  yearLevelFromEntry,
  yearLevelLabel,
  type YearLevel,
} from '@/lib/academic'
import { reviewStatusLabel, reviewStudentCounts } from '@/lib/academicReview'
import { studentSignals } from '@/lib/studentSignals'
import type { AcademicReviewList } from '@/types'

const curriculum = useCurriculumStore()
const settings = useSettingsStore()
const academicReview = useAcademicReviewStore()
const auth = useAuthStore()

const openReviewLists = computed(() => academicReview.openLists)

function reviewCounts(list: AcademicReviewList) {
  return reviewStudentCounts(list)
}

function csvCell(value: string | number): string {
  const text = String(value)
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function exportCsv() {
  const columns = [
    'student_id',
    'name',
    'curriculum',
    'year_level',
    'standing',
    'failed_count',
    'next_blocked_count',
    'total_blocked_count',
    ...(auth.isAdmin ? [
      'review_list_count',
      'review_tutorial_count',
    ] : []),
  ]
  const header = `${columns.join(',')}\n`
  const rows = curriculum.students.map((s) => {
    const courses = curriculum.courses.filter((course) => course.curriculumVersionId === s.curriculumVersionId)
    const signals = studentSignals(
      s,
      courses,
      settings.settings.currentAcademicYear,
      settings.settings.defaultTerm,
    )
    const reviewListsFor = auth.isAdmin
      ? academicReview.lists.filter((list) =>
        list.status !== 'CLOSED'
        && list.students.some((entry) => entry.studentId === s.studentId && entry.status !== 'REMOVED'),
      )
      : []
    return [
      s.studentId,
      s.name,
      curriculum.versions.find((v) => v.id === s.curriculumVersionId)?.code ?? s.curriculumVersionId,
      yearLevelLabel(yearLevelFromEntry(s.entryYear, settings.settings.currentAcademicYear)),
      s.standing,
      signals.failedCount,
      signals.nextBlockedCount,
      signals.totalBlockedCount,
      ...(auth.isAdmin ? [
        reviewListsFor.length,
        reviewListsFor.filter((list) => list.tutorialGroup).length,
      ] : []),
    ].map(csvCell).join(',')
  }).join('\n')
  const blob = new Blob([header + rows], { type: 'text/csv' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'syllora-cohort-report.csv'
  link.click()
  URL.revokeObjectURL(link.href)
}

const failures = computed(() => {
  const map = new Map<string, number>()
  curriculum.students.forEach((s) => latestAttempts(s.grades).filter(isFailed).forEach((g) => map.set(g.courseCode, (map.get(g.courseCode) ?? 0) + 1)))
  return [...map.entries()].sort((a, b) => b[1] - a[1])
})
const maxFail = computed(() => Math.max(...failures.value.map((f) => f[1]), 1))
const yearLevels = computed(() => {
  const map = new Map<string, { total: number; irregular: number }>()
  curriculum.students.forEach((s) => {
    const level = yearLevelFromEntry(s.entryYear, settings.settings.currentAcademicYear)
    const key = String(level)
    if (!map.has(key)) map.set(key, { total: 0, irregular: 0 })
    const entry = map.get(key)!
    entry.total++
    if (s.standing === 'Irregular') entry.irregular++
  })
  return [...map.entries()]
    .map(([key, value]) => [yearLevelLabel(Number(key) as YearLevel), value] as const)
    .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
})
</script>

<template>
  <div>
    <PageHeader eyebrow="Analytics" title="Reports" subtitle="Failure hotspots, irregularity rates, and academic review lists.">
      <template #actions><button class="btn btn--primary" @click="exportCsv"><AppIcon name="download" :size="16" /> Export CSV</button></template>
    </PageHeader>

    <div class="report-grid">
      <section class="card">
        <h2>Failure hotspots by course</h2>
        <p class="text-muted">Count of 5.00 grades across the cohort</p>
        <ul class="bars">
          <li v-for="[code, count] in failures" :key="code"><code>{{ code }}</code>
            <div class="bar"><div :style="{ width: `${(count / maxFail) * 100}%` }" /></div><strong>{{ count }}</strong></li>
          <li v-if="!failures.length" class="text-subtle">No failures recorded.</li>
        </ul>
      </section>

      <section class="card">
        <h2>Irregularity rate by year level</h2>
        <p class="text-muted">Share of irregular students by year level</p>
        <ul class="bars">
          <li v-for="[year, stat] in yearLevels" :key="year"><code>{{ year }}</code>
            <div class="bar bar--irregular"><div :style="{ width: `${(stat.irregular / stat.total) * 100}%` }" /></div>
            <strong>{{ Math.round((stat.irregular / stat.total) * 100) }}%</strong></li>
        </ul>
      </section>

      <section v-if="auth.isAdmin" class="card">
        <h2>Open academic review lists</h2>
        <p class="text-muted">Draft and approved review lists</p>
        <ul class="demand">
          <li v-for="list in openReviewLists" :key="list.id">
            <code>{{ list.courseCode }}</code>
            <span class="text-muted">{{ list.term }}</span>
            <strong class="text-accent">{{ reviewCounts(list).confirmed }} confirmed</strong>
            <span class="badge" :class="list.status === 'APPROVED' ? 'badge--success' : 'badge--muted'">{{ reviewStatusLabel(list.status) }}</span>
          </li>
          <li v-if="!openReviewLists.length" class="text-subtle">No open academic review lists.</li>
        </ul>
      </section>
    </div>
  </div>
</template>

<style scoped>
.report-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 20px; }
.card h2 { font-size: 1rem; }
.card > p { font-size: 0.75rem; margin-bottom: 20px; }
.bars, .demand { display: flex; flex-direction: column; gap: 14px; }
.bars li { display: grid; grid-template-columns: 76px 1fr 32px; align-items: center; gap: 10px; font-size: 0.8125rem; }
.bars code, .demand code { font-family: var(--font-mono); }
.bars strong { text-align: right; }
.bar { height: 8px; background: var(--color-surface-muted); border-radius: var(--radius-pill); overflow: hidden; }
.bar div { height: 100%; background: var(--color-danger); border-radius: var(--radius-pill); }
.bar--mint div { background: var(--color-accent); }
.bar--irregular div { background: var(--color-danger); }
.demand li { display: flex; align-items: center; gap: 10px; font-size: 0.8125rem; }
.demand strong { margin-left: auto; }
</style>
