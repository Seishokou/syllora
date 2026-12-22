<script setup lang="ts">
import AppIcon from '@/components/ui/AppIcon.vue'
import { useTheme } from '@/composables/useTheme'

const { isDark, toggle } = useTheme()
</script>

<template>
  <button
    class="theme-switch"
    :class="{ 'theme-switch--dark': isDark }"
    type="button"
    role="switch"
    :aria-checked="isDark"
    :aria-label="isDark ? 'Switch to light theme' : 'Switch to dark theme'"
    :title="isDark ? 'Switch to light theme' : 'Switch to dark theme'"
    @click="toggle"
  >
    <span class="theme-switch__scene" aria-hidden="true">
      <span class="theme-switch__track">
        <AppIcon class="theme-switch__track-icon theme-switch__track-icon--sun" name="sun" :size="14" />
        <AppIcon class="theme-switch__track-icon theme-switch__track-icon--moon" name="moon" :size="13" />
        <span class="theme-switch__knob">
          <span class="theme-switch__disc">
            <span class="theme-switch__face theme-switch__face--light">
              <AppIcon name="sun" :size="20" :stroke="1.7" />
            </span>
            <span class="theme-switch__face theme-switch__face--dark">
              <AppIcon name="moon" :size="18" :stroke="1.7" />
            </span>
          </span>
        </span>
      </span>
    </span>
    <span class="theme-switch__state" aria-hidden="true">{{ isDark ? 'Dark' : 'Light' }}</span>
  </button>
</template>

<style scoped>
.theme-switch {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 4px;
  border: 0;
  border-radius: var(--radius-md);
  background: transparent;
  color: var(--color-text-muted);
  cursor: pointer;
  perspective: 640px;
}
.theme-switch:focus-visible {
  outline: 2px solid var(--color-accent);
  outline-offset: 3px;
}
.theme-switch__scene {
  display: block;
  padding: 3px;
  transform-style: preserve-3d;
}
.theme-switch__track {
  position: relative;
  display: block;
  width: 84px;
  height: 42px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-pill);
  background: var(--color-surface-muted);
  box-shadow: inset 0 2px 5px var(--color-border-strong), var(--shadow-sm);
  transform: rotateX(7deg);
  transform-style: preserve-3d;
  transition: background-color var(--dur-component) var(--ease), border-color var(--dur-component) var(--ease), transform var(--dur-press) var(--ease-press);
}
.theme-switch__track::after {
  content: '';
  position: absolute;
  inset: 3px;
  border: 1px solid var(--color-border);
  border-radius: inherit;
  pointer-events: none;
}
.theme-switch__track-icon {
  position: absolute;
  top: 13px;
  color: var(--color-text-subtle);
  transition: opacity var(--dur-component) var(--ease), transform var(--dur-component) var(--ease-glide);
}
.theme-switch__track-icon--sun { left: 13px; }
.theme-switch__track-icon--moon { right: 14px; }
.theme-switch--dark .theme-switch__track-icon--sun,
.theme-switch:not(.theme-switch--dark) .theme-switch__track-icon--moon {
  opacity: 0.45;
  transform: scale(0.88);
}
.theme-switch__knob {
  position: absolute;
  top: 3px;
  left: 3px;
  z-index: 1;
  width: 34px;
  height: 34px;
  border-radius: 50%;
  transform: translate3d(0, 0, 12px);
  transform-style: preserve-3d;
  transition: transform 360ms var(--ease-glide);
}
.theme-switch--dark .theme-switch__knob {
  transform: translate3d(42px, 0, 12px);
}
.theme-switch__disc {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  box-shadow: 0 5px 8px var(--color-border-strong), 0 1px 0 var(--color-surface) inset;
  transform-style: preserve-3d;
  transition: transform 420ms var(--ease-glide);
}
.theme-switch--dark .theme-switch__disc { transform: rotateY(180deg); }
.theme-switch__face {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  border: 1px solid var(--color-border-strong);
  border-radius: 50%;
  backface-visibility: hidden;
  -webkit-backface-visibility: hidden;
}
.theme-switch__face--light {
  background: var(--color-accent);
  color: var(--color-on-accent);
}
.theme-switch__face--dark {
  background: var(--color-surface-2);
  color: var(--color-accent-text);
  transform: rotateY(180deg);
}
.theme-switch__state {
  min-width: 34px;
  color: var(--color-text);
  font-size: 0.75rem;
  font-weight: 500;
}
.theme-switch:hover .theme-switch__track { border-color: var(--color-accent); }
.theme-switch:active .theme-switch__track { transform: rotateX(7deg) translateY(2px) scale(0.98); }
.theme-switch:active .theme-switch__disc { transition-duration: var(--dur-press); }

@media (max-width: 1100px) {
  .theme-switch__state { display: none; }
}

@media (prefers-reduced-motion: reduce) {
  .theme-switch__track,
  .theme-switch__track-icon,
  .theme-switch__knob,
  .theme-switch__disc { transition: none; }
}
</style>
