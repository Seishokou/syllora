<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import { useAdvisorChatStore } from '@/stores/advisorChat'
import {
  isOverstaying,
  normalizeAcademicYearInput,
  yearLevelFromEntry,
  yearLevelLabel,
  type YearLevel,
} from '@/lib/academic'
import type { Role } from '@/types'

const emit = defineEmits<{ (e: 'open-command'): void }>()

const AdvisorChatDrawer = defineAsyncComponent(() => import('@/components/roster/AdvisorChatDrawer.vue'))
const advisorMounted = ref(false)

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const curriculum = useCurriculumStore()
const settings = useSettingsStore()
const advisorChat = useAdvisorChatStore()
const userMenuOpen = ref(false)
const yearWrapRef = ref<HTMLElement | null>(null)
const yearTriggerRef = ref<HTMLButtonElement | null>(null)
const yearInputRef = ref<HTMLInputElement | null>(null)
const yearEditorOpen = ref(false)
const yearInput = ref('')
const yearError = ref('')
const syncTerm = ref(true)
const yearSaving = ref(false)
const previewLevels: YearLevel[] = [1, 2, 3, 4]

const title = computed(() => (route.meta.title as string) || 'Syllora')
const headerYear = computed(() => settings.settings.currentAcademicYear)
const roleOptions: Role[] = ['admin', 'faculty']
const remoteUser = computed(() => auth.user as { photoURL?: string } | null)
const avatarUrl = computed(() => auth.profile?.avatarUrl || remoteUser.value?.photoURL || '')
const canEditYear = computed(() => auth.isAdmin && route.name !== 'settings')

const parsedYear = computed(() => normalizeAcademicYearInput(yearInput.value))
const normalizedYear = computed(() => parsedYear.value.value ?? '')
const yearInputError = computed(() => parsedYear.value.error ?? '')
const yearChanged = computed(() =>
  Boolean(normalizedYear.value) && normalizedYear.value !== headerYear.value,
)
const termSyncApplies = computed(() =>
  Boolean(normalizedYear.value)
  && yearChanged.value
  && settings.settings.defaultTerm.includes(headerYear.value),
)
const syncedTermPreview = computed(() => {
  if (!normalizedYear.value || normalizedYear.value === headerYear.value) {
    return settings.settings.defaultTerm
  }
  return settings.settings.defaultTerm.replace(headerYear.value, normalizedYear.value)
})
const yearPreview = computed(() => {
  const targetYear = normalizedYear.value
  if (!targetYear) return null
  const levels: Record<YearLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0 }
  let overstaying = 0
  for (const student of curriculum.students) {
    const level = yearLevelFromEntry(student.entryYear, targetYear)
    levels[level] += 1
    if (isOverstaying(student.entryYear, targetYear)) overstaying += 1
  }
  return { levels, overstaying, total: curriculum.students.length }
})

async function signOut() {
  userMenuOpen.value = false
  closeYearEditor()
  if (auth.demoMode) await auth.endDemo()
  else await auth.logout()
  router.push({ name: 'login' })
}

function preview(value: Role | null) {
  auth.setPreviewRole(value)
}

function openYearEditor() {
  if (!canEditYear.value || yearSaving.value) return
  userMenuOpen.value = false
  yearInput.value = headerYear.value
  syncTerm.value = true
  yearError.value = ''
  yearEditorOpen.value = true
  void nextTick(() => {
    yearInputRef.value?.focus()
    yearInputRef.value?.select()
  })
}

function closeYearEditor(restoreFocus = false) {
  if (yearSaving.value || !yearEditorOpen.value) return
  yearEditorOpen.value = false
  yearError.value = ''
  if (restoreFocus) {
    void nextTick(() => yearTriggerRef.value?.focus())
  }
}

function toggleYearEditor() {
  if (yearEditorOpen.value) closeYearEditor()
  else openYearEditor()
}

function toggleUserMenu() {
  if (yearEditorOpen.value) closeYearEditor()
  userMenuOpen.value = !userMenuOpen.value
}

async function saveYear() {
  if (!canEditYear.value || yearSaving.value || settings.saving) return
  if (!normalizedYear.value) {
    yearError.value = yearInputError.value || 'Enter a valid academic year.'
    return
  }
  if (!yearChanged.value) return
  yearError.value = ''
  yearSaving.value = true
  try {
    const result = await settings.saveAcademicYear(
      normalizedYear.value,
      auth.user?.uid ?? 'unknown',
      { syncTerm: termSyncApplies.value && syncTerm.value },
    )
    if (result.ok) {
      yearSaving.value = false
      closeYearEditor(true)
    } else {
      yearError.value = result.error ?? 'Could not save the academic year.'
    }
  } catch (cause) {
    yearError.value = cause instanceof Error && cause.message
      ? cause.message
      : 'Could not save the academic year.'
  } finally {
    yearSaving.value = false
  }
}

function onDocumentPointerDown(event: PointerEvent) {
  if (!yearEditorOpen.value) return
  const target = event.target
  if (target instanceof Node && yearWrapRef.value?.contains(target)) return
  closeYearEditor()
}

function openAdvisor() {
  userMenuOpen.value = false
  if (yearEditorOpen.value) closeYearEditor()
  advisorMounted.value = true
  advisorChat.openChat()
}

watch(() => route.name, () => {
  if (yearEditorOpen.value) closeYearEditor()
})
watch(() => auth.isAdmin, (isAdmin) => {
  if (!isAdmin && yearEditorOpen.value) closeYearEditor()
})

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown))
onBeforeUnmount(() => document.removeEventListener('pointerdown', onDocumentPointerDown))
</script>

<template>
  <header class="topbar">
    <div class="topbar__crumbs">
      <span class="crumb-root">Syllora</span>
      <AppIcon name="chevronRight" :size="14" class="crumb-sep" />
      <span class="crumb-current">{{ title }}</span>
    </div>

    <div class="topbar__actions">
      <button class="search-trigger" type="button" @click="emit('open-command')">
        <AppIcon name="search" :size="17" />
        <span>Search students, courses…</span>
        <kbd>⌘K</kbd>
      </button>

      <div
        v-if="canEditYear"
        ref="yearWrapRef"
        class="year-wrap"
        @keydown.esc.stop.prevent="closeYearEditor(true)"
      >
        <button
          ref="yearTriggerRef"
          class="chip chip--term year-trigger"
          :class="{ 'year-trigger--open': yearEditorOpen }"
          type="button"
          aria-haspopup="dialog"
          aria-controls="academic-year-editor"
          :aria-expanded="yearEditorOpen"
          :aria-label="`Change academic year. Current AY ${headerYear}`"
          title="Change academic year"
          @click="toggleYearEditor"
        >
          <span>AY {{ headerYear }}</span>
          <AppIcon name="edit" :size="12" />
        </button>

        <Transition name="flyout">
          <div
            v-if="yearEditorOpen"
            id="academic-year-editor"
            class="year-editor"
            role="dialog"
            aria-label="Change academic year"
          >
            <div class="year-editor__head">
              <strong>Academic year</strong>
              <p>Applies to everyone. Student year levels update automatically.</p>
            </div>

            <form class="year-editor__form" @submit.prevent="saveYear">
              <label class="year-editor__field">
                <span>Current academic year</span>
                <input
                  ref="yearInputRef"
                  v-model="yearInput"
                  class="input mono"
                  type="text"
                  inputmode="numeric"
                  autocomplete="off"
                  placeholder="2025-2026"
                  :aria-invalid="Boolean(yearError || yearInputError)"
                  :aria-describedby="yearError || yearInputError
                    ? 'academic-year-error academic-year-hint'
                    : 'academic-year-hint'"
                  @input="yearError = ''"
                />
              </label>
              <p id="academic-year-hint" class="year-editor__hint">
                Enter 2026, 2026-2027, or AY 2026-2027. Use consecutive years.
              </p>
              <p
                v-if="yearError || yearInputError"
                id="academic-year-error"
                class="year-editor__error"
                role="alert"
              >
                <AppIcon name="alert" :size="13" /> {{ yearError || yearInputError }}
              </p>

              <div v-if="yearPreview && !yearInputError" class="year-editor__preview">
                <div class="year-editor__levels" aria-label="Year level preview">
                  <span v-for="level in previewLevels" :key="level">
                    {{ yearLevelLabel(level) }} <strong>{{ yearPreview.levels[level] }}</strong>
                  </span>
                </div>
                <p v-if="yearPreview.overstaying" class="year-editor__warn">
                  <AppIcon name="alert" :size="13" />
                  {{ yearPreview.overstaying }} student{{ yearPreview.overstaying === 1 ? '' : 's' }} will be marked Overstaying.
                </p>
                <p v-else class="year-editor__note">No students will be marked Overstaying.</p>
                <p class="year-editor__note">Student records are not edited; year levels are derived automatically.</p>
              </div>

              <label v-if="termSyncApplies && !yearInputError" class="year-editor__sync">
                <input v-model="syncTerm" type="checkbox" />
                <span>Also update current term to <code>{{ syncedTermPreview }}</code></span>
              </label>

              <div class="year-editor__actions">
                <button
                  class="btn btn--secondary btn--sm"
                  type="button"
                  :disabled="yearSaving || settings.saving"
                  @click="closeYearEditor(true)"
                >
                  Cancel
                </button>
                <button
                  class="btn btn--primary btn--sm"
                  type="submit"
                  :disabled="!yearChanged || Boolean(yearInputError) || yearSaving || settings.saving"
                >
                  <AppIcon name="check" :size="14" />
                  {{ yearSaving || settings.saving ? 'Saving…' : 'Save AY' }}
                </button>
              </div>
            </form>
          </div>
        </Transition>
      </div>
      <span v-else class="chip chip--term">AY {{ headerYear }}</span>

      <button class="advisor-trigger" type="button" aria-label="Open advisor chat" @click="openAdvisor">
        <AppIcon name="sparkles" :size="17" />
        <span>Advisor</span>
      </button>

      <div class="user-wrap">
        <button class="user-btn" type="button" :aria-expanded="userMenuOpen" @click="toggleUserMenu">
          <span class="avatar">
            <img v-if="avatarUrl" :src="avatarUrl" alt="" loading="lazy" />
            <template v-else>{{ auth.initials }}</template>
          </span>
          <span class="user-meta">
            <strong>{{ auth.profile?.displayName || 'Guest' }}</strong>
            <small>{{ auth.role }}<template v-if="auth.previewRole"> · preview</template></small>
          </span>
          <AppIcon name="chevronDown" :size="14" class="user-chev" :class="{ 'user-chev--open': userMenuOpen }" />
        </button>

        <Transition name="flyout">
        <div v-if="userMenuOpen" class="user-menu">
          <div class="menu-head">
            <strong>{{ auth.profile?.displayName || 'Guest' }}</strong>
            <span class="text-muted">{{ auth.profile?.email }}</span>
          </div>
          <RouterLink class="menu-item" to="/account" @click="userMenuOpen = false">
            <AppIcon name="user" :size="16" /> Account settings
          </RouterLink>
          <div class="menu-section">Preview role (UI only)</div>
          <div class="role-switch">
            <button
              v-for="option in roleOptions"
              :key="option"
              type="button"
              class="role-pill"
              :class="{ 'role-pill--active': auth.role === option }"
              @click="preview(option)"
            >
              {{ option }}
            </button>
          </div>
          <button v-if="auth.previewRole" class="menu-item" type="button" @click="preview(null)">
            <AppIcon name="x" :size="16" /> Clear preview
          </button>
          <div class="divider" />
          <button v-if="auth.demoMode" class="menu-item" type="button" @click="signOut">
            <AppIcon name="x" :size="16" /> Exit demo mode
          </button>
          <button class="menu-item menu-item--danger" type="button" @click="signOut">
            <AppIcon name="logout" :size="16" /> Sign out
          </button>
        </div>
        </Transition>
      </div>
    </div>
  </header>

  <AdvisorChatDrawer v-if="advisorMounted" />
</template>

<style scoped>
.topbar {
  height: var(--topbar-height);
  flex: 0 0 var(--topbar-height);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 0 24px;
  background: var(--color-topbar-bg);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--color-topbar-border);
  position: sticky;
  top: 0;
  z-index: 15;
  transition: background-color var(--dur-page) var(--ease), border-color var(--dur-page) var(--ease);
}
.topbar__crumbs { display: flex; align-items: center; gap: 8px; font-size: 0.875rem; min-width: 0; }
.crumb-root { color: var(--color-topbar-subtle); }
.crumb-sep { color: var(--color-topbar-subtle); }
.crumb-current { color: var(--color-topbar-text); font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

.topbar__actions { display: flex; align-items: center; gap: 10px; }
.search-trigger {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 280px;
  height: 36px;
  padding: 0 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-topbar-border-strong);
  background: var(--color-topbar-surface);
  color: var(--color-topbar-muted);
  font-size: 0.8125rem;
  text-align: left;
}
.search-trigger:hover { border-color: var(--color-topbar-accent); color: var(--color-topbar-text); }
.search-trigger kbd { margin-left: auto; }
kbd {
  padding: 1px 5px;
  border: 1px solid var(--color-topbar-border-strong);
  border-radius: var(--radius-sm);
  font-family: var(--font-mono);
  font-size: 0.6875rem;
}
.chip {
  padding: 4px 10px;
  border-radius: var(--radius-pill);
  font-size: 0.75rem;
  border: 1px solid var(--color-topbar-border-strong);
  color: var(--color-topbar-muted);
}
.year-wrap { position: relative; }
.year-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: transparent;
  font-family: inherit;
  line-height: 1.4;
  cursor: pointer;
  transition:
    color var(--dur-micro) var(--ease),
    border-color var(--dur-micro) var(--ease),
    background-color var(--dur-micro) var(--ease);
}
.year-trigger svg { flex: 0 0 auto; opacity: 0.8; }
.year-trigger:hover,
.year-trigger--open {
  color: var(--color-topbar-text);
  border-color: var(--color-topbar-accent);
  background: var(--color-topbar-hover);
}
.year-trigger:focus-visible { outline: 2px solid var(--color-topbar-accent); outline-offset: 2px; }
.year-editor {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 300px;
  padding: 14px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-strong);
  background: var(--color-flyout-bg);
  backdrop-filter: blur(20px) saturate(1.4);
  -webkit-backdrop-filter: blur(20px) saturate(1.4);
  box-shadow: var(--shadow-lg), 0 0 0 1px rgba(255, 255, 255, 0.06) inset;
  color: var(--color-text);
  z-index: 50;
}
.year-editor__head strong { display: block; font-size: 0.875rem; color: var(--color-heading); }
.year-editor__head p { margin-top: 2px; font-size: 0.6875rem; color: var(--color-text-muted); line-height: 1.4; }
.year-editor__form { display: flex; flex-direction: column; gap: 10px; margin-top: 12px; }
.year-editor__field { display: flex; flex-direction: column; gap: 4px; font-size: 0.75rem; color: var(--color-text-muted); }
.year-editor__field .input { min-height: 36px; padding: 6px 10px; font-size: 0.8125rem; }
.year-editor__hint { margin: 0; font-size: 0.6875rem; color: var(--color-text-subtle); line-height: 1.4; }
.year-editor__error { display: flex; align-items: flex-start; gap: 5px; margin: 0; color: var(--color-danger); font-size: 0.75rem; line-height: 1.4; }
.year-editor__error svg, .year-editor__warn svg { flex: 0 0 auto; margin-top: 1px; }
.year-editor__preview {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 9px 10px;
  border-radius: var(--radius-md);
  background: var(--color-surface-2);
  border: 1px solid var(--color-border);
}
.year-editor__levels { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: 0.6875rem; color: var(--color-text-muted); }
.year-editor__levels strong { color: var(--color-heading); font-weight: 600; }
.year-editor__note, .year-editor__warn { margin: 0; font-size: 0.6875rem; line-height: 1.4; color: var(--color-text-muted); }
.year-editor__warn { display: flex; align-items: flex-start; gap: 5px; color: var(--color-warning); }
.year-editor__sync { display: flex; align-items: flex-start; gap: 7px; font-size: 0.75rem; color: var(--color-text); line-height: 1.4; cursor: pointer; }
.year-editor__sync input { margin-top: 2px; accent-color: var(--color-accent); }
.year-editor__sync code { font-family: var(--font-mono); font-size: 0.6875rem; color: var(--color-text-muted); overflow-wrap: anywhere; }
.year-editor__actions { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
.advisor-trigger {
  display: inline-flex; align-items: center; gap: 8px;
  height: 36px; padding: 0 11px;
  border-radius: var(--radius-md); border: 1px solid var(--color-topbar-border-strong);
  background: var(--color-topbar-surface); color: var(--color-topbar-muted);
  font-size: 0.8125rem; cursor: pointer;
  transition: color var(--dur-micro) var(--ease), border-color var(--dur-micro) var(--ease), background-color var(--dur-micro) var(--ease);
}
.advisor-trigger:hover { color: var(--color-topbar-text); border-color: var(--color-topbar-accent); background: var(--color-topbar-hover); }
.user-wrap { position: relative; }
.user-btn {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 8px;
  border-radius: var(--radius-md);
  border: 1px solid transparent;
  background: transparent;
  color: var(--color-topbar-muted);
}
.user-btn:hover { background: var(--color-topbar-hover); }
.user-chev {
  transition: transform 220ms var(--ease), color 150ms var(--ease);
}
.user-chev--open {
  transform: rotate(180deg);
  color: var(--color-topbar-accent);
}
.avatar {
  position: relative;
  overflow: hidden;
  width: 30px;
  height: 30px;
  flex: 0 0 auto;
  display: grid;
  place-items: center;
  border-radius: var(--radius-pill);
  background: var(--color-topbar-soft);
  color: var(--color-topbar-text);
  font-size: 0.75rem;
  font-weight: 600;
}
.avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: inherit; }
.user-meta { display: flex; flex-direction: column; align-items: flex-start; line-height: 1.2; }
.user-meta strong { font-size: 0.8125rem; color: var(--color-topbar-text); }
.user-meta small { font-size: 0.6875rem; color: var(--color-topbar-subtle); text-transform: capitalize; }

.user-menu {
  position: absolute;
  top: calc(100% + 8px);
  right: 0;
  width: 250px;
  padding: 8px;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-strong);
  background: var(--color-flyout-bg);
  backdrop-filter: blur(20px) saturate(1.4);
  -webkit-backdrop-filter: blur(20px) saturate(1.4);
  box-shadow: var(--shadow-lg), 0 0 0 1px rgba(255, 255, 255, 0.06) inset;
  transform-origin: top right;
  z-index: 50;
}
.menu-head { display: flex; flex-direction: column; padding: 8px 10px 12px; }
.menu-head strong { font-size: 0.875rem; }
.menu-head span { font-size: 0.75rem; }
.menu-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 10px;
  border-radius: var(--radius-md);
  background: transparent;
  border: 0;
  color: var(--color-text);
  font-size: 0.8125rem;
  text-align: left;
  text-decoration: none !important;
}
.menu-item:hover { background: var(--color-surface-hover); }
.menu-item--danger { color: var(--color-danger); }
.menu-section { padding: 10px 10px 6px; font-size: 0.6875rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--color-text-subtle); }
.role-switch { display: flex; gap: 4px; padding: 0 10px 8px; }
.role-pill {
  flex: 1;
  padding: 5px 0;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: transparent;
  color: var(--color-text-muted);
  font-size: 0.6875rem;
  text-transform: capitalize;
}
.role-pill--active { background: var(--color-accent); color: var(--color-on-accent); border-color: var(--color-accent); font-weight: 600; }
.divider { margin: 6px 0; }

@media (max-width: 900px) {
  .search-trigger { width: 160px; }
  .search-trigger kbd, .user-meta, .year-wrap, .chip, .advisor-trigger span { display: none; }
}
</style>
