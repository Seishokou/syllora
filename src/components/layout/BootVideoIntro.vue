<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps<{
  appReady: boolean
}>()

const emit = defineEmits<{
  (e: 'complete', reason: 'ended' | 'skip'): void
  (e: 'fallback'): void
}>()

const videoEl = ref<HTMLVideoElement | null>(null)
const progress = ref(0)
const ended = ref(false)
const skipped = ref(false)
const completeEmitted = ref(false)
const fallbackEmitted = ref(false)
const soundBlocked = ref(false)

const waitingForApp = computed(() => (ended.value || skipped.value) && !props.appReady)
const skipDisabled = computed(() =>
  fallbackEmitted.value || waitingForApp.value || skipped.value || completeEmitted.value,
)
const skipLabel = computed(() =>
  waitingForApp.value || skipped.value ? 'Finishing…' : 'Skip intro',
)
const showSoundHint = computed(() =>
  soundBlocked.value && !ended.value && !skipped.value && !fallbackEmitted.value && !completeEmitted.value,
)

function tryComplete() {
  if (completeEmitted.value || !props.appReady) return
  if (!ended.value && !skipped.value) return
  completeEmitted.value = true
  emit('complete', skipped.value ? 'skip' : 'ended')
}

function updateProgress() {
  const video = videoEl.value
  if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return
  progress.value = Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100))
}

function onEnded() {
  ended.value = true
  progress.value = 100
  tryComplete()
}

function skip() {
  if (fallbackEmitted.value || skipped.value || completeEmitted.value) return
  skipped.value = true
  tryComplete()
}

function pause() {
  videoEl.value?.pause()
}

function fallback() {
  if (fallbackEmitted.value) return
  fallbackEmitted.value = true
  emit('fallback')
}

async function enableSound() {
  const video = videoEl.value
  if (
    !video
    || !soundBlocked.value
    || ended.value
    || skipped.value
    || fallbackEmitted.value
    || completeEmitted.value
  ) return

  video.muted = false
  video.volume = 1
  try {
    if (video.paused) await video.play()
    soundBlocked.value = false
  } catch {
    video.muted = true
  }
}

function onOverlayClick(event: MouseEvent) {
  if (!showSoundHint.value) return
  const target = event.target
  if (target instanceof Element && target.closest('.boot-video__skip')) return
  void enableSound()
}

function onKeydown(event: KeyboardEvent) {
  if (!showSoundHint.value) return
  if (event.key !== 'Enter' && event.key !== ' ') return
  const target = event.target
  if (target instanceof Element && target.closest('.boot-video__skip')) return
  event.preventDefault()
  void enableSound()
}

async function startPlayback() {
  const video = videoEl.value
  if (!video) {
    fallback()
    return
  }
  // Prefer audible playback on every load. Browsers may block unmuted autoplay;
  // in that case retry muted so the CJC intro still plays and offer unmute.
  video.muted = false
  video.volume = 1
  try {
    await video.play()
    return
  } catch (error) {
    // Unmuted autoplay was blocked; continue with a silent retry below.
    soundBlocked.value = (error as DOMException | undefined)?.name === 'NotAllowedError'
  }
  try {
    video.muted = true
    await video.play()
  } catch {
    fallback()
  }
}

watch(() => props.appReady, tryComplete)

onMounted(() => {
  window.addEventListener('keydown', onKeydown)
  void startPlayback()
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeydown)
  pause()
})

defineExpose({ pause })
</script>

<template>
  <div
    class="boot-video"
    :class="{ 'has-sound-hint': showSoundHint }"
    @click="onOverlayClick"
  >
    <video
      ref="videoEl"
      class="boot-video__video"
      poster="/boot/syllora-intro-poster.jpg"
      autoplay
      playsinline
      preload="auto"
      disablepictureinpicture
      aria-hidden="true"
      @timeupdate="updateProgress"
      @ended="onEnded"
      @error="fallback"
    >
      <source src="/boot/syllora-intro.mp4" type="video/mp4" @error="fallback" />
    </video>

    <div class="boot-video__progress" aria-hidden="true">
      <span :style="{ width: `${progress}%` }" />
    </div>

    <p v-if="showSoundHint" class="boot-video__sound-hint" role="status" aria-live="polite">
      Click anywhere for sound
    </p>

    <button
      class="boot-video__skip"
      type="button"
      :disabled="skipDisabled"
      @click="skip"
    >
      {{ skipLabel }}
    </button>

    <div
      class="boot-video__a11y"
      role="progressbar"
      :aria-valuenow="Math.round(progress)"
      aria-valuemin="0"
      aria-valuemax="100"
      aria-label="Syllora intro progress"
    />
  </div>
</template>

<style scoped>
.boot-video {
  position: fixed;
  inset: 0;
  z-index: 2;
  overflow: hidden;
  background: #000;
}

.boot-video.has-sound-hint {
  cursor: pointer;
}

.boot-video__video {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

/* Keep the circular seal intact on portrait phones instead of cropping its sides. */
@media (orientation: portrait) {
  .boot-video__video {
    left: 50%;
    top: 50%;
    width: 100vw;
    height: 100vw;
    max-height: 100vh;
    transform: translate(-50%, -50%);
  }
}

.boot-video__progress {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 3;
  height: 2px;
  background: rgba(0, 0, 0, 0.4);
}

.boot-video__progress span {
  display: block;
  height: 100%;
  background: var(--boot-gold-bright);
  transition: width 120ms linear;
}

.boot-video__sound-hint {
  position: absolute;
  left: 50%;
  bottom: 80px;
  z-index: 4;
  max-width: calc(100% - 32px);
  margin: 0;
  padding: 8px 14px;
  transform: translateX(-50%);
  border: 1px solid rgba(255, 255, 255, 0.22);
  border-radius: var(--radius-pill);
  background: rgba(0, 0, 0, 0.72);
  color: #fff;
  font-size: 0.8125rem;
  line-height: 1.4;
  letter-spacing: 0.01em;
  text-align: center;
  white-space: normal;
  pointer-events: none;
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
}

.boot-video__skip {
  position: absolute;
  left: 50%;
  bottom: 24px;
  z-index: 4;
  min-height: 44px;
  padding: 0 18px;
  transform: translateX(-50%);
  border: 1px solid rgba(255, 255, 255, 0.32);
  border-radius: var(--radius-pill);
  background: rgba(0, 0, 0, 0.58);
  color: #fff;
  font: inherit;
  font-size: 0.8125rem;
  letter-spacing: 0.02em;
  cursor: pointer;
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  transition: background-color 180ms var(--boot-ease), opacity 180ms var(--boot-ease);
}

.boot-video__skip:hover:not(:disabled) {
  background: rgba(0, 0, 0, 0.78);
}

.boot-video__skip:disabled {
  opacity: 0.65;
  cursor: wait;
}

.boot-video__skip:focus-visible {
  outline: 2px solid var(--boot-gold-light);
  outline-offset: 3px;
}

.boot-video__a11y {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (prefers-reduced-motion: reduce) {
  .boot-video__progress span {
    transition: none;
  }
}
</style>
