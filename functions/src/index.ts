import { onCall, HttpsError, onRequest } from 'firebase-functions/v2/https'
import { defineSecret, defineString } from 'firebase-functions/params'
import { initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { getDatabaseWithUrl } from 'firebase-admin/database'
import { createApiApp } from '../../server/app.js'
import { resolveAdvisorQueryFromRtdb } from '../../server/advisorData.js'
import { resolveRtdbUrl } from '../../server/rtdbConfig.js'
import { createStaffGuard } from '../../server/staffGuard.js'

initializeApp()
const database = getDatabaseWithUrl(resolveRtdbUrl())
const auth = getAuth()

const API_REGION = 'asia-east1'

const geminiKey = defineSecret('GEMINI_API_KEY')
const ocrSpaceKey = defineSecret('OCR_SPACE_API_KEY')
const ocrSpaceEngine = defineString('OCR_SPACE_ENGINE', { default: '2' })

type Role = 'admin' | 'faculty' | 'student'

async function isAdmin(uid: string, tokenRole: unknown): Promise<boolean> {
  if (tokenRole === 'admin') return true
  const snapshot = await database.ref(`/users/${uid}/role`).get()
  return snapshot.val() === 'admin'
}

/** Admin-only: set a user's role in Realtime Database. */
export const setUserRole = onCall(async (request) => {
  if (!request.auth || !(await isAdmin(request.auth.uid, request.auth.token.role))) {
    throw new HttpsError('permission-denied', 'Administrator access required.')
  }
  const { uid, role } = request.data as { uid: string; role: Role }
  if (!uid || !['admin', 'faculty', 'student'].includes(role)) {
    throw new HttpsError('invalid-argument', 'uid and a valid role are required.')
  }
  const userSnap = await database.ref(`/users/${uid}`).get()
  if (!userSnap.exists()) {
    throw new HttpsError('not-found', 'User profile not found.')
  }
  await database.ref(`/users/${uid}`).update({ role, updatedAt: new Date().toISOString() })
  return { ok: true }
})

/** Placeholder for prospectus OCR. Wire Document AI / Vision here. */
export const parseProspectus = onCall(async (request) => {
  if (!request.auth || !(await isAdmin(request.auth.uid, request.auth.token.role))) {
    throw new HttpsError('permission-denied', 'Administrator access required.')
  }
  throw new HttpsError('unimplemented', 'OCR pipeline will be enabled in Phase 6.')
})

const app = createApiApp({
  getGeminiKey: () => geminiKey.value(),
  getOcrSpaceKey: () => ocrSpaceKey.value(),
  getOcrSpaceEngine: () => (ocrSpaceEngine.value() === '3' ? '3' : '2'),
  resolveAdvisorQuery: (query) => resolveAdvisorQueryFromRtdb(database, query),
  getRtdbConfigured: () => true,
  guardSensitiveRoutes: createStaffGuard(auth, database),
  // Firebase Hosting rewrites time out at 60s; finish primary + fallback before that.
  geminiTimeouts: { primaryMs: 30_000, fallbackMs: 10_000 },
})

export const api = onRequest({
  region: API_REGION,
  timeoutSeconds: 60,
  secrets: [geminiKey, ocrSpaceKey],
}, app)
