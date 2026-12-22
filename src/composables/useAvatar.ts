import { computed, ref } from 'vue'
import { useAuthStore } from '@/stores/auth'

/** Raw input cap. Only the compressed 256px image is stored, never the original. */
const MAX_RAW_BYTES = 5 * 1024 * 1024
const MAX_DIMENSION = 4096
const AVATAR_SIZE = 256
const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp']
/** Keep the compressed avatar small so profile reads/writes stay fast. */
const MAX_STORED_CHARS = 700_000

let webpSupported: boolean | null = null
function canUseWebP(): boolean {
  if (webpSupported === null) {
    const probe = document.createElement('canvas')
    probe.width = 1
    probe.height = 1
    webpSupported = probe.toDataURL('image/webp').startsWith('data:image/webp')
  }
  return webpSupported
}

function friendlyError(e: unknown): string {
  const code = (e as { code?: string })?.code || ''
  if (code === 'permission-denied' || code === 'PERMISSION_DENIED' || code === 'firestore/permission-denied') {
    return 'Save was denied. Check Realtime Database rules and sign in again.'
  }
  return (e as { message?: string })?.message || 'Could not update the photo.'
}

export function useAvatar() {
  const auth = useAuthStore()

  const busy = ref(false)
  const error = ref('')
  const previewUrl = ref('')
  const pendingFile = ref<File | null>(null)

  const remoteUser = computed(() => auth.user as { photoURL?: string } | null)
  // Now a data URL stored in Realtime Database; photoURL is only a legacy fallback.
  const avatarUrl = computed(() => auth.profile?.avatarUrl || remoteUser.value?.photoURL || '')

  function releasePreview() {
    if (previewUrl.value) URL.revokeObjectURL(previewUrl.value)
    previewUrl.value = ''
    pendingFile.value = null
  }

  /** Validate a picked file and keep a local preview until the user commits. */
  function choose(file: File | undefined) {
    error.value = ''
    releasePreview()
    if (!file) return
    if (!ALLOWED_TYPES.includes(file.type)) {
      error.value = 'Choose a PNG, JPG, or WebP image.'
      return
    }
    if (file.size > MAX_RAW_BYTES) {
      error.value = 'Image must be 5 MB or smaller.'
      return
    }
    pendingFile.value = file
    previewUrl.value = URL.createObjectURL(file)
  }

  function cancel() {
    error.value = ''
    releasePreview()
  }

  /** Center-crop, resize and encode to a data URL small enough for Realtime Database. */
  async function compress(file: File): Promise<string> {
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      if (img.naturalWidth > MAX_DIMENSION || img.naturalHeight > MAX_DIMENSION) {
        throw new Error('Image dimensions must be 4096px or smaller.')
      }

      const side = Math.min(img.naturalWidth, img.naturalHeight)
      const sx = (img.naturalWidth - side) / 2
      const sy = (img.naturalHeight - side) / 2
      const type = canUseWebP() ? 'image/webp' : 'image/jpeg'

      const encode = (size: number, quality: number) => {
        const canvas = document.createElement('canvas')
        canvas.width = size
        canvas.height = size
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Image processing is not available in this browser.')
        ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size)
        return canvas.toDataURL(type, quality)
      }

      let data = encode(AVATAR_SIZE, 0.8)
      if (data.length > MAX_STORED_CHARS) data = encode(192, 0.6)
      if (data.length > MAX_STORED_CHARS) {
        throw new Error('This image is still too large to store. Try a simpler photo.')
      }
      return data
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  async function upload(): Promise<boolean> {
    const file = pendingFile.value
    if (!file || busy.value) return false

    error.value = ''
    busy.value = true
    try {
      const data = await compress(file)
      await auth.updateAvatarUrl(data)
      releasePreview()
      return true
    } catch (e) {
      error.value = friendlyError(e)
      return false
    } finally {
      busy.value = false
    }
  }

  async function remove(): Promise<boolean> {
    if (busy.value) return false

    error.value = ''
    busy.value = true
    try {
      await auth.updateAvatarUrl(null)
      releasePreview()
      return true
    } catch (e) {
      error.value = friendlyError(e)
      return false
    } finally {
      busy.value = false
    }
  }

  return {
    avatarUrl,
    busy,
    error,
    previewUrl,
    pendingFile,
    choose,
    cancel,
    upload,
    remove,
  }
}
