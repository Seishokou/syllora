/**
 * Local Advisor chat history.
 *
 * One general conversation thread lives in this browser per signed-in user,
 * scoped so one account never sees another account's chats. Legacy
 * per-student threads are ignored.
 */

export const MAX_ADVISOR_MESSAGES = 300

export const ADVISOR_MESSAGE_KINDS = [
  'total', 'standing', 'failures', 'years',
  'retakes', 'blocked', 'eligible', 'load', 'student-standing',
  'gpa', 'units', 'graduation', 'course-grade', 'course-info',
  'fallback',
] as const
export type AdvisorMessageKind = (typeof ADVISOR_MESSAGE_KINDS)[number]

export type AdvisorMessageSource = 'ai' | 'records'

export interface AdvisorStoredMessage<K extends string = string> {
  id: number
  /** Creation time in UTC epoch milliseconds. Older messages fall back to `id`. */
  createdAt: number
  from: 'bot' | 'user'
  text: string
  kind: K
  source?: AdvisorMessageSource
  note?: string
  meta?: string
  /** Word limit applied to an AI reply (100 records mode, 250 general mode). */
  wordLimit?: number
  /** True for deterministic local answers so the UI can label them clearly. */
  localAnswer?: boolean
  /** Marks an AI-scoped exchange; only these are replayed as conversation history. */
  aiContext?: boolean
}

const PH_DATE_TIME_FORMATTER = new Intl.DateTimeFormat('en-PH', {
  timeZone: 'Asia/Manila',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
})

/** Format a UTC timestamp as exact Philippines date + time (PHT, UTC+8). */
export function formatAdvisorDateTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return 'Unknown time'
  const parts = PH_DATE_TIME_FORMATTER.formatToParts(new Date(timestamp))
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  return `${value('month')} ${value('day')}, ${value('year')} · ${value('hour')}:${value('minute')} ${value('dayPeriod')} PHT`
}

export interface AdvisorThreadSummary {
  key: string
  studentId: string | null
  messageCount: number
  userMessageCount: number
  aiMessageCount: number
  lastMessage: string
  lastFrom: 'bot' | 'user'
  lastActivityAt: number
  searchText: string
}

const STORAGE_PREFIX = 'syllora:advisor'
let lastGeneratedId = 0

/** Increasing IDs keep keys unique across both chat surfaces in one tab. */
export function nextAdvisorMessageId(): number {
  lastGeneratedId = Math.max(Date.now(), lastGeneratedId + 1)
  return lastGeneratedId
}

export function advisorStoragePrefix(uid: string | null | undefined): string {
  const scope = uid?.trim() || 'guest'
  return `${STORAGE_PREFIX}:${scope}:`
}

/** One general Advisor chat per signed-in user, shared across all students. */
export function advisorThreadKey(uid: string | null | undefined): string {
  return `${advisorStoragePrefix(uid)}cohort`
}

export function advisorCohortGreeting(): string {
  return "Hi — I'm the Syllora advisor. Ask about cohort totals, curriculum, or general questions. Academic records mode keeps student records local; General Gemini mode allows broader answers with aggregate context. For personal student advice, open Student roster and view the student's diagnostic profile."
}

export function loadAdvisorThread<K extends string>(
  key: string,
  allowedKinds: readonly K[],
): AdvisorStoredMessage<K>[] {
  const store = getStorage()
  if (!store) return []

  let raw: string | null = null
  try {
    raw = store.getItem(key)
  } catch {
    return []
  }
  if (!raw) return []

  try {
    return parseMessages<K>(JSON.parse(raw), allowedKinds)
  } catch {
    return []
  }
}

/**
 * Merge the current thread with anything another chat surface saved, then
 * persist. Returns the merged thread so the caller can adopt it immediately.
 */
export function saveAdvisorThread<K extends string>(
  key: string,
  messages: readonly AdvisorStoredMessage<K>[],
  allowedKinds?: readonly K[],
): AdvisorStoredMessage<K>[] {
  const store = getStorage()
  if (!store) return [...messages]

  let existing: AdvisorStoredMessage<K>[] = []
  try {
    const raw = store.getItem(key)
    if (raw) existing = parseMessages<K>(JSON.parse(raw), allowedKinds)
  } catch {
    // Unreadable storage is replaced with the current thread.
  }

  // Normalize incoming messages that predate explicit createdAt (or come from other code paths).
  const normalized = messages.map((message) => ({
    ...message,
    createdAt: Number.isFinite(message.createdAt) && message.createdAt > 0 ? message.createdAt : message.id,
  }))
  const merged = mergeMessages(existing, normalized)
  try {
    store.setItem(key, JSON.stringify(merged))
  } catch {
    // Private mode or quota: the in-memory thread still works this session.
  }
  return merged
}

/**
 * Saved conversation summary for the single general Advisor chat. Legacy
 * per-student threads in localStorage are left untouched but no longer listed.
 */
export function listAdvisorThreads<K extends string>(
  uid: string | null | undefined,
  allowedKinds: readonly K[],
): AdvisorThreadSummary[] {
  const store = getStorage()
  if (!store) return []
  const key = advisorThreadKey(uid)
  const messages = loadAdvisorThread<K>(key, allowedKinds)
  const userMessageCount = messages.filter((message) => message.from === 'user').length
  if (!userMessageCount) return []
  const last = messages[messages.length - 1]
  if (!last) return []

  return [{
    key,
    studentId: null,
    messageCount: messages.length,
    userMessageCount,
    aiMessageCount: messages.filter((message) => message.source === 'ai').length,
    lastMessage: last.text,
    lastFrom: last.from,
    lastActivityAt: last.createdAt,
    searchText: messages.map((message) => message.text).join('\n').toLowerCase(),
  }]
}

export function clearAdvisorThread(key: string): boolean {
  const store = getStorage()
  if (!store) return false
  try {
    store.removeItem(key)
    return true
  } catch {
    return false
  }
}

/** Remove every saved thread for one user. Returns the number removed. */
export function clearAdvisorHistory(uid: string | null | undefined): number {
  const store = getStorage()
  if (!store) return 0
  const prefix = advisorStoragePrefix(uid)
  const keys: string[] = []

  try {
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index)
      if (key?.startsWith(prefix)) keys.push(key)
    }
  } catch {
    return 0
  }

  let removed = 0
  for (const key of keys) {
    try {
      store.removeItem(key)
      removed += 1
    } catch {
      // Keep clearing the remaining threads.
    }
  }
  return removed
}

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null
    return window.localStorage ?? null
  } catch {
    return null
  }
}

function parseMessages<K extends string>(
  raw: unknown,
  allowedKinds?: readonly K[],
): AdvisorStoredMessage<K>[] {
  if (!Array.isArray(raw)) return []
  const kinds = allowedKinds ? new Set<string>(allowedKinds) : null
  const messages: AdvisorStoredMessage<K>[] = []

  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const value = entry as Record<string, unknown>

    const id = typeof value.id === 'number' && Number.isFinite(value.id) && value.id > 0 ? value.id : 0
    const from = value.from === 'bot' || value.from === 'user' ? value.from : null
    const text = typeof value.text === 'string' ? value.text : ''
    const kind = typeof value.kind === 'string' ? value.kind : ''
    if (!id || !from || !text.trim() || !kind) continue
    if (kinds && !kinds.has(kind)) continue

    const source = value.source === 'ai' || value.source === 'records' ? value.source : null
    const note = typeof value.note === 'string' && value.note ? value.note : ''
    const meta = typeof value.meta === 'string' && value.meta ? value.meta : ''
    const wordLimit = typeof value.wordLimit === 'number' && Number.isFinite(value.wordLimit) && value.wordLimit > 0
      ? Math.floor(value.wordLimit)
      : 0
    const localAnswer = value.localAnswer === true
    const aiContext = value.aiContext === true
    const createdAt = typeof value.createdAt === 'number' && Number.isFinite(value.createdAt) && value.createdAt > 0
      ? value.createdAt
      : id

    messages.push({
      id,
      createdAt,
      from,
      text,
      kind: kind as K,
      ...(source ? { source } : {}),
      ...(note ? { note } : {}),
      ...(meta ? { meta } : {}),
      ...(wordLimit ? { wordLimit } : {}),
      ...(localAnswer ? { localAnswer: true } : {}),
      ...(aiContext ? { aiContext: true } : {}),
    })
  }

  return mergeMessages([], messages)
}

function mergeMessages<K extends string>(
  existing: readonly AdvisorStoredMessage<K>[],
  incoming: readonly AdvisorStoredMessage<K>[],
): AdvisorStoredMessage<K>[] {
  const byId = new Map<number, AdvisorStoredMessage<K>>()
  for (const message of existing) byId.set(message.id, message)
  for (const message of incoming) byId.set(message.id, message)
  return [...byId.values()]
    .sort((a, b) => a.createdAt - b.createdAt || a.id - b.id)
    .slice(-MAX_ADVISOR_MESSAGES)
}
