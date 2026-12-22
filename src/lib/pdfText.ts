import { pdfjsLib } from './pdfjs'
import type { PositionedTextDocument, PositionedTextItem, PositionedTextPage } from './positionedText'

/**
 * Read the real text layer of a PDF. Coordinates are normalized to a
 * top-down page space so the same layout parser can consume PDF text items
 * and Tesseract word boxes.
 */
export async function extractPdfText(file: File): Promise<PositionedTextDocument> {
  const data = new Uint8Array(await file.arrayBuffer())
  // pdfjs v6: the resolved PDFDocumentProxy has no destroy(); the loading task does.
  const loadingTask = pdfjsLib.getDocument({ data, useSystemFonts: true })
  const pdf = await loadingTask.promise
  const pages: PositionedTextPage[] = []

  try {
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 1 })
      const content = await page.getTextContent()
      const items: PositionedTextItem[] = []

      for (const raw of content.items) {
        if (!('str' in raw)) continue
        const str = raw.str.trim()
        if (!str) continue
        const transform = raw.transform
        if (!transform) continue

        // Viewport transforms already map PDF coordinates to top-down pixels.
        const mapped = pdfjsLib.Util.transform(viewport.transform, transform)
        items.push({
          str,
          x: mapped[4] ?? 0,
          y: mapped[5] ?? 0,
          width: Math.max(0, raw.width ?? 0),
          height: Math.max(0, raw.height ?? 0),
          confidence: 1,
        })
      }

      items.sort((a, b) => a.y - b.y || a.x - b.x)
      pages.push({
        page: pageNumber,
        items,
        text: items.map((item) => item.str).join(' '),
        width: viewport.width,
        height: viewport.height,
        source: 'text-layer',
        confidence: 100,
      })
      page.cleanup()
    }
  } finally {
    await loadingTask.destroy()
  }

  return { pages, totalPages: pages.length, source: 'text-layer' }
}

/** A text layer is useful only when it contains enough real course-like text. */
export function hasUsableTextLayer(result: PositionedTextDocument): boolean {
  if (!result.pages.length) return false
  const text = result.pages.map((page) => page.text).join(' ').trim()
  if (text.length < 120) return false
  const codeLike = text.match(/\b[A-Za-z]{1,6}(?:\s+[A-Za-z]{1,3})?\s?\d{1,4}[A-Za-z]?\b/g)?.length ?? 0
  return codeLike >= 5
}
