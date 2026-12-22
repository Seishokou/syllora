<script setup lang="ts">
import { onUnmounted, ref, watch } from 'vue'
import { RouterView } from 'vue-router'
import { useSettingsStore } from '@/stores/settings'
import BootSplash from '@/components/layout/BootSplash.vue'
import WallpaperBackground from '@/components/layout/WallpaperBackground.vue'
import { shouldPlayBootSplash } from '@/lib/bootSplash'
import { useRippleInk } from '@/composables/useRippleInk'

const settings = useSettingsStore()
useRippleInk()
const booting = ref(shouldPlayBootSplash())
let bootFallback: number | undefined

if (booting.value) {
  // Safety net: the CJC intro must never leave the app inert.
  bootFallback = window.setTimeout(() => {
    bootFallback = undefined
    booting.value = false
  }, 20000)
}

watch(booting, (active) => {
  // Keep the app behind the splash from scrolling or receiving focus.
  document.documentElement.style.overflow = active ? 'hidden' : ''
  document.body.style.overflow = active ? 'hidden' : ''
  if (!active && bootFallback !== undefined) {
    window.clearTimeout(bootFallback)
    bootFallback = undefined
  }
}, { immediate: true })

onUnmounted(() => {
  if (bootFallback !== undefined) window.clearTimeout(bootFallback)
})
</script>

<template>
  <WallpaperBackground :show="settings.effectiveShowWallpaper" :wallpaper="settings.effectiveWallpaper" />
  <div class="app-content" :inert="booting" :aria-hidden="booting ? 'true' : undefined">
    <RouterView v-slot="{ Component, route }">
      <Transition :name="route.meta.requiresAuth ? 'route' : 'auth-page'" mode="out-in">
        <component :is="Component" :key="route.meta.requiresAuth ? 'app-shell' : 'auth-page'" />
      </Transition>
    </RouterView>
  </div>

  <BootSplash @done="booting = false" />
</template>

<style scoped>
.app-content { position: relative; z-index: 1; }
</style>
