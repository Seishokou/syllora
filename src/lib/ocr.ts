import { createWorker, type Worker } from 'tesseract.js'
import { pdfjsLib } from './pdfjs'
import { apiAuthHeaders } from './apiAuth'
import { apiUrl } from './apiBase'
import type { PositionedTextDocument, PositionedTextItem, PositionedTextPage } from './positionedText'

export interface OcrProgress {
  status: string
  progress: number
  page?: number
  pages?: number
}

export const MAX_OCR_PAGES = 60
const PDF_RENDER_SCALE = 2
const OCR_SPACE_TARGET_BYTES = 950_000
const OCR_SPACE_MAX_DIMENSION = 2400
const OCR_SPACE_REQUEST_TIMEOUT_MS = 60_000
const OCR_SPACE_QUALITIES = [0.92, 0.84, 0.76, 0.68] as const

let workerPromise: Promise<Worker> | null = null
let progressSink: ((p: OcrProgress) => void) | null = null

function getWorker(onProgress?: (p: OcrProgress) => void): Promise<Worker> {
  progressSink = onProgress ?? null
  if (!workerPromise) {
    workerPromise = createWorker('eng', 1, {
      langPath: '/tessdata',
      workerPath: '/tesseract/worker.min.js',
      corePath: '/tesseract',
      logger: (m: { status: string; progress: number }) => {
        progressSink?.({ status: m.status, progress: m.progress })
      },
    })
  }
  return workerPromise
}

interface BboxLike {
  x0: number
  y0: number
  x1: number
  y1: number
}

interface WordLike {
  text: string
  confidence: number
  bbox: BboxLike
}

interface LineLike {
  words: WordLike[]
}

interface ParagraphLike {
  lines: LineLike[]
}

interface BlockLike {
  paragraphs: ParagraphLike[]
}

interface OcrPageLike {
  blocks: BlockLike[] | null
  confidence: number
  text: string
}

interface CloudWord {
  text: string
  left: number
  top: number
  width: number
  height: number
}

interface CloudPageResponse {
  provider?: string
  text?: string
  words?: CloudWord[]
  processingTimeMs?: number
  engine?: string
  code?: string
  message?: string
}

type CloudStatus = 'configured' | 'not-configured' | 'offline'

/**
 * Convert Tesseract word boxes into the same top-down page space as PDF text
 * items. `scale` is the PDF render scale (1 for plain images).
 */
function positionedItems(data: OcrPageLike, scale: number): PositionedTextItem[] {
  const items: PositionedTextItem[] = []
  for (const block of data.blocks ?? []) {
    for (const paragraph of block.paragraphs ?? []) {
      for (const line of paragraph.lines ?? []) {
        for (const word of line.words ?? []) {
          const str = word.text.trim()
          if (!str) continue
          const x = word.bbox.x0 / scale
          const y = word.bbox.y0 / scale
          const width = Math.max(0, (word.bbox.x1 - word.bbox.x0) / scale)
          const height = Math.max(0, (word.bbox.y1 - word.bbox.y0) / scale)
          items.push({
            str,
            x,
            y,
            width,
            height,
            confidence: Math.max(0, Math.min(1, (word.confidence ?? 0) / 100)),
          })
        }
      }
    }
  }
  return items.sort((a, b) => a.y - b.y || a.x - b.x)
}

function imageSize(file: File): Promise<{ width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    return createImageBitmap(file).then((bitmap) => {
      const size = { width: bitmap.width, height: bitmap.height }
      bitmap.close()
      return size
    })
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new Image()
    image.onload = () => {
      URL.revokeObjectURL(url)
      resolve({ width: image.naturalWidth, height: image.naturalHeight })
    }
    image.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read the image dimensions.'))
    }
    image.src = url
  })
}

// ---------------------------------------------------------------------------
// OCR.space cloud OCR (server-side key proxy)
// ---------------------------------------------------------------------------

async function checkOcrSpaceStatus(): Promise<CloudStatus> {
  try {
    const response = await fetch(apiUrl('/api/health'), { signal: AbortSignal.timeout(3000) })
    if (!response.ok) return 'offline'
    const payload = await response.json() as { ocrSpaceConfigured?: boolean }
    return payload.ocrSpaceConfigured === true ? 'configured' : 'not-configured'
  } catch {
    return 'offline'
  }
}

function cloudItems(words: CloudWord[]): PositionedTextItem[] {
  return words
    .map((word) => ({
      str: String(word.text ?? '').trim(),
      x: Number(word.left) || 0,
      y: Number(word.top) || 0,
      width: Math.max(0, Number(word.width) || 0),
      height: Math.max(0, Number(word.height) || 0),
    }))
    .filter((item) => item.str)
    .sort((a, b) => a.y - b.y || a.x - b.x)
}

function whiteCanvas(width: number, height: number): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Could not prepare a canvas for OCR.space.')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, width, height)
  return { canvas, context }
}

function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('Could not encode the page image for OCR.space.'))
      },
      'image/jpeg',
      quality,
    )
  })
}

async function prepareCloudImage(
  source: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
): Promise<{ blob: Blob; width: number; height: number }> {
  let scale = Math.min(1, OCR_SPACE_MAX_DIMENSION / Math.max(sourceWidth, sourceHeight))
  for (let attempt = 0; attempt < 10; attempt++) {
    const width = Math.max(1, Math.round(sourceWidth * scale))
    const height = Math.max(1, Math.round(sourceHeight * scale))
    const { canvas, context } = whiteCanvas(width, height)
    context.drawImage(source, 0, 0, width, height)
    for (const quality of OCR_SPACE_QUALITIES) {
      const blob = await canvasToJpeg(canvas, quality)
      if (blob.size <= OCR_SPACE_TARGET_BYTES) return { blob, width, height }
    }
    scale *= 0.82
  }
  throw new Error('Page image could not be compressed below the OCR.space 1 MB limit.')
}

async function loadImageSource(file: File): Promise<{
  source: CanvasImageSource
  width: number
  height: number
  close: () => void
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file)
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      }
    } catch {
      // Fall through to the HTMLImageElement path for browsers that cannot decode via createImageBitmap.
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error('Could not read the image dimensions.'))
      element.src = url
    })
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    }
  } catch (error) {
    URL.revokeObjectURL(url)
    throw error
  }
}

async function sendPageToOcrSpace(blob: Blob): Promise<CloudPageResponse> {
  let response: Response
  try {
    response = await fetch(apiUrl('/api/ocr'), {
      method: 'POST',
      headers: {
        'Content-Type': blob.type || 'image/jpeg',
        ...(await apiAuthHeaders()),
      },
      body: blob,
      signal: AbortSignal.timeout(OCR_SPACE_REQUEST_TIMEOUT_MS),
    })
  } catch (error) {
    const name = error instanceof Error ? error.name : 'Error'
    throw new Error(
      name === 'TimeoutError' || name === 'AbortError'
        ? 'OCR.space request timed out.'
        : 'OCR.space API is not reachable.',
    )
  }

  const payload = await response.json().catch(() => null) as CloudPageResponse | null
  if (!response.ok) {
    throw new Error(payload?.message || `OCR.space request failed (HTTP ${response.status}).`)
  }
  if (!payload || !Array.isArray(payload.words) || !payload.words.length) {
    throw new Error('OCR.space returned no word coordinates.')
  }
  return { ...payload, text: typeof payload.text === 'string' ? payload.text : '' }
}

async function runOcrSpace(
  file: File,
  onProgress?: (p: OcrProgress) => void,
): Promise<PositionedTextDocument> {
  const pages: PositionedTextPage[] = []
  let totalPages = 1

  if (file.type === 'application/pdf') {
    const data = new Uint8Array(await file.arrayBuffer())
    const loadingTask = pdfjsLib.getDocument({ data })
    const pdf = await loadingTask.promise
    totalPages = pdf.numPages
    const pageCount = Math.min(pdf.numPages, MAX_OCR_PAGES)

    try {
      for (let i = 1; i <= pageCount; i++) {
        onProgress?.({
          status: `Preparing page ${i} of ${pageCount} for OCR.space`,
          progress: (i - 1) / pageCount,
          page: i,
          pages: pageCount,
        })
        const page = await pdf.getPage(i)
        const viewport = page.getViewport({ scale: PDF_RENDER_SCALE })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Could not prepare a canvas for OCR.space.')
        await page.render({ canvas, canvasContext: context, viewport }).promise

        let prepared: { blob: Blob; width: number; height: number }
        try {
          prepared = await prepareCloudImage(canvas, canvas.width, canvas.height)
        } finally {
          page.cleanup()
        }

        onProgress?.({
          status: `Sending page ${i} of ${pageCount} to OCR.space`,
          progress: (i - 0.5) / pageCount,
          page: i,
          pages: pageCount,
        })
        const result = await sendPageToOcrSpace(prepared.blob)
        const items = cloudItems(result.words ?? [])
        if (!items.length) throw new Error('OCR.space returned no word coordinates.')
        pages.push({
          page: i,
          items,
          text: result.text ?? '',
          width: prepared.width,
          height: prepared.height,
          source: 'ocr',
        })
      }
    } finally {
      await loadingTask.destroy()
    }
  } else {
    onProgress?.({ status: 'Preparing image for OCR.space', progress: 0.1 })
    const loaded = await loadImageSource(file)
    let prepared: { blob: Blob; width: number; height: number }
    try {
      prepared = await prepareCloudImage(loaded.source, loaded.width, loaded.height)
    } finally {
      loaded.close()
    }
    onProgress?.({ status: 'Sending image to OCR.space', progress: 0.4 })
    const result = await sendPageToOcrSpace(prepared.blob)
    const items = cloudItems(result.words ?? [])
    if (!items.length) throw new Error('OCR.space returned no word coordinates.')
    pages.push({
      page: 1,
      items,
      text: result.text ?? '',
      width: prepared.width,
      height: prepared.height,
      source: 'ocr',
    })
  }

  onProgress?.({ status: 'Done', progress: 1 })
  return { pages, totalPages, source: 'ocr', provider: 'ocrspace' }
}

// ---------------------------------------------------------------------------
// Local Tesseract OCR fallback
// ---------------------------------------------------------------------------

async function runLocalOcr(
  file: File,
  onProgress?: (p: OcrProgress) => void,
): Promise<PositionedTextDocument> {
  const worker = await getWorker(onProgress)
  const pages: PositionedTextPage[] = []
  let totalPages = 1

  if (file.type === 'application/pdf') {
    const data = new Uint8Array(await file.arrayBuffer())
    // pdfjs v6: destroy() lives on the loading task, not the document proxy.
    const loadingTask = pdfjsLib.getDocument({ data })
    const pdf = await loadingTask.promise
    totalPages = pdf.numPages
    const pageCount = Math.min(pdf.numPages, MAX_OCR_PAGES)

    try {
      for (let i = 1; i <= pageCount; i++) {
        const page = await pdf.getPage(i)
        const viewport = page.getViewport({ scale: PDF_RENDER_SCALE })
        const canvas = document.createElement('canvas')
        canvas.width = Math.floor(viewport.width)
        canvas.height = Math.floor(viewport.height)
        const context = canvas.getContext('2d')
        if (!context) throw new Error('Could not prepare a canvas for OCR.')

        onProgress?.({
          status: `Rendering page ${i} of ${pageCount}`,
          progress: (i - 1) / pageCount,
          page: i,
          pages: pageCount,
        })
        await page.render({ canvas, canvasContext: context, viewport }).promise

        onProgress?.({
          status: `Recognizing page ${i} of ${pageCount}`,
          progress: (i - 1) / pageCount,
          page: i,
          pages: pageCount,
        })
        const result = await worker.recognize(canvas, {}, { text: true, blocks: true })
        const dataResult = result.data as OcrPageLike
        pages.push({
          page: i,
          items: positionedItems(dataResult, PDF_RENDER_SCALE),
          text: dataResult.text,
          width: viewport.width / PDF_RENDER_SCALE,
          height: viewport.height / PDF_RENDER_SCALE,
          source: 'ocr',
          confidence: dataResult.confidence,
        })
        page.cleanup()
      }
    } finally {
      await loadingTask.destroy()
    }
  } else {
    onProgress?.({ status: 'Recognizing image', progress: 0 })
    const size = await imageSize(file)
    const result = await worker.recognize(file, {}, { text: true, blocks: true })
    const dataResult = result.data as OcrPageLike
    pages.push({
      page: 1,
      items: positionedItems(dataResult, 1),
      text: dataResult.text,
      width: size.width,
      height: size.height,
      source: 'ocr',
      confidence: dataResult.confidence,
    })
  }

  onProgress?.({ status: 'Done', progress: 1 })
  return { pages, totalPages, source: 'ocr', provider: 'tesseract' }
}

/** Run OCR on an image or PDF file. Uses OCR.space when configured, otherwise local Tesseract. */
export async function runOcr(
  file: File,
  onProgress?: (p: OcrProgress) => void,
): Promise<PositionedTextDocument> {
  const cloudStatus = await checkOcrSpaceStatus()
  if (cloudStatus === 'configured') {
    try {
      return await runOcrSpace(file, onProgress)
    } catch (error) {
      const reason = error instanceof Error && error.message
        ? error.message.slice(0, 240)
        : 'OCR.space request failed.'
      onProgress?.({ status: 'OCR.space unavailable — using local OCR', progress: 0 })
      const local = await runLocalOcr(file, onProgress)
      return { ...local, fallbackFrom: 'ocrspace', fallbackReason: reason }
    }
  }
  return await runLocalOcr(file, onProgress)
}

export async function terminateOcrWorker() {
  if (workerPromise) {
    const worker = await workerPromise
    await worker.terminate()
    workerPromise = null
  }
}
