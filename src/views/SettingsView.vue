<script setup lang="ts">
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import PageHeader from '@/components/ui/PageHeader.vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import ThemeSwitch from '@/components/ui/ThemeSwitch.vue'
import ProfilePanel from '@/components/settings/ProfilePanel.vue'
import AboutPanel from '@/components/settings/AboutPanel.vue'
import { useSettingsStore, defaultSettings, type AppSettings } from '@/stores/settings'
import { useAuthStore } from '@/stores/auth'
import { WALLPAPERS } from '@/lib/wallpapers'
import { useTabMotion } from '@/composables/useTabMotion'
import { vMotionIndicator } from '@/directives/motionIndicator'

const router = useRouter()
const route = useRoute()
const settings = useSettingsStore()
const auth = useAuthStore()

// Vue's reactive proxies cannot be passed to structuredClone — use a JSON clone.
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

const draft = reactive<AppSettings>(clone(defaultSettings))

watch(() => settings.settings, (value) => {
  Object.assign(draft, clone(value))
}, { immediate: true, deep: true })

const dirty = computed(() => JSON.stringify(draft) !== JSON.stringify(settings.settings))

// Preview the wallpaper choice as soon as the toggle or selection changes.
watch([() => draft.showWallpaper, () => draft.wallpaper], ([show, wallpaper]) => {
  settings.previewWallpaper(show, wallpaper)
}, { immediate: true })
onUnmounted(() => {
  settings.clearWallpaperPreview()
})

const featureToggles: Array<{ key: keyof AppSettings['features']; label: string; description: string }> = [
  { key: 'advisorAI', label: 'Gemini advisor', description: 'Allow Gemini to answer cohort and curriculum questions from the global top-bar Advisor, with local rules as fallback.' },
]

async function save() {
  const ok = await settings.save(clone(draft), auth.user?.uid ?? 'unknown')
  if (ok) router.push({ name: 'dashboard' })
}

function resetDefaults() {
  Object.assign(draft, clone(defaultSettings))
}

// Settings / Profile / About live on this page, selected via ?tab=. Faculty
// can open Profile and About; the app configuration tab stays admin-only.
type SettingsTab = 'settings' | 'profile' | 'about'
const tabTitles: Record<SettingsTab, { title: string; subtitle: string }> = {
  settings: { title: 'Settings', subtitle: 'Application-wide configuration. Changes apply to every user.' },
  profile: { title: 'Profile', subtitle: 'Manage your account, security, and appearance.' },
  about: { title: 'About', subtitle: 'What Syllora is and who it is built for.' },
}
const activeTab = ref<SettingsTab>(auth.isAdmin ? 'settings' : 'profile')
watch(() => [route.query.tab, auth.isAdmin] as const, ([value]) => {
  const requested = typeof value === 'string' && value in tabTitles ? value as SettingsTab : null
  let next: SettingsTab = requested ?? (auth.isAdmin ? 'settings' : 'profile')
  if (!auth.isAdmin && next === 'settings') next = 'profile'
  activeTab.value = next
}, { immediate: true })
function setTab(value: string) {
  if (!(value in tabTitles)) return
  const next: SettingsTab = !auth.isAdmin && value === 'settings' ? 'profile' : value as SettingsTab
  activeTab.value = next
  router.replace({ query: { tab: next } })
}
const headerMeta = computed(() => tabTitles[activeTab.value] ?? tabTitles.profile)
const tabDirection = useTabMotion(activeTab, ['settings', 'profile', 'about'] as const)
const tabIndicator = {
  selector: '[data-state="active"]',
  variant: 'underline' as const,
  observe: '[role="tab"]',
}

async function signOut() {
  if (auth.demoMode) await auth.endDemo()
  else await auth.logout()
  router.push({ name: 'login' })
}
</script>

<template>
  <div>
    <PageHeader eyebrow="Administration" :title="headerMeta.title" :subtitle="headerMeta.subtitle">
      <template #actions>
        <template v-if="activeTab === 'settings' && auth.isAdmin">
          <button class="btn btn--secondary" :disabled="!dirty" @click="resetDefaults"><AppIcon name="x" :size="16" /> Reset defaults</button>
          <button class="btn btn--primary" :disabled="!dirty || settings.saving" @click="save">
            <AppIcon name="check" :size="16" /> {{ settings.saving ? 'Saving…' : 'Save changes' }}
          </button>
        </template>
        <button class="btn btn--secondary" @click="signOut"><AppIcon name="logout" :size="16" /> Sign out</button>
      </template>
    </PageHeader>

    <TabsRoot v-model="activeTab" class="settings-tabs" :class="tabDirection === 'idle' ? '' : `tabs--${tabDirection}`">
      <TabsList class="tabs__list" aria-label="Settings sections" v-motion-indicator="tabIndicator">
        <TabsTrigger v-if="auth.isAdmin" class="tabs__trigger" value="settings" @click="setTab('settings')"><AppIcon name="settings" :size="16" /> Settings</TabsTrigger>
        <TabsTrigger class="tabs__trigger" value="profile" @click="setTab('profile')"><AppIcon name="user" :size="16" /> Profile</TabsTrigger>
        <TabsTrigger class="tabs__trigger" value="about" @click="setTab('about')"><AppIcon name="info" :size="16" /> About</TabsTrigger>
      </TabsList>

      <TabsContent value="settings" class="tabs__content">
    <div v-if="settings.usingDefaults" class="notice">
      <AppIcon name="info" :size="17" />
      <span>Showing built-in defaults. Realtime Database is not reachable in this session — saving will apply locally until cloud access is restored.</span>
    </div>
    <p v-if="settings.error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ settings.error }}</p>
    <p v-if="settings.savedAt && !settings.usingDefaults" class="ok"><AppIcon name="check" :size="14" /> Saved at {{ settings.savedAt.toLocaleTimeString() }}</p>

    <div class="settings-grid">
      <section class="card">
        <h2>Academic term defaults</h2>
        <p class="text-muted">Used across evaluations, advising, and academic review. New students default to the active curriculum version.</p>
        <label class="field">Current academic term
          <input v-model="draft.defaultTerm" class="input" placeholder="AY 2025-2026 / 1st Sem" />
          <span class="hint">Used to calculate next-semester blocked and unlocked subjects in catch-up plans.</span>
        </label>
        <label class="field">Current academic year
          <input v-model="draft.currentAcademicYear" class="input mono" placeholder="2025-2026" />
          <span class="hint">Format: YYYY-YYYY (e.g. 2025-2026). Changing this automatically advances every student's year level from their school year started.</span>
        </label>
      </section>

      <section class="card">
        <h2>Academic review</h2>
        <p class="text-muted">Approval rules for professor-managed subject lists.</p>
        <label class="field">Subject quorum
          <input v-model.number="draft.reviewQuorum" class="input mono" type="number" min="1" max="100" step="1" />
          <span class="hint">Requested-to-open lists below this many confirmed students need an override reason or rejection. Tutorial lists are exempt and follow the professor’s decision.</span>
        </label>
      </section>

      <section class="card">
        <h2>Appearance</h2>
        <p class="text-muted">Theme applies on this device. Campus wallpaper previews immediately; Save changes applies it for everyone.</p>
        <div class="setting-row">
          <div><strong>Dark / light theme</strong><p class="text-muted">Switch between the dark and light appearance</p></div>
          <ThemeSwitch />
        </div>
        <div class="setting-row">
          <div><strong>Show campus wallpaper</strong><p class="text-muted">Campus background shown behind the app</p></div>
          <label class="toggle">
            <input v-model="draft.showWallpaper" type="checkbox" />
            <span class="toggle__track"><span class="toggle__thumb" /></span>
          </label>
        </div>
        <fieldset v-if="draft.showWallpaper" class="wallpaper-picker">
          <legend>Campus wallpaper</legend>
          <div class="wallpaper-grid">
            <label v-for="option in WALLPAPERS" :key="option.id" class="wallpaper-option">
              <input v-model="draft.wallpaper" type="radio" name="wallpaper" :value="option.id" />
              <span class="wallpaper-option__card">
                <span class="wallpaper-option__thumb">
                  <img :src="option.src" alt="" />
                  <span v-if="draft.wallpaper === option.id" class="wallpaper-option__selected">
                    <AppIcon name="check" :size="12" /> Selected
                  </span>
                </span>
                <span class="wallpaper-option__meta">
                  <strong>{{ option.label }}</strong>
                  <small>{{ option.description }}</small>
                </span>
              </span>
            </label>
          </div>
        </fieldset>
      </section>

      <section class="card card--wide">
        <h2>Advisor availability</h2>
        <p class="text-muted">Control whether the optional Gemini advisor is available to staff. Cohort questions use aggregate data only, with local rules as fallback. Student diagnostic profiles use deterministic catch-up planning only.</p>
        <ul class="features">
          <li v-for="feature in featureToggles" :key="feature.key">
            <label class="toggle">
              <input v-model="draft.features[feature.key]" type="checkbox" />
              <span class="toggle__track"><span class="toggle__thumb" /></span>
            </label>
            <div><strong>{{ feature.label }}</strong><p class="text-muted">{{ feature.description }}</p></div>
          </li>
        </ul>
      </section>

      <section class="card card--wide audit-note">
        <AppIcon name="shield" :size="18" />
        <div><strong>Audited changes</strong><p class="text-muted">Every save writes an append-only entry to the audit log with your user ID and timestamp.</p></div>
      </section>
    </div>
      </TabsContent>

      <TabsContent value="profile" class="tabs__content">
        <ProfilePanel />
      </TabsContent>

      <TabsContent value="about" class="tabs__content">
        <AboutPanel />
      </TabsContent>
    </TabsRoot>
  </div>
</template>

<style scoped>
.notice { display: flex; align-items: center; gap: 10px; padding: 12px 16px; margin-bottom: 16px; border-radius: var(--radius-lg); background: var(--color-accent-soft); border: 1px solid var(--color-accent); color: var(--color-accent-text); font-size: 0.8125rem; }
.error { display: flex; align-items: center; gap: 8px; color: var(--color-danger); font-size: 0.8125rem; margin-bottom: 16px; }
.ok { display: flex; align-items: center; gap: 8px; color: var(--color-success); font-size: 0.8125rem; margin-bottom: 16px; }
.settings-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 20px; }
.card { display: flex; flex-direction: column; gap: 14px; }
.card--wide { grid-column: 1 / -1; }
.card h2 { font-size: 1.0625rem; }
.card > p { font-size: 0.8125rem; }
.hint { font-size: 0.75rem; color: var(--color-text-subtle); }
.settings-tabs { display: flex; flex-direction: column; gap: 16px; }
.tabs__list { display: flex; gap: 4px; border-bottom: 1px solid var(--color-border); overflow-x: auto; }
.tabs__trigger { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--color-text-muted); font-size: 0.8125rem; white-space: nowrap; }
.tabs__trigger[data-state='active'] { color: var(--color-accent-text); font-weight: 500; }
.tabs__content { outline: none; }
.setting-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px; border-radius: var(--radius-md); background: var(--color-surface-2); }
.setting-row strong { font-size: 0.875rem; }
.setting-row p { font-size: 0.75rem; }
.wallpaper-picker { display: flex; flex-direction: column; gap: 8px; min-width: 0; margin: 0; padding: 0; border: 0; }
.wallpaper-picker legend { padding: 0; margin-bottom: 8px; font-size: 0.8125rem; font-weight: 500; color: var(--color-text); }
.wallpaper-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.wallpaper-option { position: relative; display: block; min-width: 0; cursor: pointer; }
.wallpaper-option input { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.wallpaper-option__card { display: flex; flex-direction: column; gap: 8px; height: 100%; padding: 8px; border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface); transition: border-color var(--dur-micro) var(--ease), box-shadow var(--dur-micro) var(--ease), background-color var(--dur-micro) var(--ease); }
.wallpaper-option:hover .wallpaper-option__card { border-color: var(--color-border-strong); }
.wallpaper-option input:focus-visible + .wallpaper-option__card { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.wallpaper-option input:checked + .wallpaper-option__card { border-color: var(--color-accent); box-shadow: 0 0 0 1px var(--color-accent); background: var(--color-accent-soft); }
.wallpaper-option__thumb { position: relative; display: block; aspect-ratio: 4 / 3; overflow: hidden; border-radius: var(--radius-sm); background: var(--color-surface-2); }
.wallpaper-option__thumb img { display: block; width: 100%; height: 100%; object-fit: cover; }
.wallpaper-option__selected { position: absolute; top: 6px; right: 6px; display: inline-flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: var(--radius-pill); background: var(--color-accent); color: var(--color-on-accent); font-size: 0.6875rem; font-weight: 600; line-height: 1.5; }
.wallpaper-option__meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.wallpaper-option__meta strong { font-size: 0.8125rem; font-weight: 500; line-height: 1.3; }
.wallpaper-option__meta small { font-size: 0.6875rem; color: var(--color-text-subtle); line-height: 1.35; }
.features { display: flex; flex-direction: column; gap: 12px; }
.features li { display: flex; align-items: center; gap: 14px; padding: 12px; border-radius: var(--radius-md); background: var(--color-surface-2); }
.features strong { font-size: 0.875rem; }
.features p { font-size: 0.75rem; }
.toggle { display: inline-flex; cursor: pointer; }
.toggle input { position: absolute; opacity: 0; width: 1px; height: 1px; }
.toggle__track { width: 40px; height: 22px; border-radius: var(--radius-pill); background: var(--color-surface-muted); border: 1px solid var(--color-border-strong); padding: 2px; transition: background var(--dur-micro) var(--ease); }
.toggle__thumb { display: block; width: 16px; height: 16px; border-radius: var(--radius-pill); background: var(--color-text-muted); transition: transform var(--dur-micro) var(--ease); }
.toggle input:checked + .toggle__track { background: var(--color-accent); border-color: var(--color-accent); }
.toggle input:checked + .toggle__track .toggle__thumb { transform: translateX(18px); background: var(--color-on-accent); }
.toggle input:focus-visible + .toggle__track { outline: 2px solid var(--color-accent); outline-offset: 2px; }
.audit-note { flex-direction: row; align-items: flex-start; gap: 12px; }
.audit-note svg { color: var(--color-success); }
.audit-note strong { font-size: 0.875rem; }
.audit-note p { font-size: 0.75rem; }
@media (max-width: 800px) { .settings-grid { grid-template-columns: 1fr; } .card--wide { grid-column: auto; } }
@media (max-width: 520px) { .wallpaper-grid { grid-template-columns: 1fr; } }
</style>
