<script setup lang="ts">
import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useAuthStore } from '@/stores/auth'
import { useAuth } from '@/composables/useAuth'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const { logout } = useAuth()

// If the profile was still loading on a hard refresh and resolves to a staff
// role, retry the page the user originally asked for.
watch(() => auth.role, (role) => {
  if (role !== 'admin' && role !== 'faculty') return
  const redirect = typeof route.query.redirect === 'string' && route.query.redirect.startsWith('/')
    ? route.query.redirect
    : '/'
  router.replace(redirect)
})

function backToDashboard() {
  router.replace({ name: 'dashboard' })
}

async function signOut() {
  const demo = localStorage.getItem('syllora:demo-mode') === 'true'
  if (demo) {
    localStorage.removeItem('syllora:demo-mode')
    localStorage.removeItem('syllora:preview-role')
  } else {
    await logout()
  }
  router.push({ name: 'login' })
}
</script>

<template>
  <main class="denied">
    <div class="card">
      <span class="icon"><AppIcon name="lock" :size="26" /></span>
      <h1>Access restricted</h1>
      <p>Syllora is available only to department administrators and faculty. Your account does not have the required role for this page.</p>
      <p class="text-muted">Ask the administrator to grant you the appropriate role, or sign in with an authorized account.</p>
      <div class="actions">
        <button v-if="auth.isFaculty" class="btn btn--secondary" @click="backToDashboard">
          <AppIcon name="arrowRight" :size="16" /> Back to dashboard
        </button>
        <button class="btn btn--primary" @click="signOut"><AppIcon name="logout" :size="16" /> Sign out</button>
      </div>
    </div>
  </main>
</template>

<style scoped>
.denied { min-height: 100vh; display: grid; place-items: center; padding: 24px; position: relative; z-index: 1; }
.card { width: min(440px, 100%); display: flex; flex-direction: column; gap: 14px; text-align: center; align-items: center; }
.icon { width: 56px; height: 56px; display: grid; place-items: center; border-radius: var(--radius-pill); background: var(--color-danger-soft); color: var(--color-danger); }
h1 { font-size: 1.5rem; color: var(--color-brand); }
p { font-size: 0.875rem; color: var(--color-text-muted); }
.actions { display: flex; gap: 8px; flex-wrap: wrap; justify-content: center; }
</style>
