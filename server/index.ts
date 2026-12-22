import 'dotenv/config'

import path from 'node:path'
import type { RequestHandler } from 'express'
import type { AdvisorQuery } from '../shared/advisor.js'
import { createApiApp } from './app.js'
import { AdvisorResolutionError, resolveAdvisorQueryFromRtdb } from './advisorData.js'
import { createLocalAdmin } from './localAdmin.js'
import { createStaffGuard } from './staffGuard.js'

const apiKey = process.env.GEMINI_API_KEY?.trim() ?? ''
const ocrSpaceKey = process.env.OCR_SPACE_API_KEY?.trim() ?? ''

if (!apiKey) {
  console.warn('[advisor] GEMINI_API_KEY is not set. /api/advisor will return 503 until it is added to .env.')
}
if (!ocrSpaceKey) {
  console.warn('[ocr] OCR_SPACE_API_KEY is not set. /api/ocr will return 503; Import prospectus will use local Tesseract.')
}

const admin = createLocalAdmin()
if (!admin.database) {
  console.warn(`[advisor] Realtime Database admin is not configured (${admin.error ?? 'unknown error'}). /api/advisor will return 503 until credentials are available.`)
}

const requireAuth = /^(?:1|true|yes)$/i.test(process.env.API_REQUIRE_AUTH?.trim() ?? '')
const corsOrigins = (process.env.CORS_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

let guardSensitiveRoutes: RequestHandler | undefined
if (requireAuth) {
  if (admin.auth && admin.database) {
    guardSensitiveRoutes = createStaffGuard(admin.auth, admin.database)
  } else {
    guardSensitiveRoutes = (_req, res) => {
      res.status(503).json({
        code: 'not-configured',
        message: 'API authentication is not configured on this server.',
      })
    }
  }
}

const app = createApiApp({
  getGeminiKey: () => process.env.GEMINI_API_KEY?.trim() ?? '',
  getOcrSpaceKey: () => process.env.OCR_SPACE_API_KEY?.trim() ?? '',
  getOcrSpaceEngine: () => process.env.OCR_SPACE_ENGINE?.trim() === '3' ? '3' : '2',
  resolveAdvisorQuery: async (query: AdvisorQuery) => {
    if (!admin.database) {
      throw new AdvisorResolutionError(
        'rtdb-unavailable',
        503,
        'Realtime Database is not configured on the API server. Local record answers are still available.',
      )
    }
    return resolveAdvisorQueryFromRtdb(admin.database, query)
  },
  getRtdbConfigured: () => Boolean(admin.database),
  guardSensitiveRoutes,
  corsOrigins,
  serveDistDir: path.resolve(process.cwd(), 'dist'),
})

const configuredPort = Number(process.env.PORT ?? 5174)
const port = Number.isInteger(configuredPort) && configuredPort > 0 && configuredPort < 65536
  ? configuredPort
  : 5174
const host = process.env.HOST?.trim()
  || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')

app.listen(port, host, () => {
  console.log(`[advisor] API listening on http://${host}:${port}`)
})
