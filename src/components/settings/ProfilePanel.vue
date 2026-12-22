<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { TabsContent, TabsList, TabsRoot, TabsTrigger } from 'reka-ui'
import { EmailAuthProvider, reauthenticateWithCredential, updatePassword } from 'firebase/auth'
import { auth as firebaseAuth } from '@/firebase'
import AppIcon from '@/components/ui/AppIcon.vue'
import ThemeSwitch from '@/components/ui/ThemeSwitch.vue'
import { useAuthStore } from '@/stores/auth'
import { useAvatar } from '@/composables/useAvatar'
import { useTabMotion } from '@/composables/useTabMotion'
import { vMotionIndicator } from '@/directives/motionIndicator'

const auth = useAuthStore()
type ProfileSection = 'details' | 'security' | 'appearance'
const profileTab = ref<ProfileSection>('details')
const tabDirection = useTabMotion(profileTab, ['details', 'security', 'appearance'] as const)
const tabIndicator = {
  selector: '[data-state="active"]',
  variant: 'underline' as const,
  observe: '[role="tab"]',
}
const { avatarUrl, busy, error: avatarError, previewUrl, pendingFile, choose, cancel, upload, remove } = useAvatar()
const avatarNotice = ref('')
const fileInput = ref<HTMLInputElement | null>(null)

const name = ref(auth.profile?.displayName || '')
watch(() => auth.profile?.displayName, (displayName) => {
  if (displayName && !name.value) name.value = displayName
}, { immediate: true })

const saving = ref(false)
const message = ref('')
const error = ref('')
const email = computed(() => auth.user?.email ?? auth.profile?.email ?? '')

async function saveProfile() {
  message.value = ''; error.value = ''; saving.value = true
  try {
    await auth.updateDisplayName(name.value)
    message.value = 'Profile updated.'
  } catch (e: any) {
    error.value = e?.message || 'Update failed.'
  } finally {
    saving.value = false
  }
}

const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const passwordBusy = ref(false)

async function changePassword() {
  message.value = ''; error.value = ''
  if (newPassword.value.length < 6) { error.value = 'New password must be at least 6 characters.'; return }
  if (newPassword.value !== confirmPassword.value) { error.value = 'Passwords do not match.'; return }
  const user = firebaseAuth.currentUser
  if (!user || !user.email) { error.value = 'No signed-in account found.'; return }
  passwordBusy.value = true
  try {
    const credential = EmailAuthProvider.credential(user.email, currentPassword.value)
    await reauthenticateWithCredential(user, credential)
    await updatePassword(user, newPassword.value)
    currentPassword.value = ''; newPassword.value = ''; confirmPassword.value = ''
    message.value = 'Password changed.'
  } catch (e: any) {
    error.value = e?.code === 'auth/invalid-credential'
      ? 'Current password is incorrect.'
      : e?.code === 'auth/requires-recent-login'
        ? 'Please sign out and sign in again before changing your password.'
        : e?.message || 'Password change failed.'
  } finally {
    passwordBusy.value = false
  }
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement
  choose(input.files?.[0])
  input.value = '' // allow choosing the same file again
}

async function uploadPhoto() {
  avatarNotice.value = ''
  if (await upload()) avatarNotice.value = 'Profile photo updated.'
}

async function removePhoto() {
  avatarNotice.value = ''
  if (await remove()) avatarNotice.value = 'Profile photo removed.'
}
</script>

<template>
  <div class="profile-grid">
    <aside class="card summary">
      <span class="avatar">
        <img v-if="avatarUrl" :src="avatarUrl" alt="" />
        <template v-else>{{ auth.initials }}</template>
      </span>
      <h2>{{ auth.profile?.displayName || 'Guest' }}</h2>
      <p class="text-muted mono">{{ email }}</p>
      <span class="badge badge--accent">{{ auth.role }}<template v-if="auth.previewRole"> · preview</template></span>
      <div class="summary__foot">
        <span class="text-subtle">User ID</span>
        <code class="mono text-subtle">{{ auth.user?.uid }}</code>
      </div>
    </aside>

    <TabsRoot v-model="profileTab" class="tabs" :class="tabDirection === 'idle' ? '' : `tabs--${tabDirection}`">
      <TabsList class="tabs__list" aria-label="Profile sections" v-motion-indicator="tabIndicator">
        <TabsTrigger class="tabs__trigger" value="details"><AppIcon name="user" :size="16" /> Details</TabsTrigger>
        <TabsTrigger class="tabs__trigger" value="security"><AppIcon name="lock" :size="16" /> Security</TabsTrigger>
        <TabsTrigger class="tabs__trigger" value="appearance"><AppIcon name="sparkles" :size="16" /> Appearance</TabsTrigger>
      </TabsList>

      <TabsContent class="tabs__content" value="details">
        <section class="card">
          <h2>Personal details</h2>
          <p class="text-muted">Your display name appears across the workspace.</p>
          <form @submit.prevent="saveProfile">
            <label class="field">Display name
              <input v-model="name" class="input" type="text" autocomplete="name" />
            </label>
            <div class="form-actions">
              <button class="btn btn--primary" type="submit" :disabled="saving">{{ saving ? 'Saving…' : 'Save changes' }}</button>
            </div>
          </form>
        </section>
        <p v-if="message" class="ok"><AppIcon name="check" :size="14" /> {{ message }}</p>
        <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>
      </TabsContent>

      <TabsContent class="tabs__content" value="security">
        <section class="card">
          <h2>Change password</h2>
          <p class="text-muted">You'll be asked to confirm your current password before setting a new one.</p>
          <form @submit.prevent="changePassword">
            <label class="field">Current password
              <input v-model="currentPassword" class="input" type="password" autocomplete="current-password" required />
            </label>
            <label class="field">New password
              <input v-model="newPassword" class="input" type="password" autocomplete="new-password" required />
            </label>
            <label class="field">Confirm new password
              <input v-model="confirmPassword" class="input" type="password" autocomplete="new-password" required />
            </label>
            <div class="form-actions">
              <button class="btn btn--primary" type="submit" :disabled="passwordBusy">{{ passwordBusy ? 'Updating…' : 'Update password' }}</button>
            </div>
          </form>
        </section>
        <p v-if="message" class="ok"><AppIcon name="check" :size="14" /> {{ message }}</p>
        <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>
      </TabsContent>

      <TabsContent class="tabs__content" value="appearance">
        <section class="card">
          <h2>Profile photo</h2>
          <p class="text-muted">Your photo appears beside your name across the workspace.</p>
          <div class="avatar-editor">
            <span class="avatar avatar--lg">
              <img v-if="previewUrl || avatarUrl" :src="previewUrl || avatarUrl" alt="Profile photo preview" />
              <template v-else>{{ auth.initials }}</template>
            </span>
            <div class="avatar-editor__body">
              <template v-if="auth.demoMode">
                <p class="text-muted">Sign in to upload a photo.</p>
              </template>
              <template v-else>
                <div class="avatar-actions">
                  <button class="btn btn--secondary btn--sm" type="button" :disabled="busy" @click="fileInput?.click()">
                    <AppIcon name="edit" :size="15" /> Choose photo
                  </button>
                  <input
                    ref="fileInput"
                    class="visually-hidden"
                    type="file"
                    tabindex="-1"
                    accept="image/png,image/jpeg,image/webp"
                    :disabled="busy"
                    @change="onFileChange"
                  />
                  <button
                    v-if="avatarUrl"
                    class="btn btn--ghost btn--sm"
                    type="button"
                    :disabled="busy"
                    @click="removePhoto"
                  >
                    <AppIcon name="trash" :size="15" /> Remove photo
                  </button>
                </div>
                <p class="hint">PNG, JPG or WebP up to 5 MB. Saved to your account at 256×256. Square images work best.</p>
                <div v-if="pendingFile" class="preview-actions">
                  <button class="btn btn--primary btn--sm" type="button" :disabled="busy" @click="uploadPhoto">
                    {{ busy ? 'Uploading…' : 'Upload photo' }}
                  </button>
                  <button class="btn btn--secondary btn--sm" type="button" :disabled="busy" @click="cancel">Cancel</button>
                </div>
              </template>
              <p v-if="avatarError" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ avatarError }}</p>
              <p v-if="avatarNotice" class="ok"><AppIcon name="check" :size="14" /> {{ avatarNotice }}</p>
            </div>
          </div>
        </section>
        <section class="card theme-link">
          <div>
            <h2>Dark / light theme</h2>
            <p class="text-muted">Switch between the dark and light appearance on this device.</p>
          </div>
          <ThemeSwitch />
        </section>
      </TabsContent>
    </TabsRoot>
  </div>
</template>

<style scoped>
.profile-grid { display: grid; grid-template-columns: 280px minmax(0, 1fr); gap: 20px; align-items: start; }
.summary { display: flex; flex-direction: column; gap: 10px; align-items: flex-start; }
.avatar { position: relative; overflow: hidden; width: 56px; height: 56px; flex: 0 0 auto; display: grid; place-items: center; border-radius: var(--radius-pill); background: var(--color-accent-soft); color: var(--color-accent-text); font-size: 1.125rem; font-weight: 600; }
.avatar img { width: 100%; height: 100%; object-fit: cover; border-radius: inherit; }
.avatar--lg { width: 72px; height: 72px; font-size: 1.375rem; }
.summary h2 { font-size: 1.0625rem; }
.summary p { font-size: 0.8125rem; }
.summary__foot { display: flex; flex-direction: column; gap: 2px; margin-top: 12px; }
.summary__foot code { font-size: 0.6875rem; word-break: break-all; }
.tabs { display: flex; flex-direction: column; gap: 16px; }
.tabs__list { display: flex; gap: 4px; border-bottom: 1px solid var(--color-border); overflow-x: auto; }
.tabs__trigger { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: var(--color-text-muted); font-size: 0.8125rem; white-space: nowrap; }
.tabs__trigger[data-state='active'] { color: var(--color-accent-text); font-weight: 500; }
.tabs__content { outline: none; }
.card { display: flex; flex-direction: column; gap: 12px; }
.card h2 { font-size: 1.0625rem; }
.card > p { font-size: 0.8125rem; }
form { display: flex; flex-direction: column; gap: 14px; }
.form-actions { display: flex; justify-content: flex-end; }
.ok { display: flex; align-items: center; gap: 8px; color: var(--color-success); font-size: 0.8125rem; }
.error { display: flex; align-items: center; gap: 8px; color: var(--color-danger); font-size: 0.8125rem; }
.avatar-editor { display: flex; align-items: flex-start; gap: 16px; }
.avatar-editor__body { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.avatar-actions, .preview-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.hint { font-size: 0.75rem; color: var(--color-text-muted); max-width: 52ch; }
.visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
.theme-link { flex-direction: row; align-items: center; justify-content: space-between; }
@media (max-width: 900px) { .profile-grid { grid-template-columns: 1fr; } .avatar-editor, .theme-link { flex-direction: column; align-items: flex-start; } }
</style>
