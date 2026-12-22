import type { Directive, DirectiveBinding } from 'vue'

export type MotionIndicatorVariant = 'underline' | 'sidebar' | 'thumb'

export interface MotionIndicatorOptions {
  /** CSS selector for the currently active element inside the container. */
  selector: string
  variant: MotionIndicatorVariant
  /** Optional selector for descendants whose resize should trigger a re-measure. */
  observe?: string
}

interface IndicatorState {
  indicator: HTMLSpanElement
  options: MotionIndicatorOptions
  raf: number
  resizeObserver: ResizeObserver | null
  mutationObserver: MutationObserver | null
  ready: boolean
}

const states = new WeakMap<HTMLElement, IndicatorState>()

function normalizeOptions(value: unknown): MotionIndicatorOptions {
  const raw = (value ?? {}) as Partial<MotionIndicatorOptions>
  return {
    selector: raw.selector || '[data-state="active"]',
    variant: raw.variant || 'underline',
    observe: raw.observe,
  }
}

function applyVisibility(state: IndicatorState, visible: boolean) {
  state.indicator.style.opacity = visible ? '1' : '0'
  if (!visible) {
    state.indicator.dataset.visible = 'false'
    return
  }
  state.indicator.dataset.visible = 'true'
  if (!state.ready) {
    state.ready = true
    requestAnimationFrame(() => {
      state.indicator.classList.add('is-ready')
    })
  }
}

function measure(el: HTMLElement, state: IndicatorState) {
  state.raf = 0
  if (!el.isConnected) return

  const target = el.querySelector<HTMLElement>(state.options.selector)
  if (!target) {
    applyVisibility(state, false)
    return
  }

  const containerRect = el.getBoundingClientRect()
  const targetRect = target.getBoundingClientRect()
  if (targetRect.width < 1 || targetRect.height < 1) {
    applyVisibility(state, false)
    return
  }
  const x = targetRect.left - containerRect.left - el.clientLeft + el.scrollLeft
  const y = targetRect.top - containerRect.top - el.clientTop + el.scrollTop

  if (state.options.variant === 'underline') {
    state.indicator.style.width = `${targetRect.width}px`
    state.indicator.style.transform = `translate3d(${x}px, 0, 0)`
  } else {
    state.indicator.style.width = `${targetRect.width}px`
    state.indicator.style.height = `${targetRect.height}px`
    state.indicator.style.transform = `translate3d(${x}px, ${y}px, 0)`
  }
  applyVisibility(state, true)
}

function scheduleMeasure(el: HTMLElement, state: IndicatorState) {
  if (state.raf) cancelAnimationFrame(state.raf)
  state.raf = requestAnimationFrame(() => measure(el, state))
}

export const vMotionIndicator: Directive<HTMLElement, MotionIndicatorOptions> = {
  mounted(el, binding: DirectiveBinding<MotionIndicatorOptions>) {
    const options = normalizeOptions(binding.value)
    const indicator = document.createElement('span')
    indicator.className = `motion-indicator motion-indicator--${options.variant}`
    indicator.setAttribute('aria-hidden', 'true')
    indicator.dataset.visible = 'false'

    el.classList.add('motion-indicator-host')
    el.appendChild(indicator)

    const state: IndicatorState = {
      indicator,
      options,
      raf: 0,
      resizeObserver: null,
      mutationObserver: null,
      ready: false,
    }
    states.set(el, state)

    if (typeof ResizeObserver !== 'undefined') {
      state.resizeObserver = new ResizeObserver(() => scheduleMeasure(el, state))
      state.resizeObserver.observe(el)
    }

    state.mutationObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.target === indicator) continue
        scheduleMeasure(el, state)
        return
      }
    })
    state.mutationObserver.observe(el, {
      attributes: true,
      attributeFilter: ['class', 'data-state', 'aria-selected', 'hidden'],
      childList: true,
      subtree: true,
    })

    scheduleMeasure(el, state)
    requestAnimationFrame(() => scheduleMeasure(el, state))

    // Keep non-positioned container elements above the decorative sidebar pill.
    el.dataset.indicatorVariant = options.variant

    const onWindowResize = () => scheduleMeasure(el, state)
    window.addEventListener('resize', onWindowResize, { passive: true })

    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (el.isConnected) scheduleMeasure(el, state)
      })
    }

    // Store listeners for cleanup without expanding the public type.
    ;(state as IndicatorState & { cleanup?: () => void }).cleanup = () => {
      window.removeEventListener('resize', onWindowResize)
    }
  },

  updated(el, binding: DirectiveBinding<MotionIndicatorOptions>) {
    const state = states.get(el)
    if (!state) return
    const next = normalizeOptions(binding.value)
    const variantChanged = next.variant !== state.options.variant
    state.options = next
    if (variantChanged) {
      state.indicator.className = `motion-indicator motion-indicator--${next.variant}${state.ready ? ' is-ready' : ''}`
      el.dataset.indicatorVariant = next.variant
    }
    scheduleMeasure(el, state)
  },

  unmounted(el) {
    const state = states.get(el)
    if (!state) return
    if (state.raf) cancelAnimationFrame(state.raf)
    state.resizeObserver?.disconnect()
    state.mutationObserver?.disconnect()
    ;(state as IndicatorState & { cleanup?: () => void }).cleanup?.()
    state.indicator.remove()
    el.classList.remove('motion-indicator-host')
    delete el.dataset.indicatorVariant
    states.delete(el)
  },
}
