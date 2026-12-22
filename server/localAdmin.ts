import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  applicationDefault,
  cert,
  initializeApp,
  refreshToken,
  type App,
  type Credential,
} from 'firebase-admin/app'
import { getAuth, type Auth } from 'firebase-admin/auth'
import { getDatabase, type Database } from 'firebase-admin/database'
import { resolveRtdbUrl } from './rtdbConfig.js'

// Public OAuth desktop client values shipped with firebase-tools, only used to
// turn the local `firebase login` refresh token into an Admin credential.
// Override with env vars if Firebase CLI ever changes them.
const FIREBASE_CLI_CLIENT_ID = process.env.FIREBASE_CLI_CLIENT_ID?.trim()
  || '563584335869-fgrhgmd47bqnekij5i8b5pr03ho849e6.apps.googleusercontent.com'
const FIREBASE_CLI_CLIENT_SECRET = process.env.FIREBASE_CLI_CLIENT_SECRET?.trim()
  || 'j9iVZfS8kkCEFUPaAeJV0sAi'

export interface LocalAdmin {
  app: App | null
  database: Database | null
  auth: Auth | null
  error?: string
}

function readFirebaseCliRefreshToken(): string {
  const home = os.homedir()
  const candidates = [
    process.env.XDG_CONFIG_HOME?.trim()
      ? path.join(process.env.XDG_CONFIG_HOME.trim(), 'configstore', 'firebase-tools.json')
      : '',
    path.join(home, '.config', 'configstore', 'firebase-tools.json'),
    process.env.APPDATA ? path.join(process.env.APPDATA, 'configstore', 'firebase-tools.json') : '',
  ].filter(Boolean)

  for (const candidate of candidates) {
    try {
      if (!fs.existsSync(candidate)) continue
      const config = JSON.parse(fs.readFileSync(candidate, 'utf8')) as {
        tokens?: { refresh_token?: unknown }
      }
      const refreshToken = config.tokens?.refresh_token
      if (typeof refreshToken === 'string' && refreshToken.trim()) return refreshToken
    } catch {
      // Try the next standard configstore location.
    }
  }
  return ''
}

function parseServiceAccountJson(raw: string): Record<string, unknown> {
  const trimmed = raw.trim()
  try {
    const parsed = JSON.parse(trimmed)
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
  } catch {
    // Fall back to a base64-encoded JSON secret.
    const decoded = Buffer.from(trimmed, 'base64').toString('utf8')
    const parsed = JSON.parse(decoded)
    if (parsed && typeof parsed === 'object') return parsed as Record<string, unknown>
  }
  throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON or base64-encoded JSON.')
}

function buildCredential(): Credential {
  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
  if (serviceAccountJson) {
    return cert(parseServiceAccountJson(serviceAccountJson))
  }
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS?.trim()) {
    return applicationDefault()
  }
  const refresh = readFirebaseCliRefreshToken()
  if (refresh) {
    return refreshToken({
      type: 'authorized_user',
      client_id: FIREBASE_CLI_CLIENT_ID,
      client_secret: FIREBASE_CLI_CLIENT_SECRET,
      refresh_token: refresh,
    })
  }
  throw new Error(
    'No Firebase Admin credential found. Run `firebase login` locally, or set FIREBASE_SERVICE_ACCOUNT_JSON or GOOGLE_APPLICATION_CREDENTIALS.',
  )
}

export function createLocalAdmin(): LocalAdmin {
  try {
    const app = initializeApp(
      {
        credential: buildCredential(),
        databaseURL: resolveRtdbUrl(),
        projectId: process.env.FIREBASE_PROJECT_ID?.trim()
          || process.env.VITE_FIREBASE_PROJECT_ID?.trim()
          || 'syllora-app',
      },
      'syllora-local-api',
    )
    return {
      app,
      database: getDatabase(app),
      auth: getAuth(app),
    }
  } catch (error) {
    return {
      app: null,
      database: null,
      auth: null,
      error: error instanceof Error ? error.message : 'Unknown Firebase Admin error.',
    }
  }
}
