<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import ProspectusMatrix from '@/components/curriculum/ProspectusMatrix.vue'
import CourseDetailDrawer from '@/components/curriculum/CourseDetailDrawer.vue'
import CourseEditor from '@/components/curriculum/CourseEditor.vue'
import SubjectRegistry from '@/components/curriculum/SubjectRegistry.vue'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { useTabMotion } from '@/composables/useTabMotion'
import { vMotionIndicator } from '@/directives/motionIndicator'
import type { Course, CurriculumVersion } from '@/types'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const curriculum = useCurriculumStore()

// Old `?view=graph` links (and unknown values) fall back to Versions.
const view = computed(() => {
  const requested = (route.query.view as string) || 'versions'
  return ['versions', 'courses', 'prospectus'].includes(requested) ? requested : 'versions'
})
const highlight = computed(() => route.query.course as string | undefined)
const viewDirection = useTabMotion(view, ['versions', 'courses', 'prospectus'] as const)
const tabIndicator = {
  selector: '.tab--active',
  variant: 'underline' as const,
  observe: '.tab',
}
const editorOpen = ref(false)
const editingCourse = ref<Course | null>(null)
const courseError = ref('')
const actionError = ref('')
const detailCourseId = ref<string | null>(null)
const detailCourse = computed(() =>
  curriculum.versionCourses.find((course) => course.id === detailCourseId.value) ?? null,
)
const visibleVersions = computed(() => curriculum.visibleVersions)
const selectedVersion = computed(() => curriculum.selectedVersion)
const curriculumLoading = computed(() => curriculum.loading && !curriculum.versions.length)
const addTerm = computed(() => {
  const year = Number(route.query.year)
  const semester = Number(route.query.sem)
  return {
    year: Number.isInteger(year) && year >= 1 ? year : 1,
    semester: semester === 2 || semester === 3 ? semester : 1,
  }
})

watch(() => curriculum.selectedVersionId, () => {
  detailCourseId.value = null
  if (view.value !== 'versions') {
    const query = { ...route.query }
    delete query.course
    void router.replace({ query })
  }
})

// `/curriculums/:id` deep links select that version once versions are loaded.
watch(
  [() => route.params.id, () => curriculum.visibleVersions],
  ([id]) => {
    if (typeof id !== 'string' || !id) return
    if (!curriculum.visibleVersions.some((version) => version.id === id)) return
    if (curriculum.selectedVersionId !== id) curriculum.selectVersion(id)
  },
  { immediate: true },
)

onMounted(async () => {
  await curriculum.load()
  if (auth.isAdmin) void curriculum.maybePurgeLegacy()
})

function setView(next: string) {
  detailCourseId.value = null
  actionError.value = ''
  router.push({ query: { view: next } })
}
function openAdd() {
  if (!selectedVersion.value) return
  courseError.value = ''
  editingCourse.value = null; editorOpen.value = true
}
function openEdit(course: Course) {
  courseError.value = ''
  editingCourse.value = course
  editorOpen.value = true
}
function closeEditor() {
  editorOpen.value = false
  courseError.value = ''
}
function openCourseDetail(course: Course) { detailCourseId.value = course.id }
function closeCourseDetail() { detailCourseId.value = null }
async function saveCourse(data: Omit<Course, 'id'>) {
  const editing = editingCourse.value
  courseError.value = ''
  try {
    if (editing) await curriculum.updateCourse(editing.id, data)
    else await curriculum.addCourse(data)
    editorOpen.value = false
  } catch (cause) {
    courseError.value = cause instanceof Error ? cause.message : 'Could not save this subject.'
  }
}
async function removeCourse(course: Course) {
  if (!confirm(`Remove ${course.code} from the prospectus?`)) return
  actionError.value = ''
  try {
    await curriculum.deleteCourse(course.id)
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Could not remove this subject from Realtime Database.'
  }
}
async function setActiveVersion(v: CurriculumVersion) {
  actionError.value = ''
  try {
    await curriculum.updateVersion(v.id, { isActive: true })
    curriculum.selectVersion(v.id)
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Could not set the active curriculum version.'
  }
}
async function removeVersion(v: CurriculumVersion) {
  const count = curriculum.courses.filter((c) => c.curriculumVersionId === v.id).length
  const remainingVersions = curriculum.visibleVersions.filter((version) => version.id !== v.id)
  const assignedCount = curriculum.students.filter((student) => student.curriculumVersionId === v.id).length
  actionError.value = ''
  if (!remainingVersions.length) {
    if (assignedCount > 0) {
      actionError.value = `Cannot delete the last curriculum version while ${assignedCount} ${assignedCount === 1 ? 'student is' : 'students are'} still assigned to it. Remove or move ${assignedCount === 1 ? 'that student' : 'those students'} first, or import another curriculum version.`
      return
    }
    const message = `Delete the last curriculum version "${v.code} (${v.year})"? This also deletes its ${count} subject(s) and any academic review lists linked to this version. No curriculum versions will remain; you can import a prospectus afterward. This cannot be undone.`
    if (!confirm(message)) return
  } else {
    const fallback = remainingVersions.find((version) => version.isActive) ?? remainingVersions[0]!
    const studentNote = assignedCount > 0
      ? ` ${assignedCount} student${assignedCount === 1 ? '' : 's'} in this version will be moved to ${fallback.code}.`
      : ''
    const message = `Delete curriculum version "${v.code} (${v.year})"? This also deletes its ${count} subject(s) and any linked academic review lists.${studentNote} This cannot be undone.`
    if (!confirm(message)) return
  }
  try {
    await curriculum.deleteVersion(v.id)
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Could not delete this curriculum version from Realtime Database.'
  }
}
</script>

<template>
  <div>
    <PageHeader eyebrow="Curriculum management" title="CpE Curriculums" subtitle="Maintain versioned prospectuses and subject matrices for the department.">
      <template #actions>
        <div class="page-actions">
          <label v-if="visibleVersions.length" class="version-select">Version
            <select v-model="curriculum.selectedVersionId" class="input">
              <option v-for="v in visibleVersions" :key="v.id" :value="v.id">{{ v.code }} ({{ v.year }})</option>
            </select>
          </label>
          <button v-if="auth.isAdmin && view === 'versions'" class="btn btn--secondary" @click="router.push('/curriculums/import')"><AppIcon name="file" :size="16" /> Import prospectus</button>
          <button v-if="auth.isAdmin && view === 'courses' && selectedVersion" class="btn btn--primary" @click="openAdd"><AppIcon name="plus" :size="16" /> Add subject</button>
        </div>
      </template>
    </PageHeader>

    <p v-if="actionError" class="error action-error" role="alert">
      <AppIcon name="alert" :size="14" /> {{ actionError }}
    </p>

    <div class="tabs" role="tablist" v-motion-indicator="tabIndicator">
      <button v-for="tab in [{ id: 'versions', label: 'Versions', icon: 'layers' }, { id: 'courses', label: 'Subject registry', icon: 'file' }, { id: 'prospectus', label: 'Prospectus matrix', icon: 'book' }]" :key="tab.id"
        class="tab" :class="{ 'tab--active': view === tab.id }" role="tab" :aria-selected="view === tab.id" @click="setView(tab.id)">
        <AppIcon :name="tab.icon" :size="16" /> {{ tab.label }}
      </button>
    </div>

    <div class="tabs-stage" :class="viewDirection === 'idle' ? '' : `tabs--${viewDirection}`">
    <!-- Versions -->
    <div v-if="view === 'versions'" key="versions" class="motion-tab-panel">
      <div v-if="curriculumLoading" class="card empty-state"><p class="text-muted">Loading curriculum versions…</p></div>
      <div v-else-if="!visibleVersions.length" class="card empty-state">
        <AppIcon name="layers" :size="26" />
        <h2>No curriculum versions yet</h2>
        <p class="text-muted">Import the OLD 2019–20 or NEW 2023–24 prospectus to create the first version.</p>
        <div class="empty-state__actions">
          <button v-if="auth.isAdmin" class="btn btn--primary" @click="router.push('/curriculums/import')"><AppIcon name="file" :size="16" /> Import prospectus</button>
        </div>
      </div>
      <div v-else class="version-grid">
      <article v-for="v in visibleVersions" :key="v.id" class="card version-card" :class="{ 'version-card--selected': v.id === curriculum.selectedVersionId }">
        <header>
          <span class="badge" :class="v.isActive ? 'badge--accent' : 'badge--muted'">{{ v.isActive ? 'Active' : 'Archived' }}</span>
          <span class="version-card__year mono">(AY {{ v.year }}–{{ v.year + 1 }})</span>
        </header>
        <h2>{{ v.code }}</h2>
        <p class="text-muted">{{ v.name }}</p>
        <p class="version-card__desc">{{ v.description || 'No description provided.' }}</p>
        <dl>
          <div><dt>Subjects</dt><dd>{{ curriculum.courses.filter((c) => c.curriculumVersionId === v.id).length }}</dd></div>
          <div><dt>Required units</dt><dd>{{ v.totalUnits }}</dd></div>
        </dl>
        <footer>
          <button class="btn btn--secondary btn--sm" @click="curriculum.selectVersion(v.id); setView('prospectus')">View prospectus <AppIcon name="arrowRight" :size="14" /></button>
          <button v-if="auth.isAdmin && !v.isActive" class="btn btn--ghost btn--sm" @click="setActiveVersion(v)">Set active</button>
          <button v-if="auth.isAdmin" class="btn btn--ghost btn--sm version-delete" @click="removeVersion(v)"><AppIcon name="trash" :size="14" /> Delete</button>
        </footer>
      </article>
      </div>
    </div>

    <!-- Subject registry -->
    <SubjectRegistry
      v-else-if="view === 'courses'"
      key="courses"
      class="motion-tab-panel"
      :courses="curriculum.versionCourses"
      :version="selectedVersion"
      :is-admin="auth.isAdmin"
      :highlight="highlight"
      :using-seed="curriculum.usingSeed"
      @open-course="openCourseDetail"
      @edit-course="openEdit"
      @remove-course="removeCourse"
    />

    <section v-else key="prospectus" class="card motion-tab-panel">
      <div class="prospectus-head">
        <div><h2>{{ selectedVersion?.name ?? 'No curriculum selected' }}</h2><p class="text-muted">Read-only subject matrix grouped by academic year and semester.</p></div>
        <div v-if="selectedVersion" class="prospectus-head__badges">
          <span class="badge" :class="selectedVersion.isActive ? 'badge--accent' : 'badge--muted'">{{ selectedVersion.isActive ? 'Active' : 'Archived' }}</span>
          <span class="badge badge--muted">{{ selectedVersion.code }} · AY {{ selectedVersion.year }}–{{ selectedVersion.year + 1 }}</span>
        </div>
      </div>
      <ProspectusMatrix :version-id="selectedVersion?.id" :highlight="highlight" @open-course="openCourseDetail" />
    </section>
    </div>

    <CourseDetailDrawer
      :course="detailCourse"
      :courses="curriculum.versionCourses"
      :version="selectedVersion"
      @close="closeCourseDetail"
      @select="openCourseDetail"
    />

    <CourseEditor :open="editorOpen" :course="editingCourse" :version-id="curriculum.selectedVersionId" :initial-year="addTerm.year" :initial-semester="addTerm.semester" :error="courseError" @close="closeEditor" @save="saveCourse" />
  </div>
</template>

<style scoped>
.action-error { display: flex; align-items: center; gap: 8px; margin-bottom: 16px; font-size: 0.8125rem; color: var(--color-danger); }
.version-select { display: flex; flex-direction: column; gap: 4px; font-size: 0.6875rem; color: var(--color-text-subtle); }
.version-select .input { min-width: 190px; }
/* Bottom-align header buttons with the Version dropdown; the label block is taller than the 40px controls. */
.page-actions { display: flex; align-items: flex-end; gap: 10px; flex-wrap: wrap; }
.tabs { display: flex; gap: 4px; border-bottom: 1px solid var(--color-border); margin-bottom: 20px; overflow-x: auto; }
.tab { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--color-text-muted); font-size: 0.8125rem; white-space: nowrap; }
.tab:hover { color: var(--color-text); }
.tab--active { color: var(--color-accent-text); font-weight: 500; }
.version-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(400px, 100%), 1fr)); gap: 16px; }
.empty-state { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 48px 24px; text-align: center; color: var(--color-text-subtle); }
.empty-state h2 { font-size: 1.0625rem; color: var(--color-heading); }
.empty-state p { font-size: 0.8125rem; max-width: 46ch; }
.empty-state__actions { display: flex; gap: 10px; margin-top: 8px; flex-wrap: wrap; justify-content: center; }
.version-card { display: flex; flex-direction: column; gap: 10px; border-top: 3px solid transparent; }
.version-card--selected { border-top-color: var(--color-accent); }
.version-card header { display: flex; justify-content: space-between; align-items: center; }
.version-card__year { color: var(--color-text-subtle); font-size: 0.8125rem; }
.version-card h2 { font-size: 1.125rem; }
.version-card p { font-size: 0.8125rem; }
.version-card__desc { color: var(--color-text-muted); flex: 1; }
.version-card dl { display: flex; gap: 24px; margin: 0; }
.version-card dl div { display: flex; flex-direction: column; }
.version-card dt { font-size: 0.6875rem; color: var(--color-text-subtle); text-transform: uppercase; letter-spacing: 0.06em; }
.version-card dd { font-size: 1rem; font-weight: 600; color: var(--color-heading); }
.version-card footer { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 6px; }
.version-card .btn { white-space: nowrap; flex-shrink: 0; }
.version-delete { color: var(--color-danger); margin-left: auto; }
.version-delete:hover { border-color: var(--color-danger); }
.prospectus-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }
.prospectus-head h2 { font-size: 1rem; }
.prospectus-head p { font-size: 0.75rem; }
.prospectus-head__badges { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; justify-content: flex-end; }
</style>
