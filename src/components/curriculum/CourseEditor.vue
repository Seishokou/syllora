<script setup lang="ts">
import { computed, reactive, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { placementLabel, SEMESTER_OPTIONS, yearLabel } from '@/lib/placement'
import type { Course, CourseType } from '@/types'

const props = defineProps<{
  open: boolean
  course?: Course | null
  versionId: string
  initialYear?: number
  initialSemester?: number
  error?: string
}>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'save', data: Omit<Course, 'id'>): void }>()

const form = reactive({
  code: '', title: '', units: 3, yearLevel: 1, semester: 1,
  courseType: 'core' as CourseType, prerequisites: '',
})

/** The CpE prospectus is four years; keep any stored extra year editable. */
const yearOptions = computed(() => {
  const list = [1, 2, 3, 4]
  for (const value of [props.course?.yearLevel, Number(form.yearLevel)]) {
    if (Number.isInteger(value) && Number(value) > 4 && !list.includes(Number(value))) list.push(Number(value))
  }
  return list.sort((a, b) => a - b)
})

const placementPreview = computed(() =>
  placementLabel(Number(form.yearLevel), Number(form.semester)),
)

function startingYear(): number {
  const year = Number(props.initialYear)
  return Number.isInteger(year) && year >= 1 ? year : 1
}

function startingSemester(): number {
  const semester = Number(props.initialSemester)
  return semester === 2 || semester === 3 ? semester : 1
}

watch(() => props.open, (open) => {
  if (!open) return
  if (props.course) {
    Object.assign(form, {
      code: props.course.code, title: props.course.title, units: props.course.units,
      yearLevel: props.course.yearLevel, semester: props.course.semester,
      courseType: props.course.courseType, prerequisites: props.course.prerequisites.join(', '),
    })
  } else {
    Object.assign(form, {
      code: '', title: '', units: 3,
      yearLevel: startingYear(), semester: startingSemester(),
      courseType: 'core', prerequisites: '',
    })
  }
})

function save() {
  emit('save', {
    code: form.code.trim().toUpperCase(),
    title: form.title.trim(),
    units: Number(form.units),
    yearLevel: Number(form.yearLevel),
    semester: Number(form.semester),
    courseType: form.courseType,
    prerequisites: form.prerequisites.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean),
    curriculumVersionId: props.versionId,
  })
}
</script>

<template>
  <Teleport to="body">
      <Transition name="modal">
      <div v-if="open" class="modal-backdrop" @click.self="emit('close')">
        <div class="modal" role="dialog" aria-modal="true" :aria-label="course ? 'Edit subject' : 'Add subject'">
          <header class="modal__head">
            <h2>{{ course ? 'Edit subject' : 'Add subject' }}</h2>
            <button class="icon-btn" type="button" aria-label="Close" @click="emit('close')"><AppIcon name="x" :size="18" /></button>
          </header>
          <form @submit.prevent="save">
            <div class="grid">
              <label class="field">Course code<input v-model="form.code" class="input mono" required placeholder="CPE 321" /></label>
              <label class="field">Units<input v-model.number="form.units" class="input" type="number" min="1" max="12" required /></label>
            </div>
            <label class="field">Descriptive title<input v-model="form.title" class="input" required placeholder="Digital Systems Design" /></label>
            <div class="grid grid--3">
              <label class="field">Year level
                <select v-model.number="form.yearLevel" class="input">
                  <option v-for="year in yearOptions" :key="year" :value="year">{{ yearLabel(year) }}</option>
                </select>
              </label>
              <label class="field">Semester
                <select v-model.number="form.semester" class="input">
                  <option v-for="option in SEMESTER_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
              </label>
              <label class="field">Type
                <select v-model="form.courseType" class="input">
                  <option value="core">Major subject (Core)</option>
                  <option value="ge">Minor subject (General Education)</option>
                  <option value="elective">Elective</option>
                </select>
              </label>
            </div>
            <p class="placement-preview" aria-live="polite">
              <AppIcon name="info" :size="14" />
              This subject will appear in <strong>{{ placementPreview }}</strong>.
            </p>
            <label class="field">Prerequisites <span class="text-subtle">(comma-separated course codes)</span>
              <input v-model="form.prerequisites" class="input mono" placeholder="CPE 211, MATH 221" />
            </label>
            <p v-if="error" class="form-error" role="alert">{{ error }}</p>
            <footer class="modal__foot">
              <button class="btn btn--secondary" type="button" @click="emit('close')">Cancel</button>
              <button class="btn btn--primary" type="submit"><AppIcon name="check" :size="16" /> Save subject</button>
            </footer>
          </form>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop { position: fixed; inset: 0; z-index: 150; display: grid; place-items: center; background: rgba(5,8,10,0.72); backdrop-filter: blur(4px); padding: 16px; }
.modal { width: min(560px, 100%); max-height: 90vh; overflow-y: auto; border-radius: var(--radius-lg); border: 1px solid var(--color-border-strong); background: var(--color-surface); box-shadow: var(--shadow-lg); }
.modal__head { display: flex; align-items: center; justify-content: space-between; padding: 18px 22px; border-bottom: 1px solid var(--color-border); }
.modal__head h2 { font-size: 1.125rem; }
.icon-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); }
form { display: flex; flex-direction: column; gap: 16px; padding: 22px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
.grid--3 { grid-template-columns: repeat(3, 1fr); }
.placement-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: -4px 0 0;
  padding: 9px 12px;
  border-radius: var(--radius-md);
  background: var(--color-accent-soft);
  color: var(--color-text);
  font-size: 0.8125rem;
  line-height: 1.4;
}
.placement-preview :deep(svg) { flex: none; color: var(--color-accent-text); }
.placement-preview strong { color: var(--color-heading); font-weight: 600; }
.form-error { color: var(--color-danger); font-size: 0.8125rem; margin: 0; }
.modal__foot { display: flex; justify-content: flex-end; gap: 10px; border-top: 1px solid var(--color-border); padding-top: 16px; }
@media (max-width: 520px) {
  .grid, .grid--3 { grid-template-columns: 1fr; }
}
</style>
