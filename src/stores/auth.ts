import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useStorage } from '@vueuse/core'
import { useAuth, waitForAuth } from '@/composables/useAuth'
import type { Role } from '@/types'

export const useAuthStore = defineStore('auth', () => {
  const auth = useAuth()

  // Preview role lets you explore all role-based UIs without changing Firebase claims.
  // Clearly labelled in the UI; never affects server-side authorization.
  const previewRole = useStorage<Role | null>('syllora:preview-role', null)

  const demoMode = useStorage<boolean>('syllora:demo-mode', false)
  const mockUser = { uid: 'demo-user', email: 'demo@syllora.local' } as any

  const user = computed(() => (demoMode.value ? mockUser : auth.user.value))
  const profile = computed(() => demoMode.value
    ? { uid: 'demo-user', email: 'demo@syllora.local', displayName: 'Demo Administrator', role: previewRole.value ?? 'admin' as Role, avatarUrl: '' }
    : auth.profile.value)
  const ready = computed(() => demoMode.value || auth.ready.value)

  const role = computed<Role>(() => previewRole.value ?? profile.value?.role ?? 'student')
  const isAdmin = computed(() => role.value === 'admin')
  const isFaculty = computed(() => role.value === 'faculty' || role.value === 'admin')
  const isStudent = computed(() => role.value === 'student')

  const initials = computed(() => {
    const name = profile.value?.displayName || user.value?.email || 'S'
    return name
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part: string) => part[0]?.toUpperCase())
      .join('')
  })

  function can(allowed?: Role[]) {
    if (!allowed?.length) return true
    return allowed.includes(role.value)
  }

  function setPreviewRole(value: Role | null) {
    previewRole.value = value
  }

  function startDemo() {
    demoMode.value = true
  }

  async function endDemo() {
    demoMode.value = false
    previewRole.value = null
    await auth.logout()
  }

  return {
    user,
    profile,
    ready,
    role,
    previewRole,
    demoMode,
    startDemo,
    endDemo,
    isAdmin,
    isFaculty,
    isStudent,
    initials,
    can,
    setPreviewRole,
    login: auth.login,
    logout: auth.logout,
    updateDisplayName: auth.updateDisplayName,
    updateAvatarUrl: auth.updateAvatarUrl,
    waitForAuth,
  }
})
