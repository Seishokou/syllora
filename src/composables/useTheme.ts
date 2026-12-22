import { computed, ref, watch } from 'vue'
import { useStorage } from '@vueuse/core'

export type ThemeMode = 'light' | 'dark' | 'system'

const mode = useStorage<ThemeMode>('syllora:theme', 'system')

const mediaQuery = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null
const systemDark = ref(mediaQuery?.matches ?? false)
mediaQuery?.addEventListener?.('change', (event) => {
  systemDark.value = event.matches
})

const isDark = computed(() => mode.value === 'dark' || (mode.value === 'system' && systemDark.value))

function applyTheme() {
  document.documentElement.dataset.theme = isDark.value ? 'dark' : 'light'
}

watch(isDark, applyTheme, { immediate: true })

export function useTheme() {
  function setMode(value: ThemeMode) { mode.value = value }
  function toggle() { mode.value = isDark.value ? 'light' : 'dark' }

  return {
    mode,
    isDark,
    setMode,
    toggle,
  }
}
