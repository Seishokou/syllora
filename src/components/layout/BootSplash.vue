<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BootVideoIntro from '@/components/layout/BootVideoIntro.vue'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { shouldPlayBootSplash } from '@/lib/bootSplash'

const emit = defineEmits<{ (e: 'done'): void }>()

const auth = useAuthStore()
const curriculum = useCurriculumStore()
const route = useRoute()
const router = useRouter()

const EXIT_DURATION = 600
const FAST_EXIT_DURATION = 240
const SAFETY_TIMEOUT = 15000

const visible = ref(shouldPlayBootSplash())
const isExiting = ref(false)
const fastExit = ref(false)
const routerReady = ref(false)
const videoIntroRef = ref<{ pause: () => void } | null>(null)

if (visible.value) {
  router.isReady().then(() => {
    routerReady.value = true
  }).catch(() => {
    // A failed initial navigation should never trap the intro.
    routerReady.value = true
  })
}

const appRoute = computed(() => route.meta.requiresAuth === true)
const signedIn = computed(() => auth.demoMode || Boolean(auth.user))
const dataReady = computed(() => !appRoute.value || !signedIn.value || curriculum.loaded)
const ready = computed(() => auth.ready && routerReady.value && dataReady.value)

let unmountTimer: number | undefined
let safetyTimer: number | undefined

function clearTimers() {
  if (unmountTimer !== undefined) {
    window.clearTimeout(unmountTimer)
    unmountTimer = undefined
  }
  if (safetyTimer !== undefined) {
    window.clearTimeout(safetyTimer)
    safetyTimer = undefined
  }
}

function finish(fast = false) {
  if (isExiting.value || !visible.value) return
  clearTimers()
  videoIntroRef.value?.pause()
  isExiting.value = true
  fastExit.value = fast
  unmountTimer = window.setTimeout(() => {
    unmountTimer = undefined
    visible.value = false
    emit('done')
  }, fast ? FAST_EXIT_DURATION : EXIT_DURATION)
}

function onIntroComplete(reason: 'ended' | 'skip') {
  finish(reason === 'skip')
}

function onIntroFallback() {
  // No fallback loading animation: skip straight to the app.
  finish(true)
}

onMounted(() => {
  if (!visible.value || isExiting.value) return
  safetyTimer = window.setTimeout(() => {
    safetyTimer = undefined
    finish(true)
  }, SAFETY_TIMEOUT)
})

onUnmounted(() => {
  videoIntroRef.value?.pause()
  clearTimers()
})
</script>

<template>
  <section
    v-if="visible"
    class="boot-splash"
    :class="{ 'is-exiting': isExiting, 'is-fast': fastExit }"
    aria-label="Syllora is loading"
    :aria-hidden="isExiting ? 'true' : undefined"
    :aria-busy="isExiting ? 'false' : 'true'"
  >
    <BootVideoIntro
      ref="videoIntroRef"
      :app-ready="ready"
      @complete="onIntroComplete"
      @fallback="onIntroFallback"
    />
  </section>
</template>

<style scoped>
.boot-splash {
  position: fixed;
  inset: 0;
  z-index: 999;
  overflow: hidden;
  background-color: var(--boot-bg);
  transition:
    opacity var(--boot-exit-duration, 600ms) var(--boot-ease, cubic-bezier(0.22, 1, 0.36, 1)),
    transform var(--boot-exit-duration, 600ms) var(--boot-ease, cubic-bezier(0.22, 1, 0.36, 1));
}

.boot-splash.is-fast {
  transition-duration: 240ms;
}

.boot-splash.is-exiting {
  opacity: 0;
  transform: scale(1.006);
  pointer-events: none;
}

@media (prefers-reduced-motion: reduce) {
  .boot-splash,
  .boot-splash.is-fast {
    transition-duration: 100ms;
  }

  .boot-splash.is-exiting {
    transform: none;
  }
}
</style>
