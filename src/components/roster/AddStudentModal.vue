<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import FailedSubjectsPicker from '@/components/roster/FailedSubjectsPicker.vue'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import {
  buildRosterStudent,
  deriveCohortYear,
  formatAcademicYear,
  generateStudentId,
} from '@/lib/studentRoster'
import { failureGradeForCourse } from '@/lib/studentFailures'
import {
  academicStartYear,
  isOverstaying,
  yearLevelFromEntry,
  yearLevelLabel,
} from '@/lib/academic'
import type { Student } from '@/types'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'created', student: Student): void
}>()

const auth = useAuthStore()
const curriculum = useCurriculumStore()
const settings = useSettingsStore()

const name = ref('')
const entryYear = ref<number | ''>('')
const curriculumVersionId = ref('')
const failedCourseCodes = ref<string[]>([])
const curriculumClearedNotice = ref(false)
const duplicateAcknowledged = ref(false)
const studentIdInput = ref('')
const formErrors = ref<string[]>([])
const serverError = ref('')
const saving = ref(false)

const versions = computed(() => curriculum.visibleVersions)
const selectedVersion = computed(() =>
  versions.value.find((version) => version.id === curriculumVersionId.value) ?? null,
)
const existingIds = computed(() => curriculum.students.map((student) => student.studentId))
const currentAcademicYear = computed(() => settings.settings.currentAcademicYear)
const normalizedName = computed(() => name.value.trim().replace(/\s+/g, ' ').toLowerCase())
const duplicateMatches = computed(() => {
  if (!normalizedName.value) return []
  return curriculum.students.filter((student) =>
    student.name.trim().replace(/\s+/g, ' ').toLowerCase() === normalizedName.value,
  )
})
const duplicateSummary = computed(() =>
  duplicateMatches.value.map((student) => `${student.name} (${student.studentId})`).join(', '),
)
const duplicateKey = computed(() =>
  duplicateMatches.value.map((student) => student.studentId).sort().join(','),
)

const schoolYearOptions = computed(() => {
  const current = academicStartYear(currentAcademicYear.value)
  if (!current) return []
  return Array.from({ length: 15 }, (_, index) => current - index).map((year) => {
    const level = yearLevelFromEntry(year, currentAcademicYear.value)
    const overstaying = isOverstaying(year, currentAcademicYear.value)
    return {
      year,
      label: `AY ${formatAcademicYear(year)} — ${yearLevelLabel(level)}${overstaying ? ' · Overstaying' : ' now'}`,
    }
  })
})

const previewEntryYear = computed<number | null>(() => {
  const value = Number(entryYear.value)
  return Number.isInteger(value) && value >= 1900 && value <= 2200 ? value : null
})
const previewYearLevel = computed(() =>
  previewEntryYear.value === null
    ? null
    : yearLevelFromEntry(previewEntryYear.value, currentAcademicYear.value),
)
const previewOverstaying = computed(() =>
  previewEntryYear.value !== null && isOverstaying(previewEntryYear.value, currentAcademicYear.value),
)
const previewLevelLabel = computed(() => {
  if (!previewYearLevel.value) return ''
  return `${yearLevelLabel(previewYearLevel.value)}${previewOverstaying.value ? ' · Overstaying' : ''}`
})
const previewEntryAcademicYear = computed(() =>
  previewEntryYear.value === null ? '' : `AY ${formatAcademicYear(previewEntryYear.value)}`,
)
const generatedId = computed(() => {
  const level = previewYearLevel.value
  const entry = previewEntryYear.value
  if (!level || !entry) return ''
  return generateStudentId(level, entry, existingIds.value)
})
const previewId = computed(() => studentIdInput.value.trim() || generatedId.value)
const previewCohortYear = computed(() =>
  previewEntryYear.value === null ? '' : deriveCohortYear(previewEntryYear.value),
)
const previewUnits = computed(() => selectedVersion.value?.totalUnits ?? 0)
const selectedVersionCourses = computed(() => {
  const version = selectedVersion.value
  if (!version) return []
  return curriculum.courses
    .filter((course) => course.curriculumVersionId === version.id)
    .slice()
    .sort((a, b) =>
      a.yearLevel - b.yearLevel
      || a.semester - b.semester
      || a.code.localeCompare(b.code, undefined, { numeric: true, sensitivity: 'base' }),
    )
})
const selectedFailedCourses = computed(() =>
  selectedVersionCourses.value.filter((course) => failedCourseCodes.value.includes(course.code)),
)
const previewFailedUnits = computed(() =>
  selectedFailedCourses.value.reduce((total, course) => total + course.units, 0),
)
const failedSubjectsHint = computed(() => selectedVersion.value
  ? `Choose from the ${selectedVersion.value.code} Prospectus matrix. Recorded as 5.00 in ${settings.settings.defaultTerm}.`
  : 'Select a curriculum first to load subjects from its Prospectus matrix.')

function onCurriculumChange() {
  const hadSelected = failedCourseCodes.value.length > 0
  failedCourseCodes.value = []
  curriculumClearedNotice.value = hadSelected
}

function reset() {
  name.value = ''
  const currentStart = academicStartYear(settings.settings.currentAcademicYear)
  entryYear.value = currentStart >= 1900 && currentStart <= 2200 ? currentStart : ''
  curriculumVersionId.value = versions.value.find((version) => version.isActive)?.id
    ?? curriculum.selectedVersion?.id
    ?? versions.value[0]?.id
    ?? ''
  failedCourseCodes.value = []
  curriculumClearedNotice.value = false
  duplicateAcknowledged.value = false
  studentIdInput.value = ''
  formErrors.value = []
  serverError.value = ''
  saving.value = false
}

watch(() => props.open, (open) => {
  if (open) reset()
}, { immediate: true })

watch(failedCourseCodes, (codes) => {
  if (codes.length) curriculumClearedNotice.value = false
})

watch(duplicateKey, () => {
  duplicateAcknowledged.value = false
})

watch(versions, (list) => {
  if (!props.open || curriculumVersionId.value || !list.length) return
  curriculumVersionId.value = list.find((version) => version.isActive)?.id ?? list[0]!.id
})

function close() {
  if (saving.value) return
  emit('update:open', false)
}

async function submit() {
  formErrors.value = []
  serverError.value = ''
  const grades = selectedFailedCourses.value.map((course) =>
    failureGradeForCourse(course.code, settings.settings.defaultTerm),
  )
  const build = buildRosterStudent({
    name: name.value,
    entryYear: entryYear.value,
    curriculumVersion: selectedVersion.value,
    needsAttention: '',
    requireAttention: false,
    studentId: studentIdInput.value,
    currentAcademicYear: currentAcademicYear.value,
    existingIds: existingIds.value,
    grades,
    courses: selectedVersionCourses.value,
  })
  const errors = [...build.errors]
  if (selectedVersion.value && !failedCourseCodes.value.length) {
    errors.push('Select at least one behind subject.')
  }
  if (duplicateMatches.value.length && !duplicateAcknowledged.value) {
    errors.push('Confirm that this is a different student from the existing same-name record, or change the name.')
  }

  if (errors.length || !build.student) {
    formErrors.value = errors.length ? errors : ['Could not build the student record.']
    return
  }

  saving.value = true
  try {
    const created = await curriculum.createStudentRecord(
      build.student,
      auth.user?.uid ?? 'admin',
    )
    emit('created', created)
    emit('update:open', false)
  } catch (cause) {
    serverError.value = (cause as Error).message || 'Could not add this student.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="modal-backdrop" @click.self="close">
        <div class="modal card" role="dialog" aria-modal="true" aria-label="Add student">
          <header class="modal__head">
            <div>
              <h2>Add student</h2>
              <p class="text-muted">Add one irregular student with their behind subjects. Year level updates automatically from the school year started and the current AY; behind subjects populate the roster cards and diagnostic catch-up plan.</p>
            </div>
            <button class="icon-btn" type="button" aria-label="Close" @click="close"><AppIcon name="x" :size="18" /></button>
          </header>

          <form @submit.prevent="submit">
            <label class="field">Name
              <input v-model="name" class="input" type="text" maxlength="80" placeholder="Full name" autofocus required />
            </label>

            <div v-if="duplicateMatches.length" class="duplicate-warning" role="alert">
              <AppIcon name="alert" :size="16" />
              <div class="duplicate-warning__body">
                <strong>Possible duplicate student</strong>
                <p>
                  A student with this name already exists: {{ duplicateSummary }}.
                  Check the Student ID and details before adding another record.
                </p>
                <label class="check-row">
                  <input v-model="duplicateAcknowledged" type="checkbox" />
                  <span>I confirm this is a different student with the same name</span>
                </label>
              </div>
            </div>

            <div class="form-grid">
              <label class="field">School year started
                <select v-model="entryYear" class="input" required>
                  <option value="" disabled>Select school year</option>
                  <option v-for="option in schoolYearOptions" :key="option.year" :value="option.year">{{ option.label }}</option>
                </select>
                <span class="hint">Used to compute the current year level automatically each school year.</span>
              </label>
              <label class="field">Curriculum
                <select v-model="curriculumVersionId" class="input" required @change="onCurriculumChange">
                  <option value="" disabled>Select curriculum</option>
                  <option v-for="version in versions" :key="version.id" :value="version.id">
                    {{ version.code }} ({{ version.year }})
                  </option>
                </select>
              </label>
            </div>

            <p v-if="curriculumClearedNotice" class="curriculum-note" role="status">
              Behind subjects were cleared because the curriculum changed.
            </p>
            <FailedSubjectsPicker
              v-model="failedCourseCodes"
              :courses="selectedVersionCourses"
              :hint="failedSubjectsHint"
              label="Behind Subjects"
              id="add-student-failed-subjects"
            />

            <label class="field">Student ID <span class="optional">(optional)</span>
              <input v-model="studentIdInput" class="input mono" type="text" maxlength="32" placeholder="Auto-generated if blank" />
              <span class="hint">Use the school’s real Student ID when available. Letters, numbers, and hyphens only.</span>
            </label>

            <div class="preview">
              <div><span>Current year level</span><strong>{{ previewLevelLabel || '—' }}</strong></div>
              <div><span>School year started</span><strong>{{ previewEntryAcademicYear || '—' }}</strong></div>
              <div><span>Batch graduation (4-year plan)</span><strong>{{ previewCohortYear ? `AY ${previewCohortYear}` : '—' }}</strong></div>
              <div><span>Required units</span><strong>{{ previewUnits || '—' }}</strong></div>
              <div class="preview__failed">
                <span>Behind Subjects</span>
                <strong>
                  {{ selectedFailedCourses.length
                    ? `${selectedFailedCourses.length} subject${selectedFailedCourses.length === 1 ? '' : 's'} · ${previewFailedUnits} unit${previewFailedUnits === 1 ? '' : 's'}`
                    : '—' }}
                </strong>
              </div>
              <div class="preview__id"><span>Student ID</span><strong class="mono">{{ previewId || '—' }}</strong></div>
            </div>

            <ul v-if="formErrors.length" class="error-list" role="alert">
              <li v-for="message in formErrors" :key="message">{{ message }}</li>
            </ul>
            <p v-if="serverError" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ serverError }}</p>

            <footer class="modal__foot">
              <button class="btn btn--secondary" type="button" :disabled="saving" @click="close">Cancel</button>
              <button class="btn btn--primary" type="submit" :disabled="saving">
                <AppIcon name="plus" :size="15" /> {{ saving ? 'Adding…' : 'Add student' }}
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
.modal__head > div { flex: 1; min-width: 0; }
.modal__head h2 { font-size: 1.0625rem; }
.modal__head p { font-size: 0.75rem; margin-top: 2px; }
form { display: flex; flex-direction: column; gap: 16px; padding-top: 18px; }
.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.field { display: flex; flex-direction: column; gap: 6px; font-size: 0.8125rem; color: var(--color-text); }
.optional { color: var(--color-text-subtle); font-weight: 400; }
.hint { font-size: 0.75rem; color: var(--color-text-subtle); }
.preview { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; padding: 12px 14px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); }
.preview div { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.preview__failed { grid-column: 1 / -1; }
.preview__id { grid-column: 1 / -1; }
.curriculum-note { margin: 0; font-size: 0.75rem; color: var(--color-accent-text); }
.duplicate-warning { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border-radius: var(--radius-md); background: var(--color-accent-soft); border: 1px solid var(--color-accent); color: var(--color-accent-text); }
.duplicate-warning > svg { flex: 0 0 auto; margin-top: 1px; }
.duplicate-warning__body { display: flex; flex-direction: column; gap: 6px; }
.duplicate-warning strong { font-size: 0.8125rem; }
.duplicate-warning p { margin: 0; color: var(--color-text); font-size: 0.75rem; line-height: 1.45; }
.check-row { display: flex; align-items: center; gap: 8px; font-size: 0.75rem; color: var(--color-text); cursor: pointer; }
.check-row input { width: 16px; height: 16px; accent-color: var(--color-accent); }
.preview span { font-size: 0.6875rem; color: var(--color-text-subtle); text-transform: uppercase; letter-spacing: 0.05em; }
.preview strong { font-size: 0.8125rem; color: var(--color-heading); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.error { display: flex; align-items: center; gap: 8px; color: var(--color-danger); font-size: 0.8125rem; }
.error-list { display: flex; flex-direction: column; gap: 4px; padding-left: 18px; color: var(--color-danger); font-size: 0.8125rem; }
.modal__foot { display: flex; justify-content: flex-end; gap: 10px; padding-top: 16px; border-top: 1px solid var(--color-border); flex-wrap: wrap; }
.icon-btn { flex: 0 0 32px; width: 32px; height: 32px; aspect-ratio: 1; align-self: flex-start; display: grid; place-items: center; padding: 0; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); cursor: pointer; }
.icon-btn:hover { background: var(--color-danger-soft); border-color: var(--color-danger); color: var(--color-danger); }
.icon-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
@media (max-width: 600px) {
  .form-grid { grid-template-columns: 1fr; }
  .preview { grid-template-columns: 1fr 1fr; }
  .preview__id { grid-column: auto; }
}
</style>
