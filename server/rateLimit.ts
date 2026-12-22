interface Bucket {
  count: number
  resetAt: number
}

const buckets = new Map<string, Bucket>()

/** Small in-memory limiter for the local API. Replace with a shared store for multi-instance hosting. */
export function checkRateLimit(key: string, limit = 20, windowMs = 60_000): boolean {
  const now = Date.now()
  const current = buckets.get(key)

  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs })
    if (buckets.size > 500) {
      for (const [bucketKey, bucket] of buckets) {
        if (bucket.resetAt <= now) buckets.delete(bucketKey)
      }
    }
    return true
  }

  if (current.count >= limit) return false
  current.count += 1
  return true
}
