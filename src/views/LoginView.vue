<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { authErrorMessage, useAuth } from '@/composables/useAuth'
import { useAuthStore } from '@/stores/auth'
import AppIcon from '@/components/ui/AppIcon.vue'

const router = useRouter()
const route = useRoute()
const { login } = useAuth()
const auth = useAuthStore()

const isMounted = ref(false)
const isSubmitting = ref(false)
const shakeCard = ref(false)
const showPassword = ref(false)
const academicYearLabel = computed(() => {
  const now = new Date()
  const start = now.getMonth() >= 5 ? now.getFullYear() : now.getFullYear() - 1
  return `${start}–${start + 1}`
})

const email = ref('')
const password = ref('')
const error = ref('')

onMounted(() => {
  requestAnimationFrame(() => {
    isMounted.value = true
  })
})

function triggerErrorShake() {
  shakeCard.value = false
  requestAnimationFrame(() => {
    shakeCard.value = true
    window.setTimeout(() => {
      shakeCard.value = false
    }, 420)
  })
}

function enterDemo() {
  auth.startDemo()
  router.push('/')
}

async function handleSubmit() {
  error.value = ''
  if (!email.value.trim() || !password.value.trim()) {
    error.value = 'Enter your email and password.'
    triggerErrorShake()
    return
  }

  isSubmitting.value = true
  try {
    await login(email.value, password.value)
    router.push((route.query.redirect as string) || '/')
  } catch (e: any) {
    error.value = authErrorMessage(e, 'Sign in failed.')
    triggerErrorShake()
  } finally {
    isSubmitting.value = false
  }
}
</script>

<template>
  <main class="syllora-login" :class="{ 'is-ready': isMounted }">
    <!-- Left Column: Brand & Curriculum Overview -->
    <section class="brand-pane" aria-label="Syllora Overview">
      <div class="brand-content">
        <div class="brand-mark stagger-item" style="--stagger: 0">
          <img class="brand__logo" src="/brand/cjc-logo.png" alt="Cor Jesu College logo" />
          <span class="syllora-wordmark">SYLLORA</span>
        </div>

        <p class="brand-subtitle stagger-item" style="--stagger: 1">
          Evaluation and academic review for irregular Computer Engineering students.
        </p>

        <ul class="feature-list">
          <li class="feature-item stagger-item" style="--stagger: 2">
            <span class="bullet-dot" aria-hidden="true" />
            <span>Versioned prospectuses and prerequisite graphs</span>
          </li>
          <li class="feature-item stagger-item" style="--stagger: 3">
            <span class="bullet-check" aria-hidden="true">✓</span>
            <span>Automated student standing classification</span>
          </li>
        </ul>
      </div>

      <footer class="brand-caption stagger-item" style="--stagger: 4">
        DEEP MATTE OBSIDIAN · AY {{ academicYearLabel }}
      </footer>
    </section>

    <!-- Right Column: Sign-In Card -->
    <section class="auth-pane">
      <div class="login-card" :class="{ 'is-shaking': shakeCard }">
        <header class="card-header">
          <p class="eyebrow">WELCOME BACK</p>
          <h1>Sign in to Syllora</h1>
          <p class="card-subtitle">Use your department account to continue.</p>
        </header>

        <form class="login-form" @submit.prevent="handleSubmit" novalidate>
          <div class="field-group">
            <label for="email">Email</label>
            <div class="input-shell input-shell--email">
              <span class="input-icon" aria-hidden="true"><AppIcon name="mail" :size="18" /></span>
              <input
                id="email"
                v-model="email"
                class="input"
                type="email"
                autocomplete="email"
                placeholder="you@department.edu"
              />
            </div>
          </div>

          <div class="field-group">
            <label for="password">Password</label>
            <div class="input-shell input-shell--password">
              <span class="input-icon" aria-hidden="true"><AppIcon name="lock" :size="18" /></span>
              <input
                id="password"
                v-model="password"
                class="input"
                :type="showPassword ? 'text' : 'password'"
                autocomplete="current-password"
                placeholder="Enter your password"
              />
              <button
                type="button"
                class="toggle-visibility"
                :aria-label="showPassword ? 'Hide password' : 'Show password'"
                :aria-pressed="showPassword"
                @click="showPassword = !showPassword"
              >
                <AppIcon :name="showPassword ? 'eyeOff' : 'eye'" :size="18" />
              </button>
            </div>
          </div>

          <Transition name="error-reveal">
            <p v-if="error" class="error" role="alert"><AppIcon name="alert" :size="14" /> {{ error }}</p>
          </Transition>

          <button
            type="submit"
            class="btn btn--primary btn--block btn-primary"
            :disabled="isSubmitting"
            :aria-busy="isSubmitting"
          >
            <span class="btn-content">
              <Transition name="btn-spinner">
                <span v-if="isSubmitting" class="spinner-slot" aria-hidden="true">
                  <span class="spinner" />
                </span>
              </Transition>
              <Transition name="btn-label" mode="out-in">
                <span :key="isSubmitting ? 'submitting' : 'idle'" class="btn-label">
                  {{ isSubmitting ? 'Signing in...' : 'Sign in' }}
                </span>
              </Transition>
              <span class="btn-arrow" :class="{ 'is-hidden': isSubmitting }" aria-hidden="true">→</span>
            </span>
          </button>
        </form>

        <div class="card-actions">
          <button type="button" class="btn-demo" @click="enterDemo">
            <AppIcon name="sparkles" :size="15" /> Explore the UI in demo mode
          </button>
          <p class="demo-note">Demo mode previews the seed roster without saving changes; curriculum imports and other cloud features need a signed-in account.</p>
        </div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.syllora-login {
  min-height: 100dvh;
  display: grid;
  grid-template-columns: 1.15fr 0.85fr;
  position: relative;
  z-index: 1;
  overflow: hidden;
}

/* ---------- Left: brand / curriculum overview ---------- */
.brand-pane {
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 10%;
  gap: 16px;
  border-right: 1px solid var(--color-border);
  background: var(--login-panel-bg);
}
.brand-content { display: flex; flex-direction: column; gap: 16px; }
.brand-mark { position: relative; isolation: isolate; width: fit-content; display: flex; align-items: center; gap: 14px; }
.brand-mark::before {
  content: '';
  position: absolute;
  left: -32px;
  top: 50%;
  z-index: 0;
  width: min(330px, 60vw);
  height: 140px;
  border-radius: 50%;
  background: radial-gradient(closest-side, color-mix(in srgb, var(--color-accent) 28%, transparent), transparent 78%);
  filter: blur(14px);
  opacity: 0.14;
  transform: translateY(-50%) scale(0.94);
  pointer-events: none;
  animation: brand-halo 7s ease-in-out 700ms infinite alternate;
}
.brand-mark::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -12px;
  z-index: 1;
  height: 2px;
  border-radius: var(--radius-pill);
  background: linear-gradient(90deg, var(--color-accent), transparent 95%);
  opacity: 0.9;
  transform: scaleX(0);
  transform-origin: left;
  pointer-events: none;
  transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1) 160ms;
}
.brand__logo { position: relative; z-index: 1; width: 56px; height: 56px; object-fit: contain; }
.syllora-wordmark { position: relative; z-index: 1; letter-spacing: 0.14em; font-size: 1.75rem; font-weight: 500; color: var(--color-brand); text-shadow: var(--login-text-shadow); }
.brand-subtitle { color: var(--color-text); max-width: 42ch; font-weight: 500; text-shadow: var(--login-text-shadow); }
.feature-list { display: flex; flex-direction: column; gap: 10px; margin-top: 16px; }
.feature-item { display: flex; align-items: center; gap: 10px; font-size: 0.8125rem; color: var(--color-text); text-shadow: var(--login-text-shadow); }
.bullet-dot { width: 6px; height: 6px; flex: 0 0 auto; border-radius: var(--radius-pill); background: var(--color-accent); }
.bullet-check { width: 16px; flex: 0 0 auto; color: var(--color-accent-text); font-weight: 600; text-align: center; }
.brand-caption { margin-top: 32px; font-size: 0.6875rem; color: var(--color-text-muted); letter-spacing: 0.08em; text-transform: uppercase; text-shadow: var(--login-text-shadow); }

/* ---------- Right: sign-in card ---------- */
.auth-pane { display: grid; place-items: center; padding: 32px; }
.login-card {
  position: relative;
  width: min(400px, 100%);
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 32px;
  border-radius: var(--radius-lg);
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  box-shadow: var(--shadow-md);
}
.login-card::before {
  content: '';
  position: absolute;
  top: 0;
  left: 28px;
  right: 28px;
  z-index: 2;
  height: 2px;
  border-radius: var(--radius-pill);
  background: var(--color-accent);
  opacity: 0.9;
  transform: scaleX(0);
  transform-origin: center;
  pointer-events: none;
  transition: transform 420ms cubic-bezier(0.22, 1, 0.36, 1) 180ms;
}
.card-header h1 { font-size: 1.375rem; }
.card-subtitle { color: var(--color-text-muted); font-size: 0.8125rem; }
.login-form { display: flex; flex-direction: column; gap: 16px; margin-top: 12px; }
.field-group { display: flex; flex-direction: column; gap: 8px; }

/* ---------- 1. Staggered entrance ---------- */
.stagger-item {
  opacity: 0;
  transform: translateY(14px);
  transition:
    opacity var(--login-ease-enter, 520ms cubic-bezier(0.22, 1, 0.36, 1)),
    transform var(--login-ease-enter, 520ms cubic-bezier(0.22, 1, 0.36, 1));
  transition-delay: calc(var(--stagger, 0) * 75ms);
}
.syllora-login.is-ready .stagger-item { opacity: 1; transform: translateY(0); }
.syllora-login.is-ready .brand-mark::after { transform: scaleX(1); }

.login-card {
  opacity: 0;
  transform: translateY(18px) scale(0.985);
  transition:
    opacity var(--login-ease-enter, 560ms cubic-bezier(0.22, 1, 0.36, 1)) 120ms,
    transform var(--login-ease-enter, 560ms cubic-bezier(0.22, 1, 0.36, 1)) 120ms;
}
.syllora-login.is-ready .login-card { opacity: 1; transform: translateY(0) scale(1); }
.syllora-login.is-ready .login-card::before { transform: scaleX(1); }
.login-card.is-shaking { animation: login-shake var(--login-ease-shake, 400ms cubic-bezier(0.36, 0.07, 0.19, 0.97)) both; }

/* ---------- 2. Input focus glow + label tint ---------- */
.field-group label { font-size: 0.875rem; font-weight: 600; color: var(--color-text); transition: color var(--login-ease-fast, 180ms ease); }
.field-group:focus-within label { color: var(--login-focus-label, #fbbf24); }
.input-shell {
  position: relative;
  display: flex;
  align-items: center;
  border-radius: var(--radius-lg);
  transition: box-shadow var(--login-ease-fast, 180ms ease);
}
.input-icon {
  position: absolute;
  left: 14px;
  top: 50%;
  z-index: 1;
  transform: translateY(-50%);
  display: grid;
  place-items: center;
  color: var(--color-text-muted);
  pointer-events: none;
  transition: color var(--login-ease-fast, 180ms ease);
}
.input-shell:focus-within .input-icon { color: var(--color-accent-text); }
.input-shell::after {
  content: '';
  position: absolute;
  left: 10px;
  right: 10px;
  bottom: 0;
  z-index: 1;
  height: 2px;
  border-radius: var(--radius-pill);
  background: var(--color-accent);
  transform: scaleX(0);
  transform-origin: center;
  pointer-events: none;
  transition: transform var(--login-ease-fast, 180ms ease);
}
.input-shell:focus-within::after { transform: scaleX(1); }
.input-shell:focus-within { box-shadow: 0 0 0 3px color-mix(in srgb, var(--login-focus-label, #fbbf24) 24%, transparent); }
.input-shell .input {
  width: 100%;
  min-height: 46px;
  padding: 10px 14px 10px 44px;
  border-radius: var(--radius-lg);
  font-size: 0.9375rem;
}
.input-shell .input:focus { box-shadow: none; }
.input-shell--password .input { padding-right: 44px; }
.toggle-visibility {
  position: absolute;
  right: 6px;
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border: 0;
  border-radius: var(--radius-sm);
  background: transparent;
  color: var(--color-text-muted);
  transition: color var(--login-ease-fast, 180ms ease), transform var(--login-ease-fast, 180ms ease);
}
.toggle-visibility:hover { color: var(--color-accent-text); transform: scale(1.06); }

/* ---------- 3. Button & interaction feedback ---------- */
.btn-primary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  transition:
    transform var(--login-ease-fast, 180ms ease),
    filter var(--login-ease-fast, 180ms ease),
    box-shadow var(--login-ease-fast, 180ms ease);
}
.btn-primary:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.05);
  box-shadow: 0 10px 24px -8px rgba(245, 158, 11, 0.45);
}
.btn-primary:active:not(:disabled) { transform: translateY(1px) scale(0.99); }
.btn-content { display: inline-flex; align-items: center; justify-content: center; gap: 8px; }
.btn-primary:hover:not(:disabled) .btn-arrow { transform: translateX(4px); }
.btn-arrow { opacity: 1; transition: transform var(--login-ease-fast, 180ms ease), opacity var(--login-ease-fast, 180ms ease); }
.btn-arrow.is-hidden { opacity: 0; transform: translateX(6px); }
.btn-label { display: inline-block; }
.spinner-slot { display: inline-grid; place-items: center; flex: 0 0 14px; }
.spinner {
  width: 14px;
  height: 14px;
  border-radius: var(--radius-pill);
  border: 2px solid color-mix(in srgb, var(--color-on-accent) 45%, transparent);
  border-top-color: var(--color-on-accent);
  animation: login-spin 700ms linear infinite;
}
.btn-spinner-enter-active,
.btn-spinner-leave-active,
.btn-label-enter-active,
.btn-label-leave-active {
  transition: opacity 120ms ease, transform 120ms ease;
}
.btn-spinner-enter-from,
.btn-spinner-leave-to {
  opacity: 0;
  transform: scale(0.7);
}
.btn-label-enter-from { opacity: 0; transform: translateY(3px); }
.btn-label-leave-to { opacity: 0; transform: translateY(-3px); }
.error { display: flex; align-items: center; gap: 8px; color: var(--color-danger); font-size: 0.8125rem; }
.error-reveal-enter-active,
.error-reveal-leave-active { transition: opacity 160ms ease, transform 160ms ease; }
.error-reveal-enter-from,
.error-reveal-leave-to { opacity: 0; transform: translateY(5px); }
.btn-demo {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  min-height: 38px;
  border-radius: var(--radius-md);
  border: 1px dashed var(--color-border-strong);
  background: transparent;
  color: var(--color-accent-text);
  font-size: 0.8125rem;
  transition: border-color var(--login-ease-fast, 180ms ease), background-color var(--login-ease-fast, 180ms ease), transform var(--login-ease-fast, 180ms ease);
}
.btn-demo:hover { border-color: var(--color-accent); background: var(--color-accent-soft); transform: translateY(-1px); }
.btn-demo:active { transform: translateY(1px); }
.demo-note { margin: 0; text-align: center; color: var(--color-text-subtle); font-size: 0.75rem; line-height: 1.4; }

@keyframes login-shake {
  10%, 90% { transform: translateX(-2px); }
  20%, 80% { transform: translateX(4px); }
  30%, 50%, 70% { transform: translateX(-6px); }
  40%, 60% { transform: translateX(6px); }
}
@keyframes login-spin { to { transform: rotate(360deg); } }
@keyframes brand-halo {
  from { opacity: 0.14; transform: translateY(-50%) scale(0.94); }
  to { opacity: 0.34; transform: translateY(-50%) scale(1.04); }
}

@media (max-width: 900px) {
  .syllora-login { grid-template-columns: 1fr; }
  .brand-pane { min-height: 240px; padding: 24px; }
}

@media (prefers-reduced-motion: reduce) {
  .stagger-item,
  .login-card,
  .input-shell,
  .input-icon,
  .field-group label,
  .btn-primary,
  .toggle-visibility,
  .btn-demo {
    transition: none !important;
    animation: none !important;
    opacity: 1 !important;
    transform: none !important;
  }

  .brand-mark::before {
    animation: none !important;
    opacity: 0.16 !important;
    transform: translateY(-50%) !important;
  }

  .brand-mark::after,
  .login-card::before {
    transition: none !important;
    transform: scaleX(1) !important;
  }

  .input-shell::after,
  .btn-arrow,
  .btn-label-enter-active,
  .btn-label-leave-active,
  .btn-spinner-enter-active,
  .btn-spinner-leave-active,
  .error-reveal-enter-active,
  .error-reveal-leave-active {
    transition: none !important;
  }

  .btn-arrow.is-hidden { opacity: 0; transform: none; }
  .spinner { animation: none !important; transition: none !important; }
  .btn-label-enter-from,
  .btn-label-leave-to,
  .btn-spinner-enter-from,
  .btn-spinner-leave-to,
  .error-reveal-enter-from,
  .error-reveal-leave-to {
    opacity: 1 !important;
    transform: none !important;
  }
}
</style>
