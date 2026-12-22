<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import OcrValidationGrid from '@/components/curriculum/OcrValidationGrid.vue'
import { readProspectusFile, type TextLayerState } from '@/lib/prospectusReader'
import { terminateOcrWorker, type OcrProgress } from '@/lib/ocr'
import type { OcrProvider } from '@/lib/positionedText'
import type { ParsedCourse } from '@/lib/prospectusParser'
import { recomputeTermTotals, type ProspectusParseResult } from '@/lib/prospectusLayout'
import { useCurriculumStore } from '@/stores/curriculum'
import { courseNotesFromWarnings, normalizeCode } from '@/lib/prospectusCommon'
import { apiUrl } from '@/lib/apiBase'
import type { CurriculumVersion } from '@/types'

const router = useRouter()
const curriculum = useCurriculumStore()

type Step = 'upload' | 'reading' | 'review'
const step = ref<Step>('upload')
const file = ref<File | null>(null)
const previewUrl = ref('')
const progress = ref(0)
const progressLabel = ref('')
const error = ref('')
const notice = ref('')
const parse = ref<ProspectusParseResult | null>(null)
const rows = ref<ParsedCourse[]>([])
const pageCount = ref(0)
const totalPages = ref(0)
const snapshotMode = ref(false)
const committing = ref(false)
const confirmedMismatch = ref(false)
const diagnostics = ref<string[]>([])
const textLayerState = ref<TextLayerState>('not-applicable')
const ocrProvider = ref<OcrProvider | undefined>(undefined)
const ocrSpaceStatus = ref<'checking' | 'connected' | 'not-configured' | 'offline'>('checking')

const meta = ref({
  code: '',
  name: '',
  year: 2023,
  description: '',
  isActive: false,
})

const maxSize = 20 * 1024 * 1024
const accepted = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp']

// --- Import draft autosave (browser-local only; database commit unchanged) ---
const DRAFT_KEY = 'syllora:import-draft-v1'

interface ImportDraftMeta {
  code: string
  name: string
  year: number
  description: string
  isActive: boolean
}

interface ImportDraft {
  version: 1
  savedAt: number
  fileName: string
  parse: ProspectusParseResult | null
  rows: ParsedCourse[]
  meta: ImportDraftMeta
  pageCount: number
  totalPages: number
  snapshotMode: boolean
  confirmedMismatch: boolean
  diagnostics: string[]
  textLayerState: TextLayerState
  ocrProvider?: OcrProvider
}

const committed = ref(false)
const restoredFrom = ref<number | null>(null)
const lastSavedAt = ref<number | null>(null)
const draftFileName = ref('')
let draftSaveTimer: ReturnType<typeof setTimeout> | null = null

const displayFileName = computed(() => file.value?.name || draftFileName.value)

function hasUncommittedReview(): boolean {
  return step.value === 'review' && rows.value.length > 0 && !committed.value
}

function formatDraftTime(timestamp: number | null): string {
  if (!timestamp || !Number.isFinite(timestamp)) return ''
  return new Date(timestamp).toLocaleString()
}

function cancelScheduledDraftSave() {
  if (draftSaveTimer != null) {
    clearTimeout(draftSaveTimer)
    draftSaveTimer = null
  }
}

function clearDraft() {
  cancelScheduledDraftSave()
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* storage unavailable */ }
  restoredFrom.value = null
  lastSavedAt.value = null
}

function saveDraft() {
  if (!hasUncommittedReview()) return
  const savedAt = Date.now()
  const draft: ImportDraft = {
    version: 1,
    savedAt,
    fileName: file.value?.name || draftFileName.value,
    parse: parse.value,
    rows: rows.value,
    meta: { ...meta.value },
    pageCount: pageCount.value,
    totalPages: totalPages.value,
    snapshotMode: snapshotMode.value,
    confirmedMismatch: confirmedMismatch.value,
    diagnostics: [...diagnostics.value],
    textLayerState: textLayerState.value,
    ocrProvider: ocrProvider.value,
  }
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    lastSavedAt.value = savedAt
  } catch { /* private mode / quota — import continues in memory */ }
}

function scheduleDraftSave() {
  cancelScheduledDraftSave()
  draftSaveTimer = setTimeout(() => {
    draftSaveTimer = null
    saveDraft()
  }, 400)
}

const TEXT_LAYER_STATES: TextLayerState[] = ['used', 'unusable', 'failed', 'not-applicable']

function normalizeDraftRows(value: unknown): ParsedCourse[] | null {
  if (!Array.isArray(value)) return null
  const normalized: ParsedCourse[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null
    const row = entry as Record<string, unknown>
    if (typeof row.code !== 'string' || typeof row.title !== 'string') return null
    if (!Array.isArray(row.prerequisites) || !row.prerequisites.every((item) => typeof item === 'string')) return null
    normalized.push({
      code: row.code,
      title: row.title,
      lec: Number(row.lec) || 0,
      lab: Number(row.lab) || 0,
      units: Number(row.units) || 0,
      yearLevel: Number(row.yearLevel) || 1,
      semester: Number(row.semester) || 1,
      courseType: (row.courseType === 'ge' || row.courseType === 'elective' ? row.courseType : 'core') as ParsedCourse['courseType'],
      prerequisites: [...(row.prerequisites as string[])],
      confidence: Number(row.confidence) || 0,
      warnings: Array.isArray(row.warnings) ? row.warnings.filter((item): item is string => typeof item === 'string') : [],
    })
  }
  return normalized
}

function normalizeDraftParse(value: unknown, fallbackRows: ParsedCourse[]): ProspectusParseResult | null | undefined {
  if (value == null) return null
  if (typeof value !== 'object' || Array.isArray(value)) return undefined
  const parsed = value as Record<string, unknown>
  const parseRows = normalizeDraftRows(parsed.rows)
  return {
    rows: parseRows ?? fallbackRows,
    totals: Array.isArray(parsed.totals) ? parsed.totals as ProspectusParseResult['totals'] : [],
    corrections: Array.isArray(parsed.corrections) ? parsed.corrections as ProspectusParseResult['corrections'] : [],
    effectiveYear: typeof parsed.effectiveYear === 'number' && Number.isFinite(parsed.effectiveYear) ? parsed.effectiveYear : null,
    effectiveLabel: typeof parsed.effectiveLabel === 'string' ? parsed.effectiveLabel : '',
    totalUnits: Number(parsed.totalUnits) || 0,
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings.filter((item): item is string => typeof item === 'string') : [],
    source: parsed.source === 'text-layer' ? 'text-layer' : 'ocr',
  }
}

function removeStoredDraft() {
  try { localStorage.removeItem(DRAFT_KEY) } catch { /* storage unavailable */ }
}

function tryRestoreDraft() {
  let raw: string | null = null
  try { raw = localStorage.getItem(DRAFT_KEY) } catch { return }
  if (!raw) return

  let data: unknown
  try { data = JSON.parse(raw) } catch { removeStoredDraft(); return }
  if (!data || typeof data !== 'object' || Array.isArray(data)) { removeStoredDraft(); return }

  const draft = data as Record<string, unknown>
  const restoredRows = normalizeDraftRows(draft.rows)
  const metaRaw = draft.meta
  if (draft.version !== 1 || !restoredRows?.length || !metaRaw || typeof metaRaw !== 'object' || Array.isArray(metaRaw)) {
    removeStoredDraft()
    return
  }
  const metaObject = metaRaw as Record<string, unknown>
  const year = Number(metaObject.year)
  if (!Number.isFinite(year)) { removeStoredDraft(); return }

  const restoredParse = normalizeDraftParse(draft.parse, restoredRows)
  if (restoredParse === undefined) { removeStoredDraft(); return }

  parse.value = restoredParse
  rows.value = restoredRows
  meta.value = {
    code: typeof metaObject.code === 'string' ? metaObject.code : '',
    name: typeof metaObject.name === 'string' ? metaObject.name : '',
    year,
    description: typeof metaObject.description === 'string' ? metaObject.description : '',
    isActive: Boolean(metaObject.isActive),
  }
  pageCount.value = Number(draft.pageCount) || 0
  totalPages.value = Number(draft.totalPages) || 0
  snapshotMode.value = Boolean(draft.snapshotMode)
  confirmedMismatch.value = Boolean(draft.confirmedMismatch)
  diagnostics.value = Array.isArray(draft.diagnostics)
    ? draft.diagnostics.filter((item): item is string => typeof item === 'string')
    : []
  textLayerState.value = TEXT_LAYER_STATES.includes(draft.textLayerState as TextLayerState)
    ? draft.textLayerState as TextLayerState
    : 'not-applicable'
  ocrProvider.value = draft.ocrProvider === 'ocrspace' ? 'ocrspace' : draft.ocrProvider === 'tesseract' ? 'tesseract' : undefined
  draftFileName.value = typeof draft.fileName === 'string' ? draft.fileName : ''
  const savedAt = typeof draft.savedAt === 'number' && Number.isFinite(draft.savedAt) ? draft.savedAt : Date.now()
  restoredFrom.value = savedAt
  lastSavedAt.value = savedAt
  committed.value = false
  step.value = 'review'
}

watch(
  [rows, meta, parse, snapshotMode, confirmedMismatch, diagnostics, textLayerState, ocrProvider, pageCount, totalPages],
  () => { if (hasUncommittedReview()) scheduleDraftSave() },
  { deep: true },
)

onBeforeRouteLeave(() => {
  if (!hasUncommittedReview()) return true
  return window.confirm('This prospectus import is not saved to Firebase yet. Your draft is kept in this browser. Leave anyway?')
})

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!hasUncommittedReview()) return
  event.preventDefault()
  event.returnValue = ''
}
// --- End import draft autosave ---

const targetVersion = computed<CurriculumVersion | null>(() =>
  curriculum.visibleVersions.find((version) => version.year === Number(meta.value.year)) ?? null,
)
const modeLabel = computed(() => targetVersion.value ? 'Update existing version' : 'Create new version')
const sourceLabel = computed(() => {
  if (parse.value?.source === 'text-layer') return 'Digital PDF — text layer'
  if (ocrProvider.value === 'ocrspace') return 'Scanned file — OCR.space'
  if (ocrProvider.value === 'tesseract') return 'Scanned file — local OCR'
  return 'Scanned file — OCR'
})
const effectiveLabel = computed(() => parse.value?.effectiveLabel || 'Not detected')
const metaYearValid = computed(() => {
  const year = Number(meta.value.year)
  return Number.isInteger(year) && year >= 1900 && year <= 2200
})
const extractedUnits = computed(() => rows.value.reduce((sum, row) => sum + (Number(row.units) || 0), 0))
const printedUnits = computed(() => {
  const totals = parse.value?.totals ?? []
  if (!totals.length || totals.some((total) => total.printedUnits == null)) return null
  return totals.reduce((sum, total) => sum + (total.printedUnits ?? 0), 0)
})
const unitMismatch = computed(() =>
  printedUnits.value != null && printedUnits.value !== extractedUnits.value,
)
// Recompute extracted term totals from the editable rows so fixing a row clears its mismatch.
const liveTotals = computed(() => recomputeTermTotals(parse.value?.totals ?? [], rows.value))
const mismatchedTerms = computed(() =>
  liveTotals.value.filter((total) => total.printedUnits != null && !total.match),
)
const totalsUnavailable = computed(() => parse.value != null && parse.value.totals.length === 0)
const needsManualConfirm = computed(() => unitMismatch.value || totalsUnavailable.value)
const truncated = computed(() => totalPages.value > pageCount.value)

const duplicateCodes = computed(() => {
  const seen = new Set<string>()
  const duplicates = new Set<string>()
  rows.value.forEach((row) => {
    const code = normalizeCode(row.code)
    if (!code) return
    if (seen.has(code)) duplicates.add(code)
    seen.add(code)
  })
  return [...duplicates]
})
const brokenCount = computed(() => {
  if (snapshotMode.value) return 0
  const codes = new Set(rows.value.map((row) => normalizeCode(row.code)).filter(Boolean))
  return rows.value.filter((row) => row.prerequisites.some((prerequisite) => {
    const code = normalizeCode(prerequisite)
    return Boolean(code) && !codes.has(code)
  })).length
})
function validHours(value: unknown): boolean {
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric >= 0 && numeric <= 12
}
const invalidRows = computed(() =>
  rows.value.filter((row) =>
    !normalizeCode(row.code)
    || !row.title.trim()
    || !Number.isFinite(Number(row.units))
    || Number(row.units) < 1
    || Number(row.units) > 12
    || !validHours(row.lec)
    || !validHours(row.lab),
  ),
)

const targetCourses = computed(() => {
  const version = targetVersion.value
  if (!version) return []
  return curriculum.courses.filter((course) => course.curriculumVersionId === version.id)
})
const diff = computed(() => {
  const version = targetVersion.value
  if (!version) return null

  const oldByCode = new Map(targetCourses.value.map((course) => [normalizeCode(course.code), course]))
  const newByCode = new Map(
    rows.value
      .filter((row) => normalizeCode(row.code))
      .map((row) => [normalizeCode(row.code), row]),
  )

  const added = [...newByCode.keys()].filter((code) => !oldByCode.has(code))
  const removed = [...oldByCode.keys()].filter((code) => !newByCode.has(code))
  const changed = [...newByCode.keys()].filter((code) => {
    const before = oldByCode.get(code)
    const after = newByCode.get(code)
    if (!before || !after) return false
    return before.title !== after.title
      || before.units !== after.units
      || before.lec !== after.lec
      || before.lab !== after.lab
      || before.yearLevel !== after.yearLevel
      || before.semester !== after.semester
      || before.courseType !== after.courseType
      || [...before.prerequisites].map(normalizeCode).sort().join('|')
        !== [...after.prerequisites].map(normalizeCode).sort().join('|')
      || [...(before.notes ?? [])].sort().join('|')
        !== courseNotesFromWarnings(after.warnings).sort().join('|')
  })

  return { version, added, removed, changed, previousCount: targetCourses.value.length }
})

const canCommit = computed(() => {
  if (committing.value || !rows.value.length) return false
  if (!meta.value.code.trim() || !meta.value.name.trim() || !metaYearValid.value) return false
  if (truncated.value) return false
  if (invalidRows.value.length) return false
  if (duplicateCodes.value.length) return false
  if (!snapshotMode.value && brokenCount.value > 0) return false
  if (mismatchedTerms.value.length) return false
  if (needsManualConfirm.value && !confirmedMismatch.value) return false
  return true
})

function defaultActive(year: number): boolean {
  const newest = Math.max(0, ...curriculum.visibleVersions.map((version) => version.year))
  return year >= 2023 && year >= newest
}

function applyMetaFromYear(year: number) {
  const numericYear = Number(year)
  const target = curriculum.visibleVersions.find((version) => version.year === numericYear) ?? null
  meta.value = {
    code: target?.code ?? (numericYear ? `CpE-${numericYear}` : ''),
    name: target?.name ?? (numericYear ? `Computer Engineering (${numericYear} Prospectus)` : ''),
    year: numericYear,
    description: target?.description ?? '',
    isActive: target ? target.isActive : defaultActive(numericYear),
  }
}

function pickFile(event: Event) {
  const input = event.target as HTMLInputElement
  const selected = input.files?.[0]
  if (!selected) return
  error.value = ''
  if (!accepted.includes(selected.type)) {
    error.value = 'Unsupported file type. Upload a PDF, PNG, JPG, or WebP file.'
    return
  }
  if (selected.size > maxSize) {
    error.value = 'File is larger than 20 MB. Upload a smaller scan.'
    return
  }
  file.value = selected
  draftFileName.value = selected.name
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = selected.type === 'application/pdf' ? '' : URL.createObjectURL(selected)
  // Attaching a file reads it immediately; committing stays a manual action.
  void startRead()
}

function onDrop(event: DragEvent) {
  const dropped = event.dataTransfer?.files?.[0]
  if (!dropped) return
  const input = document.createElement('input')
  input.type = 'file'
  const transfer = new DataTransfer()
  transfer.items.add(dropped)
  input.files = transfer.files
  pickFile({ target: input } as unknown as Event)
}

function onProgress(event: OcrProgress) {
  progress.value = Math.round(event.progress * 100)
  progressLabel.value = event.status
}

async function checkOcrProvider() {
  try {
    const response = await fetch(apiUrl('/api/health'), { signal: AbortSignal.timeout(3000) })
    if (!response.ok) {
      ocrSpaceStatus.value = 'offline'
      return
    }
    const payload = await response.json() as { ocrSpaceConfigured?: boolean }
    ocrSpaceStatus.value = payload.ocrSpaceConfigured === true ? 'connected' : 'not-configured'
  } catch {
    ocrSpaceStatus.value = 'offline'
  }
}

function requestReadAgain() {
  const hasEdits = rows.value.length > 0
    && (!parse.value || JSON.stringify(rows.value) !== JSON.stringify(parse.value.rows))
  if (hasEdits && !window.confirm('Re-reading will replace your edited rows with a fresh extraction. Continue?')) return
  void startRead()
}

async function startRead() {
  if (!file.value) { error.value = 'Choose a file first.'; return }
  error.value = ''
  step.value = 'reading'
  clearDraft()
  draftFileName.value = file.value.name
  committed.value = false
  progress.value = 0
  confirmedMismatch.value = false
  diagnostics.value = []
  textLayerState.value = 'not-applicable'
  ocrProvider.value = undefined

  try {
    const result = await readProspectusFile(file.value, onProgress, {
      checkPrerequisites: !snapshotMode.value,
    })
    pageCount.value = result.scannedPages
    totalPages.value = result.totalPages
    parse.value = result.parse
    diagnostics.value = result.diagnostics
    textLayerState.value = result.textLayer
    ocrProvider.value = result.ocrProvider
    rows.value = result.parse.rows.map((row) => ({ ...row, warnings: [...row.warnings] }))
    applyMetaFromYear(result.parse.effectiveYear ?? new Date().getFullYear())
    if (!rows.value.length) {
      error.value = 'No subjects were detected. You can add rows manually or try a clearer scan.'
    }
    progress.value = 100
    step.value = 'review'
    saveDraft()
  } catch (e: any) {
    error.value = e?.message || 'Could not read this file. You can still add subjects manually.'
    parse.value = null
    rows.value = []
    pageCount.value = 0
    totalPages.value = 0
    diagnostics.value = []
    ocrProvider.value = undefined
    step.value = 'review'
  }
}

function reset() {
  if (step.value === 'review' && rows.value.length > 0 && !committed.value) {
    if (!window.confirm('Discard this prospectus import draft? This will clear the autosaved draft in this browser.')) return
  }
  clearDraft()
  committed.value = false
  draftFileName.value = ''
  file.value = null
  if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
  previewUrl.value = ''
  parse.value = null
  rows.value = []
  pageCount.value = 0
  totalPages.value = 0
  error.value = ''
  notice.value = ''
  progress.value = 0
  confirmedMismatch.value = false
  diagnostics.value = []
  textLayerState.value = 'not-applicable'
  ocrProvider.value = undefined
  step.value = 'upload'
  void checkOcrProvider()
}

async function commit() {
  if (!canCommit.value) return
  error.value = ''
  notice.value = ''
  committing.value = true

  try {
    const version = await curriculum.importCourses({
      id: targetVersion.value?.id,
      code: meta.value.code.trim(),
      name: meta.value.name.trim(),
      year: Number(meta.value.year),
      description: meta.value.description.trim(),
      isActive: meta.value.isActive,
      totalUnits: extractedUnits.value,
      rows: rows.value,
      replace: Boolean(targetVersion.value),
      allowUnitMismatch: confirmedMismatch.value,
    })
    committed.value = true
    clearDraft()
    await curriculum.maybePurgeLegacy()
    curriculum.selectVersion(version.id)
    notice.value = `Committed ${rows.value.length} subjects to ${version.code} in Realtime Database.`
    await router.push({ path: '/curriculums', query: { view: 'prospectus' } })
  } catch (e: any) {
    error.value = e?.message || 'The import could not be saved to Realtime Database. Nothing was changed.'
  } finally {
    committing.value = false
  }
}

onMounted(() => {
  window.addEventListener('beforeunload', onBeforeUnload)
  void checkOcrProvider()
  tryRestoreDraft()
  // Load stored versions first so same-year imports show "Update existing" + diff.
  void curriculum.load()
})

onUnmounted(() => {
  window.removeEventListener('beforeunload', onBeforeUnload)
  cancelScheduledDraftSave()
  terminateOcrWorker()
})
</script>

<template>
  <div>
    <PageHeader eyebrow="Curriculum management" title="Import prospectus" subtitle="Attach the OLD 2019–20 or NEW 2023–24 prospectus. Digital PDFs use their text layer; scans fall back to OCR.">
      <template #actions>
        <button v-if="step !== 'upload'" class="btn btn--secondary" @click="reset"><AppIcon name="chevronLeft" :size="16" /> Start over</button>
      </template>
    </PageHeader>

    <div v-if="notice" class="notice"><AppIcon name="check" :size="17" /> {{ notice }}</div>

    <!-- STEP 1: upload -->
    <section v-if="step === 'upload'" class="card upload-card">
      <div class="drop" :class="{ 'drop--active': file }" @dragover.prevent @drop.prevent="onDrop">
        <AppIcon name="file" :size="34" />
        <h2>{{ file ? file.name : 'Drop a prospectus file here' }}</h2>
        <p class="text-muted">{{ file ? `${(file.size / 1024 / 1024).toFixed(1)} MB · ready to read` : 'PDF, PNG, JPG, or WebP up to 20 MB' }}</p>
        <label class="btn btn--primary pick">
          <AppIcon name="plus" :size="16" /> Choose file
          <input type="file" accept="application/pdf,image/png,image/jpeg,image/webp" @change="pickFile" />
        </label>
      </div>
      <img v-if="previewUrl" :src="previewUrl" alt="Prospectus preview" class="preview" />

      <div class="import-notes">
        <p><strong>Digital PDFs</strong> are read from the PDF text layer, so no OCR guesswork is needed.</p>
        <p><strong>Scans and images</strong> use OCR.space cloud OCR when connected, otherwise local Tesseract OCR. Both feed the same table parser.</p>
      </div>

      <div class="ocr-provider" :class="{ 'ocr-provider--connected': ocrSpaceStatus === 'connected' }" role="status">
        <AppIcon :name="ocrSpaceStatus === 'connected' ? 'check' : 'info'" :size="15" />
        <span v-if="ocrSpaceStatus === 'checking'">Checking OCR provider…</span>
        <span v-else-if="ocrSpaceStatus === 'connected'">
          OCR.space cloud OCR is connected. Scanned pages are sent to OCR.space; if it fails, local Tesseract is used.
        </span>
        <span v-else-if="ocrSpaceStatus === 'not-configured'">
          OCR.space is not configured. Scans use local Tesseract; add <code>OCR_SPACE_API_KEY</code> to <code>.env</code> to enable cloud OCR.
        </span>
        <span v-else>
          OCR.space API is not reachable. Scans use local Tesseract OCR.
        </span>
      </div>

      <label class="check"><input v-model="snapshotMode" type="checkbox" /> Snapshot import — don't flag prerequisites that are missing from this file</label>

      <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>
      <div class="actions">
        <button class="btn btn--primary" type="button" :disabled="!file" @click="startRead"><AppIcon name="sparkles" :size="16" /> Read prospectus</button>
      </div>
    </section>

    <!-- STEP 2: reading progress -->
    <section v-else-if="step === 'reading'" class="card progress-card">
      <div class="spinner"><AppIcon name="sparkles" :size="26" /></div>
      <h2>{{ progressLabel || 'Preparing the prospectus…' }}</h2>
      <p class="text-muted">Digital PDFs stay in your browser. Scanned pages use OCR.space when configured; otherwise Tesseract runs locally.</p>
      <div class="progress"><div :style="{ width: `${progress}%` }" /></div>
      <span class="mono text-muted">{{ progress }}%</span>
    </section>

    <!-- STEP 3: review -->
    <section v-else class="review">
      <div v-if="restoredFrom" class="draft-banner" role="status">
        <AppIcon name="clock" :size="15" />
        <span>Draft restored from {{ formatDraftTime(restoredFrom) }} — not yet saved to Firebase. Your edits autosave in this browser only until you commit.</span>
      </div>
      <div class="review-head card">
        <div>
          <div class="review-title">
            <h2>Review extracted subjects</h2>
            <span class="badge" :class="parse?.source === 'text-layer' ? 'badge--success' : 'badge--accent'">{{ sourceLabel }}</span>
          </div>
          <p class="text-muted">{{ displayFileName }} · {{ pageCount }} page(s) · {{ effectiveLabel }} · edit any cell before committing.</p>
          <p v-if="truncated" class="error" role="alert"><AppIcon name="alert" :size="14" /> This file has {{ totalPages }} pages. Only the first {{ pageCount }} were scanned — split the file to import the rest. Commit is disabled until all pages are read.</p>
        </div>
        <div class="review-head__right">
          <button class="btn btn--secondary btn--sm" type="button" :disabled="!file" @click="requestReadAgain"><AppIcon name="sparkles" :size="14" /> Read again</button>
          <span class="badge badge--accent">{{ rows.length }} rows</span>
        </div>
      </div>

      <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>
      <p v-if="duplicateCodes.length" class="error" role="alert"><AppIcon name="alert" :size="14" /> Duplicate course codes must be fixed before commit: {{ duplicateCodes.join(', ') }}</p>
      <p v-if="invalidRows.length" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ invalidRows.length }} row(s) have an empty code/title, Lec/Lab hours outside 0–12, or units outside 1–12.</p>
      <p v-if="!snapshotMode && brokenCount" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ brokenCount }} row(s) reference prerequisites not found in this file. Fix the prerequisite code(s), add the missing subject, or enable Snapshot import before reading.</p>
      <p v-if="mismatchedTerms.length" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ mismatchedTerms.length }} term total(s) do not match the PDF. Fix the rows before committing.</p>

      <ul v-if="diagnostics.length" class="diagnostics">
        <li v-for="(line, index) in diagnostics" :key="index"><AppIcon name="file" :size="13" /> {{ line }}</li>
      </ul>

      <div class="summary-grid">
        <section class="card summary-card">
          <h2>Target curriculum</h2>
          <p class="text-muted">{{ modeLabel }}. The effective year is detected from the PDF.</p>
          <div class="form-grid">
            <label class="field">Version code<input v-model="meta.code" class="input" placeholder="CpE-2023" /></label>
            <label class="field">Year
              <input v-model.number="meta.year" class="input" type="number" min="1900" max="2200" @change="applyMetaFromYear(meta.year)" />
              <span v-if="!metaYearValid" class="field-error">Enter a year between 1900 and 2200.</span>
            </label>
            <label class="field field--full">Display name<input v-model="meta.name" class="input" placeholder="Computer Engineering (2023 Prospectus)" /></label>
            <label class="field field--full">Description<input v-model="meta.description" class="input" placeholder="Optional notes about this prospectus" /></label>
          </div>
          <label class="check"><input v-model="meta.isActive" type="checkbox" /> Set as the active curriculum version</label>
        </section>

        <section class="card summary-card">
          <h2>Units</h2>
          <p class="text-muted">Extracted subject rows compared with the total rows printed in the PDF.</p>
          <dl class="unit-list">
            <div><dt>Extracted</dt><dd>{{ rows.length }} subjects · <strong>{{ extractedUnits }}</strong> units</dd></div>
            <div><dt>Printed</dt><dd>{{ printedUnits == null ? 'Not available' : `${printedUnits} units` }}</dd></div>
            <div><dt>Required units stored</dt><dd>{{ extractedUnits }}</dd></div>
          </dl>
          <p v-if="unitMismatch" class="error" role="alert"><AppIcon name="alert" :size="14" /> Extracted units do not match the PDF total. Review the rows before importing.</p>
          <p v-else-if="totalsUnavailable" class="error" role="alert"><AppIcon name="alert" :size="14" /> Printed term totals were not detected in this file. Verify every row manually before importing.</p>
          <label v-if="needsManualConfirm" class="check check--danger"><input v-model="confirmedMismatch" type="checkbox" /> I reviewed the extracted rows and units manually and want to import them.</label>
          <p v-else-if="printedUnits != null" class="ok"><AppIcon name="check" :size="14" /> Extracted units match every printed term total.</p>
        </section>
      </div>

      <section v-if="liveTotals.length" class="card term-card">
        <h2>Per-term totals</h2>
        <div class="term-table">
          <table>
            <thead><tr><th>Term</th><th>Extracted</th><th>Printed</th><th>Status</th></tr></thead>
            <tbody>
              <tr v-for="total in liveTotals" :key="`${total.yearLevel}-${total.semester}`">
                <td>Year {{ total.yearLevel }} · {{ total.semester === 3 ? 'Summer' : `Semester ${total.semester}` }}</td>
                <td class="mono">{{ total.computedUnits }}</td>
                <td class="mono">{{ total.printedUnits ?? '—' }}</td>
                <td>
                  <span
                    class="badge"
                    :class="total.printedUnits == null ? 'badge--muted' : total.match ? 'badge--success' : 'badge--danger'"
                  >
                    {{ total.printedUnits == null ? 'No printed total' : total.match ? 'Match' : 'Review' }}
                  </span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="mismatchedTerms.length" class="error" role="alert">Mismatched terms block the commit. Correct the affected rows in the grid below until every term matches.</p>
      </section>

      <section v-if="parse?.corrections.length" class="card corrections-card">
        <h2>Automatic corrections</h2>
        <p class="text-muted">Only curated typos are corrected. Every change is listed here.</p>
        <ul class="correction-list">
          <li v-for="(correction, index) in parse.corrections" :key="index">
            <span class="mono">Row {{ correction.row }}</span>
            <span>{{ correction.field }}:</span>
            <span class="mono">{{ correction.from }}</span>
            <AppIcon name="arrowRight" :size="13" />
            <span class="mono">{{ correction.to }}</span>
          </li>
        </ul>
      </section>

      <section v-if="diff" class="card diff-card">
        <h2>Replace {{ diff.version.code }} subjects</h2>
        <p class="text-muted">
          This import will replace all {{ diff.previousCount }} subjects currently stored in {{ diff.version.code }}. Older versions are not touched.
        </p>
        <div class="diff-grid">
          <div><span class="diff-label">Added</span><strong>+{{ diff.added.length }}</strong><p v-if="diff.added.length" class="mono">{{ diff.added.join(', ') }}</p></div>
          <div><span class="diff-label">Removed</span><strong>−{{ diff.removed.length }}</strong><p v-if="diff.removed.length" class="mono">{{ diff.removed.join(', ') }}</p></div>
          <div><span class="diff-label">Changed</span><strong>{{ diff.changed.length }}</strong><p v-if="diff.changed.length" class="mono">{{ diff.changed.join(', ') }}</p></div>
        </div>
        <p v-if="!diff.added.length && !diff.removed.length && !diff.changed.length" class="text-muted">No differences found — this is the same subject list.</p>
      </section>

      <section v-if="parse?.warnings.length" class="card warnings-card">
        <h2>Warnings</h2>
        <ul class="warning-list">
          <li v-for="(warning, index) in parse.warnings" :key="index"><AppIcon name="alert" :size="14" /> {{ warning }}</li>
        </ul>
        <p class="text-muted">Row-level notes, standing requirements, co-requisites, and missing prerequisites appear under the Prerequisites column below.</p>
      </section>

      <div v-if="!rows.length" class="card empty-review" role="alert">
        <AppIcon name="alert" :size="22" />
        <div>
          <h2>No subjects were extracted</h2>
          <p class="text-muted">The read finished but produced zero rows. Use “Read again”, attach a clearer file, or add rows manually below. Nothing can be committed until subjects exist.</p>
        </div>
      </div>

      <OcrValidationGrid :rows="rows" :check-prerequisites="!snapshotMode" @update:rows="rows = $event" />

      <div class="commit-bar">
        <div class="commit-info">
          <strong>{{ meta.code || 'Untitled version' }}</strong>
          <span class="text-muted">{{ rows.length }} subjects · {{ extractedUnits }} units · {{ brokenCount }} broken prereqs</span>
          <span v-if="lastSavedAt && !committed" class="draft-saved">Draft autosaved at {{ formatDraftTime(lastSavedAt) }} — not yet saved to Firebase</span>
        </div>
        <button class="btn btn--secondary" :disabled="committing" @click="reset">Discard</button>
        <button class="btn btn--primary" :disabled="!canCommit" @click="commit">
          <AppIcon name="check" :size="16" /> {{ committing ? 'Committing…' : 'Commit to curriculum' }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.notice { display: flex; align-items: center; gap: 10px; padding: 12px 16px; margin-bottom: 20px; border-radius: var(--radius-lg); background: var(--color-success-soft); border: 1px solid var(--color-success); color: var(--color-success); font-size: 0.875rem; }
.draft-banner { display: flex; align-items: center; gap: 8px; padding: 12px 16px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); color: var(--color-text-muted); font-size: 0.8125rem; }
.draft-saved { color: var(--color-text-muted); font-size: 0.6875rem; }
.upload-card { display: flex; flex-direction: column; gap: 20px; }
.drop { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 44px 20px; border: 2px dashed var(--color-border-strong); border-radius: var(--radius-lg); background: var(--color-surface-2); color: var(--color-accent-text); text-align: center; }
.drop--active { border-color: var(--color-accent); background: var(--color-accent-soft); }
.drop h2 { font-size: 1.0625rem; color: var(--color-heading); }
.drop p { font-size: 0.8125rem; }
.pick { position: relative; overflow: hidden; margin-top: 8px; }
.pick input { position: absolute; inset: 0; opacity: 0; cursor: pointer; }
.preview { max-width: 100%; max-height: 320px; align-self: center; border-radius: var(--radius-md); border: 1px solid var(--color-border); object-fit: contain; }
.import-notes { display: flex; flex-direction: column; gap: 6px; padding: 14px 16px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); font-size: 0.8125rem; color: var(--color-text-muted); }
.import-notes strong { color: var(--color-heading); }
.ocr-provider { display: flex; align-items: flex-start; gap: 8px; padding: 10px 12px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface-2); color: var(--color-text-muted); font-size: 0.75rem; line-height: 1.5; }
.ocr-provider--connected { border-color: var(--color-success); color: var(--color-text); }
.ocr-provider :deep(svg) { flex: 0 0 auto; margin-top: 2px; }
.ocr-provider code { font-size: 0.6875rem; color: var(--color-heading); }
.check { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; color: var(--color-text-muted); }
.check--danger { color: var(--color-danger); align-items: flex-start; }
.error { display: flex; align-items: center; gap: 8px; color: var(--color-danger); font-size: 0.875rem; }
.field-error { color: var(--color-danger); font-size: 0.6875rem; }
.ok { display: flex; align-items: center; gap: 8px; color: var(--color-success); font-size: 0.875rem; }
.actions { display: flex; justify-content: flex-end; }
.progress-card { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 56px 24px; text-align: center; }
.progress-card h2 { font-size: 1.125rem; }
.progress-card p { font-size: 0.8125rem; }
.spinner { width: 56px; height: 56px; display: grid; place-items: center; border-radius: var(--radius-pill); background: var(--color-accent-soft); color: var(--color-accent-text); animation: pulse-dot 1.2s infinite; }
.progress { width: min(420px, 100%); height: 8px; border-radius: var(--radius-pill); background: var(--color-surface-muted); overflow: hidden; }
.progress div { height: 100%; background: var(--color-accent); border-radius: var(--radius-pill); transition: width var(--dur-micro) var(--ease); }
.review { display: flex; flex-direction: column; gap: 16px; }
.review-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.review-head__right { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
.review-title { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.review-head h2 { font-size: 1.0625rem; }
.review-head p { font-size: 0.75rem; }
.diagnostics { display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 12px 16px; list-style: none; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface-2); font-size: 0.75rem; color: var(--color-text-muted); }
.diagnostics li { display: flex; align-items: center; gap: 8px; }
.empty-review { display: flex; align-items: flex-start; gap: 14px; border-color: var(--color-danger); color: var(--color-danger); }
.empty-review h2 { font-size: 1rem; color: var(--color-heading); }
.empty-review p { font-size: 0.8125rem; margin: 4px 0 0; }
.summary-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.summary-card { display: flex; flex-direction: column; gap: 12px; }
.summary-card h2, .term-card h2, .corrections-card h2, .diff-card h2, .warnings-card h2 { font-size: 1rem; }
.summary-card p, .term-card p, .corrections-card p, .diff-card p, .warnings-card p { font-size: 0.75rem; }
.form-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
.field--full { grid-column: 1 / -1; }
.unit-list { display: flex; flex-direction: column; gap: 10px; margin: 0; }
.unit-list div { display: flex; justify-content: space-between; gap: 12px; padding-bottom: 8px; border-bottom: 1px solid var(--color-border); }
.unit-list dt { color: var(--color-text-subtle); font-size: 0.75rem; }
.unit-list dd { margin: 0; font-size: 0.8125rem; text-align: right; }
.term-table { overflow-x: auto; }
table { width: 100%; border-collapse: collapse; font-size: 0.8125rem; }
th { text-align: left; padding: 8px 10px; color: var(--color-text-subtle); font-size: 0.6875rem; text-transform: uppercase; letter-spacing: 0.05em; border-bottom: 1px solid var(--color-border); }
td { padding: 8px 10px; border-bottom: 1px solid var(--color-border); }
.correction-list, .warning-list { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; font-size: 0.8125rem; color: var(--color-text-muted); }
.correction-list li, .warning-list li { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.correction-list .mono { color: var(--color-heading); }
.diff-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
.diff-grid > div { padding: 12px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface-2); min-width: 0; }
.diff-label { display: block; font-size: 0.6875rem; color: var(--color-text-subtle); text-transform: uppercase; letter-spacing: 0.05em; }
.diff-grid strong { font-size: 1.25rem; color: var(--color-heading); }
.diff-grid p { margin: 6px 0 0; font-size: 0.6875rem; color: var(--color-text-muted); overflow-wrap: anywhere; }
.commit-bar { display: flex; align-items: center; gap: 12px; padding: 16px; border-radius: var(--radius-lg); background: var(--color-surface); border: 1px solid var(--color-border); }
.commit-info { display: flex; flex-direction: column; flex: 1; }
.commit-info strong { font-size: 0.9375rem; }
.commit-info span { font-size: 0.75rem; }
@media (max-width: 900px) { .summary-grid, .diff-grid { grid-template-columns: 1fr; } }
@media (max-width: 700px) { .form-grid { grid-template-columns: 1fr; } .commit-bar { flex-wrap: wrap; } }
</style>
