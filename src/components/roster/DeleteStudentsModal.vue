<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import type { Student } from '@/types'

const props = defineProps<{
  open: boolean
  mode: 'single' | 'all'
  student: Student | null
  studentCount: number
}>()
const emit = defineEmits<{
  (e: 'update:open', value: boolean): void
  (e: 'deleted', payload: { mode: 'single' | 'all'; count: number; student?: Student }): void
}>()

const auth = useAuthStore()
const curriculum = useCurriculumStore()

const saving = ref(false)
const error = ref('')

const isAll = computed(() => props.mode === 'all')
const title = computed(() => isAll.value ? 'Clear all students?' : 'Delete student?')
const confirmLabel = computed(() => {
  if (saving.value) return isAll.value ? 'Clearing…' : 'Deleting…'
  return isAll.value ? 'Clear all students' : 'Delete student'
})

watch(
  [() => props.open, () => props.mode, () => props.student?.studentId],
  ([open]) => {
    if (!open) return
    saving.value = false
    error.value = ''
  },
)

function close() {
  if (saving.value) return
  emit('update:open', false)
}

async function confirmDelete() {
  if (!props.open || saving.value) return
  error.value = ''
  saving.value = true
  try {
    const actorId = auth.user?.uid ?? 'admin'
    if (isAll.value) {
      const count = await curriculum.deleteAllStudents(actorId)
      emit('deleted', { mode: 'all', count })
    } else {
      const student = props.student
      if (!student) throw new Error('No student selected.')
      await curriculum.deleteStudent(student.studentId, actorId)
      emit('deleted', { mode: 'single', count: 1, student })
    }
    emit('update:open', false)
  } catch (cause) {
    error.value = (cause as Error).message || 'Could not delete students from Realtime Database.'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div v-if="open" class="modal-backdrop" @click.self="close">
        <div class="modal card" role="dialog" aria-modal="true" :aria-label="title">
          <header class="modal__head">
            <div>
              <h2>{{ title }}</h2>
              <p class="text-muted">
                {{ isAll
                  ? 'Remove every student record from the roster.'
                  : 'Remove this student record from the roster.' }}
              </p>
            </div>
            <button class="icon-btn" type="button" aria-label="Close" @click="close"><AppIcon name="x" :size="18" /></button>
          </header>

          <div class="body">
            <div class="warning-box">
              <AppIcon name="alert" :size="18" />
              <div>
                <strong v-if="isAll">
                  Delete all {{ studentCount }} student{{ studentCount === 1 ? '' : 's' }} from Realtime Database?
                </strong>
                <strong v-else-if="student">
                  Delete {{ student.name }} ({{ student.studentId }}) permanently?
                </strong>
                <p>
                  This deletes the student record{{ isAll ? 's' : '' }} from <code>/students</code> in Realtime Database and removes
                  {{ isAll ? 'their' : 'the student’s' }} entries from academic review lists.
                  Curriculum versions, courses, settings, and audit logs are not changed. This cannot be undone.
                </p>
              </div>
            </div>
            <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>
          </div>

          <footer class="modal__foot">
            <button class="btn btn--secondary" type="button" :disabled="saving" @click="close">Cancel</button>
            <button class="btn btn--danger" type="button" :disabled="saving" @click="confirmDelete">
              <AppIcon name="trash" :size="15" /> {{ confirmLabel }}
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.modal-backdrop { position: fixed; inset: 0; z-index: 180; display: grid; place-items: center; background: rgba(5, 8, 10, 0.72); backdrop-filter: blur(4px); padding: 16px; }
.modal { width: min(560px, 100%); max-height: 90vh; overflow-y: auto; padding: 24px; }
.modal__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding-bottom: 16px; border-bottom: 1px solid var(--color-border); }
.modal__head h2 { font-size: 1.0625rem; }
.modal__head p { font-size: 0.75rem; margin-top: 2px; }
.body { display: flex; flex-direction: column; gap: 12px; padding: 18px 0 4px; }
.warning-box { display: flex; align-items: flex-start; gap: 10px; padding: 12px 14px; border-radius: var(--radius-md); background: var(--color-danger-soft); border: 1px solid var(--color-danger); color: var(--color-danger); }
.warning-box > svg { flex: 0 0 auto; margin-top: 1px; }
.warning-box strong { display: block; font-size: 0.8125rem; line-height: 1.45; }
.warning-box p { margin-top: 5px; font-size: 0.75rem; color: var(--color-text); line-height: 1.5; }
.warning-box code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.error { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--color-danger); font-size: 0.8125rem; }
.modal__foot { display: flex; justify-content: flex-end; gap: 10px; padding-top: 16px; margin-top: 14px; border-top: 1px solid var(--color-border); flex-wrap: wrap; }
.icon-btn { width: 32px; height: 32px; display: grid; place-items: center; border-radius: var(--radius-md); border: 1px solid var(--color-border); background: transparent; color: var(--color-text-muted); }
.icon-btn:hover { color: var(--color-heading); border-color: var(--color-border-strong); }
.icon-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
</style>
