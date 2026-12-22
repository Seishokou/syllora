const port = process.env.PORT?.trim() || '5174'
const url = `http://127.0.0.1:${port}/api/health`
const timeoutMs = 10_000
const retryDelayMs = 250
const deadline = Date.now() + timeoutMs

async function waitForApi() {
  while (true) {
    try {
      const response = await fetch(url, {
        cache: 'no-store',
        signal: AbortSignal.timeout(1000),
      })
      if (response.status > 0) {
        console.log(`[dev] API ready at ${url} - starting Vite.`)
        return true
      }
    } catch {
      // API is still starting or restarting.
    }

    if (Date.now() >= deadline) {
      console.warn(`[dev] API not reachable at ${url} after ${timeoutMs / 1000}s - starting Vite anyway.`)
      return false
    }

    await new Promise((resolve) => setTimeout(resolve, retryDelayMs))
  }
}

await waitForApi()
process.exit(0)
