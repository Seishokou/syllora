import { extractPdfText, hasUsableTextLayer } from './pdfText'
import type { OcrProvider } from './positionedText'
import { runOcr, type OcrProgress } from './ocr'
import {
  buildFallbackResult,
  parseProspectusLayout,
  type ProspectusParseResult,
} from './prospectusLayout'
import { parseProspectusText } from './prospectusParser'

export type TextLayerState = 'used' | 'unusable' | 'failed' | 'not-applicable'

export interface ReadProspectusResult {
  parse: ProspectusParseResult
  /** Pages parsed (may be less than totalPages when the OCR page limit was hit). */
  scannedPages: number
  totalPages: number
  source: 'text-layer' | 'ocr'
  textLayer: TextLayerState
  /** Which OCR provider produced the rows for scanned files/images. */
  ocrProvider?: OcrProvider
  /** Human-readable explanation of how the file was read, shown in the review UI. */
  diagnostics: string[]
}

export interface ReadProspectusOptions {
  /** When false (snapshot import), missing prerequisites are not flagged. */
  checkPrerequisites?: boolean
}

/**
 * Read a prospectus file. Digital PDFs use their real text layer; scanned
 * PDFs and images use Tesseract with word boxes, then the same layout parser.
 * A readable text layer that yields no rows is reported as an error instead of
 * being silently replaced by slow, error-prone OCR.
 */
export async function readProspectusFile(
  file: File,
  onProgress?: (p: OcrProgress) => void,
  options: ReadProspectusOptions = {},
): Promise<ReadProspectusResult> {
  const checkPrerequisites = options.checkPrerequisites ?? true
  const diagnostics: string[] = []
  let textLayer: TextLayerState = 'not-applicable'

  if (file.type === 'application/pdf') {
    onProgress?.({ status: 'Reading PDF text layer', progress: 0.05 })
    let textDocument = null
    try {
      textDocument = await extractPdfText(file)
    } catch (e: any) {
      textDocument = null
      textLayer = 'failed'
      diagnostics.push(
        `The PDF text layer could not be read (${e?.message || 'unknown error'}). Falling back to OCR.`,
      )
    }

    if (textDocument) {
      if (hasUsableTextLayer(textDocument)) {
        onProgress?.({ status: 'Parsing prospectus table', progress: 0.3 })
        const parse = parseProspectusLayout(textDocument.pages, { checkPrerequisites })
        textLayer = 'used'
        if (parse.rows.length) {
          diagnostics.push('Read from the PDF text layer — no OCR was needed.')
          onProgress?.({ status: 'Done', progress: 1 })
          return {
            parse,
            scannedPages: textDocument.pages.length,
            totalPages: textDocument.totalPages,
            source: 'text-layer',
            textLayer,
            diagnostics,
          }
        }
        // Readable text but no table rows: surface it, do not guess with OCR.
        parse.warnings.push(
          'The PDF text layer is readable, but no subject rows were detected. Check that this file is a curriculum table.',
        )
        diagnostics.push('Text layer readable, but the table parser found no subject rows.')
        onProgress?.({ status: 'Done', progress: 1 })
        return {
          parse,
          scannedPages: textDocument.pages.length,
          totalPages: textDocument.totalPages,
          source: 'text-layer',
          textLayer,
          diagnostics,
        }
      }
      textLayer = 'unusable'
      diagnostics.push('No usable text layer — this looks like a scanned PDF. Using OCR.')
    }
  }

  onProgress?.({ status: 'Running OCR', progress: 0.1 })
  const ocr = await runOcr(file, onProgress)
  const ocrProvider: OcrProvider = ocr.provider ?? 'tesseract'
  if (ocrProvider === 'ocrspace') {
    diagnostics.push('Read with OCR.space cloud OCR.')
    diagnostics.push('OCR.space does not report confidence scores; row confidence is estimated.')
  } else if (ocr.fallbackFrom === 'ocrspace') {
    const reason = ocr.fallbackReason ? ` (${ocr.fallbackReason})` : ''
    diagnostics.push(`OCR.space was unavailable${reason}; local Tesseract OCR was used.`)
  }
  const parse = parseProspectusLayout(ocr.pages, { checkPrerequisites })
  if (parse.rows.length) {
    return {
      parse,
      scannedPages: ocr.pages.length,
      totalPages: ocr.totalPages,
      source: 'ocr',
      textLayer,
      ocrProvider,
      diagnostics,
    }
  }

  const rows = parseProspectusText(ocr.pages, { checkPrerequisites })
  const fallback = buildFallbackResult(ocr.pages, rows, [
    'OCR returned no table coordinates — units and prerequisites need careful review',
  ])
  return {
    parse: fallback,
    scannedPages: ocr.pages.length,
    totalPages: ocr.totalPages,
    source: 'ocr',
    textLayer,
    ocrProvider,
    diagnostics,
  }
}