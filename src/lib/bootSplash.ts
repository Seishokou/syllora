/**
 * Boot intro gating.
 *
 * The CJC brand intro is shown on every full page load unless the user prefers
 * reduced motion. `?boot=0` skips it for a fast development reload; `?boot=1`
 * forces/replays it.
 */

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches
  } catch {
    return false
  }
}

export function shouldPlayBootSplash(): boolean {
  if (typeof window === 'undefined') return false

  try {
    const boot = new URLSearchParams(window.location.search).get('boot')
    if (boot === '0') return false
    if (boot === '1') return true
  } catch {
    // Fall through to the reduced-motion check if URL parsing is unavailable.
  }

  return !prefersReducedMotion()
}
