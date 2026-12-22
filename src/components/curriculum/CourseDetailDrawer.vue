<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { coursePlacement, courseTypeLabel } from '@/lib/placement'
import { normalizeCode } from '@/lib/prospectusCommon'
import type { Course, CurriculumVersion } from '@/types'

const props = defineProps<{
  course: Course | null
  courses: Course[]
  version?: CurriculumVersion | null
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'select', course: Course): void
}>()

interface PrerequisiteEntry {
  code: string
  course: Course | null
}

interface DisplayNote {
  label: string
  text: string
}

const panel = ref<HTMLElement | null>(null)
const body = ref<HTMLElement | null>(null)
const locked = ref(false)
let previousOverflow = ''

function findCourse(code: string): Course | null {
  const normalized = normalizeCode(code)
  return props.courses.find((entry) => normalizeCode(entry.code) === normalized) ?? null
}

const prerequisites = computed<PrerequisiteEntry[]>(() =>
  (props.course?.prerequisites ?? []).map((code) => ({ code, course: findCourse(code) })),
)

const dependents = computed(() => {
  const target = props.course
  if (!target) return []
  const targetCode = normalizeCode(target.code)
  return props.courses
    .filter((entry) => entry.id !== target.id
      && entry.prerequisites.some((code) => normalizeCode(code) === targetCode))
    .sort((a, b) => a.yearLevel - b.yearLevel || a.semester - b.semester || a.code.localeCompare(b.code))
})

const notes = computed<DisplayNote[]>(() => (props.course?.notes ?? []).map(cleanNote))

const typeLabel = computed(() => (props.course ? courseTypeLabel(props.course.courseType) : ''))

const typeBadgeClass = computed(() => {
  if (props.course?.courseType === 'ge') return 'badge--success'
  if (props.course?.courseType === 'elective') return 'badge--muted'
  return 'badge--accent'
})

const hasMissingHours = computed(() =>
  props.course != null && (props.course.lec == null || props.course.lab == null),
)

function hours(value: number | undefined): string {
  return value == null ? '—' : String(value)
}

function placement(course: Course): string {
  return coursePlacement(course)
}

function cleanNote(note: string): DisplayNote {
  const standing = note.match(/^Standing note:\s*(.+)$/i)
  if (standing) return { label: 'Standing', text: standing[1]!.trim() }

  const plain = note.match(/^Note:\s*(.+)$/i)
  if (plain) return { label: 'Note', text: plain[1]!.trim() }

  const coRequisite = note.match(/^Co-requisite\s+(.+?)(?:\s+is not stored as a prerequisite)?\.?$/i)
  if (coRequisite) return { label: 'Co-requisite', text: coRequisite[1]!.trim() }

  return { label: 'Note', text: note }
}

function entryTitle(entry: PrerequisiteEntry): string {
  if (!entry.course) return `${entry.code} is not part of this prospectus`
  return `${entry.course.code} — ${entry.course.title} (Lec ${hours(entry.course.lec)} · Lab ${hours(entry.course.lab)} · ${entry.course.units}u)`
}

function selectPrerequisite(entry: PrerequisiteEntry) {
  if (entry.course) emit('select', entry.course)
}

function onPanelKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.stopPropagation()
    emit('close')
    return
  }
  if (event.key !== 'Tab' || !panel.value) return

  const focusable = [...panel.value.querySelectorAll<HTMLElement>(
    'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
  )].filter((element) => element.offsetParent !== null)

  if (!focusable.length) return
  const first = focusable[0]!
  const last = focusable[focusable.length - 1]!
  const active = document.activeElement

  if (event.shiftKey && (active === first || active === panel.value)) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

watch(() => props.course, (course) => {
  if (course) {
    if (!locked.value) {
      previousOverflow = document.body.style.overflow
      document.body.style.overflow = 'hidden'
      locked.value = true
    }
    if (body.value) body.value.scrollTop = 0
    panel.value?.focus()
  } else if (locked.value) {
    document.body.style.overflow = previousOverflow
    locked.value = false
  }
}, { immediate: true, flush: 'post' })

onBeforeUnmount(() => {
  if (locked.value) document.body.style.overflow = previousOverflow
})
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="course" class="drawer-backdrop" @click.self="emit('close')">
        <aside
          ref="panel"
          class="drawer"
          role="dialog"
          aria-modal="true"
          aria-labelledby="course-drawer-title"
          tabindex="-1"
          @keydown="onPanelKeydown"
        >
          <header class="drawer__head">
            <div class="drawer__identity">
              <div class="drawer__meta-row">
                <span class="badge" :class="typeBadgeClass">{{ typeLabel }}</span>
                <span v-if="version" class="drawer__version">{{ version.code }} · {{ version.year }}</span>
              </div>
              <code class="drawer__code">{{ course.code }}</code>
              <h2 id="course-drawer-title">{{ course.title }}</h2>
              <p class="drawer__placement">{{ placement(course) }}</p>
            </div>
            <button class="icon-btn" type="button" aria-label="Close subject details" @click="emit('close')">
              <AppIcon name="x" :size="18" />
            </button>
          </header>

          <div ref="body" class="drawer__body">
            <section class="hours" aria-label="Lecture, laboratory, and unit load">
              <div class="hour-card">
                <span class="hour-card__label">Lec</span>
                <strong>{{ hours(course.lec) }}</strong>
                <span class="hour-card__unit">hrs / week</span>
              </div>
              <div class="hour-card">
                <span class="hour-card__label">Lab</span>
                <strong>{{ hours(course.lab) }}</strong>
                <span class="hour-card__unit">hrs / week</span>
              </div>
              <div class="hour-card hour-card--total">
                <span class="hour-card__label">Units</span>
                <strong>{{ course.units }}</strong>
                <span class="hour-card__unit">total</span>
              </div>
            </section>

            <p v-if="hasMissingHours" class="hours-note">
              <AppIcon name="info" :size="14" />
              Lec/Lab hours aren't recorded for this subject. Re-import the source prospectus to fill them in.
            </p>

            <section class="detail-section">
              <header class="section-head">
                <h3>Prerequisites</h3>
                <span>{{ prerequisites.length || 'None' }}</span>
              </header>
              <div v-if="prerequisites.length" class="chips">
                <button
                  v-for="entry in prerequisites"
                  :key="entry.code"
                  type="button"
                  class="chip"
                  :disabled="!entry.course"
                  :title="entryTitle(entry)"
                  @click="selectPrerequisite(entry)"
                >
                  <span class="chip__code">{{ entry.code }}</span>
                  <span class="chip__title">{{ entry.course?.title ?? 'Not in this prospectus' }}</span>
                  <AppIcon v-if="entry.course" name="chevronRight" :size="13" />
                </button>
              </div>
              <p v-else class="section-empty">No prerequisites are listed for this subject.</p>
            </section>

            <section v-if="notes.length" class="detail-section">
              <header class="section-head">
                <h3>Notes</h3>
                <span>{{ notes.length }}</span>
              </header>
              <ul class="notes">
                <li v-for="(note, index) in notes" :key="`${note.label}-${index}`">
                  <span class="note-label">{{ note.label }}</span>
                  <span>{{ note.text }}</span>
                </li>
              </ul>
            </section>

            <section class="detail-section">
              <header class="section-head">
                <h3>Required by</h3>
                <span>{{ dependents.length || 'None' }}</span>
              </header>
              <p v-if="dependents.length" class="section-hint">
                Subjects that list {{ course.code }} as a prerequisite.
              </p>
              <ul v-if="dependents.length" class="dependents">
                <li v-for="dependent in dependents" :key="dependent.id">
                  <button type="button" class="dependent" @click="emit('select', dependent)">
                    <span class="dependent__main">
                      <code>{{ dependent.code }}</code>
                      <span>{{ dependent.title }}</span>
                    </span>
                    <span class="dependent__side">
                      {{ placement(dependent) }}
                      <AppIcon name="chevronRight" :size="13" />
                    </span>
                  </button>
                </li>
              </ul>
              <p v-else class="section-empty">No subjects in this prospectus require it.</p>
            </section>
          </div>

          <footer class="drawer__foot">
            <p>Read-only curriculum data{{ version ? ` · ${version.code}` : '' }}</p>
            <button class="btn btn--secondary btn--sm" type="button" @click="emit('close')">Close</button>
          </footer>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drawer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 140;
  display: flex;
  justify-content: flex-end;
  background-color: rgba(5, 8, 10, 0.52);
  backdrop-filter: blur(2px);
}
.drawer {
  width: min(460px, 100%);
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  border-left: 1px solid var(--color-border-strong);
  box-shadow: var(--shadow-lg);
  outline: none;
}
.drawer__head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding: 24px 24px 18px;
  border-bottom: 1px solid var(--color-border);
}
.drawer__identity { min-width: 0; }
.drawer__meta-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
.drawer__version { font-size: 0.6875rem; letter-spacing: 0.04em; color: var(--color-text-subtle); }
.drawer__code { font-family: var(--font-mono); font-size: 0.8125rem; font-weight: 600; color: var(--color-heading); }
.drawer__head h2 { margin: 4px 0 0; font-size: 1.25rem; line-height: 1.3; overflow-wrap: anywhere; }
.drawer__placement { margin: 6px 0 0; font-size: 0.75rem; color: var(--color-text-muted); }
.icon-btn {
  flex: none;
  width: 36px;
  height: 36px;
  display: grid;
  place-items: center;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text-muted);
}
.icon-btn:hover { color: var(--color-heading); border-color: var(--color-border-strong); }
.icon-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.drawer__body {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 20px 24px 28px;
}
.hours { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
.hour-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-2);
}
.hour-card--total { border-color: var(--color-accent); background: var(--color-accent-soft); }
.hour-card__label {
  font-size: 0.6875rem;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--color-text-subtle);
}
.hour-card strong {
  font-size: 1.5rem;
  line-height: 1.1;
  color: var(--color-heading);
  font-variant-numeric: tabular-nums;
}
.hour-card__unit { font-size: 0.6875rem; color: var(--color-text-subtle); }
.hours-note {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin: -12px 0 0;
  font-size: 0.75rem;
  line-height: 1.45;
  color: var(--color-text-muted);
}
.hours-note :deep(svg) { flex: none; margin-top: 1px; }
.detail-section { display: flex; flex-direction: column; gap: 10px; }
.section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.section-head h3 {
  margin: 0;
  font-size: 0.8125rem;
  font-weight: 500;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--color-text-subtle);
}
.section-head span { font-size: 0.6875rem; color: var(--color-text-subtle); }
.section-hint { margin: -4px 0 0; font-size: 0.75rem; color: var(--color-text-muted); }
.section-empty {
  margin: 0;
  padding: 12px 14px;
  border: 1px dashed var(--color-border);
  border-radius: var(--radius-md);
  font-size: 0.8125rem;
  color: var(--color-text-subtle);
}
.chips { display: flex; flex-direction: column; gap: 6px; }
.chip {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-2);
  color: var(--color-text);
  text-align: left;
  transition: border-color 0.2s, background-color 0.2s;
}
.chip:hover:not(:disabled) { border-color: var(--color-accent); background: var(--color-surface); }
.chip:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.chip:disabled { cursor: default; opacity: 0.72; }
.chip__code { flex: none; font-family: var(--font-mono); font-size: 0.75rem; font-weight: 600; color: var(--color-heading); }
.chip__title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.75rem;
  color: var(--color-text-muted);
}
.chip :deep(svg) { flex: none; color: var(--color-text-subtle); }
.notes { list-style: none; display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; }
.notes li {
  display: flex;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-2);
  font-size: 0.75rem;
  line-height: 1.45;
  color: var(--color-text-muted);
}
.note-label {
  flex: none;
  padding-top: 1px;
  font-size: 0.625rem;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.07em;
  color: var(--color-accent-text);
}
.dependents { list-style: none; display: flex; flex-direction: column; gap: 6px; margin: 0; padding: 0; }
.dependent {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-2);
  text-align: left;
  transition: border-color 0.2s, background-color 0.2s;
}
.dependent:hover { border-color: var(--color-accent); background: var(--color-surface); }
.dependent:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.dependent__main { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dependent__main code { font-family: var(--font-mono); font-size: 0.75rem; font-weight: 600; color: var(--color-heading); }
.dependent__main span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.75rem;
  color: var(--color-text-muted);
}
.dependent__side {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 0.6875rem;
  color: var(--color-text-subtle);
}
.drawer__foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 24px;
  border-top: 1px solid var(--color-border);
  background: var(--color-surface);
}
.drawer__foot p { margin: 0; font-size: 0.6875rem; color: var(--color-text-subtle); }
.drawer-enter-active, .drawer-leave-active { transition: background-color 0.25s cubic-bezier(0.2, 0, 0, 1); }
.drawer-enter-active .drawer, .drawer-leave-active .drawer { transition: transform 0.25s cubic-bezier(0.2, 0, 0, 1); }
.drawer-enter-from, .drawer-leave-to { background-color: rgba(5, 8, 10, 0); }
.drawer-enter-from .drawer, .drawer-leave-to .drawer { transform: translateX(100%); }
@media (max-width: 520px) {
  .drawer__head { padding: 20px 18px 16px; }
  .drawer__body { padding: 18px 18px 24px; }
  .drawer__foot { padding: 12px 18px; }
  .hours { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@media (prefers-reduced-motion: reduce) {
  .drawer-enter-active, .drawer-leave-active,
  .drawer-enter-active .drawer, .drawer-leave-active .drawer { transition: none; }
}
</style>
