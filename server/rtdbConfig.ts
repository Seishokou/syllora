export const DEFAULT_RTDB_URL = 'https://syllora-app-default-rtdb.asia-southeast1.firebasedatabase.app'

export function resolveRtdbUrl(): string {
  return process.env.FIREBASE_DATABASE_URL?.trim() || DEFAULT_RTDB_URL
}
