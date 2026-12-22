export function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}

export function normalizeCode(value: string): string {
  const upper = normalizeSpace(value).toUpperCase()
  return upper.replace(/^GEND\s+ED\b/, 'GEN ED')
}

/** Normalize course codes for comparisons, including the PDF's "SkIDRv" spelling. */
export function normalizeGradeCourseCode(value: unknown): string {
  const code = normalizeCode(String(value ?? ''))
  if (code === 'SKIDRV') return 'SKLDRV'
  return code
}
