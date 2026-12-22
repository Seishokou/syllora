import { auth } from '@/firebase'

/** Firebase ID-token header for protected `/api` routes; empty in demo/signed-out mode. */
export async function apiAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser
  if (!user) return {}
  try {
    const token = await user.getIdToken()
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}
