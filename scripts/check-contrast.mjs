/**
 * WCAG contrast check for Syllora's design tokens.
 * Reads base.css, resolves each token (including rgba blended over a surface),
 * and fails if a text token falls below its required contrast ratio.
 *
 * Thresholds: body text 4.5:1, non-essential UI text 3:1, UI boundaries 3:1.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const cssPath = path.resolve(fileURLToPath(new URL('../src/assets/base.css', import.meta.url)))
const css = readFileSync(cssPath, 'utf8')

function blockFor(selector) {
  const index = css.indexOf(selector)
  if (index < 0) throw new Error(`Block not found: ${selector}`)
  const start = css.indexOf('{', index)
  const end = css.indexOf('}', start)
  if (start < 0 || end < 0) throw new Error(`Malformed block: ${selector}`)
  return css.slice(start + 1, end)
}

function tokensFor(block) {
  const result = {}
  for (const match of block.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    result[match[1]] = match[2].trim()
  }
  return result
}

const themes = {
  light: tokensFor(blockFor(':root')),
  dark: tokensFor(blockFor("[data-theme='dark']")),
}

/** Resolve a token that may be a `var(--other)` reference or chain of them. */
function resolveToken(theme, token, seen = new Set()) {
  let value = themes[theme][token]
  while (typeof value === 'string' && value.startsWith('var(')) {
    const ref = value.match(/var\(\s*([^,)]+)/)?.[1]?.trim()
    if (!ref || seen.has(ref)) break
    seen.add(ref)
    value = themes[theme][ref]
  }
  return value
}

function parseColor(value) {
  if (!value) return null
  const hex = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)
  if (hex) {
    const h = hex[1].length === 3 ? hex[1].split('').map((c) => c + c).join('') : hex[1]
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1]
  }
  const rgba = value.match(/^rgba?\(([^)]+)\)$/i)
  if (rgba) {
    const parts = rgba[1].split(',').map((p) => Number(p.trim()))
    return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1]
  }
  return null
}

function composite(fg, bg) {
  if (!fg || !bg) return null
  const alpha = fg[3]
  if (alpha >= 1) return fg.slice(0, 3)
  return [0, 1, 2].map((i) => Math.round(fg[i] * alpha + bg[i] * (1 - alpha)))
}

function luminance(rgb) {
  const channel = (c) => {
    const v = c / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2])
}

function contrast(fg, bg) {
  const a = luminance(fg)
  const b = luminance(bg)
  const lighter = Math.max(a, b)
  const darker = Math.min(a, b)
  return (lighter + 0.05) / (darker + 0.05)
}

const failures = []
const results = []

function check(theme, label, fgToken, bgToken, minimum, blend = false) {
  const t = themes[theme]
  const bg = parseColor(resolveToken(theme, bgToken))
  const fgRaw = parseColor(resolveToken(theme, fgToken))
  if (!bg || !fgRaw) {
    failures.push(`${theme}: could not parse ${fgToken} or ${bgToken}`)
    return
  }
  const fg = blend ? composite(fgRaw, bg) : fgRaw.slice(0, 3)
  const ratio = contrast(fg, bg)
  const pass = ratio >= minimum
  results.push({ theme, label, ratio: ratio.toFixed(2), minimum: minimum.toFixed(1), pass })
  if (!pass) failures.push(`${theme} ${label}: ${ratio.toFixed(2)}:1 (need ${minimum}:1)`)
}

function checkBadge(theme, label, fgToken, softToken, surfaceToken, minimum) {
  const t = themes[theme]
  const surface = parseColor(resolveToken(theme, surfaceToken))
  const soft = parseColor(resolveToken(theme, softToken))
  const fg = parseColor(resolveToken(theme, fgToken))
  if (!surface || !soft || !fg) {
    failures.push(`${theme}: could not parse badge tokens for ${label}`)
    return
  }
  const effectiveBg = composite(soft, surface)
  const ratio = contrast(fg.slice(0, 3), effectiveBg)
  const pass = ratio >= minimum
  results.push({ theme, label, ratio: ratio.toFixed(2), minimum: minimum.toFixed(1), pass })
  if (!pass) failures.push(`${theme} ${label}: ${ratio.toFixed(2)}:1 (need ${minimum}:1)`)
}

/** fg text on a semi-transparent layer composited over a base surface. */
function checkLayered(theme, label, fgToken, layerToken, baseToken, minimum) {
  const base = parseColor(resolveToken(theme, baseToken))
  const layer = parseColor(resolveToken(theme, layerToken))
  const fg = parseColor(resolveToken(theme, fgToken))
  if (!base || !layer || !fg) {
    failures.push(`${theme}: could not parse layered tokens for ${label}`)
    return
  }
  const effectiveBg = composite(layer, base)
  const ratio = contrast(fg.slice(0, 3), effectiveBg)
  const pass = ratio >= minimum
  results.push({ theme, label, ratio: ratio.toFixed(2), minimum: minimum.toFixed(1), pass })
  if (!pass) failures.push(`${theme} ${label}: ${ratio.toFixed(2)}:1 (need ${minimum}:1)`)
}

for (const theme of ['light', 'dark']) {
  check(theme, 'body text / card', '--color-text', '--color-surface', 4.5)
  check(theme, 'muted text / card', '--color-text-muted', '--color-surface', 4.5)
  check(theme, 'subtle text / card', '--color-text-subtle', '--color-surface', 3)
  check(theme, 'muted text / surface-2', '--color-text-muted', '--color-surface-2', 4.5)
  check(theme, 'muted text / surface-muted', '--color-text-muted', '--color-surface-muted', 4.5)
  check(theme, 'heading / card', '--color-heading', '--color-surface', 4.5)
  check(theme, 'accent text / card', '--color-accent-text', '--color-surface', 4.5)
  check(theme, 'accent text / surface-2', '--color-accent-text', '--color-surface-2', 4.5)
  check(theme, 'accent text / page', '--color-accent-text', '--color-bg-deep', 4.5)
  check(theme, 'text on accent fill', '--color-on-accent', '--color-accent', 4.5)
  check(theme, 'text on danger fill', '--color-on-danger', '--color-danger', 4.5)
  check(theme, 'brand heading / card (large)', '--color-brand', '--color-surface', 3)
  check(theme, 'brand heading / page (large)', '--color-brand', '--color-bg-deep', 3)
  check(theme, 'text on brand fill', '--color-on-brand', '--color-brand', 4.5)

  // Header: text sits on the header background; in dark mode that background is
  // semi-transparent over the page, so composite it first.
  checkLayered(theme, 'header text', '--color-topbar-text', '--color-topbar-bg', '--color-surface', 4.5)
  checkLayered(theme, 'header search text', '--color-topbar-muted', '--color-topbar-surface', '--color-topbar-bg', 4.5)
  checkLayered(theme, 'header boundary', '--color-topbar-border-strong', '--color-topbar-bg', '--color-surface', 3)
  checkBadge(theme, 'success badge', '--color-success', '--color-success-soft', '--color-surface', 4.5)
  checkBadge(theme, 'danger badge', '--color-danger', '--color-danger-soft', '--color-surface', 4.5)
  check(theme, 'input boundary / card', '--color-border-strong', '--color-surface', 3, true)
  check(theme, 'input boundary / page', '--color-border-strong', '--color-bg-deep', 3, true)
}

for (const row of results) {
  const status = row.pass ? 'PASS' : 'FAIL'
  console.log(`${status}  ${row.theme.padEnd(5)} ${row.label.padEnd(28)} ${row.ratio}:1 (min ${row.minimum})`)
}

if (failures.length) {
  console.error(`\nContrast check failed with ${failures.length} issue(s):`)
  failures.forEach((f) => console.error(`  - ${f}`))
  process.exit(1)
}

console.log(`\nAll ${results.length} contrast checks passed.`)
