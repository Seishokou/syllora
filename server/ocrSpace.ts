/**
 * OCR.space cloud OCR client (server-side only).
 *
 * The browser never sees OCR_SPACE_API_KEY. The API route accepts one
 * compressed page image (JPEG/PNG, <= 1 MB) and forwards it to OCR.space
 * Engine 2 with word-box overlay data for the existing table parser.
 */

export const OCR_SPACE_URL = 'https://api.ocr.space/parse/image'
/** OCR.space free-plan file limit is 1 MB. Use a decimal MB and keep a margin. */
export const OCR_SPACE_MAX_BYTES = 1_000_000
export const OCR_SPACE_ALLOWED_TYPES = ['image/jpeg', 'image/png'] as const

export type OcrSpaceMime = (typeof OCR_SPACE_ALLOWED_TYPES)[number]

export interface OcrSpaceWord {
  text: string
  left: number
  top: number
  width: number
  height: number
}

export interface OcrSpacePageResult {
  text: string
  words: OcrSpaceWord[]
  processingTimeMs: number
  engine: string
}

export class OcrSpaceError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status?: number,
  ) {
    super(message)
    this.name = 'OcrSpaceError'
  }
}

interface RawWord {
  WordText?: unknown
  Left?: unknown
  Top?: unknown
  Width?: unknown
  Height?: unknown
}

interface RawLine {
  Words?: RawWord[]
}

interface RawOverlay {
  Lines?: RawLine[]
}

interface RawParsedResult {
  TextOverlay?: RawOverlay | null
  ParsedText?: unknown
  FileParseExitCode?: unknown
  ErrorMessage?: unknown
  ErrorDetails?: unknown
}

interface RawResponse {
  ParsedResults?: RawParsedResult[] | null
  OCRExitCode?: unknown
  IsErroredOnProcessing?: unknown
  ErrorMessage?: unknown
  ErrorDetails?: unknown
  ProcessingTimeInMilliseconds?: unknown
}

function numeric(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function safeMessage(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, 300) : fallback
}

function extractWords(overlay: RawOverlay | null | undefined): OcrSpaceWord[] {
  const words: OcrSpaceWord[] = []
  for (const line of overlay?.Lines ?? []) {
    for (const raw of line.Words ?? []) {
      const text = typeof raw.WordText === 'string' ? raw.WordText.trim() : ''
      if (!text) continue
      words.push({
        text,
        left: numeric(raw.Left),
        top: numeric(raw.Top),
        width: Math.max(0, numeric(raw.Width)),
        height: Math.max(0, numeric(raw.Height)),
      })
    }
  }
  return words.sort((a, b) => a.top - b.top || a.left - b.left)
}

/** Validate and normalize the OCR.space JSON response for a single page image. */
export function parseOcrSpaceResponse(raw: RawResponse, engine: string): OcrSpacePageResult {
  const exitCode = Number(raw.OCRExitCode)
  if (raw.IsErroredOnProcessing === true || (exitCode !== 1 && exitCode !== 2)) {
    throw new OcrSpaceError(
      'upstream',
      safeMessage(raw.ErrorMessage ?? raw.ErrorDetails, 'OCR.space could not read this page.'),
    )
  }

  const parsed = Array.isArray(raw.ParsedResults) ? raw.ParsedResults[0] : undefined
  if (!parsed) throw new OcrSpaceError('empty', 'OCR.space returned no parsed result.')
  if (Number(parsed.FileParseExitCode) !== 1) {
    throw new OcrSpaceError(
      'upstream',
      safeMessage(parsed.ErrorMessage ?? parsed.ErrorDetails, 'OCR.space could not parse this page.'),
    )
  }

  const words = extractWords(parsed.TextOverlay)
  if (!words.length) {
    throw new OcrSpaceError('overlay-missing', 'OCR.space returned no word coordinates; local OCR will be used.')
  }

  return {
    text: typeof parsed.ParsedText === 'string' ? parsed.ParsedText : '',
    words,
    processingTimeMs: numeric(raw.ProcessingTimeInMilliseconds),
    engine,
  }
}

export interface RecognizeOptions {
  apiKey: string
  engine?: string
  timeoutMs?: number
}

/** Send one page image to OCR.space and return normalized text + word boxes. */
export async function recognizePageImage(
  image: Buffer,
  mimeType: OcrSpaceMime,
  fileName: string,
  options: RecognizeOptions,
): Promise<OcrSpacePageResult> {
  if (!options.apiKey) throw new OcrSpaceError('not-configured', 'OCR.space is not configured.')
  if (image.byteLength > OCR_SPACE_MAX_BYTES) {
    throw new OcrSpaceError('too-large', 'Page image exceeds the OCR.space 1 MB limit.', 413)
  }

  const engine = options.engine ?? '2'
  const form = new FormData()
  const bytes = new Uint8Array(image)
  const blob = new Blob([bytes], { type: mimeType })
  form.append('file', blob, fileName)
  form.append('isOverlayRequired', 'true')
  form.append('isTable', 'true')
  form.append('scale', 'true')
  form.append('detectOrientation', 'true')
  form.append('OCREngine', engine)
  form.append('filetype', mimeType === 'image/png' ? 'PNG' : 'JPG')

  let response: Response
  try {
    response = await fetch(OCR_SPACE_URL, {
      method: 'POST',
      headers: { apikey: options.apiKey },
      body: form,
      signal: AbortSignal.timeout(options.timeoutMs ?? 45_000),
    })
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error'
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new OcrSpaceError('timeout', 'OCR.space timed out.', 504)
    }
    throw new OcrSpaceError('offline', 'OCR.space could not be reached.', 502)
  }

  if (!response.ok) {
    let message = `OCR.space returned HTTP ${response.status}.`
    try {
      const payload = await response.json() as { ErrorMessage?: unknown }
      message = safeMessage(payload?.ErrorMessage, message)
    } catch {
      // Keep the generic status message.
    }
    throw new OcrSpaceError('upstream', message, response.status === 429 ? 429 : 502)
  }

  let raw: RawResponse
  try {
    raw = await response.json() as RawResponse
  } catch {
    throw new OcrSpaceError('upstream', 'OCR.space returned an unreadable response.')
  }
  return parseOcrSpaceResponse(raw, engine)
}
