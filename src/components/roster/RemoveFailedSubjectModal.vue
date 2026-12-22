<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useAcademicReviewStore } from '@/stores/academicReview'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import { reviewListTypeLabel } from '@/lib/academicReview'
import { normalizeCode } from '@/lib/prospectusCommon'
import {
  applyFailedSubjectSelection,
  failedSubjectCodesForStudent,
} from '@/lib/studentFailures'
import type { Student } from '@/types'

const props = defineProps<{
  open: boolean
  student: Student | null
  courseCode: string
  courseTitle: string
}>()
const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'removed', payload: { student: Student; courseCode: string; deletedStudent?: boolean }): void
}>()

const auth = useAuthStore()
const curriculum = useCurriculumStore()
const review = useAcademicReviewStore()
const settings = useSettingsStore()

const saving = ref(false)
const error = ref('')

const affectedActiveLists = computed(() => {
  const student = props.student
  if (!student || !props.courseCode) return []
  const normalized = normalizeCode(props.courseCode)
  return review.lists.filter((list) =>
    list.status !== 'CLOSED'
    && normalizeCode(list.courseCode) === normalized
    && list.students.some((entry) => entry.studentId === student.studentId && entry.status !== 'REMOVED'),
  )
})
const affectedListSummary = computed(() => affectedActiveLists.value
  .map((list) => `${reviewListTypeLabel(list)} ${list.courseCode} (${list.term})`)
  .join(', '))

const removalPlan = computed(() => {
  const student = props.student
  if (!student || !props.courseCode) return null
  const currentFailed = failedSubjectCodesForStudent(student)
  if (!currentFailed.includes(props.courseCode)) return null
  const selectedCodes = currentFailed.filter((code) => code !== props.courseCode)
  const versionCourses = curriculum.courses.filter((course) =>
    course.curriculumVersionId === student.curriculumVersionId,
  )
  const result = applyFailedSubjectSelection({
    student,
    selectedCodes,
    courses: versionCourses,
    currentTerm: settings.settings.defaultTerm,
    currentAcademicYear: settings.settings.currentAcademicYear,
  })
  return { result, willDeleteStudent: result.grades.length === 0 }
})
const removesLastGrade = computed(() => removalPlan.value?.willDeleteStudent === true)

watch(
  [() => props.open, () => props.student?.studentId, () => props.courseCode],
  ([open]) => {
    if (!open) return
    saving.value = false
    error.value = ''
  },
  { immediate: true },
)

function close() {
  if (saving.value) return
  emit('update:open', false)
}

async function confirmRemove() {
  const student = props.student
  const plan = removalPlan.value
  if (!student || !props.courseCode || saving.value) return
  error.value = ''
  if (!plan) {
    error.value = 'This subject is no longer marked as failed for this student.'
    return
  }
  if (!plan.result.changed) {
    emit('update:open', false)
    return
  }
  saving.value = true
  try {
    const actorId = auth.user?.uid ?? 'admin'
    if (plan.willDeleteStudent) {
      await curriculum.deleteStudent(student.studentId, actorId)
      emit('removed', { student, courseCode: props.courseCode, deletedStudent: true })
      emit('update:open', false)
      return
    }
    const reviewUpdates = review.buildCourseRemovalUpdates({
      studentId: student.studentId,
      courseCodes: [props.courseCode],
      actorId,
    })
    await curriculum.updateStudent(student.studentId, {
      grades: plan.result.grades,
      gpa: plan.result.gpa,
      earnedUnits: plan.result.earnedUnits,
      standing: plan.result.standing,
      standingOverride: plan.result.standingOverride,
    }, reviewUpdates)
    emit('removed', { student, courseCode: props.courseCode })
    emit('update:open', false)
  } catch (cause) {
    error.value = (cause as Error).message || 'Could not remove this failed subject.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="modal-backdrop" @click.self="close">
        <div class="modal card" role="dialog" aria-modal="true" :aria-label="removesLastGrade ? 'Remove last failed subject and delete student' : 'Remove failed subject'">
          <header class="modal__head">
            <div>
              <h2>{{ removesLastGrade ? 'Remove last grade and delete student?' : 'Remove failed subject?' }}</h2>
              <p class="text-muted">
                {{ removesLastGrade
                  ? 'The student has no other grade records remaining.'
                  : 'Correct a mistaken or outdated failure record.' }}
              </p>
            </div>
            <button class="icon-btn" type="button" aria-label="Close" @click="close"><AppIcon name="x" :size="18" /></button>
          </header>

          <div class="body">
            <div class="warning-box">
              <AppIcon name="alert" :size="18" />
              <div>
                <strong v-if="removesLastGrade">
                  Remove {{ courseCode }} — {{ courseTitle }} and delete {{ student?.name ?? 'this student' }} ({{ student?.studentId }})?
                </strong>
                <strong v-else>
                  Remove {{ courseCode }} — {{ courseTitle }} from {{ student?.name ?? 'this student' }}’s failed subjects?
                </strong>
                <p v-if="removesLastGrade">
                  This is the student’s last grade record. Confirming will remove the failing/INC attempt and delete
                  the student from All students and Realtime Database, including academic review memberships.
                  This cannot be undone.
                </p>
                <p v-else>
                  This removes the failing/INC attempt for this course from the student’s grades and recalculates standing,
                  earned units, blocked subjects, and the catch-up plan. The student record is not deleted.
                </p>
              </div>
            </div>
            <div v-if="affectedActiveLists.length" class="list-warning">
              <AppIcon name="info" :size="16" />
              <p v-if="removesLastGrade">
                The student will also be removed from active review list(s): <strong>{{ affectedListSummary }}</strong>.
              </p>
              <p v-else>
                This student is also in active review list(s): <strong>{{ affectedListSummary }}</strong>.
                Confirming will reopen any non-draft list(s) and mark the student <strong>Removed</strong> from them so review data stays consistent.
              </p>
            </div>
            <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>
          </div>

          <footer class="modal__foot">
            <button class="btn btn--secondary" type="button" :disabled="saving" @click="close">Cancel</button>
            <button class="btn btn--danger" type="button" :disabled="saving" @click="confirmRemove">
              <AppIcon name="trash" :size="15" />
              {{ saving
                ? (removesLastGrade ? 'Deleting…' : 'Removing…')
                : (removesLastGrade ? 'Remove & delete student' : 'Remove failed subject') }}
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop { position: fixed; inset: 0; z-index: 170; display: grid; place-items: center; background: rgba(5, 8, 10, 0.72); backdrop-filter: blur(4px); padding: 16px; }
.modal { width: min(560px, 100%); max-height: 90vh; overflow-y: auto; padding: 24px; }
.modal__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--color-border); }
.modal__head h2 { font-size: 1.0625rem; }
.modal__head p { font-size: 0.75rem; margin-top: 2px; }
.body { display: flex; flex-direction: column; gap: 12px; padding: 18px 0 4px; }
.warning-box { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border-radius: var(--radius-md); background: var(--color-danger-soft); border: 1px solid var(--color-danger); color: var(--color-danger); }
.warning-box > svg { flex: 0 0 auto; margin-top: 1px; }
.warning-box strong { display: block; font-size: 0.8125rem; line-height: 1.45; }
.warning-box p { margin-top: 5px; font-size: 0.75rem; color: var(--color-text); line-height: 1.5; }
.list-warning { display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border-strong); color: var(--color-text-muted); font-size: 0.75rem; line-height: 1.5; }
.list-warning > svg { flex: 0 0 auto; margin-top: 1px; color: var(--color-accent-text); }
.list-warning p { margin: 0; }
.list-warning strong { color: var(--color-heading); font-weight: 500; }
.error { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--color-danger); font-size: 0.8125rem; }
.modal__foot { display: flex; justify-content: flex-end; gap: 10px; padding-top: 16px; margin-top: 14px; border-top: 1px solid var(--color-border); flex-wrap: wrap; }
.icon-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); }
</style>
