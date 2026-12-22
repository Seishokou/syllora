<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import { academicStartYear } from '@/lib/academic'
import { formatAcademicYear } from '@/lib/studentRoster'
import {
  STUDENT_REQUIRED_HEADERS,
  downloadStudentTemplate,
  parseStudentFile,
  type StudentImportResult,
} from '@/lib/studentExcel'
import type { Student } from '@/types'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'imported', students: Student[]): void
}>()

const auth = useAuthStore()
const curriculum = useCurriculumStore()
const settings = useSettingsStore()

const fileInput = ref<HTMLInputElement | null>(null)
const fileName = ref('')
const result = ref<StudentImportResult | null>(null)
const parsing = ref(false)
const importing = ref(false)
const fileError = ref('')
const importError = ref('')

const validStudents = computed(() =>
  result.value?.rows
    .filter((row) => row.errors.length === 0 && row.student)
    .map((row) => row.student!) ?? [],
)
const globalErrors = computed(() => result.value?.globalErrors ?? [])
const gradeErrors = computed(() => result.value?.gradeErrors ?? [])
const canImport = computed(() =>
  Boolean(result.value)
  && !parsing.value
  && !importing.value
  && globalErrors.value.length === 0
  && gradeErrors.value.length === 0
  && result.value!.errorCount === 0
  && validStudents.value.length > 0,
)
const readyCount = computed(() => (gradeErrors.value.length ? 0 : validStudents.value.length))
const importLabel = computed(() => {
  if (importing.value) return 'Importing…'
  if (!readyCount.value) return 'Import Students'
  return `Import ${readyCount.value} student${readyCount.value === 1 ? '' : 's'}`
})
const exampleStartYear = computed(() => {
  const start = academicStartYear(settings.settings.currentAcademicYear)
  return start >= 1900 && start <= 2200 ? start : 2025
})
const currentYearLabel = computed(() => formatAcademicYear(exampleStartYear.value))
const previousYearLabel = computed(() => formatAcademicYear(exampleStartYear.value - 1))
const exampleCurriculum = computed(() => curriculum.visibleVersions[0]?.code ?? 'CpE-2023')
const hasGeneratedIds = computed(() =>
  result.value?.rows.some((row) => row.studentIdGenerated) ?? false,
)

function reset() {
  fileName.value = ''
  result.value = null
  parsing.value = false
  importing.value = false
  fileError.value = ''
  importError.value = ''
  if (fileInput.value) fileInput.value.value = ''
}

watch(() => props.open, (open) => {
  if (open) reset()
}, { immediate: true })

function close() {
  if (importing.value) return
  emit('update:open', false)
}

async function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return

  result.value = null
  fileName.value = file.name
  fileError.value = ''
  importError.value = ''
  parsing.value = true

  try {
    const parsed = await parseStudentFile(
      file,
      curriculum.visibleVersions,
      curriculum.courses,
      curriculum.students,
      settings.settings.currentAcademicYear,
    )
    result.value = parsed
    if (parsed.globalErrors.length) fileError.value = parsed.globalErrors[0]!
  } catch (cause) {
    fileError.value = (cause as Error).message || 'Could not read this file.'
  } finally {
    parsing.value = false
    input.value = ''
  }
}

async function downloadTemplate() {
  fileError.value = ''
  try {
    await downloadStudentTemplate(
      curriculum.visibleVersions,
      curriculum.courses,
      settings.settings.currentAcademicYear,
    )
  } catch (cause) {
    fileError.value = cause instanceof Error ? cause.message : 'Could not build the Excel template.'
  }
}

async function importFile() {
  if (!canImport.value) return
  importing.value = true
  importError.value = ''
  try {
    const created = await curriculum.importStudentRecords(
      validStudents.value,
      auth.user?.uid ?? 'admin',
    )
    emit('imported', created)
    emit('update:open', false)
  } catch (cause) {
    importError.value = (cause as Error).message || 'Could not import these students.'
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="modal-backdrop" @click.self="close">
        <div class="modal card" role="dialog" aria-modal="true" aria-label="Import Students">
          <header class="modal__head">
            <div>
              <h2>Import Students</h2>
              <p class="text-muted">Upload an .xlsx workbook or .csv roster to add students in bulk. The Students sheet lists Name, School Year Started, and Curriculum. Student IDs are generated automatically and shown in the preview before you import.</p>
            </div>
            <button class="icon-btn" type="button" aria-label="Close" @click="close"><AppIcon name="x" :size="18" /></button>
          </header>

          <div class="import-body">
            <section class="import-source">
              <div class="source-actions">
                <label class="file-field">
                  <span>Spreadsheet file</span>
                  <input ref="fileInput" class="input" type="file" accept=".xlsx,.csv" @change="onFileChange" />
                </label>
                <button class="btn btn--secondary btn--sm" type="button" @click="downloadTemplate">
                  <AppIcon name="download" :size="14" /> Download template
                </button>
              </div>
              <div class="template-guide" aria-label="How to fill the Students sheet">
                <div class="template-guide__head">
                  <AppIcon name="info" :size="15" />
                  <strong>How to fill the Students sheet</strong>
                  <span class="text-subtle">One student per row</span>
                </div>
                <div class="template-guide__rows">
                  <div><span>Required</span><p>Name · School Year Started · Curriculum</p></div>
                  <div>
                    <span>Example</span>
                    <p>
                      <code>Juan Dela Cruz</code> · <code>{{ previousYearLabel }}</code> · <code>{{ exampleCurriculum }}</code>
                    </p>
                  </div>
                  <div>
                    <span>School Year Started</span>
                    <p>
                      Use <code>{{ previousYearLabel }}</code> or <code>{{ exampleStartYear }}</code> — enter only the school year.
                      The year level is calculated automatically. Labels like “AY {{ currentYearLabel }} — 1st year now” are accepted if copied,
                      but a plain school year is recommended.
                    </p>
                  </div>
                  <div>
                    <span>Student ID</span>
                    <p>Generated automatically from School Year Started and the current roster. No need to enter it — the assigned ID is shown in the preview before import.</p>
                  </div>
                </div>
              </div>
              <p class="hint">
                Required columns: {{ STUDENT_REQUIRED_HEADERS.join(', ') }}. Up to 450 students per file. The downloaded template is students-only — no grades or failed subjects are pre-filled. Legacy Year Level, Entry Year, and Student ID columns are still accepted; legacy Needs Attention columns are ignored.
                To import grade history, include a Student ID column in Students plus a Grades sheet (Student ID, Course Code, Grade, Academic Year, Semester or Term); auto-generated IDs cannot be linked to Grades rows. Older .xls files must be saved as .xlsx first.
              </p>
              <p v-if="fileName" class="file-name"><AppIcon name="file" :size="14" /> {{ fileName }}</p>
              <p v-if="parsing" class="text-subtle"><AppIcon name="clock" :size="14" /> Reading file…</p>
            </section>

            <p v-if="fileError" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ fileError }}</p>

            <ul v-if="gradeErrors.length" class="row-errors grade-errors" role="alert">
              <li v-for="item in gradeErrors" :key="`${item.rowNumber}-${item.message}`">{{ item.message }}</li>
            </ul>

            <template v-if="result && !globalErrors.length">
              <div class="import-summary">
                <span class="badge badge--muted">{{ result.rows.length }} student{{ result.rows.length === 1 ? '' : 's' }}</span>
                <span class="badge badge--muted">{{ result.gradeRowCount }} grade row{{ result.gradeRowCount === 1 ? '' : 's' }}</span>
                <span class="badge badge--success">{{ readyCount }} ready</span>
                <span v-if="result.errorCount" class="badge badge--danger">{{ result.errorCount }} with errors</span>
                <span v-if="gradeErrors.length" class="badge badge--danger">{{ gradeErrors.length }} grade error{{ gradeErrors.length === 1 ? '' : 's' }}</span>
              </div>

              <div v-if="hasGeneratedIds || !result.gradeRowCount" class="preview-notes">
                <p v-if="hasGeneratedIds" class="preview-note">
                  <AppIcon name="info" :size="14" />
                  <span>Student IDs marked <strong>Auto</strong> are generated from School Year Started and the current roster. The IDs shown here are exactly what will be saved.</span>
                </p>
                <p v-if="!result.gradeRowCount" class="preview-note">
                  <AppIcon name="check" :size="14" />
                  <span>No grade rows found — no subjects or failed grades will be recorded.</span>
                </p>
              </div>

              <div v-if="result.rows.length" class="table-wrap">
                <table class="preview-table">
                  <thead>
                    <tr>
                      <th>Row</th>
                      <th>Name</th>
                      <th>School year started</th>
                      <th>Year level</th>
                      <th>Curriculum</th>
                      <th>Student ID</th>
                      <th>Grades</th>
                      <th class="status-cell">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-for="row in result.rows" :key="row.rowNumber" :class="{ 'row--error': row.errors.length }">
                      <td class="mono">{{ row.rowNumber }}</td>
                      <td><strong>{{ row.name }}</strong></td>
                      <td>{{ row.schoolYearStarted }}</td>
                      <td>{{ row.yearLevel }}</td>
                      <td>{{ row.curriculum }}</td>
                      <td>
                        <span class="id-cell">
                          <span class="mono">{{ row.studentId }}</span>
                          <span v-if="row.studentIdGenerated" class="auto-tag" title="Generated automatically from School Year Started">Auto</span>
                        </span>
                      </td>
                      <td>
                        <div class="grades-cell">
                        <template v-if="row.summary">
                          <strong>{{ row.gradeCount }} grade{{ row.gradeCount === 1 ? '' : 's' }}</strong>
                          <span>{{ row.summary.passedCount }} passed<template v-if="row.summary.failedCount"> · {{ row.summary.failedCount }} failed</template><template v-if="row.summary.pendingCount"> · {{ row.summary.pendingCount }} pending</template><template v-if="row.summary.incompleteCount"> · {{ row.summary.incompleteCount }} incomplete</template></span>
                          <span>{{ row.summary.earnedUnits }} earned units · GPA {{ row.summary.gpa.toFixed(2) }} · {{ row.summary.standing }}</span>
                        </template>
                        <template v-else-if="row.gradeRowCount">
                          <strong>{{ row.gradeRowCount }} grade row{{ row.gradeRowCount === 1 ? '' : 's' }}</strong>
                          <span>Fix errors to preview totals</span>
                        </template>
                        <span v-else class="text-subtle">No grades</span>
                        </div>
                      </td>
                      <td class="status-cell">
                        <span v-if="!row.errors.length" class="badge badge--success">Ready</span>
                        <template v-else>
                          <span class="badge badge--danger">Error</span>
                          <ul class="row-errors">
                            <li v-for="message in row.errors" :key="message">{{ message }}</li>
                          </ul>
                        </template>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <p v-if="gradeErrors.length || result.errorCount" class="hint">
                Fix every error above before importing. No students are written until the whole file is valid.
              </p>
              <p v-else-if="!result.gradeRowCount" class="hint">
                All rows are valid. Importing adds {{ readyCount }} student{{ readyCount === 1 ? '' : 's' }} with no recorded grades or failed subjects in one batch.
              </p>
              <p v-else class="hint">
                All rows are valid. Importing writes {{ readyCount }} student{{ readyCount === 1 ? '' : 's' }} and {{ result.gradeRowCount }} grade row{{ result.gradeRowCount === 1 ? '' : 's' }} in one batch.
              </p>
            </template>

            <p v-if="importError" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ importError }}</p>

            <footer class="modal__foot">
              <button class="btn btn--secondary" type="button" :disabled="importing" @click="close">Cancel</button>
              <button class="btn btn--primary" type="button" :disabled="!canImport" @click="importFile">
                <AppIcon name="plus" :size="15" />
                {{ importing ? 'Importing…' : importLabel }}
              </button>
            </footer>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop { position: fixed; inset: 0; z-index: 170; display: grid; place-items: center; background: rgba(5, 8, 10, 0.72); backdrop-filter: blur(4px); padding: 16px; }
.modal { width: min(1100px, 100%); max-height: 92vh; overflow-y: auto; padding: 24px; }
.modal__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--color-border); }
.modal__head h2 { font-size: 1.0625rem; }
.modal__head p { font-size: 0.75rem; margin-top: 2px; }
.import-body { display: flex; flex-direction: column; gap: 16px; padding-top: 18px; }
.import-source { display: flex; flex-direction: column; gap: 10px; padding: 14px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); }
.source-actions { display: flex; align-items: flex-end; gap: 12px; flex-wrap: wrap; }
.file-field { display: flex; flex-direction: column; gap: 6px; font-size: 0.8125rem; flex: 1; min-width: 260px; }
.file-field input { padding: 7px 10px; }
.hint { margin: 0; font-size: 0.75rem; color: var(--color-text-subtle); line-height: 1.5; }
.template-guide { display: flex; flex-direction: column; gap: 8px; padding: 12px 14px; border-radius: var(--radius-md); background: var(--color-surface); border: 1px solid var(--color-border); }
.template-guide__head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 8px; }
.template-guide__head > svg { color: var(--color-accent-text); flex: 0 0 auto; }
.template-guide__head strong { font-size: 0.8125rem; font-weight: 500; color: var(--color-heading); }
.template-guide__head span { font-size: 0.6875rem; }
.template-guide__rows { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 7px 16px; }
.template-guide__rows > div { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.template-guide__rows span { font-size: 0.6875rem; color: var(--color-text-subtle); }
.template-guide__rows p { margin: 0; font-size: 0.75rem; color: var(--color-text-muted); line-height: 1.45; }
.template-guide__rows code { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--color-heading); }
.file-name { display: flex; align-items: center; gap: 6px; font-size: 0.75rem; color: var(--color-accent-text); }
.import-summary { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.preview-notes { display: flex; flex-direction: column; gap: 6px; }
.preview-note { display: flex; align-items: flex-start; gap: 7px; margin: 0; padding: 8px 10px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); font-size: 0.75rem; color: var(--color-text-muted); line-height: 1.45; }
.preview-note > svg { flex: 0 0 auto; margin-top: 1px; color: var(--color-accent-text); }
.preview-note strong { color: var(--color-heading); font-weight: 500; }
.table-wrap { overflow: auto; max-height: 46vh; border: 1px solid var(--color-border); border-radius: var(--radius-md); }
.id-cell { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 4px; white-space: nowrap; }
.auto-tag { display: inline-flex; align-items: center; padding: 1px 6px; border-radius: var(--radius-pill); background: var(--color-surface-2); border: 1px solid var(--color-border); color: var(--color-text-muted); font-size: 0.6875rem; font-weight: 500; line-height: 1.4; text-transform: uppercase; letter-spacing: 0.04em; }
.preview-table { width: 100%; min-width: 960px; border-collapse: collapse; font-size: 0.75rem; }
.grade-errors { padding-left: 18px; margin: 0; }
.grades-cell { display: flex; flex-direction: column; gap: 2px; min-width: 170px; }
.grades-cell strong { font-weight: 500; color: var(--color-heading); }
.grades-cell span { color: var(--color-text-muted); font-size: 0.6875rem; }
.grades-cell .text-subtle { color: var(--color-text-subtle); font-size: 0.75rem; }
.preview-table th { text-align: left; padding: 9px 10px; background: var(--color-surface-2); color: var(--color-text-subtle); font-size: 0.6875rem; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid var(--color-border); position: sticky; top: 0; z-index: 1; }
.preview-table td { padding: 9px 10px; border-bottom: 1px solid var(--color-border); vertical-align: top; }
.preview-table tbody tr:last-child td { border-bottom: 0; }
.preview-table tr.row--error { background: var(--color-danger-soft); }
.preview-table .mono { font-family: var(--font-mono); }
.preview-table th.status-cell { position: sticky; right: 0; z-index: 2; background: var(--color-surface-2); box-shadow: -8px 0 10px -10px rgba(0, 0, 0, 0.35); }
.preview-table td.status-cell { position: sticky; right: 0; min-width: 270px; max-width: 360px; background: var(--color-surface); box-shadow: -8px 0 10px -10px rgba(0, 0, 0, 0.35); white-space: normal; }
.preview-table tr.row--error td.status-cell { background: var(--color-danger-soft); }
.row-errors { display: flex; flex-direction: column; gap: 2px; margin-top: 4px; padding-left: 14px; color: var(--color-danger); font-size: 0.6875rem; white-space: normal; overflow-wrap: anywhere; }
.error { display: flex; align-items: center; gap: 8px; color: var(--color-danger); font-size: 0.8125rem; }
.modal__foot { display: flex; justify-content: flex-end; gap: 10px; padding-top: 16px; border-top: 1px solid var(--color-border); flex-wrap: wrap; }
.icon-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); }
@media (max-width: 700px) {
  .source-actions { align-items: stretch; }
  .file-field { min-width: 0; }
  .template-guide__rows { grid-template-columns: 1fr; }
}
</style>
