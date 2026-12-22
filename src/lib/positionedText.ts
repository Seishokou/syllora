/** A single positioned text run, normalized to top-down page coordinates. */
export interface PositionedTextItem {
  str: string
  x: number
  y: number
  width: number
  height: number
  confidence?: number
}

export type TextSource = 'text-layer' | 'ocr'
export type OcrProvider = 'tesseract' | 'ocrspace'

export interface PositionedTextPage {
  page: number
  items: PositionedTextItem[]
  text: string
  width: number
  height: number
  source: TextSource
  confidence?: number
}

export interface PositionedTextDocument {
  pages: PositionedTextPage[]
  /** Total pages in the source file (equals pages.length unless a PDF exceeded a page limit). */
  totalPages: number
  source: TextSource
  /** Which OCR provider produced the pages (absent for digital PDF text layers). */
  provider?: OcrProvider
  /** Set when OCR.space failed and the app fell back to local Tesseract. */
  fallbackFrom?: OcrProvider
  fallbackReason?: string
}
