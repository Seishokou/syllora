<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { WALLPAPERS, type WallpaperId } from '@/lib/wallpapers'

const props = defineProps<{
  show: boolean
  wallpaper: WallpaperId
}>()

interface WallpaperLayer {
  key: number
  id: WallpaperId
  visible: boolean
  base: boolean
}

const route = useRoute()
const isLoginRoute = computed(() => route.name === 'login')
const photoVisible = ref(props.show)
const layers = ref<WallpaperLayer[]>([])
const fallbackTimers = new Map<number, number>()
let nextLayerKey = 1
let transitionToken = 0
let disposed = false

function srcFor(id: WallpaperId): string {
  return WALLPAPERS.find((option) => option.id === id)?.src ?? WALLPAPERS[0]!.src
}

function prefersReducedMotion(): boolean {
  return typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function transitionDurationMs(): number {
  if (prefersReducedMotion()) return 0
  const raw = getComputedStyle(document.documentElement).getPropertyValue('--dur-wallpaper').trim()
  const value = raw.endsWith('ms')
    ? Number.parseFloat(raw)
    : raw.endsWith('s')
      ? Number.parseFloat(raw) * 1000
      : Number.NaN
  return Number.isFinite(value) ? value : 420
}

function decodeWallpaper(src: string): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image()
    let settled = false
    const timer = window.setTimeout(() => finish(false), 5000)
    function finish(ok: boolean) {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      image.onload = null
      image.onerror = null
      resolve(ok)
    }
    image.onload = () => finish(true)
    image.onerror = () => finish(false)
    image.src = src
    if (typeof image.decode === 'function') {
      image.decode()
        .then(() => finish(true))
        .catch(() => finish(image.complete && image.naturalWidth > 0))
    } else if (image.complete) {
      finish(image.naturalWidth > 0)
    }
  })
}

function createLayer(id: WallpaperId, base: boolean, visible: boolean): WallpaperLayer {
  return { key: nextLayerKey++, id, base, visible }
}

function clearFallbackTimers() {
  for (const timer of fallbackTimers.values()) window.clearTimeout(timer)
  fallbackTimers.clear()
}

function clearFallbackTimer(key: number) {
  const timer = fallbackTimers.get(key)
  if (timer === undefined) return
  window.clearTimeout(timer)
  fallbackTimers.delete(key)
}

function setBaseLayer(id: WallpaperId) {
  clearFallbackTimers()
  layers.value = [createLayer(id, true, true)]
}

function removeLayer(key: number) {
  const index = layers.value.findIndex((layer) => layer.key === key)
  if (index > 0) layers.value.splice(index, 1)
}

function finishIncoming(key: number) {
  clearFallbackTimer(key)
  const top = layers.value[layers.value.length - 1]
  if (!top || top.key !== key) return
  clearFallbackTimers()
  layers.value = [{ ...top, visible: true, base: true }]
}

function onLayerTransitionEnd(layer: WallpaperLayer, event: TransitionEvent) {
  if (layer.base || event.propertyName !== 'opacity') return
  finishIncoming(layer.key)
}

function cancelIncomingAndRevealBase() {
  transitionToken += 1
  clearFallbackTimers()
  const base = layers.value[0]
  if (base) layers.value = [{ ...base, visible: true, base: true }]
  photoVisible.value = true
}

async function switchWallpaper(nextId: WallpaperId) {
  const token = ++transitionToken
  const loaded = await decodeWallpaper(srcFor(nextId))
  if (disposed || token !== transitionToken || !props.show) return
  if (!loaded) return

  const base = layers.value[0]
  if (!base) {
    setBaseLayer(nextId)
    photoVisible.value = true
    return
  }

  if (prefersReducedMotion()) {
    setBaseLayer(nextId)
    photoVisible.value = true
    return
  }

  const layer = createLayer(nextId, false, false)
  layers.value = [...layers.value, layer]
  photoVisible.value = true
  await nextTick()
  if (disposed || token !== transitionToken || !props.show) {
    removeLayer(layer.key)
    return
  }

  // Two frames: commit the hidden layer, then start the opacity/scale transition.
  requestAnimationFrame(() => {
    if (disposed || token !== transitionToken || !props.show) {
      removeLayer(layer.key)
      return
    }
    requestAnimationFrame(() => {
      if (disposed || token !== transitionToken || !props.show) {
        removeLayer(layer.key)
        return
      }
      const target = layers.value.find((item) => item.key === layer.key)
      if (!target) return
      target.visible = true
      const timer = window.setTimeout(() => {
        fallbackTimers.delete(layer.key)
        finishIncoming(layer.key)
      }, transitionDurationMs() + 160)
      fallbackTimers.set(layer.key, timer)
    })
  })
}

function handleChange(show: boolean, wallpaper: WallpaperId) {
  if (!show) {
    transitionToken += 1
    photoVisible.value = false
    return
  }
  const base = layers.value[0]
  if (!base) {
    photoVisible.value = false
    void switchWallpaper(wallpaper)
    return
  }
  if (base.id === wallpaper) {
    if (layers.value.length > 1) cancelIncomingAndRevealBase()
    else photoVisible.value = true
    return
  }
  void switchWallpaper(wallpaper)
}

if (props.show) {
  layers.value = [createLayer(props.wallpaper, true, true)]
}

watch(
  [() => props.show, () => props.wallpaper],
  ([show, wallpaper]) => handleChange(show, wallpaper),
)

onUnmounted(() => {
  disposed = true
  transitionToken += 1
  clearFallbackTimers()
})
</script>

<template>
  <div
    class="wallpaper-bg"
    :class="{ 'is-visible': photoVisible, 'is-login': isLoginRoute }"
    aria-hidden="true"
  >
    <img
      v-for="layer in layers"
      :key="layer.key"
      class="wallpaper-bg__image"
      :class="{ 'is-visible': layer.visible, 'is-base': layer.base }"
      :src="srcFor(layer.id)"
      alt=""
      draggable="false"
      decoding="async"
      @transitionend="onLayerTransitionEnd(layer, $event)"
    />
    <div class="wallpaper-bg__overlay" />
  </div>
</template>

<style scoped>
.wallpaper-bg {
  position: fixed;
  inset: 0;
  z-index: 0;
  overflow: hidden;
  pointer-events: none;
  opacity: 0;
  transition: opacity var(--dur-wallpaper-toggle) var(--ease);
}
.wallpaper-bg.is-visible { opacity: 1; }
.wallpaper-bg__image {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  opacity: 0;
  transform: scale(1.015);
  transition:
    opacity var(--dur-wallpaper) var(--ease-glide),
    transform var(--dur-wallpaper) var(--ease-glide);
  will-change: opacity, transform;
  user-select: none;
  -webkit-user-drag: none;
}
.wallpaper-bg__image.is-visible { opacity: 1; transform: scale(1); }
.wallpaper-bg__image.is-base { transition: none; opacity: 1; transform: none; }
.wallpaper-bg__overlay {
  position: absolute;
  inset: 0;
  background: var(--wallpaper-overlay);
  transition: background-color var(--dur-page) var(--ease);
}
.wallpaper-bg.is-login .wallpaper-bg__overlay { background: var(--login-wallpaper-overlay); }

@media (prefers-reduced-motion: reduce) {
  .wallpaper-bg,
  .wallpaper-bg__image { transition: none; }
  .wallpaper-bg__image { transform: none; }
}
</style>
