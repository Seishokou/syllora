<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import FailedSubjectsPicker from '@/components/roster/FailedSubjectsPicker.vue'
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
import type { Course, Student } from '@/types'

const props = defineProps<{
  open: boolean
  student: Student | null
}>()
const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'saved', student: Student, options?: { deletedStudent?: boolean }): void
}>()

const auth = useAuthStore()
const curriculum = useCurriculumStore()
const review = useAcademicReviewStore()
const settings = useSettingsStore()

const selectedCodes = ref<string[]>([])
const saving = ref(false)
const error = ref('')

const curriculumCode = computed(() => {
  const student = props.student
  if (!student) return ''
  return curriculum.versions.find((version) => version.id === student.curriculumVersionId)?.code
    ?? student.curriculumVersionId
})
const versionCourses = computed<Course[]>(() => {
  const student = props.student
  if (!student) return []
  const list = curriculum.courses
    .filter((course) => course.curriculumVersionId === student.curriculumVersionId)
    .slice()
    .sort((a, b) =>
      a.yearLevel - b.yearLevel
      || a.semester - b.semester
      || a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' }),
    )
  const known = new Set(list.map((course) => course.code))
  const orphans = failedSubjectCodesForStudent(student)
    .filter((code) => !known.has(code))
    .map((code): Course => ({
      id: `orphan-${student.curriculumVersionId}-${code}`,
      code,
      title: 'Course not in current curriculum version',
      units: 0,
      yearLevel: 0,
      semester: 0,
      curriculumVersionId: student.curriculumVersionId,
      courseType: 'core',
      prerequisites: [],
    }))
  return [...list, ...orphans]
})
const pickerHint = computed(() =>
  `Manage this student’s failed subjects from the ${curriculumCode.value || 'selected'} Prospectus matrix. New failures are recorded as 5.00 in ${settings.settings.defaultTerm}. Removing one deletes its failing/INC attempts for that course.`,
)
const currentFailedCodes = computed(() =>
  props.student ? failedSubjectCodesForStudent(props.student) : [],
)
const removedCodes = computed(() =>
  currentFailedCodes.value.filter((code) => !selectedCodes.value.includes(code)),
)
const affectedActiveLists = computed(() => {
  const student = props.student
  if (!student || !removedCodes.value.length) return []
  const removed = new Set(removedCodes.value.map((code) => normalizeCode(code)))
  return review.lists.filter((list) =>
    list.status !== 'CLOSED'
    && removed.has(normalizeCode(list.courseCode))
    && list.students.some((entry) => entry.studentId === student.studentId && entry.status !== 'REMOVED'),
  )
})
const affectedListSummary = computed(() => affectedActiveLists.value
  .map((list) => `${reviewListTypeLabel(list)} ${list.courseCode} (${list.term})`)
  .join(', '))

const previewResult = computed(() => {
  const student = props.student
  if (!student) return null
  return applyFailedSubjectSelection({
    student,
    selectedCodes: selectedCodes.value,
    courses: versionCourses.value,
    currentTerm: settings.settings.defaultTerm,
    currentAcademicYear: settings.settings.currentAcademicYear,
  })
})
const removesLastGrade = computed(() =>
  previewResult.value?.changed === true && previewResult.value.grades.length === 0,
)

watch(
  [() => props.open, () => props.student?.studentId],
  ([open]) => {
    if (!open) return
    selectedCodes.value = props.student ? failedSubjectCodesForStudent(props.student) : []
    saving.value = false
    error.value = ''
  },
  { immediate: true },
)

function close() {
  if (saving.value) return
  emit('update:open', false)
}

async function save() {
  const student = props.student
  if (!student || saving.value) return
  error.value = ''
  const result = applyFailedSubjectSelection({
    student,
    selectedCodes: selectedCodes.value,
    courses: versionCourses.value,
    currentTerm: settings.settings.defaultTerm,
    currentAcademicYear: settings.settings.currentAcademicYear,
  })
  if (!result.changed) {
    emit('update:open', false)
    return
  }
  saving.value = true
  try {
    const actorId = auth.user?.uid ?? 'admin'
    if (result.grades.length === 0) {
      await curriculum.deleteStudent(student.studentId, actorId)
      emit('saved', student, { deletedStudent: true })
      emit('update:open', false)
      return
    }
    const reviewUpdates = review.buildCourseRemovalUpdates({
      studentId: student.studentId,
      courseCodes: removedCodes.value,
      actorId,
    })
    await curriculum.updateStudent(student.studentId, {
      grades: result.grades,
      gpa: result.gpa,
      earnedUnits: result.earnedUnits,
      standing: result.standing,
      standingOverride: result.standingOverride,
    }, reviewUpdates)
    emit('saved', student)
    emit('update:open', false)
  } catch (cause) {
    error.value = (cause as Error).message || 'Could not update this student’s failed subjects.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="modal-backdrop" @click.self="close">
        <div class="modal card" role="dialog" aria-modal="true" aria-label="Edit failed subjects">
          <header class="modal__head">
            <div>
              <h2>Edit failed subjects</h2>
              <p class="text-muted">
                <template v-if="student">
                  {{ student.name }} · <span class="mono">{{ student.studentId }}</span> · {{ curriculumCode }}
                </template>
                Add or remove failed subjects. Changes update the roster cards, diagnostic profile, and catch-up plan.
              </p>
            </div>
            <button class="icon-btn" type="button" aria-label="Close" @click="close"><AppIcon name="x" :size="18" /></button>
          </header>

          <form @submit.prevent="save">
            <FailedSubjectsPicker
              v-model="selectedCodes"
              :courses="versionCourses"
              :hint="pickerHint"
              id="edit-student-failed-subjects"
              :disabled="saving"
            />
            <p v-if="removesLastGrade" class="no-subjects-note no-subjects-note--danger" role="status">
              <AppIcon name="alert" :size="15" />
              No grade records will remain. Saving will delete this student from All students and Realtime Database,
              including academic review list memberships. This cannot be undone.
            </p>
            <p v-else-if="!selectedCodes.length" class="no-subjects-note">
              No failed subjects selected. On save, this student will no longer appear in failed-subject cards.
            </p>
            <div v-if="affectedActiveLists.length && !removesLastGrade" class="list-warning">
              <AppIcon name="info" :size="16" />
              <p>
                Removing <strong>{{ removedCodes.join(', ') }}</strong> will also reopen any non-draft active review list(s)
                and mark this student <strong>Removed</strong> from: <strong>{{ affectedListSummary }}</strong>.
              </p>
            </div>

            <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>

            <footer class="modal__foot">
              <button class="btn btn--secondary" type="button" :disabled="saving" @click="close">Cancel</button>
              <button
                class="btn"
                :class="removesLastGrade ? 'btn--danger' : 'btn--primary'"
                type="submit"
                :disabled="saving"
              >
                <AppIcon :name="removesLastGrade ? 'trash' : 'check'" :size="15" />
                {{ saving
                  ? (removesLastGrade ? 'Deleting…' : 'Saving…')
                  : (removesLastGrade ? 'Save & delete student' : 'Save changes') }}
              </button>
            </footer>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop { position: fixed; inset: 0; z-index: 160; display: grid; place-items: center; background: rgba(5, 8, 10, 0.72); backdrop-filter: blur(4px); padding: 16px; }
.modal { width: min(680px, 100%); max-height: 90vh; overflow-y: auto; padding: 24px; }
.modal__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--color-border); }
.modal__head h2 { font-size: 1.0625rem; }
.modal__head p { font-size: 0.75rem; margin-top: 2px; }
form { display: flex; flex-direction: column; gap: 16px; padding-top: 18px; }
.no-subjects-note { margin: 0; padding: 10px 12px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); color: var(--color-text-muted); font-size: 0.75rem; }
.no-subjects-note--danger { display: flex; align-items: flex-start; gap: 8px; background: var(--color-danger-soft); border-color: var(--color-danger); color: var(--color-danger); line-height: 1.5; }
.no-subjects-note--danger > svg { flex: 0 0 auto; margin-top: 2px; }
.list-warning { display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border-strong); color: var(--color-text-muted); font-size: 0.75rem; line-height: 1.5; }
.list-warning > svg { flex: 0 0 auto; margin-top: 1px; color: var(--color-accent-text); }
.list-warning p { margin: 0; }
.list-warning strong { color: var(--color-heading); font-weight: 500; }
.error { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--color-danger); font-size: 0.8125rem; }
.modal__foot { display: flex; justify-content: flex-end; gap: 10px; padding-top: 16px; border-top: 1px solid var(--color-border); flex-wrap: wrap; }
.icon-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); }
</style>
