import { existsSync } from 'node:fs'
import path from 'node:path'
import express, { type NextFunction, type Request, type RequestHandler, type Response } from 'express'
import {
  advisorQuerySchema,
  type AdvisorHealth,
  type AdvisorMode,
  type AdvisorQuery,
  type AdvisorRequest,
  type AdvisorResponse,
} from '../shared/advisor.js'
import { AdvisorResolutionError } from './advisorData.js'
import {
  AdvisorQuotaError,
  askGemini,
  askGeminiStream,
  FALLBACK_MODEL,
  FALLBACK_THINKING_LEVEL,
  PRIMARY_MODEL,
  PRIMARY_THINKING_LEVEL,
} from './gemini.js'
import { OCR_SPACE_MAX_BYTES, OcrSpaceError, recognizePageImage, type OcrSpaceMime } from './ocrSpace.js'
import {
  GENERAL_ONLY_SYSTEM_PROMPT,
  buildAdvisorPrompt,
  buildAdvisorSystemPrompt,
  buildGeneralOnlyPrompt,
  isAcademicAdvisorQuestion,
} from './prompt.js'
import { checkRateLimit } from './rateLimit.js'

export interface ApiAppOptions {
  getGeminiKey: () => string
  getOcrSpaceKey: () => string
  getOcrSpaceEngine: () => '2' | '3'
  /** Builds the resolved Advisor request from the server-side database. */
  resolveAdvisorQuery: (query: AdvisorQuery) => Promise<AdvisorRequest>
  /** Whether the server-side Realtime Database credential is available. */
  getRtdbConfigured: () => boolean
  /** Applied to /api/advisor and /api/ocr (not the public /api/health check). */
  guardSensitiveRoutes?: RequestHandler
  /** Local `npm run serve` also serves the Vite build; hosted API leaves this unset. */
  serveDistDir?: string
  /** Optional Gemini timeout budget overrides; Hosting rewrites time out at 60s. */
  geminiTimeouts?: { primaryMs?: number; fallbackMs?: number }
  /** Exact browser origins allowed to call this API cross-origin. */
  corsOrigins?: string[]
}

export function createApiApp(options: ApiAppOptions): express.Express {
  const app = express()
  app.disable('x-powered-by')

  const allowedOrigins = new Set(
    (options.corsOrigins ?? []).map((origin) => origin.trim()).filter(Boolean),
  )
  app.use((req: Request, res: Response, next: NextFunction) => {
    const origin = typeof req.headers.origin === 'string' ? req.headers.origin : ''
    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, Accept')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    next()
  })

  app.use(express.json({ limit: '100kb' }))

  const guardSensitiveRoutes: RequestHandler = options.guardSensitiveRoutes
    ?? ((_req, _res, next) => next())
  const mode: AdvisorHealth['mode'] = 'cohort+student'

  function logComplete(
    scope: AdvisorQuery['scope'],
    advisorMode: AdvisorMode,
    result: AdvisorResponse,
  ): void {
    // Metadata only: never log prompts, answers, names, IDs, or grades.
    console.info('[advisor]', JSON.stringify({
      event: 'request_complete',
      scope,
      mode: advisorMode,
      dataSource: 'rtdb',
      model: result.model,
      thinkingLevel: result.thinkingLevel,
      fallback: result.fallback,
      wordLimit: result.wordLimit,
      latencyMs: result.latencyMs,
      usage: result.usage,
    }))
  }

  async function prepareAdvisorRequest(
    req: Request,
    res: Response,
  ): Promise<{ apiKey: string; query: AdvisorQuery; resolved: AdvisorRequest } | null> {
    const apiKey = options.getGeminiKey().trim()
    if (!apiKey) {
      res.status(503).json({
        code: 'not-configured',
        message: 'Gemini is not configured. Add GEMINI_API_KEY to .env and restart the API server.',
      })
      return null
    }

    if (!checkRateLimit(req.ip ?? 'local')) {
      res.status(429).json({
        code: 'rate-limit',
        message: 'Too many Advisor requests. Wait a minute and try again.',
      })
      return null
    }

    const parsed = advisorQuerySchema.safeParse(req.body)
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0]
      res.status(400).json({
        code: 'invalid-request',
        message: firstIssue?.message ?? 'Invalid Advisor request.',
      })
      return null
    }

    try {
      const resolved = await options.resolveAdvisorQuery(parsed.data)
      return { apiKey, query: parsed.data, resolved }
    } catch (error) {
      if (error instanceof AdvisorResolutionError) {
        res.status(error.status).json({ code: error.code, message: error.message })
        return null
      }
      console.error('[advisor] database read failed:', error instanceof Error ? error.name : 'UnknownError')
      res.status(503).json({
        code: 'rtdb-unavailable',
        message: 'The Advisor database is unavailable right now. Local record answers are still available.',
      })
      return null
    }
  }

  function prepareGeneration(
    query: AdvisorQuery,
    resolved: AdvisorRequest,
    advisorMode: AdvisorMode,
  ): {
    prompt: string
    systemInstruction: string
    thinkingLevel: string | undefined
    wordLimit: number
  } {
    const wordLimit = advisorMode === 'general' ? 250 : 100
    const fullContext = advisorMode === 'records'
      || isAcademicAdvisorQuestion(query.question, query.scope, resolved.context.curriculum.courses)
    const prompt = fullContext ? buildAdvisorPrompt(resolved) : buildGeneralOnlyPrompt(resolved)
    const systemInstruction = fullContext
      ? buildAdvisorSystemPrompt(query.scope, advisorMode)
      : GENERAL_ONLY_SYSTEM_PROMPT
    const thinkingLevel = query.thinkingLevel
      ?? (advisorMode === 'general' ? 'minimal' : undefined)
    return { prompt, systemInstruction, thinkingLevel, wordLimit }
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    const apiKey = options.getGeminiKey().trim()
    const ocrSpaceKey = options.getOcrSpaceKey().trim()
    const payload: AdvisorHealth = {
      ok: true,
      geminiConfigured: Boolean(apiKey),
      rtdbConfigured: options.getRtdbConfigured(),
      ocrSpaceConfigured: Boolean(ocrSpaceKey),
      mode,
      geminiModel: PRIMARY_MODEL,
      geminiFallbackModel: FALLBACK_MODEL,
      geminiThinkingLevel: PRIMARY_THINKING_LEVEL,
      geminiFallbackThinkingLevel: FALLBACK_THINKING_LEVEL,
    }
    res.json(payload)
  })

  app.post('/api/advisor', guardSensitiveRoutes, async (req: Request, res: Response) => {
    const prepared = await prepareAdvisorRequest(req, res)
    if (!prepared) return
    const { apiKey, query, resolved } = prepared
    const advisorMode = query.mode
    const generation = prepareGeneration(query, resolved, advisorMode)

    try {
      const result = await askGemini(apiKey, generation.prompt, {
        systemInstruction: generation.systemInstruction,
        thinkingLevel: generation.thinkingLevel,
        maxWords: generation.wordLimit,
        primaryTimeoutMs: options.geminiTimeouts?.primaryMs,
        fallbackTimeoutMs: options.geminiTimeouts?.fallbackMs,
      })
      logComplete(query.scope, advisorMode, result)
      res.json(result)
    } catch (error) {
      if (error instanceof AdvisorQuotaError) {
        res.status(429).json({
          code: 'quota',
          message: 'Gemini free-tier limit reached. Local record answers are still available.',
        })
        return
      }

      console.error('[advisor] request failed:', error instanceof Error ? error.name : 'UnknownError')
      res.status(502).json({
        code: 'upstream',
        message: 'Gemini is unavailable right now. Local record answers are still available.',
      })
    }
  })

  app.post('/api/advisor/stream', guardSensitiveRoutes, async (req: Request, res: Response) => {
    const prepared = await prepareAdvisorRequest(req, res)
    if (!prepared) return
    const { apiKey, query, resolved } = prepared
    const advisorMode = query.mode
    const generation = prepareGeneration(query, resolved, advisorMode)

    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.setHeader('X-Accel-Buffering', 'no')
    res.flushHeaders?.()

    let clientClosed = false
    res.on('close', () => {
      if (!res.writableEnded) clientClosed = true
    })
    const sendEvent = (event: string, payload: unknown) => {
      if (clientClosed || res.writableEnded) return
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
    }

    let sentDelta = false
    try {
      for await (const event of askGeminiStream(apiKey, generation.prompt, {
        systemInstruction: generation.systemInstruction,
        thinkingLevel: generation.thinkingLevel,
        maxWords: generation.wordLimit,
        primaryTimeoutMs: options.geminiTimeouts?.primaryMs,
        fallbackTimeoutMs: options.geminiTimeouts?.fallbackMs,
      })) {
        if (clientClosed) break
        if (event.type === 'delta') {
          sentDelta = true
          sendEvent('delta', { text: event.text })
        } else if (event.type === 'done') {
          logComplete(query.scope, advisorMode, event.response)
          sendEvent('done', event.response)
        } else {
          sendEvent('error', { code: event.code, message: event.message })
        }
      }
    } catch (error) {
      if (!clientClosed) {
        if (error instanceof AdvisorQuotaError) {
          sendEvent('error', {
            code: 'quota',
            message: 'Gemini free-tier limit reached. Local record answers are still available.',
          })
        } else if (sentDelta) {
          console.error('[advisor] stream interrupted:', error instanceof Error ? error.name : 'UnknownError')
          sendEvent('error', {
            code: 'interrupted',
            message: 'The response was interrupted before completion.',
          })
        } else {
          console.error('[advisor] request failed:', error instanceof Error ? error.name : 'UnknownError')
          sendEvent('error', {
            code: 'upstream',
            message: 'Gemini is unavailable right now. Local record answers are still available.',
          })
        }
      }
    } finally {
      if (!res.writableEnded) res.end()
    }
  })

  app.post(
    '/api/ocr',
    guardSensitiveRoutes,
    express.raw({ type: ['image/jpeg', 'image/png'], limit: '1mb' }),
    async (req: Request, res: Response) => {
      const ocrSpaceKey = options.getOcrSpaceKey().trim()
      const ocrSpaceEngine = options.getOcrSpaceEngine()
      if (!ocrSpaceKey) {
        res.status(503).json({
          code: 'not-configured',
          message: 'OCR.space is not configured. Add OCR_SPACE_API_KEY to .env and restart the API server.',
        })
        return
      }

      if (!checkRateLimit(`ocr:${req.ip ?? 'local'}`, 60, 60_000)) {
        res.status(429).json({
          code: 'rate-limit',
          message: 'Too many OCR.space requests. Wait a minute and try again.',
        })
        return
      }

      const contentType = String(req.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase()
      if (contentType !== 'image/jpeg' && contentType !== 'image/png') {
        res.status(415).json({
          code: 'unsupported-type',
          message: 'OCR.space page images must be JPEG or PNG.',
        })
        return
      }

      const image = Buffer.isBuffer(req.body) ? req.body : null
      if (!image || !image.length) {
        res.status(400).json({ code: 'empty-body', message: 'No page image was received.' })
        return
      }
      if (image.byteLength > OCR_SPACE_MAX_BYTES) {
        res.status(413).json({
          code: 'too-large',
          message: 'Page image exceeds the OCR.space 1 MB limit.',
        })
        return
      }

      const started = Date.now()
      try {
        const result = await recognizePageImage(
          image,
          contentType as OcrSpaceMime,
          contentType === 'image/png' ? 'page.png' : 'page.jpg',
          { apiKey: ocrSpaceKey, engine: ocrSpaceEngine },
        )
        console.info('[ocr]', JSON.stringify({
          event: 'request_complete',
          provider: 'ocrspace',
          engine: ocrSpaceEngine,
          bytes: image.byteLength,
          latencyMs: Date.now() - started,
        }))
        res.json({ provider: 'ocrspace', ...result })
      } catch (error) {
        if (error instanceof OcrSpaceError) {
          const status = error.code === 'too-large'
            ? 413
            : error.code === 'timeout'
              ? 504
              : error.status === 429
                ? 429
                : 502
          console.warn('[ocr]', JSON.stringify({
            event: 'request_failed',
            provider: 'ocrspace',
            code: error.code,
            latencyMs: Date.now() - started,
          }))
          res.status(status).json({ code: error.code, message: error.message })
          return
        }
        console.error('[ocr] request failed:', error instanceof Error ? error.name : 'UnknownError')
        res.status(502).json({ code: 'upstream', message: 'OCR.space is unavailable right now.' })
      }
    },
  )

  const distDir = options.serveDistDir
  if (distDir && existsSync(path.join(distDir, 'index.html'))) {
    app.use(express.static(distDir))
    app.get(/.*/, (req: Request, res: Response, next: NextFunction) => {
      if (req.path.startsWith('/api/')) {
        next()
        return
      }
      res.sendFile(path.join(distDir, 'index.html'))
    })
  }

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (error instanceof SyntaxError) {
      res.status(400).json({ code: 'invalid-json', message: 'Request body must be valid JSON.' })
      return
    }
    const errorType = error && typeof error === 'object' && 'type' in error
      ? String((error as { type?: unknown }).type ?? '')
      : ''
    if (errorType === 'entity.too.large') {
      res.status(413).json({ code: 'too-large', message: 'Request body is too large.' })
      return
    }
    console.error('[api] unhandled server error:', error instanceof Error ? error.name : 'UnknownError')
    res.status(500).json({ code: 'server-error', message: 'The API server failed.' })
  })

  return app
}
