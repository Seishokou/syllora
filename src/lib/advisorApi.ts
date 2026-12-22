import type { AdvisorQuery, AdvisorResponse } from '@shared/advisor'
import { apiAuthHeaders } from '@/lib/apiAuth'
import { apiUrl } from '@/lib/apiBase'

export type AdvisorAPIErrorCode =
  | 'quota'
  | 'rate-limit'
  | 'not-configured'
  | 'offline'
  | 'timeout'
  | 'invalid'
  | 'unauthorized'
  | 'data-unavailable'
  | 'not-found'
  | 'identity-blocked'
  | 'server'

export class AdvisorAPIError extends Error {
  constructor(
    public readonly code: AdvisorAPIErrorCode,
    message: string,
    public readonly status?: number,
  ) {
    super(message)
    this.name = 'AdvisorAPIError'
  }
}

interface ErrorPayload {
  code?: string
  message?: string
}

export interface AskAdvisorStreamOptions {
  onDelta: (text: string) => void
  signal?: AbortSignal
}

const REQUEST_TIMEOUT_MS = 50_000

function validateResponse(payload: unknown, status?: number): AdvisorResponse {
  const value = payload as (AdvisorResponse & ErrorPayload) | null
  if (
    !value
    || typeof value.answer !== 'string'
    || !value.model
    || !value.usage
    || typeof value.wordLimit !== 'number'
    || typeof value.thinkingLevel !== 'string'
  ) {
    throw new AdvisorAPIError('server', 'The Advisor API returned an invalid response.', status)
  }
  return value
}

export async function askAdvisor(request: AdvisorQuery): Promise<AdvisorResponse> {
  let response: Response

  try {
    response = await fetch(apiUrl('/api/advisor'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(await apiAuthHeaders()),
      },
      body: JSON.stringify(request),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    throw new AdvisorAPIError('offline', 'The local Advisor API is offline.')
  }

  const payload = await response.json().catch(() => null) as (AdvisorResponse & ErrorPayload) | null

  if (!response.ok) {
    const code = errorCode(response.status, payload?.code)
    throw new AdvisorAPIError(code, payload?.message ?? 'The Advisor request failed.', response.status)
  }

  return validateResponse(payload, response.status)
}

function parseSseEvent(raw: string): { event: string; data: string } | null {
  const lines = raw.split('\n')
  let event = 'message'
  const dataLines: string[] = []
  for (const line of lines) {
    if (!line || line.startsWith(':')) continue
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
  }
  if (!dataLines.length) return null
  return { event, data: dataLines.join('\n') }
}

export async function askAdvisorStream(
  request: AdvisorQuery,
  options: AskAdvisorStreamOptions,
): Promise<AdvisorResponse> {
  const controller = new AbortController()
  let timedOut = false
  const timeoutId = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, REQUEST_TIMEOUT_MS)
  const onAbort = () => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) controller.abort()
    else options.signal.addEventListener('abort', onAbort, { once: true })
  }
  const cleanup = () => {
    clearTimeout(timeoutId)
    options.signal?.removeEventListener('abort', onAbort)
  }

  let response: Response
  try {
    response = await fetch(apiUrl('/api/advisor/stream'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(await apiAuthHeaders()),
      },
      body: JSON.stringify(request),
      signal: controller.signal,
    })
  } catch (error) {
    cleanup()
    if (timedOut) throw new AdvisorAPIError('timeout', 'The Advisor request timed out.')
    if (options.signal?.aborted) throw error
    throw new AdvisorAPIError('offline', 'The local Advisor API is offline.')
  }

  if (!response.ok) {
    const payload = await response.json().catch(() => null) as ErrorPayload | null
    cleanup()
    const code = errorCode(response.status, payload?.code)
    throw new AdvisorAPIError(code, payload?.message ?? 'The Advisor request failed.', response.status)
  }

  const body = response.body
  if (!body) {
    cleanup()
    throw new AdvisorAPIError('server', 'The Advisor API returned no response stream.', response.status)
  }

  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let finalResponse: AdvisorResponse | null = null

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let boundary = buffer.indexOf('\n\n')
      while (boundary >= 0) {
        const rawEvent = buffer.slice(0, boundary)
        buffer = buffer.slice(boundary + 2)
        boundary = buffer.indexOf('\n\n')
        const parsed = parseSseEvent(rawEvent)
        if (!parsed) continue
        let payload: Record<string, unknown> | null = null
        try {
          payload = parsed.data ? JSON.parse(parsed.data) as Record<string, unknown> : null
        } catch {
          throw new AdvisorAPIError('server', 'The Advisor API returned invalid stream data.', response.status)
        }
        if (parsed.event === 'delta') {
          if (typeof payload?.text === 'string' && payload.text) options.onDelta(payload.text)
        } else if (parsed.event === 'done') {
          finalResponse = validateResponse(payload, response.status)
        } else if (parsed.event === 'error') {
          const serverCode = typeof payload?.code === 'string' ? payload.code : undefined
          const message = typeof payload?.message === 'string' ? payload.message : 'The Advisor request failed.'
          throw new AdvisorAPIError(errorCode(502, serverCode), message, response.status)
        }
      }
    }
    if (!finalResponse) {
      throw new AdvisorAPIError('server', 'The Advisor API stream ended before completion.', response.status)
    }
    return finalResponse
  } catch (error) {
    if (timedOut) throw new AdvisorAPIError('timeout', 'The Advisor request timed out.')
    if (error instanceof AdvisorAPIError) throw error
    if (options.signal?.aborted) throw error
    throw new AdvisorAPIError('offline', 'The Advisor stream was interrupted.')
  } finally {
    cleanup()
    try {
      reader.releaseLock()
    } catch {
      // The reader is already closed.
    }
  }
}

function errorCode(status: number, serverCode?: string): AdvisorAPIErrorCode {
  if (serverCode === 'quota') return 'quota'
  if (serverCode === 'rate-limit') return 'rate-limit'
  if (serverCode === 'not-configured') return 'not-configured'
  if (serverCode === 'rtdb-unavailable' || serverCode === 'data-unavailable') return 'data-unavailable'
  if (serverCode === 'student-not-found') return 'not-found'
  if (serverCode === 'identity-blocked') return 'identity-blocked'
  if (status === 401 || status === 403) return 'unauthorized'
  if (status === 429) return 'rate-limit'
  if (status === 503) return 'not-configured'
  if (status === 404) return 'not-found'
  if (status === 400) return 'invalid'
  return 'server'
}
