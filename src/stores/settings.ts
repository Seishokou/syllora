import { defineStore } from 'pinia'
import { computed, onScopeDispose, ref } from 'vue'
import { z } from 'zod'
import { onValue, push, ref as dbRef, set } from 'firebase/database'
import { rtdb } from '@/firebase'
import { DEFAULT_WALLPAPER_ID, WALLPAPER_IDS, type WallpaperId } from '@/lib/wallpapers'
import { normalizeAcademicYearInput } from '@/lib/academic'
import { withoutUndefined } from '@/lib/rtdb'

const currentAcademicYearSchema = z.string()
  .trim()
  .regex(/^\d{4}-\d{4}$/, 'Current academic year must be formatted like 2025-2026.')
  .refine((value) => {
    const [startText, endText] = value.split('-')
    const start = Number(startText)
    const end = Number(endText)
    return Number.isInteger(start) && Number.isInteger(end)
      && start >= 1900 && start <= 2200
      && end === start + 1
  }, 'Current academic year must be two consecutive four-digit years, e.g. 2025-2026.')

export const settingsSchema = z.object({
  reviewQuorum: z.number().int().min(1).max(100).default(10),
  defaultTerm: z.string().min(1),
  currentAcademicYear: currentAcademicYearSchema,
  showWallpaper: z.boolean(),
  wallpaper: z.enum(WALLPAPER_IDS).catch(DEFAULT_WALLPAPER_ID),
  features: z.object({
    advisorAI: z.boolean().default(true),
  }),
})

export type AppSettings = z.infer<typeof settingsSchema>

/** Best-effort local fallback AY before the Realtime Database snapshot arrives. */
function fallbackAcademicYear(): string {
  const now = new Date()
  const start = now.getMonth() + 1 >= 6 ? now.getFullYear() : now.getFullYear() - 1
  return `${start}-${start + 1}`
}

const fallbackYear = fallbackAcademicYear()

export const defaultSettings: AppSettings = {
  reviewQuorum: 10,
  defaultTerm: `AY ${fallbackYear} / 1st Sem`,
  currentAcademicYear: fallbackYear,
  showWallpaper: true,
  wallpaper: DEFAULT_WALLPAPER_ID,
  features: { advisorAI: true },
}

export interface AcademicYearSaveResult {
  ok: boolean
  error?: string
}

export const useSettingsStore = defineStore('settings', () => {
  const settings = ref<AppSettings>({ ...defaultSettings })
  const loading = ref(false)
  const saving = ref(false)
  const error = ref('')
  const savedAt = ref<Date | null>(null)
  const usingDefaults = ref(true)
  const wallpaperPreview = ref<{ showWallpaper: boolean; wallpaper: WallpaperId } | null>(null)

  const effectiveShowWallpaper = computed(() =>
    wallpaperPreview.value?.showWallpaper ?? settings.value.showWallpaper,
  )
  const effectiveWallpaper = computed(() =>
    wallpaperPreview.value?.wallpaper ?? settings.value.wallpaper,
  )

  function previewWallpaper(showWallpaper: boolean, wallpaper: WallpaperId) {
    wallpaperPreview.value = { showWallpaper, wallpaper }
  }

  function clearWallpaperPreview() {
    wallpaperPreview.value = null
  }

  let unsubscribe: (() => void) | null = null

  function listen() {
    if (unsubscribe) return
    loading.value = true
    try {
      unsubscribe = onValue(
        dbRef(rtdb, 'settings/app'),
        (snapshot) => {
          const raw = snapshot.val()
          if (raw !== null) {
            const parsed = settingsSchema.safeParse(raw)
            if (parsed.success) {
              settings.value = parsed.data
              usingDefaults.value = false
            }
          }
          loading.value = false
        },
        () => {
          // Database not available (e.g. Auth disabled) — keep local defaults.
          usingDefaults.value = true
          loading.value = false
        },
      )
    } catch {
      usingDefaults.value = true
      loading.value = false
    }
  }

  function stop() {
    unsubscribe?.()
    unsubscribe = null
  }

  onScopeDispose(stop)

  async function save(next: AppSettings, actorUid: string) {
    const parsed = settingsSchema.safeParse(next)
    if (!parsed.success) {
      error.value = parsed.error.issues[0]?.message ?? 'Invalid settings.'
      return false
    }
    saving.value = true
    error.value = ''
    try {
      // Replace the record so retired settings fields are removed instead of lingering.
      await set(dbRef(rtdb, 'settings/app'), withoutUndefined(parsed.data))
      const auditRef = push(dbRef(rtdb, 'auditLogs'))
      await set(auditRef, withoutUndefined({
        action: 'settings_update',
        actorUid,
        target: 'settings/app',
        timestamp: new Date().toISOString(),
        payload: parsed.data,
      }))
      settings.value = parsed.data
      wallpaperPreview.value = null
      usingDefaults.value = false
      savedAt.value = new Date()
      return true
    } catch (e: any) {
      // Keep the last persisted settings so the draft stays dirty and retryable.
      wallpaperPreview.value = null
      error.value = `Could not save to Realtime Database (${e?.message || 'unknown error'}). Your changes are still in the form.`
      return false
    } finally {
      saving.value = false
    }
  }

  async function saveAcademicYear(
    input: string,
    actorUid: string,
    options: { syncTerm?: boolean } = {},
  ): Promise<AcademicYearSaveResult> {
    const normalized = normalizeAcademicYearInput(input)
    if (!normalized.value) {
      const message = normalized.error ?? 'Invalid academic year.'
      error.value = message
      return { ok: false, error: message }
    }

    const oldYear = settings.value.currentAcademicYear
    const nextYear = normalized.value
    const defaultTerm = options.syncTerm
      && oldYear !== nextYear
      && settings.value.defaultTerm.includes(oldYear)
      ? settings.value.defaultTerm.replace(oldYear, nextYear)
      : settings.value.defaultTerm

    const next: AppSettings = {
      ...settings.value,
      defaultTerm,
      currentAcademicYear: nextYear,
      features: { ...settings.value.features },
    }
    const ok = await save(next, actorUid)
    return ok ? { ok: true } : { ok: false, error: error.value || 'Could not save the academic year.' }
  }

  return {
    settings,
    loading,
    saving,
    error,
    savedAt,
    usingDefaults,
    effectiveShowWallpaper,
    effectiveWallpaper,
    previewWallpaper,
    clearWallpaperPreview,
    listen,
    stop,
    save,
    saveAcademicYear,
  }
})
