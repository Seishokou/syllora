import { ref } from 'vue'
import { defineStore } from 'pinia'
import { AdvisorAPIError, askAdvisorStream } from '@/lib/advisorApi'
import {
  nextAdvisorMessageId,
  saveAdvisorThread,
  type AdvisorStoredMessage,
} from '@/lib/advisorHistory'
import type { AdvisorQuery, AdvisorResponse } from '@shared/advisor'

export type AdvisorChatView = 'chat' | 'history'

export function formatAdvisorModelLabel(model: string): string {
  const flashLite = model.match(/^gemini-(\d+(?:\.\d+)?)-flash-lite$/)
  if (flashLite) return `Gemini ${flashLite[1]} Flash-Lite`
  const flash = model.match(/^gemini-(\d+(?:\.\d+)?)-flash$/)
  if (flash) return `Gemini ${flash[1]} Flash`
  if (model === 'gemini-flash-latest') return 'Gemini Flash Latest'
  if (model === 'gemini-flash-lite-latest') return 'Gemini Flash-Lite Latest'
  return model
}

function advisorMeta(result: AdvisorResponse): string {
  const parts = [formatAdvisorModelLabel(result.model)]
  if (result.thinkingLevel) parts.push(result.thinkingLevel)
  if (result.fallback) parts.push('fallback')
  if (result.usage.totalTokens > 0) parts.push(`${result.usage.totalTokens.toLocaleString()} tokens`)
  return parts.join(' · ')
}

function advisorErrorNote(error: unknown): string {
  if (!(error instanceof AdvisorAPIError)) return 'Gemini is unavailable right now.'
  switch (error.code) {
    case 'quota':
      return 'Gemini free-tier limit reached. Showing local records instead.'
    case 'rate-limit':
      return 'Too many Advisor requests. Wait a minute; showing local records.'
    case 'not-configured':
      return 'Gemini key is not configured on the server.'
    case 'offline':
      return 'The local Advisor API is offline.'
    case 'timeout':
      return 'The Advisor request timed out. Showing local records instead.'
    case 'invalid':
      return 'The Advisor request was rejected.'
    case 'unauthorized':
      return 'Sign in with a staff account to use Gemini. Showing local answers instead.'
    case 'data-unavailable':
      return 'The Advisor database is unavailable right now. Showing local records instead.'
    case 'not-found':
      return 'That student was not found in the Advisor database. Showing local records instead.'
    case 'identity-blocked':
      return 'Student identities are kept out of Gemini requests. Showing local records instead.'
    default:
      return 'Gemini is unavailable right now. Showing local records instead.'
  }
}

export interface RunAdvisorJobOptions<K extends string> {
  threadKey: string
  request: AdvisorQuery
  kind: K
  allowedKinds: readonly K[]
  /** Deterministic local answer used if Gemini fails or is unavailable. */
  fallbackText: string
}

/** Global advisor chat state: one drawer, available from the topbar or roster rows. */
export const useAdvisorChatStore = defineStore('advisorChat', () => {
  const open = ref(false)
  const view = ref<AdvisorChatView>('chat')
  const historyVersion = ref(0)
  const pendingThreads = ref<Record<string, number>>({})
  const streamingMessages = ref<Record<string, string>>({})
  const threadRevision = ref(0)
  const threadGenerations = new Map<string, number>()
  const abortControllers = new Map<string, AbortController>()

  function openChat() {
    view.value = 'chat'
    open.value = true
  }

  function openHistory() {
    view.value = 'history'
    open.value = true
  }

  function showChat() {
    view.value = 'chat'
  }

  function closeChat() {
    open.value = false
  }

  /** Lets the mounted student panel refresh after a conversation is cleared. */
  function markHistoryChanged() {
    historyVersion.value += 1
  }

  function isThreadPending(threadKey: string): boolean {
    return (pendingThreads.value[threadKey] ?? 0) > 0
  }

  function clearStreamingMessage(threadKey: string) {
    if (!(threadKey in streamingMessages.value)) return
    const next = { ...streamingMessages.value }
    delete next[threadKey]
    streamingMessages.value = next
  }

  /** Invalidates an in-flight job (used when its conversation is cleared). */
  function invalidateThread(threadKey: string) {
    abortControllers.get(threadKey)?.abort()
    abortControllers.delete(threadKey)
    threadGenerations.set(threadKey, (threadGenerations.get(threadKey) ?? 0) + 1)
    if (pendingThreads.value[threadKey]) {
      const next = { ...pendingThreads.value }
      delete next[threadKey]
      pendingThreads.value = next
    }
    clearStreamingMessage(threadKey)
  }

  function invalidateAllThreads() {
    abortControllers.forEach((controller) => controller.abort())
    abortControllers.clear()
    for (const key of Object.keys(pendingThreads.value)) {
      threadGenerations.set(key, (threadGenerations.get(key) ?? 0) + 1)
    }
    pendingThreads.value = {}
    streamingMessages.value = {}
  }

  /** User-initiated Stop: abort the stream and discard any partial message. */
  function stopThread(threadKey: string) {
    const controller = abortControllers.get(threadKey)
    if (!controller && !isThreadPending(threadKey)) return
    controller?.abort()
    abortControllers.delete(threadKey)
    threadGenerations.set(threadKey, (threadGenerations.get(threadKey) ?? 0) + 1)
    if (pendingThreads.value[threadKey]) {
      const next = { ...pendingThreads.value }
      delete next[threadKey]
      pendingThreads.value = next
    }
    clearStreamingMessage(threadKey)
  }

  /**
   * Runs one streaming Gemini request independently of the mounted chat UI.
   * Closing the drawer, switching students, or leaving the profile does not
   * cancel it: the final reply (or local fallback) is appended to the
   * originating thread. Partial text is persisted only if the stream fails
   * after text was already shown.
   */
  async function runAdvisorJob<K extends string>(options: RunAdvisorJobOptions<K>): Promise<boolean> {
    if (isThreadPending(options.threadKey)) return false
    const generation = threadGenerations.get(options.threadKey) ?? 0
    const controller = new AbortController()
    abortControllers.set(options.threadKey, controller)
    pendingThreads.value = { ...pendingThreads.value, [options.threadKey]: 1 }
    clearStreamingMessage(options.threadKey)

    let streamedText = ''
    let flushTimer: ReturnType<typeof setTimeout> | undefined
    const isCurrent = () => (threadGenerations.get(options.threadKey) ?? 0) === generation
      && !controller.signal.aborted
    const flushStreaming = () => {
      flushTimer = undefined
      if (!isCurrent() || !streamedText) return
      streamingMessages.value = { ...streamingMessages.value, [options.threadKey]: streamedText }
    }
    const cancelFlush = () => {
      if (flushTimer === undefined) return
      clearTimeout(flushTimer)
      flushTimer = undefined
    }

    const appendBotMessage = (message: AdvisorStoredMessage<K>) => {
      saveAdvisorThread(options.threadKey, [message], options.allowedKinds)
      threadRevision.value += 1
    }

    try {
      const result = await askAdvisorStream(options.request, {
        signal: controller.signal,
        onDelta: (text) => {
          if (!isCurrent()) return
          streamedText += text
          if (flushTimer === undefined) flushTimer = setTimeout(flushStreaming, 45)
        },
      })
      if (!isCurrent()) return false
      cancelFlush()
      clearStreamingMessage(options.threadKey)

      const notes = [
        result.fallback ? `Primary model unavailable; using ${formatAdvisorModelLabel(result.model)}.` : '',
        result.truncated ? `Trimmed to ${result.wordLimit} words.` : '',
      ].filter(Boolean)

      appendBotMessage({
        id: nextAdvisorMessageId(),
        createdAt: Date.now(),
        from: 'bot',
        text: result.answer,
        kind: options.kind,
        source: 'ai',
        ...(notes.length ? { note: notes.join(' ') } : {}),
        meta: advisorMeta(result),
        wordLimit: result.wordLimit,
        aiContext: true,
      })
      return true
    } catch (error) {
      if (!isCurrent()) return false
      cancelFlush()
      if (streamedText.trim()) {
        clearStreamingMessage(options.threadKey)
        appendBotMessage({
          id: nextAdvisorMessageId(),
          createdAt: Date.now(),
          from: 'bot',
          text: streamedText.trim(),
          kind: options.kind,
          source: 'ai',
          note: 'The response was interrupted before completion. Showing the partial answer.',
          meta: 'Partial response',
          wordLimit: options.request.mode === 'general' ? 250 : 100,
          aiContext: false,
        })
        return false
      }

      appendBotMessage({
        id: nextAdvisorMessageId(),
        createdAt: Date.now(),
        from: 'bot',
        text: options.fallbackText,
        kind: options.kind,
        source: 'records',
        note: advisorErrorNote(error),
        localAnswer: true,
      })
      return false
    } finally {
      cancelFlush()
      if (isCurrent()) clearStreamingMessage(options.threadKey)
      if (abortControllers.get(options.threadKey) === controller) abortControllers.delete(options.threadKey)
      if ((threadGenerations.get(options.threadKey) ?? 0) === generation) {
        const next = { ...pendingThreads.value }
        delete next[options.threadKey]
        pendingThreads.value = next
      }
    }
  }

  return {
    open,
    view,
    historyVersion,
    threadRevision,
    pendingThreads,
    streamingMessages,
    openChat,
    openHistory,
    showChat,
    closeChat,
    markHistoryChanged,
    isThreadPending,
    stopThread,
    runAdvisorJob,
    invalidateThread,
    invalidateAllThreads,
  }
})
