import { ApiError, GoogleGenAI } from '@google/genai'
import type { AdvisorResponse, AdvisorStreamEvent, AdvisorUsage } from '../shared/advisor.js'
import { limitWords } from '../shared/wordLimit.js'
import { SYSTEM_PROMPT } from './prompt.js'

const THINKING_LEVELS = new Set(['minimal', 'low', 'medium', 'high', 'xhigh'])

function envValue(name: string, fallback: string): string {
  const value = process.env[name]?.trim()
  return value || fallback
}

function thinkingLevel(name: string, fallback: string): string {
  const value = envValue(name, fallback).toLowerCase()
  return THINKING_LEVELS.has(value) ? value : fallback
}

function timeoutMsEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name])
  return Number.isFinite(raw) && raw >= 1_000 ? Math.floor(raw) : fallback
}

export const PRIMARY_MODEL = envValue('GEMINI_MODEL', 'gemini-3.5-flash')
export const FALLBACK_MODEL = envValue('GEMINI_FALLBACK_MODEL', 'gemini-3.5-flash-lite')
export const PRIMARY_THINKING_LEVEL = thinkingLevel('GEMINI_THINKING_LEVEL', 'low')
export const FALLBACK_THINKING_LEVEL = thinkingLevel('GEMINI_FALLBACK_THINKING_LEVEL', 'minimal')

// Shorter local budgets avoid 2-minute waits before falling back to Flash-Lite.
const PRIMARY_TIMEOUT_MS = timeoutMsEnv('GEMINI_PRIMARY_TIMEOUT_MS', 30_000)
const FALLBACK_TIMEOUT_MS = timeoutMsEnv('GEMINI_FALLBACK_TIMEOUT_MS', 12_000)
const FALLBACK_STATUSES = new Set([404, 408, 429, 500, 502, 503, 504, 529])

export class AdvisorQuotaError extends Error {
  constructor(message = 'Gemini free-tier quota reached.') {
    super(message)
    this.name = 'AdvisorQuotaError'
  }
}

interface RawUsage {
  total_input_tokens?: number
  total_output_tokens?: number
  total_tokens?: number
}

interface ModelCall {
  limited: ReturnType<typeof limitWords>
  model: string
  fallback: boolean
  thinkingLevel: string
  maxWords: number
  usage: AdvisorUsage
}

export interface GeminiCallOptions {
  /** Test seam for local mocks; production uses the SDK default endpoint. */
  baseUrl?: string
  /** Scope-specific system instructions; defaults to the cohort prompt. */
  systemInstruction?: string
  /** Per-request primary thinking level; falls back to env default when omitted/invalid. */
  thinkingLevel?: string
  /** Answer word limit: 100 for records mode, 250 for general mode. */
  maxWords?: number
  /** Optional timeout overrides (e.g. hosted functions must finish within 60s). */
  primaryTimeoutMs?: number
  fallbackTimeoutMs?: number
}

interface ResolvedCallOptions {
  maxWords: number
  primaryThinking: string
  primaryTimeoutMs: number
  fallbackTimeoutMs: number
  systemInstruction: string
}

let cachedClient: { apiKey: string; baseUrl?: string; client: GoogleGenAI } | null = null

function getClient(apiKey: string, baseUrl?: string): GoogleGenAI {
  if (!cachedClient || cachedClient.apiKey !== apiKey || cachedClient.baseUrl !== baseUrl) {
    cachedClient = {
      apiKey,
      baseUrl,
      client: new GoogleGenAI({
        apiKey,
        ...(baseUrl ? { httpOptions: { baseUrl } } : {}),
      }),
    }
  }
  return cachedClient.client
}

function resolveOptions(options: GeminiCallOptions): ResolvedCallOptions {
  const maxWords = Number.isInteger(options.maxWords) && options.maxWords! > 0
    ? options.maxWords!
    : 100
  const requestedThinking = options.thinkingLevel?.trim().toLowerCase() ?? ''
  const primaryThinking = THINKING_LEVELS.has(requestedThinking)
    ? requestedThinking
    : PRIMARY_THINKING_LEVEL
  const primaryTimeoutMs = Number.isFinite(options.primaryTimeoutMs) && options.primaryTimeoutMs! > 0
    ? Math.floor(options.primaryTimeoutMs!)
    : PRIMARY_TIMEOUT_MS
  const fallbackTimeoutMs = Number.isFinite(options.fallbackTimeoutMs) && options.fallbackTimeoutMs! > 0
    ? Math.floor(options.fallbackTimeoutMs!)
    : FALLBACK_TIMEOUT_MS
  return {
    maxWords,
    primaryThinking,
    primaryTimeoutMs,
    fallbackTimeoutMs,
    systemInstruction: options.systemInstruction ?? SYSTEM_PROMPT,
  }
}

function toUsage(usage: RawUsage | undefined): AdvisorUsage {
  return {
    inputTokens: usage?.total_input_tokens ?? 0,
    outputTokens: usage?.total_output_tokens ?? 0,
    totalTokens: usage?.total_tokens ?? 0,
  }
}

function makeModelCall(
  rawText: string,
  model: string,
  fallback: boolean,
  thinkingLevelValue: string,
  maxWords: number,
  usage: RawUsage | undefined,
): ModelCall {
  const text = toPlainText(rawText)
  if (!text) throw new Error('Gemini returned an empty answer.')
  return {
    limited: limitWords(text, maxWords),
    model,
    fallback,
    thinkingLevel: thinkingLevelValue,
    maxWords,
    usage: toUsage(usage),
  }
}

export async function askGemini(apiKey: string, prompt: string, options: GeminiCallOptions = {}): Promise<AdvisorResponse> {
  const client = getClient(apiKey, options.baseUrl)
  const startedAt = Date.now()
  const resolved = resolveOptions(options)

  const call = async (
    model: string,
    fallback: boolean,
    timeoutMs: number,
    thinkingLevelValue: string,
  ): Promise<ModelCall> => {
    const interaction = await client.interactions.create({
      model,
      input: prompt,
      system_instruction: resolved.systemInstruction,
      generation_config: {
        max_output_tokens: 4096,
        thinking_level: thinkingLevelValue,
      },
      store: false,
      stream: false,
    }, {
      // We implement the single transient fallback ourselves; avoid the SDK's
      // default retry storm, which would waste free-tier quota and add delay.
      retries: { strategy: 'none' },
      timeout_ms: timeoutMs,
    })

    if (!('output_text' in interaction) || !('usage' in interaction)) {
      throw new Error('Gemini returned an unexpected response.')
    }

    return makeModelCall(
      interaction.output_text ?? '',
      model,
      fallback,
      thinkingLevelValue,
      resolved.maxWords,
      interaction.usage as RawUsage | undefined,
    )
  }

  try {
    return toResponse(
      await call(PRIMARY_MODEL, false, resolved.primaryTimeoutMs, resolved.primaryThinking),
      startedAt,
    )
  } catch (error) {
    if (!shouldFallback(error)) throw error

    console.warn('[advisor]', JSON.stringify({
      event: 'primary_model_failed',
      model: PRIMARY_MODEL,
      thinkingLevel: resolved.primaryThinking,
      name: error instanceof Error ? error.name : 'UnknownError',
      status: error instanceof ApiError ? error.status : undefined,
    }))

    try {
      return toResponse(
        await call(FALLBACK_MODEL, true, resolved.fallbackTimeoutMs, FALLBACK_THINKING_LEVEL),
        startedAt,
      )
    } catch (fallbackError) {
      if (isRateLimit(fallbackError)) throw new AdvisorQuotaError()
      throw fallbackError
    }
  }
}

type StreamItem =
  | { type: 'delta'; text: string }
  | { type: 'result'; result: ModelCall }

async function* streamModelCall(
  client: GoogleGenAI,
  model: string,
  fallback: boolean,
  timeoutMs: number,
  thinkingLevelValue: string,
  prompt: string,
  resolved: ResolvedCallOptions,
): AsyncGenerator<StreamItem, void, void> {
  const stream = await client.interactions.create({
    model,
    input: prompt,
    system_instruction: resolved.systemInstruction,
    generation_config: {
      max_output_tokens: 4096,
      thinking_level: thinkingLevelValue,
    },
    store: false,
    stream: true,
  }, {
    retries: { strategy: 'none' },
    timeout_ms: timeoutMs,
  })

  let rawText = ''
  let usage: RawUsage | undefined
  for await (const event of stream) {
    const raw = event as unknown as {
      event_type?: string
      delta?: { type?: string; text?: string }
      interaction?: { usage?: RawUsage }
      error?: { message?: string }
    }
    if (raw.event_type === 'step.delta') {
      if (raw.delta?.type === 'text' && typeof raw.delta.text === 'string' && raw.delta.text.length) {
        rawText += raw.delta.text
        yield { type: 'delta', text: raw.delta.text }
      }
    } else if (raw.event_type === 'interaction.completed') {
      if (raw.interaction?.usage) usage = raw.interaction.usage
    } else if (raw.event_type === 'error') {
      throw new Error(raw.error?.message || 'Gemini stream error.')
    }
  }

  yield {
    type: 'result',
    result: makeModelCall(
      rawText,
      model,
      fallback,
      thinkingLevelValue,
      resolved.maxWords,
      usage,
    ),
  }
}

export async function* askGeminiStream(
  apiKey: string,
  prompt: string,
  options: GeminiCallOptions = {},
): AsyncGenerator<AdvisorStreamEvent, void, void> {
  const client = getClient(apiKey, options.baseUrl)
  const startedAt = Date.now()
  const resolved = resolveOptions(options)
  let emittedAny = false

  const consume = async function* (
    model: string,
    fallback: boolean,
    timeoutMs: number,
    thinking: string,
  ): AsyncGenerator<AdvisorStreamEvent, ModelCall, void> {
    let result: ModelCall | null = null
    for await (const item of streamModelCall(client, model, fallback, timeoutMs, thinking, prompt, resolved)) {
      if (item.type === 'delta') {
        emittedAny = true
        yield { type: 'delta', text: item.text }
      } else {
        result = item.result
      }
    }
    if (!result) throw new Error('Gemini returned no result.')
    return result
  }

  try {
    const primary = consume(PRIMARY_MODEL, false, resolved.primaryTimeoutMs, resolved.primaryThinking)
    let result: ModelCall | null = null
    while (true) {
      const next = await primary.next()
      if (next.done) {
        result = next.value
        break
      }
      yield next.value
    }
    if (!result) throw new Error('Gemini returned no result.')
    yield { type: 'done', response: toResponse(result, startedAt) }
    return
  } catch (error) {
    if (emittedAny || !shouldFallback(error)) throw error

    console.warn('[advisor]', JSON.stringify({
      event: 'primary_model_failed',
      model: PRIMARY_MODEL,
      thinkingLevel: resolved.primaryThinking,
      name: error instanceof Error ? error.name : 'UnknownError',
      status: error instanceof ApiError ? error.status : undefined,
    }))
  }

  try {
    const fallback = consume(FALLBACK_MODEL, true, resolved.fallbackTimeoutMs, FALLBACK_THINKING_LEVEL)
    let result: ModelCall | null = null
    while (true) {
      const next = await fallback.next()
      if (next.done) {
        result = next.value
        break
      }
      yield next.value
    }
    if (!result) throw new Error('Gemini returned no result.')
    yield { type: 'done', response: toResponse(result, startedAt) }
  } catch (fallbackError) {
    if (isRateLimit(fallbackError)) throw new AdvisorQuotaError()
    throw fallbackError
  }
}

function toResponse(result: ModelCall, startedAt: number): AdvisorResponse {
  return {
    answer: result.limited.text,
    model: result.model,
    fallback: result.fallback,
    truncated: result.limited.truncated,
    latencyMs: Date.now() - startedAt,
    usage: result.usage,
    wordLimit: result.maxWords,
    thinkingLevel: result.thinkingLevel,
  }
}

function isRateLimit(error: unknown): boolean {
  if (error instanceof ApiError && error.status === 429) return true
  const message = error instanceof Error ? error.message : String(error)
  return /\b429\b|quota|resource[_ -]?exhausted|rate limit/i.test(message)
}

function shouldFallback(error: unknown): boolean {
  if (isRateLimit(error)) return true
  if (error instanceof ApiError && FALLBACK_STATUSES.has(error.status)) return true
  if (error instanceof Error) {
    if (
      error.name === 'APIConnectionTimeoutError' ||
      error.name === 'APIConnectionError' ||
      error.name === 'TimeoutError'
    ) {
      return true
    }
  }

  const message = error instanceof Error ? error.message : String(error)
  return /\b(?:408|429|500|502|503|504|529)\b|timed? ?out|timeout|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|socket hang up/i.test(message)
}

/** The chat bubble is plain text; strip common Markdown markers. */
function toPlainText(value: string): string {
  return value
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
}
