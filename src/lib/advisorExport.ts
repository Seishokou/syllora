import {
  formatAdvisorDateTime,
  listAdvisorThreads,
  loadAdvisorThread,
  type AdvisorStoredMessage,
} from '@/lib/advisorHistory'

export interface AdvisorExportStudent {
  studentId: string
  name: string
}

interface ExportedMessage {
  from: 'bot' | 'user'
  at: string
  atPH: string
  text: string
  kind: string
  source?: string
  note?: string
  meta?: string
  wordLimit?: number
  localAnswer?: boolean
}

interface ExportedThread {
  scope: 'cohort' | 'student'
  studentId: string | null
  studentName: string | null
  messageCount: number
  lastActivityAt: string
  lastActivityAtPH: string
  messages: ExportedMessage[]
}

export interface AdvisorHistoryExport {
  app: 'Syllora'
  kind: 'advisor-history'
  exportedAt: string
  exportedAtPH: string
  threads: ExportedThread[]
}

function isoFromTimestamp(timestamp: number): string {
  const date = new Date(timestamp)
  return Number.isNaN(date.getTime()) ? '' : date.toISOString()
}

export function buildAdvisorHistoryExport(
  uid: string | null | undefined,
  allowedKinds: readonly string[],
  students: readonly AdvisorExportStudent[],
): AdvisorHistoryExport {
  const names = new Map(students.map((student) => [student.studentId, student.name]))
  const exportedAt = Date.now()
  const threads = listAdvisorThreads(uid, allowedKinds).map((summary) => {
    const messages: AdvisorStoredMessage<string>[] = loadAdvisorThread(summary.key, allowedKinds)
    return {
      scope: summary.studentId ? 'student' as const : 'cohort' as const,
      studentId: summary.studentId,
      studentName: summary.studentId ? names.get(summary.studentId) ?? null : null,
      messageCount: messages.length,
      lastActivityAt: isoFromTimestamp(summary.lastActivityAt),
      lastActivityAtPH: formatAdvisorDateTime(summary.lastActivityAt),
      messages: messages.map((message) => ({
        from: message.from,
        at: isoFromTimestamp(message.createdAt),
        atPH: formatAdvisorDateTime(message.createdAt),
        text: message.text,
        kind: message.kind,
        ...(message.source ? { source: message.source } : {}),
        ...(message.note ? { note: message.note } : {}),
        ...(message.meta ? { meta: message.meta } : {}),
        ...(message.wordLimit ? { wordLimit: message.wordLimit } : {}),
        ...(message.localAnswer ? { localAnswer: true } : {}),
      })),
    }
  })

  return {
    app: 'Syllora',
    kind: 'advisor-history',
    exportedAt: new Date(exportedAt).toISOString(),
    exportedAtPH: formatAdvisorDateTime(exportedAt),
    threads,
  }
}

export function buildAdvisorHistoryMarkdown(data: AdvisorHistoryExport): string {
  const lines: string[] = [
    '# Syllora Advisor history',
    '',
    `Exported: ${data.exportedAtPH || formatAdvisorDateTime(new Date(data.exportedAt).getTime())}`,
    '',
  ]

  if (!data.threads.length) {
    lines.push('_No saved conversations._', '')
    return lines.join('\n')
  }

  for (const thread of data.threads) {
    const title = thread.scope === 'cohort'
      ? 'General (cohort)'
      : `${thread.studentName ?? 'Student'}${thread.studentId ? ` (${thread.studentId})` : ''}`
    lines.push(`## ${title}`, '')

    for (const message of thread.messages) {
      const who = message.from === 'user' ? 'You' : 'Advisor'
      const time = message.atPH || (message.at ? formatAdvisorDateTime(new Date(message.at).getTime()) : 'Unknown time')
      const text = message.text.replace(/\r?\n/g, ' ').trim()
      lines.push(`- **${who}** — ${time}: ${text}`)
      if (message.note) lines.push(`  - _${message.note}_`)
      if (message.meta) lines.push(`  - _${message.meta}_`)
    }
    lines.push('')
  }

  return lines.join('\n')
}

function downloadFile(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

function fileDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const value = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? ''
  return `${value('year')}-${value('month')}-${value('day')}`
}

export function downloadAdvisorHistoryJson(
  uid: string | null | undefined,
  allowedKinds: readonly string[],
  students: readonly AdvisorExportStudent[],
): void {
  const data = buildAdvisorHistoryExport(uid, allowedKinds, students)
  downloadFile(
    `syllora-advisor-history-${fileDate()}.json`,
    JSON.stringify(data, null, 2),
    'application/json;charset=utf-8',
  )
}

export function downloadAdvisorHistoryMarkdown(
  uid: string | null | undefined,
  allowedKinds: readonly string[],
  students: readonly AdvisorExportStudent[],
): void {
  const data = buildAdvisorHistoryExport(uid, allowedKinds, students)
  downloadFile(
    `syllora-advisor-history-${fileDate()}.md`,
    buildAdvisorHistoryMarkdown(data),
    'text/markdown;charset=utf-8',
  )
}
