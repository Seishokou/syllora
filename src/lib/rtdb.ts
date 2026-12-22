/**
 * Realtime Database rejects undefined values. Strip them recursively before
 * every write; dates are stored as ISO strings to match the migrated data.
 */
export function withoutUndefined<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((entry) => (entry === undefined ? null : withoutUndefined(entry))) as T
  }
  if (value && typeof value === 'object') {
    if (value instanceof Date) return value.toISOString() as unknown as T
    const result: Record<string, unknown> = {}
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (entry === undefined) continue
      result[key] = withoutUndefined(entry)
    }
    return result as T
  }
  return value
}

export function snapshotRecord(raw: unknown): Record<string, unknown> {
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>
      }
    } catch {
      return {}
    }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {}
}
