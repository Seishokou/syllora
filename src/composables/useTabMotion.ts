import { ref, watch, type ComputedRef, type Ref } from 'vue'

export type TabDirection = 'idle' | 'next' | 'prev'

/**
 * Track tab order so panels can glide in the direction of travel.
 * Returns 'idle' until the first tab change, avoiding an entrance animation on mount.
 */
export function useTabMotion<T extends string>(
  active: Ref<T> | ComputedRef<T>,
  order: readonly T[],
): Ref<TabDirection> {
  const direction = ref<TabDirection>('idle')

  watch(active, (next, previous) => {
    const from = order.indexOf(previous)
    const to = order.indexOf(next)
    if (from < 0 || to < 0 || from === to) return
    direction.value = to > from ? 'next' : 'prev'
  })

  return direction
}
