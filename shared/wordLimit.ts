export interface LimitedText {
  text: string
  truncated: boolean
}

/**
 * Keep an answer within a word budget without cutting in the middle of a
 * sentence when a reasonable sentence boundary exists.
 */
export function limitWords(value: string, maxWords = 100): LimitedText {
  const clean = value.replace(/\s+/g, ' ').trim()
  if (!clean) return { text: '', truncated: false }

  const words = clean.split(' ')
  if (words.length <= maxWords) return { text: clean, truncated: false }

  const sliced = words.slice(0, maxWords).join(' ')
  const boundary = lastSentenceBoundary(sliced)
  const cutoff = boundary >= Math.floor(maxWords * 0.5) ? boundary : sliced.length
  let text = sliced.slice(0, cutoff).trim().replace(/[,;:\-–—]+$/, '').trim()

  if (!/[.!?]$/.test(text)) text += '…'

  return { text, truncated: true }
}

/** Index just after the last sentence-ending punctuation in the text. */
function lastSentenceBoundary(text: string): number {
  const pattern = /[.!?](?=\s|$)/g
  let last = -1
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text))) last = match.index + 1
  return last
}
