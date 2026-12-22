import { onBeforeUnmount, onMounted } from 'vue'

/**
 * Controls that receive a subtle radial ink ripple on pointer press.
 * Keep this list to primary interaction controls so tables, cards, and inputs stay calm.
 */
const RIPPLE_SELECTOR = [
  '.btn',
  '.nav-item',
  '.tab',
  '.tabs__trigger',
  '.segment',
  '.density__btn',
  '.quick__item',
  '.palette__item',
  '.term-chip',
  '.role-pill',
  '.menu-item',
  '.icon-btn',
].join(',')

/**
 * Mounts one delegated pointerdown listener for the whole app.
 * Creates a decorative span that removes itself when its animation ends.
 * Disabled controls, non-primary clicks, and reduced-motion users are skipped.
 */
export function useRippleInk() {
  let reduceMotion: MediaQueryList | null = null

  function onPointerDown(event: PointerEvent) {
    if (event.button !== 0) return
    if (reduceMotion?.matches) return

    const target = event.target
    if (!(target instanceof Element)) return

    const host = target.closest<HTMLElement>(RIPPLE_SELECTOR)
    if (!host) return
    if (host.hasAttribute('disabled') || host.getAttribute('aria-disabled') === 'true') return
    if (host.closest('[aria-disabled="true"]')) return

    const rect = host.getBoundingClientRect()
    if (!rect.width || !rect.height) return

    const size = Math.max(rect.width, rect.height) * 2.1
    const ink = document.createElement('span')
    ink.className = 'ripple-ink'
    ink.setAttribute('aria-hidden', 'true')
    ink.style.width = `${size}px`
    ink.style.height = `${size}px`
    ink.style.left = `${event.clientX - rect.left - size / 2}px`
    ink.style.top = `${event.clientY - rect.top - size / 2}px`
    ink.addEventListener('animationend', () => ink.remove(), { once: true })
    host.appendChild(ink)
  }

  onMounted(() => {
    reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    document.addEventListener('pointerdown', onPointerDown, { passive: true })
  })

  onBeforeUnmount(() => {
    document.removeEventListener('pointerdown', onPointerDown)
  })
}
