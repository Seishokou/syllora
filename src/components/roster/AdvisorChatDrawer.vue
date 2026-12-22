<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from '@/components/ui/AppIcon.vue'
import { useAdvisorChatStore } from '@/stores/advisorChat'
import { useAuthStore } from '@/stores/auth'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import { isFailed, latestAttempts } from '@/lib/standing'
import { yearLevelFromEntry, yearLevelLabel } from '@/lib/academic'
import { apiUrl } from '@/lib/apiBase'
import {
  containsLikelyCohortIdentity as containsLikelyCohortIdentityInRoster,
  containsRosterIdentity as containsRosterIdentityInRoster,
} from '@shared/advisorPrivacy'
import {
  answerCourseInfo,
  classifyCohortIntent,
  classifyStudentQuestion,
} from '@/lib/advisorLocal'
import {
  ADVISOR_MESSAGE_KINDS,
  advisorCohortGreeting,
  advisorThreadKey,
  clearAdvisorHistory,
  clearAdvisorThread,
  formatAdvisorDateTime,
  listAdvisorThreads,
  loadAdvisorThread,
  nextAdvisorMessageId,
  saveAdvisorThread,
  type AdvisorMessageKind,
  type AdvisorStoredMessage,
  type AdvisorThreadSummary,
} from '@/lib/advisorHistory'
import {
  downloadAdvisorHistoryJson,
  downloadAdvisorHistoryMarkdown,
} from '@/lib/advisorExport'
import type {
  AdvisorHistoryMessage,
  AdvisorMode,
  AdvisorQuery,
  AdvisorThinkingLevel,
} from '@shared/advisor'

const ANSWER_KINDS = ADVISOR_MESSAGE_KINDS
type AnswerKind = AdvisorMessageKind
type Message = AdvisorStoredMessage<AnswerKind>

interface HistoryRow extends AdvisorThreadSummary {
  name: string
  subtitle: string
  scopeLabel: string
}

const advisorChat = useAdvisorChatStore()
const auth = useAuthStore()
const curriculum = useCurriculumStore()
const settings = useSettingsStore()

const open = computed(() => advisorChat.open)
const isHistoryView = computed(() => advisorChat.view === 'history')

const irregularCount = computed(() => curriculum.students.filter((s) => s.standing === 'Irregular').length)
const regularCount = computed(() => curriculum.students.filter((s) => s.standing === 'Regular').length)

const failureCounts = computed(() => {
  const map = new Map<string, number>()
  curriculum.students.forEach((s) => {
    latestAttempts(s.grades).filter(isFailed).forEach((g) => map.set(g.courseCode, (map.get(g.courseCode) ?? 0) + 1))
  })
  return [...map.entries()].map(([code, count]) => ({ code, count })).sort((a, b) => b.count - a.count || a.code.localeCompare(b.code))
})

const yearCounts = computed(() => {
  const map = new Map<string, number>()
  curriculum.students.forEach((s) => {
    const label = yearLevelLabel(yearLevelFromEntry(s.entryYear, settings.settings.currentAcademicYear))
    map.set(label, (map.get(label) ?? 0) + 1)
  })
  return [...map.entries()]
})

const messages = ref<Message[]>([])
const draft = ref('')
const inputEl = ref<HTMLInputElement | null>(null)
const bodyEl = ref<HTMLDivElement | null>(null)
const pending = computed(() => advisorChat.isThreadPending(threadKey()))
const streamingText = computed(() => advisorChat.streamingMessages[threadKey()] ?? '')
const apiConfigured = ref<boolean | null>(null)
const THINKING_OPTIONS: Array<{ value: AdvisorThinkingLevel; label: string }> = [
  { value: 'minimal', label: 'Minimal' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]
const advisorMode = ref<AdvisorMode>('records')
const recordsDefaultThinking = ref<AdvisorThinkingLevel>('low')
const thinkingLevel = ref<AdvisorThinkingLevel>('low')
const thinkingLevelTouched = ref(false)
const HEALTH_CHECK_TIMEOUT_MS = 3000
const HEALTH_RETRY_DELAYS = [750, 1500, 3000, 5000] as const
let healthRetryTimer: number | undefined
let healthRetryAttempt = 0
let healthCheckInFlight: Promise<void> | null = null
let healthUnmounted = false
const historySearch = ref('')
const historySearchEl = ref<HTMLInputElement | null>(null)
const historyThreads = ref<AdvisorThreadSummary[]>([])
const clearingKey = ref<string | null>(null)
const confirmingClearAll = ref(false)
const historyNotice = ref('')

const cohortSuggestions = [
  { label: 'How many students?', kind: 'total' as const },
  { label: "Who's irregular?", kind: 'standing' as const },
  { label: 'Top failed subjects', kind: 'failures' as const },
  { label: 'Students by year level', kind: 'years' as const },
]
const suggestions = cohortSuggestions

const historyRows = computed<HistoryRow[]>(() =>
  historyThreads.value.map((summary) => ({
    ...summary,
    name: 'General',
    subtitle: 'Cohort overview',
    scopeLabel: summary.aiMessageCount > 0 ? 'Gemini · general' : 'Local · general',
  })),
)

const filteredHistory = computed(() => {
  const query = historySearch.value.trim().toLowerCase()
  if (!query) return historyRows.value
  return historyRows.value.filter((row) =>
    row.name.toLowerCase().includes(query) ||
    row.subtitle.toLowerCase().includes(query) ||
    row.searchText.includes(query),
  )
})

const canUseAI = computed(() =>
  settings.settings.features.advisorAI &&
  auth.isFaculty &&
  apiConfigured.value !== false,
)

const aiUnavailableNote = computed(() => {
  if (!settings.settings.features.advisorAI) return 'Gemini is off in Settings.'
  if (!auth.isFaculty) return 'Gemini is restricted to staff.'
  if (apiConfigured.value === false) return 'Gemini or Realtime Database is not configured, or the local API is offline.'
  return 'Gemini is unavailable right now.'
})

const aiFooterNote = computed(() => {
  if (!settings.settings.features.advisorAI) return 'Gemini is off in Settings · local answers.'
  if (!auth.isFaculty) return 'Gemini is restricted to staff · local answers.'
  if (apiConfigured.value === false) return 'Gemini API/database not configured · local answers.'
  if (!canUseAI.value) return 'Local answers.'
  if (advisorMode.value === 'general') return 'Gemini · 250 words · general answers allowed.'
  return 'Gemini · 100 words · aggregate data only.'
})

function isAdvisorThinkingLevel(value: unknown): value is AdvisorThinkingLevel {
  return value === 'minimal' || value === 'low' || value === 'medium' || value === 'high'
}

function setAdvisorMode(mode: AdvisorMode) {
  advisorMode.value = mode
  if (!thinkingLevelTouched.value) {
    thinkingLevel.value = mode === 'general' ? 'minimal' : recordsDefaultThinking.value
  }
}

function onThinkingChange(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (!isAdvisorThinkingLevel(value)) return
  thinkingLevelTouched.value = true
  thinkingLevel.value = value
}

function threadKey(): string {
  return advisorThreadKey(auth.user?.uid)
}

function pushMessage(
  from: Message['from'],
  text: string,
  kind: AnswerKind,
  source: Message['source'] = 'records',
  note?: string,
  meta?: string,
  aiContext = false,
  wordLimit?: number,
  localAnswer = false,
) {
  messages.value = saveAdvisorThread(threadKey(), [
    ...messages.value,
    {
      id: nextAdvisorMessageId(),
      createdAt: Date.now(),
      from,
      text,
      kind,
      source,
      ...(note ? { note } : {}),
      ...(meta ? { meta } : {}),
      ...(wordLimit ? { wordLimit } : {}),
      ...(localAnswer ? { localAnswer: true } : {}),
      ...(aiContext ? { aiContext: true } : {}),
    },
  ], ANSWER_KINDS)
}

/** Only prior aggregate-safe turns are replayed to Gemini; local turns are excluded. */
function buildAiHistory(): AdvisorHistoryMessage[] {
  return messages.value
    .filter((message) => message.aiContext === true && (message.from === 'user' || message.source === 'ai'))
    .slice(-6)
    .map((message): AdvisorHistoryMessage => ({
      role: message.from === 'user' ? 'user' : 'assistant',
      text: message.text.trim().slice(0, 500),
    }))
    .filter((message) => message.text.length > 0)
}

function failureAnswer(question: string) {
  const match = question.match(/[A-Za-z]{2,}\s*-?\s*\d{3}/)
  if (match) {
    const code = match[0].toUpperCase().replace(/\s+/g, ' ')
    const who = curriculum.students.filter((s) =>
      latestAttempts(s.grades).some((g) => isFailed(g) && g.courseCode.toUpperCase().replace(/\s+/g, ' ') === code),
    ).map((s) => s.name)
    return who.length
      ? `${code}: ${who.length} student(s) failed on their latest attempt — ${who.join(', ')}.`
      : `No latest failing grade found for ${code}.`
  }
  const top = failureCounts.value.slice(0, 5)
  return top.length
    ? `Top failed subjects this cohort: ${top.map((f) => `${f.code} (${f.count})`).join(', ')}. Ask "who failed <code>" for names.`
    : 'No failing grades are recorded for this cohort.'
}

/** Deterministic question → answer mapping. No LLM, no network calls. */
function answerFor(kind: AnswerKind, question = ''): string {
  if (isStudentSpecificIntent(kind)) {
    return 'For personal student advice, open Student roster and view the student’s diagnostic profile.'
  }
  switch (kind) {
    case 'total':
      return `${curriculum.students.length} student(s) are tracked in this cohort.`
    case 'standing':
      return `${irregularCount.value} irregular and ${regularCount.value} Regular. Because Syllora focuses on irregular students, review the irregular group first.`
    case 'failures':
      return failureAnswer(question)
    case 'years':
      return yearCounts.value.length
        ? `By year level: ${yearCounts.value.map(([label, count]) => `${label} ${count}`).join(' · ')}.`
        : 'No year-level data is available.'
    case 'course-info':
      return answerCourseInfo(question, curriculum.versionCourses)
    default:
      return 'I can answer cohort totals, irregular counts, top failed subjects, students by year level, and "who failed <code>". For personal student advice, open Student roster and view the diagnostic profile.'
  }
}

function classify(text: string): AnswerKind {
  const cohortKind = classifyCohortIntent(text)
  if (cohortKind) return cohortKind
  const intent = classifyStudentQuestion(text, curriculum.versionCourses)
  return intent === 'standing' ? 'student-standing' : intent
}

/** Block actual roster identities from all AI requests. */
function containsRosterIdentity(text: string): boolean {
  return containsRosterIdentityInRoster(text, curriculum.students)
}

/** Stricter cleanup for records-mode cohort questions: block person-like name pairs. */
function containsLikelyCohortIdentity(text: string): boolean {
  return containsLikelyCohortIdentityInRoster(text)
}

/**
 * The AI only handles curriculum/prospectus questions. Student-specific
 * intents and cohort counts stay on the deterministic rule engine.
 */
function isGeneralCurriculumQuestion(text: string): boolean {
  const q = text.toLowerCase()
  if (/who.*fail|failed.*who|students?.*fail|who.*failed/.test(q)) return false

  // Grade values in a question usually describe one student's record. Keep
  // them local unless the question is explicitly about the grading scale.
  const hasGradeValue = /\b[1-5]\.\d{2}\b|\b(?:inc|drp)\b/i.test(text)
  const asksAboutScale = /passing|failing|grade scale|grading system/.test(q)
  if (hasGradeValue && !asksAboutScale) return false

  const hasCourseCode = /\b[a-z]{2,}\s?-?\s?\d{3}\b/i.test(text)
  if (hasCourseCode) return true
  if (/\b(i|my|me|mine)\b/.test(q)) return false

  return /prereq|prospectus|curriculum|course description|course title|what courses|which courses|what subjects|which subjects|course list|how many units|unit limit|difference between|what does .* mean|passing grade|failing grade|grading system|grade scale|retake priority|tutorial group|what is a tutorial|how does tutorial/.test(q)
}

function clearHealthRetry() {
  if (healthRetryTimer === undefined) return
  window.clearTimeout(healthRetryTimer)
  healthRetryTimer = undefined
}

function resetHealthRetry() {
  clearHealthRetry()
  healthRetryAttempt = 0
}

function scheduleHealthRetry() {
  if (healthUnmounted || healthRetryTimer !== undefined) return
  if (healthRetryAttempt >= HEALTH_RETRY_DELAYS.length) return
  const delay = HEALTH_RETRY_DELAYS[healthRetryAttempt] ?? HEALTH_RETRY_DELAYS[HEALTH_RETRY_DELAYS.length - 1]!
  healthRetryAttempt += 1
  healthRetryTimer = window.setTimeout(() => {
    healthRetryTimer = undefined
    void checkAdvisorApi()
  }, delay)
}

async function checkAdvisorApi(): Promise<void> {
  if (healthCheckInFlight) return healthCheckInFlight

  healthCheckInFlight = (async () => {
    try {
      const response = await fetch(apiUrl('/api/health'), {
        cache: 'no-store',
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
      })
      if (!response.ok) {
        apiConfigured.value = false
        scheduleHealthRetry()
        return
      }
      const data = await response.json() as {
        geminiConfigured?: boolean
        rtdbConfigured?: boolean
        geminiThinkingLevel?: string
      }
      const configured = data.geminiConfigured === true && data.rtdbConfigured !== false
      apiConfigured.value = configured
      if (configured) {
        if (!thinkingLevelTouched.value) {
          if (isAdvisorThinkingLevel(data.geminiThinkingLevel)) {
            recordsDefaultThinking.value = data.geminiThinkingLevel
          }
          thinkingLevel.value = advisorMode.value === 'general' ? 'minimal' : recordsDefaultThinking.value
        }
        resetHealthRetry()
      } else {
        // Server is reachable but the key/config is missing; recheck when the drawer reopens.
        clearHealthRetry()
        healthRetryAttempt = 0
      }
    } catch {
      apiConfigured.value = false
      scheduleHealthRetry()
    } finally {
      healthCheckInFlight = null
    }
  })()

  return healthCheckInFlight
}

function isStudentSpecificIntent(kind: AnswerKind): boolean {
  return [
    'retakes', 'blocked', 'eligible', 'load', 'student-standing',
    'gpa', 'units', 'graduation', 'course-grade',
  ].includes(kind)
}

function isLocalKind(kind: AnswerKind): boolean {
  return isStudentSpecificIntent(kind)
    || ['total', 'standing', 'failures', 'years', 'course-info'].includes(kind)
}

function isSimpleGreeting(text: string): boolean {
  return /^(?:hi|hello|hey|good\s+(?:morning|afternoon|evening)|thanks|thank\s+you|ok|okay|sure|yes|no)[\s!.?,]*$/i.test(text.trim())
}

function simpleGreetingAnswer(): string {
  return 'Hi! Ask me about cohort totals, failed subjects, year levels, curriculum, or open a student’s diagnostic profile in Student roster for personal advice.'
}

function canSendToAi(text: string, kind: AnswerKind, fromSuggestion: boolean): boolean {
  if (fromSuggestion) return false
  if (!canUseAI.value) return false
  if (advisorMode.value === 'general') return !containsRosterIdentity(text)

  // Academic records mode: deterministic local intents stay local.
  if (isLocalKind(kind)) return false
  if (containsRosterIdentity(text)) return false
  if (containsLikelyCohortIdentity(text)) return false
  return true
}

async function sendToAdvisor(
  text: string,
  kind: AnswerKind,
  options: { fromSuggestion?: boolean } = {},
) {
  const thread = threadKey()
  if (advisorChat.isThreadPending(thread)) return

  const fromSuggestion = options.fromSuggestion === true
  const mode = advisorMode.value
  const simpleGreeting = mode === 'records' && !fromSuggestion && isSimpleGreeting(text)
  const useAi = !simpleGreeting && canSendToAi(text, kind, fromSuggestion)
  const history = useAi ? buildAiHistory() : []
  pushMessage('user', text, kind, undefined, undefined, undefined, useAi)

  if (!useAi) {
    if (simpleGreeting) {
      pushMessage('bot', simpleGreetingAnswer(), kind, 'records', undefined, undefined, false, undefined, true)
      void scrollToBottom()
      return
    }
    const identityBlocked = containsRosterIdentity(text)
      || (mode === 'records' && containsLikelyCohortIdentity(text))
    const studentIntent = isStudentSpecificIntent(kind)
    const localDirect = isLocalKind(kind)

    if (studentIntent) {
      pushMessage(
        'bot',
        answerFor(kind, text),
        kind,
        'records',
        'Personal student advice is available in the Student roster diagnostic profile.',
        undefined,
        false,
        undefined,
        true,
      )
    } else if (localDirect) {
      pushMessage(
        'bot',
        answerFor(kind, text),
        kind,
        'records',
        identityBlocked ? 'Student-specific details are answered from local records only.' : undefined,
        undefined,
        false,
        undefined,
        true,
      )
    } else if (identityBlocked) {
      pushMessage(
        'bot',
        'Student-specific details are answered from local records only. Open Student roster and view the student’s diagnostic profile for personal advice.',
        kind,
        'records',
        'Student-specific details are answered from local records only.',
        undefined,
        false,
        undefined,
        true,
      )
    } else if (isGeneralCurriculumQuestion(text)) {
      pushMessage(
        'bot',
        'General AI guidance is unavailable right now. Please try again when the Gemini API is configured.',
        kind,
        'records',
        aiUnavailableNote.value,
        undefined,
        false,
        undefined,
        true,
      )
    } else if (!canUseAI.value) {
      pushMessage('bot', answerFor(kind, text), kind, 'records', aiUnavailableNote.value, undefined, false, undefined, true)
    } else {
      pushMessage('bot', answerFor(kind, text), kind, 'records', undefined, undefined, false, undefined, true)
    }

    void scrollToBottom()
    return
  }

  const versionId = curriculum.selectedVersion?.id
  const query: AdvisorQuery = {
    scope: 'cohort',
    question: text.trim().slice(0, 500),
    mode,
    thinkingLevel: thinkingLevel.value,
    ...(history.length ? { history } : {}),
    ...(versionId ? { curriculumVersionId: versionId } : {}),
  }

  // Background job: closing the drawer does not cancel it.
  void advisorChat.runAdvisorJob({
    threadKey: thread,
    request: query,
    kind,
    allowedKinds: ANSWER_KINDS,
    fallbackText: answerFor(kind, text),
  })
  void scrollToBottom()
}

async function ask(kind: AnswerKind, question?: string) {
  if (pending.value) return
  const label = question ?? suggestions.find((s) => s.kind === kind)?.label ?? 'Question'
  await sendToAdvisor(label, kind, { fromSuggestion: true })
}

function stopPending() {
  advisorChat.stopThread(threadKey())
}

async function submit() {
  const text = draft.value.trim()
  if (!text || pending.value) return
  draft.value = ''

  const kind = advisorMode.value === 'general' ? 'fallback' : classify(text)
  await sendToAdvisor(text, kind)
}

function openHistoryView() {
  historyNotice.value = ''
  advisorChat.openHistory()
}

function backToChat() {
  historyNotice.value = ''
  clearingKey.value = null
  confirmingClearAll.value = false
  advisorChat.showChat()
}

function loadHistory() {
  historyThreads.value = listAdvisorThreads<AnswerKind>(auth.user?.uid, ANSWER_KINDS)
}

function formatHistoryTime(timestamp: number): string {
  return formatAdvisorDateTime(timestamp)
}

function openHistoryThread() {
  historyNotice.value = ''
  clearingKey.value = null
  confirmingClearAll.value = false
  advisorChat.showChat()
}

function requestClear(row: HistoryRow) {
  confirmingClearAll.value = false
  clearingKey.value = clearingKey.value === row.key ? null : row.key
}

function cancelClear() {
  clearingKey.value = null
}

function confirmClear(row: HistoryRow) {
  const wasActive = row.key === threadKey()
  advisorChat.invalidateThread(row.key)
  const cleared = clearAdvisorThread(row.key)
  clearingKey.value = null

  if (wasActive) messages.value = []

  if (cleared) {
    historyNotice.value = `Cleared ${row.name}.`
    advisorChat.markHistoryChanged()
  } else {
    historyNotice.value = 'That conversation could not be cleared.'
  }
  loadHistory()
}

function confirmClearAll() {
  advisorChat.invalidateAllThreads()
  const removed = clearAdvisorHistory(auth.user?.uid)
  messages.value = []
  clearingKey.value = null
  confirmingClearAll.value = false
  historyNotice.value = removed
    ? 'All saved chats cleared.'
    : 'There was no saved history to clear.'
  if (removed) advisorChat.markHistoryChanged()
  loadHistory()
}

function exportHistoryJson() {
  downloadAdvisorHistoryJson(auth.user?.uid, ANSWER_KINDS, curriculum.students)
  historyNotice.value = 'Chat history exported as JSON.'
}

function exportHistoryMarkdown() {
  downloadAdvisorHistoryMarkdown(auth.user?.uid, ANSWER_KINDS, curriculum.students)
  historyNotice.value = 'Chat history exported as Markdown.'
}

async function scrollToBottom() {
  await nextTick()
  if (bodyEl.value) bodyEl.value.scrollTop = bodyEl.value.scrollHeight
}

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && advisorChat.open) advisorChat.closeChat()
}

function loadCurrentThread() {
  messages.value = loadAdvisorThread<AnswerKind>(threadKey(), ANSWER_KINDS)

  if (!messages.value.length) {
    pushMessage('bot', advisorCohortGreeting(), 'fallback')
  }
  void scrollToBottom()
}

watch(open, (isOpen) => {
  if (isOpen) {
    resetHealthRetry()
    void checkAdvisorApi()
  } else {
    // Do not cancel an in-flight request when the drawer closes; the store job
    // keeps running and saves the reply to its thread.
    clearingKey.value = null
    confirmingClearAll.value = false
  }
}, { immediate: true })

watch([open, () => advisorChat.view], ([isOpen, view]) => {
  if (!isOpen) return
  if (view === 'history') {
    historyNotice.value = ''
    historySearch.value = ''
    loadHistory()
    void nextTick(() => historySearchEl.value?.focus())
  } else {
    loadCurrentThread()
    void nextTick(() => inputEl.value?.focus())
  }
}, { immediate: true })

watch(() => auth.user?.uid, () => {
  if (!advisorChat.open) return
  if (advisorChat.view === 'history') loadHistory()
  else loadCurrentThread()
})

watch(() => advisorChat.historyVersion, () => {
  if (advisorChat.open && advisorChat.view === 'history') loadHistory()
})

// When a background job finishes (even while the drawer was closed), refresh
// the visible thread or history list from storage.
watch(() => advisorChat.threadRevision, () => {
  if (!advisorChat.open) return
  if (advisorChat.view === 'history') {
    loadHistory()
  } else {
    messages.value = loadAdvisorThread<AnswerKind>(threadKey(), ANSWER_KINDS)
    void scrollToBottom()
  }
})

watch(streamingText, () => {
  if (!advisorChat.open || advisorChat.view !== 'chat') return
  void scrollToBottom()
})

onMounted(() => {
  document.addEventListener('keydown', onKeydown)
  void checkAdvisorApi()
})
onBeforeUnmount(() => {
  healthUnmounted = true
  resetHealthRetry()
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <Teleport to="body">
    <Transition name="drawer">
      <div v-if="open" class="drawer-layer">
        <div class="drawer-backdrop" @click="advisorChat.closeChat()" />
        <aside class="drawer" role="dialog" aria-modal="true" :aria-label="isHistoryView ? 'Advisor chat history' : 'Advisor chat'">
          <header class="drawer__head">
            <button v-if="isHistoryView" class="drawer__close" type="button" aria-label="Back to chat" title="Back to chat" @click="backToChat">
              <AppIcon name="chevronLeft" :size="18" />
            </button>
            <span v-else class="drawer__icon"><AppIcon name="sparkles" :size="18" /></span>
            <div class="drawer__title">
              <h2>{{ isHistoryView ? 'Chat history' : 'Advisor chat' }}</h2>
              <p class="text-muted">
                {{ isHistoryView
                  ? 'Saved in this browser only · PHT (Asia/Manila)'
                  : 'General · cohort overview' }}
              </p>
            </div>
            <button
              v-if="!isHistoryView"
              class="drawer__close"
              type="button"
              aria-label="Open chat history"
              title="Chat history"
              @click="openHistoryView"
            >
              <AppIcon name="clock" :size="18" />
            </button>
            <button class="drawer__close" type="button" aria-label="Close advisor chat" @click="advisorChat.closeChat()">
              <AppIcon name="x" :size="18" />
            </button>
          </header>

          <template v-if="!isHistoryView">
            <div class="drawer__controls">
              <div class="drawer__mode" role="group" aria-label="Advisor mode">
                <button
                  class="mode-btn"
                  :class="{ 'mode-btn--active': advisorMode === 'records' }"
                  type="button"
                  :aria-pressed="advisorMode === 'records'"
                  :disabled="pending"
                  @click="setAdvisorMode('records')"
                >
                  Academic records
                </button>
                <button
                  class="mode-btn"
                  :class="{ 'mode-btn--active': advisorMode === 'general' }"
                  type="button"
                  :aria-pressed="advisorMode === 'general'"
                  :disabled="pending"
                  @click="setAdvisorMode('general')"
                >
                  General Gemini
                </button>
              </div>
              <label class="drawer__thinking">Thinking
                <select
                  class="input"
                  :value="thinkingLevel"
                  :disabled="pending"
                  aria-label="Gemini thinking level"
                  @change="onThinkingChange"
                >
                  <option v-for="option in THINKING_OPTIONS" :key="option.value" :value="option.value">
                    {{ option.label }}
                  </option>
                </select>
              </label>
              <p v-if="thinkingLevel === 'high'" class="drawer__thinking-note">
                High thinking may take longer on the free tier.
              </p>
            </div>

            <div ref="bodyEl" class="drawer__body" aria-live="polite" :aria-busy="pending">
              <div v-for="m in messages" :key="m.id" class="msg" :class="`msg--${m.from}`">
                <span v-if="m.from === 'bot'" class="msg__avatar"><AppIcon name="sparkles" :size="13" /></span>
                <div class="msg__bubble">
                  <p>{{ m.text }}</p>
                  <p v-if="m.note" class="msg__note">{{ m.note }}</p>
                  <span v-if="m.source === 'ai'" class="msg__badge">Gemini · {{ m.wordLimit ?? 100 }} words</span>
                  <span v-else-if="m.from === 'bot' && m.localAnswer" class="msg__badge msg__badge--local">Local records</span>
                  <p v-if="m.meta" class="msg__meta">{{ m.meta }}</p>
                  <span v-if="m.createdAt" class="msg__time">{{ formatAdvisorDateTime(m.createdAt) }}</span>
                </div>
              </div>
              <div v-if="pending && streamingText" class="msg msg--bot">
                <span class="msg__avatar"><AppIcon name="sparkles" :size="13" /></span>
                <div class="msg__bubble">
                  <p class="msg__stream-text">{{ streamingText }}</p>
                  <span class="msg__badge msg__badge--streaming">Gemini · writing…</span>
                </div>
              </div>
              <div v-else-if="pending" class="msg msg--bot" role="status" aria-label="Advisor is thinking">
                <span class="msg__avatar"><AppIcon name="sparkles" :size="13" /></span>
                <div class="msg__bubble msg__bubble--typing">
                  <span class="typing-dot" />
                  <span class="typing-dot" />
                  <span class="typing-dot" />
                  <span class="typing-label">Thinking…</span>
                </div>
              </div>
            </div>

            <div class="drawer__suggestions">
              <button v-for="s in suggestions" :key="s.kind" class="chip" type="button" :disabled="pending" @click="ask(s.kind)">{{ s.label }}</button>
            </div>

            <form class="drawer__input" @submit.prevent="submit">
              <input
                ref="inputEl"
                v-model="draft"
                class="input"
                type="text"
                :placeholder="advisorMode === 'general'
                  ? 'Ask anything — general or academic…'
                  : 'Ask about the cohort or curriculum…'"
                aria-label="Ask the advisor"
              />
              <button
                v-if="pending"
                class="drawer__send drawer__send--stop"
                type="button"
                aria-label="Stop generating"
                title="Stop generating"
                @click="stopPending"
              ><AppIcon name="x" :size="16" /></button>
              <button v-else class="drawer__send" type="submit" :disabled="!draft.trim()" aria-label="Send question"><AppIcon name="send" :size="16" /></button>
            </form>
            <p class="drawer__note text-muted">{{ aiFooterNote }}</p>
          </template>

          <template v-else>
            <div class="drawer__history">
              <label class="history__search">
                <AppIcon name="search" :size="15" />
                <input
                  ref="historySearchEl"
                  v-model="historySearch"
                  class="input"
                  type="search"
                  placeholder="Search messages…"
                  aria-label="Search chat history"
                />
              </label>

              <div class="history__list">
                <div v-if="!filteredHistory.length" class="history__empty">
                  <AppIcon name="clock" :size="24" />
                  <p v-if="historySearch">No saved chats match that search.</p>
                  <p v-else>No saved chats yet.</p>
                  <button v-if="historySearch" class="btn btn--secondary btn--sm" type="button" @click="historySearch = ''">Clear search</button>
                  <button v-else class="btn btn--secondary btn--sm" type="button" @click="backToChat">Start a chat</button>
                </div>

                <article
                  v-for="row in filteredHistory"
                  :key="row.key"
                  class="history__row"
                  :class="{ 'history__row--active': row.key === threadKey() }"
                >
                  <div class="history__main">
                    <button
                      class="history__open"
                      type="button"
                      aria-label="Open general Advisor conversation"
                      :aria-current="row.key === threadKey() ? 'true' : undefined"
                      @click="openHistoryThread()"
                    >
                      <span class="history__top">
                        <span class="history__name">{{ row.name }}</span>
                        <span class="history__time">{{ formatHistoryTime(row.lastActivityAt) }}</span>
                      </span>
                      <span class="history__sub">{{ row.subtitle }} · {{ row.scopeLabel }} · {{ row.messageCount }} {{ row.messageCount === 1 ? 'message' : 'messages' }}</span>
                      <span class="history__preview">{{ row.lastFrom === 'user' ? 'You: ' : '' }}{{ row.lastMessage }}</span>
                    </button>
                    <button
                      class="history__clear"
                      type="button"
                      aria-label="Clear general Advisor conversation"
                      title="Clear general Advisor conversation"
                      @click="requestClear(row)"
                    >
                      <AppIcon name="trash" :size="14" />
                    </button>
                  </div>

                  <div v-if="clearingKey === row.key" class="history__confirm" role="alert">
                    <p>Clear this conversation?</p>
                    <div class="history__confirm-actions">
                      <button class="btn btn--danger btn--sm" type="button" @click="confirmClear(row)">Clear</button>
                      <button class="btn btn--secondary btn--sm" type="button" @click="cancelClear">Cancel</button>
                    </div>
                  </div>
                </article>
              </div>

              <div class="history__footer">
                <p v-if="historyNotice" class="history__notice" role="status">{{ historyNotice }}</p>
                <div class="history__actions">
                  <button class="btn btn--secondary btn--sm" type="button" :disabled="!historyThreads.length" @click="exportHistoryJson">
                    <AppIcon name="download" :size="14" /> JSON
                  </button>
                  <button class="btn btn--secondary btn--sm" type="button" :disabled="!historyThreads.length" @click="exportHistoryMarkdown">
                    Markdown
                  </button>
                  <button
                    class="btn btn--ghost btn--sm history__clear-all"
                    type="button"
                    :disabled="!historyThreads.length"
                    @click="confirmingClearAll = true"
                  >
                    Clear all
                  </button>
                </div>
                <div v-if="confirmingClearAll" class="history__confirm history__confirm--all" role="alert">
                  <p>Clear all saved chats? This cannot be undone.</p>
                  <div class="history__confirm-actions">
                    <button class="btn btn--danger btn--sm" type="button" @click="confirmClearAll">Clear all</button>
                    <button class="btn btn--secondary btn--sm" type="button" @click="confirmingClearAll = false">Cancel</button>
                  </div>
                </div>
                <p class="history__note text-muted">History is saved in this browser only · times shown in PHT (Asia/Manila).</p>
              </div>
            </div>
          </template>
        </aside>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.drawer-layer { position: fixed; inset: 0; z-index: 200; display: flex; justify-content: flex-end; }
.drawer-backdrop { position: absolute; inset: 0; background: rgba(5, 8, 10, 0.55); }
.drawer {
  position: relative; width: min(420px, 100%); height: 100%;
  display: flex; flex-direction: column;
  background: var(--color-surface); border-left: 1px solid var(--color-border);
  box-shadow: var(--shadow-lg);
}
.drawer__head { display: flex; align-items: center; gap: 12px; padding: 18px 20px 12px; }
.drawer__icon { width: 38px; height: 38px; flex: 0 0 auto; display: grid; place-items: center; border-radius: var(--radius-md); background: var(--color-accent-soft); color: var(--color-accent-text); }
.drawer__title { flex: 1; min-width: 0; }
.drawer__title h2 { font-size: 1rem; }
.drawer__title p { font-size: 0.75rem; }
.drawer__close { width: 32px; height: 32px; display: grid; place-items: center; border: 1px solid var(--color-border); border-radius: var(--radius-sm); background: transparent; color: var(--color-text-muted); }
.drawer__close:hover { color: var(--color-accent-text); border-color: var(--color-accent); }
.drawer__controls { display: flex; align-items: flex-end; gap: 10px; padding: 0 20px 12px; border-bottom: 1px solid var(--color-border); flex-wrap: wrap; }
.drawer__mode { display: flex; flex: 1; min-width: 190px; padding: 3px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); }
.mode-btn { flex: 1; min-height: 30px; padding: 4px 8px; border: 0; border-radius: var(--radius-sm); background: transparent; color: var(--color-text-muted); font-size: 0.75rem; cursor: pointer; white-space: nowrap; }
.mode-btn:hover { color: var(--color-heading); }
.mode-btn--active { background: var(--color-surface); color: var(--color-accent-text); font-weight: 500; box-shadow: var(--shadow-sm); }
.mode-btn:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 1px; }
.mode-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.drawer__thinking { display: flex; flex-direction: column; gap: 4px; font-size: 0.6875rem; color: var(--color-text-subtle); }
.drawer__thinking .input { min-width: 96px; min-height: 30px; height: 30px; padding: 4px 8px; font-size: 0.75rem; }
.drawer__thinking-note { flex-basis: 100%; margin: 0; font-size: 0.6875rem; color: var(--color-text-subtle); }
.drawer__body { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; padding: 20px; }
.msg { display: flex; gap: 10px; max-width: 92%; }
.msg--user { align-self: flex-end; flex-direction: row-reverse; }
.msg__avatar { width: 26px; height: 26px; flex: 0 0 auto; display: grid; place-items: center; border-radius: var(--radius-pill); background: var(--color-accent-soft); color: var(--color-accent-text); }
.msg__bubble { padding: 10px 12px; border-radius: var(--radius-md); background: var(--color-surface-2); border: 1px solid var(--color-border); font-size: 0.8125rem; }
.msg--user .msg__bubble { background: var(--color-accent-soft); border-color: var(--color-accent); }
.msg__bubble p { line-height: 1.6; }
.msg__bubble .msg__note { margin-top: 6px; color: var(--color-text-subtle); font-size: 0.6875rem; line-height: 1.45; }
.msg__badge { display: inline-block; margin-top: 8px; padding: 2px 7px; border-radius: var(--radius-pill); background: var(--color-accent-soft); color: var(--color-accent-text); font-size: 0.625rem; font-weight: 500; }
.msg__badge--local { background: var(--color-surface-muted); color: var(--color-text-muted); }
.msg__badge--streaming { background: var(--color-surface-muted); color: var(--color-text-muted); }
.msg__stream-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.msg__meta { margin-top: 4px; color: var(--color-text-subtle); font-size: 0.625rem; }
.msg__time { display: block; margin-top: 5px; color: var(--color-text-subtle); font-size: 0.625rem; line-height: 1.3; }
.msg__bubble--typing { display: inline-flex; align-items: center; gap: 4px; min-height: 34px; }
.typing-label { margin-left: 4px; font-size: 0.6875rem; color: var(--color-text-subtle); }
.typing-dot { width: 5px; height: 5px; border-radius: var(--radius-pill); background: var(--color-text-subtle); animation: typing 1.2s infinite ease-in-out; }
.typing-dot:nth-child(2) { animation-delay: 0.15s; }
.typing-dot:nth-child(3) { animation-delay: 0.3s; }
@keyframes typing { 0%, 60%, 100% { opacity: 0.3; transform: translateY(0); } 30% { opacity: 1; transform: translateY(-2px); } }
.drawer__suggestions { display: flex; flex-wrap: wrap; gap: 6px; padding: 12px 20px 0; }
.chip { padding: 6px 10px; border-radius: var(--radius-pill); border: 1px solid var(--color-border-strong); background: transparent; color: var(--color-text-muted); font-size: 0.75rem; cursor: pointer; }
.chip:hover { border-color: var(--color-accent); color: var(--color-accent-text); }
.chip:disabled { opacity: 0.5; cursor: not-allowed; }
.chip:disabled:hover { border-color: var(--color-border-strong); color: var(--color-text-muted); }
.drawer__input { display: flex; align-items: center; gap: 8px; padding: 12px 20px 6px; }
.drawer__input .input { flex: 1; }
.drawer__send { width: 40px; height: 40px; flex: 0 0 auto; display: grid; place-items: center; border: 0; border-radius: var(--radius-md); background: var(--color-accent); color: var(--color-on-accent); cursor: pointer; }
.drawer__send--stop { background: var(--color-danger); color: var(--color-on-danger); }
.drawer__send:disabled { opacity: 0.5; cursor: not-allowed; }
.drawer__note { padding: 0 20px 16px; font-size: 0.6875rem; }

.drawer__history { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.history__search { display: flex; align-items: center; gap: 8px; padding: 12px 20px; border-bottom: 1px solid var(--color-border); color: var(--color-text-subtle); }
.history__search .input { flex: 1; min-width: 0; }
.history__list { flex: 1; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; padding: 12px 20px; }
.history__empty { margin: auto 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 32px 12px; text-align: center; color: var(--color-text-muted); }
.history__empty p { font-size: 0.8125rem; }
.history__row { border: 1px solid var(--color-border); border-radius: var(--radius-md); background: var(--color-surface-2); overflow: hidden; }
.history__row--active { border-color: var(--color-accent); }
.history__main { display: flex; align-items: stretch; }
.history__open { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; padding: 10px 12px; border: 0; background: transparent; color: var(--color-text); text-align: left; cursor: pointer; }
.history__open:hover { background: var(--color-surface-hover); }
.history__top { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.history__name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.8125rem; font-weight: 500; color: var(--color-heading); }
.history__time { flex: 0 0 auto; font-size: 0.6875rem; color: var(--color-text-muted); white-space: nowrap; }
.history__sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.6875rem; color: var(--color-text-muted); }
.history__preview { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 0.75rem; color: var(--color-text-muted); }
.history__clear { flex: 0 0 auto; width: 38px; display: grid; place-items: center; border: 0; border-left: 1px solid var(--color-border); background: transparent; color: var(--color-text-subtle); cursor: pointer; }
.history__clear:hover { background: var(--color-danger-soft); color: var(--color-danger); }
.history__confirm { display: flex; flex-direction: column; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--color-border); background: var(--color-danger-soft); }
.history__confirm p { font-size: 0.75rem; }
.history__confirm-actions { display: flex; flex-wrap: wrap; gap: 8px; }
.history__footer { display: flex; flex-direction: column; gap: 10px; padding: 12px 20px 16px; border-top: 1px solid var(--color-border); }
.history__actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.history__notice, .history__note { font-size: 0.6875rem; color: var(--color-text-muted); }
.history__clear-all { margin-left: auto; color: var(--color-danger); }
.history__clear-all:hover:not(:disabled) { background: var(--color-danger-soft); }
.history__confirm--all { border: 1px solid var(--color-danger); border-radius: var(--radius-md); }

.drawer-enter-active, .drawer-leave-active { transition: opacity var(--dur-page) var(--ease); }
.drawer-enter-active .drawer, .drawer-leave-active .drawer { transition: transform var(--dur-page) var(--ease); }
.drawer-enter-from, .drawer-leave-to { opacity: 0; }
.drawer-enter-from .drawer, .drawer-leave-to .drawer { transform: translateX(100%); }

@media (prefers-reduced-motion: reduce) {
  .drawer-enter-active, .drawer-leave-active, .drawer-enter-active .drawer, .drawer-leave-active .drawer { transition: none; }
  .typing-dot { animation: none; opacity: 0.6; }
}
</style>
