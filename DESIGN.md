# Syllora — Design Guide

This file is the single source of truth for UI, styling, and visual tone in
Syllora. OpenCode loads it automatically (via `instructions` in
`opencode.json`). When generating or changing UI, follow these rules and reuse
the tokens below instead of inventing new colors, spacing, or effects.

> This is a starter guide. Edit the tokens and rules to match the real Syllora
> brand; OpenCode picks up changes automatically.

---

## 1. Brand & voice

- **Personality:** calm, clear, quietly confident. Productive, not flashy.
- **Tone in UI copy:** short, plain, helpful. Sentence case for labels and
  headings. No exclamation marks except onboarding moments.
- **Feel:** airy layouts, generous whitespace, one strong accent color, soft
  borders, minimal shadows.
- **Avoid:** gradients everywhere, heavy glassmorphism, pure black backgrounds,
  more than one accent hue per view, drop shadows with high opacity.

### Brand hierarchy

- **Syllora** is the product name. Keep it first in the app lockup.
- **Cor Jesu College** is the institution/endorsement line, not the product name.
- Boot intro: CJC brand video only. Do not overlay a Syllora wordmark or add a
  fallback loading animation.
- Sidebar lockup: official CJC seal (`/brand/cjc-logo.png`, 40px) → red `SYLLORA`
  → `Evaluation Assistant` subtitle, with the collapse control on the right.
- Use the official CJC seal in the sidebar lockup (40px), the favicon
  (`favicon.png`, `favicon.ico`, `apple-touch-icon.png`), and on affiliation pages
  (sign-in, sign-up, about, tutorial) at 56px or larger. Never animate, recolor,
  crop, or stretch the seal.
- Do not replace the official seal with an AI-recreated version.
- Do not use the full seal as a static boot-splash hero.

---

## 2. Color tokens

Define colors once as CSS custom properties in `src/assets/base.css` and always
reference the semantic tokens (not raw hex) in components.

```css
:root {
  /* Brand accent — from existing main.css */
  --color-accent: hsla(160, 100%, 37%, 1);        /* #00bd7e */
  --color-accent-soft: hsla(160, 100%, 37%, 0.2);
  --color-accent-strong: hsla(160, 100%, 30%, 1);

  /* Surfaces */
  --color-background: #ffffff;
  --color-surface: #f8f8f8;
  --color-surface-muted: #f2f2f2;

  /* Text */
  --color-text: #2c3e50;
  --color-text-muted: rgba(60, 60, 60, 0.66);
  --color-heading: #2c3e50;

  /* Borders & states */
  --color-border: rgba(60, 60, 60, 0.12);
  --color-border-strong: rgba(60, 60, 60, 0.29);
  --color-danger: #d64545;
  --color-warning: #b7791f;

  /* Radius */
  --radius-sm: 4px;
  --radius-md: 8px;
  --radius-lg: 12px;
  --radius-pill: 999px;

  /* Elevation */
  --shadow-sm: 0 1px 2px rgba(0, 0, 0, 0.06);
  --shadow-md: 0 4px 12px rgba(0, 0, 0, 0.08);
}

@media (prefers-color-scheme: dark) {
  :root {
    --color-background: #181818;
    --color-surface: #222222;
    --color-surface-muted: #282828;
    --color-text: rgba(235, 235, 235, 0.64);
    --color-heading: #ffffff;
    --color-border: rgba(84, 84, 84, 0.48);
    --color-border-strong: rgba(84, 84, 84, 0.65);
  }
}
```

**Rules**

- Text on accent must be white (`#fff`) and pass 4.5:1 contrast.
- Never hardcode hex values in components — use tokens.
- One accent color per view. Use neutrals for everything else.
- Dark mode is driven by `prefers-color-scheme`; always verify both themes.

---

## 3. Typography

- **Family:** `Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif`
  (already in `base.css`).
- **Base size:** 15px, line-height 1.6.
- **Scale:** 0.75rem caption · 0.875rem small · 1rem body · 1.25rem lead ·
  1.5rem h3 · 1.875rem h2 · 2.5rem h1.
- **Weights:** 400 body, 500 UI labels/headings, 600 emphasis only.
- **Measure:** body text max ~68 characters per line.

```css
h1, h2, h3 { font-weight: 500; color: var(--color-heading); line-height: 1.2; }
p { color: var(--color-text); }
small, .text-muted { color: var(--color-text-muted); font-size: 0.875rem; }
```

---

## 4. Spacing & layout

Use a 4px base scale: `4 · 8 · 12 · 16 · 24 · 32 · 48 · 64`.

- Page shell: `max-width: 1280px; margin-inline: auto; padding: 2rem;`
- Section vertical rhythm: 48–64px between major sections.
- Card inner padding: 24px (16px on mobile).
- Form field gap: 16px.
- Use CSS grid/flex with `gap`, not margins between siblings.

Breakpoints: `640px` (sm), `1024px` (lg). Mobile-first.

---

## 5. Components

### Buttons

```css
.btn {
  display: inline-flex; align-items: center; justify-content: center;
  gap: 8px; padding: 10px 16px; border-radius: var(--radius-md);
  font-weight: 500; font-size: 0.9375rem; border: 1px solid transparent;
  cursor: pointer; transition: background-color .2s, border-color .2s, color .2s;
}
.btn--primary { background: var(--color-accent); color: #fff; }
.btn--primary:hover { background: var(--color-accent-strong); }
.btn--secondary { background: transparent; border-color: var(--color-border-strong); color: var(--color-text); }
.btn--ghost { background: transparent; color: var(--color-accent); }
.btn:disabled { opacity: .5; cursor: not-allowed; }
```

- Min height 40px; focus ring `2px` accent at `2px` offset.
- One primary button per view/section.

### Cards

```css
.card {
  background: var(--color-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 24px;
  box-shadow: var(--shadow-sm);
}
```

### Inputs

- 40px height, `--radius-md`, 1px `--color-border` border.
- Focus: accent border + subtle accent ring, never remove the outline without a
  visible replacement.
- Label above the field, always visible (no placeholder-only labels).
- Error text in `--color-danger` below the field.

### Links & nav

- Inline links use the accent color, no underline by default, underline on hover.
- Active nav item: accent text + 2px accent underline or a soft accent pill.
- Keep nav item height ≥ 36px for touch targets.

---

## 6. Imagery & icons

- Icons: 20px default, 1.5px stroke, currentColor. Prefer one icon set.
- Illustrations should use the accent + neutrals, not rainbow palettes.
- Decorative images need empty `alt`; meaningful images need concise `alt`.

---

## 7. Motion

- Durations: 150ms (micro), 200–250ms (components), 300ms (page).
- Easing: `cubic-bezier(0.2, 0, 0, 1)`.
- Animate only `transform` and `opacity` where possible.
- Respect `prefers-reduced-motion: reduce` — disable non-essential motion.

### Boot intro (CJC video)

- Every full page load: the exact 10-second CJC brand video, 1×, no loop.
  Attempts to start with the embedded audio on; if the browser blocks unmuted
  autoplay, retries muted so the intro still plays.
- Runs on every full page reload. `?boot=0` skips it for a fast development reload; `?boot=1` forces it.
- Desktop/landscape: full-screen 16:9 cover. Portrait: square center crop
  with a black surround so the circular seal stays intact.
- Overlay: thin progress line and **Skip intro** only. Do not add a Syllora
  wordmark over the seal. Keep the white frame exactly; no tint.
- Sound: the embedded MP4 audio plays for the full 10-second intro whenever the
  browser permits unmuted autoplay. There is no sound toggle. Browsers that
  block unmuted autoplay get a muted retry and a subtle “Click anywhere for
  sound” hint; clicking/tapping the intro (except **Skip intro**) or pressing
  Enter/Space unmutes the video and hides the hint. Do not add a separate audio
  element or loop the audio.
- Media: one MP4 (H.264 High, yuv420p, AAC-LC stereo 48 kHz, `+faststart`) plus
  one poster still from the opening frame. For 1080p, target 12–20 MiB. Do not
  upscale a lower-resolution master or add HEVC/AV1-only, separate-audio, or
  multi-resolution variants.
- Wait for the video to end and the app to be ready. If the app is not ready,
  hold the final frame and show “Finishing…”. 15-second safety exit.
- Video failure (even after the muted retry) or reduced motion: skip the intro
  and show the app directly. There is no fallback loading animation.
- The Syllora Depth loader was removed. Do not reintroduce orbit rings,
  particles, wordmark status text, or “Enter Syllora” fallback screens.
- The seal in the supplied video is AI-recreated. The official CJC seal
  remains the source of truth on sign-in, about, and tutorial pages.

### Login page motion

- Keep the existing staggered brand/card entrance; never animate the official
  CJC seal, wordmark image, or campus background photo.
- Brand halo: soft ambient glow behind the brand mark, slow opacity/scale drift
  only. Brand underline and card top accent line draw in once with `scaleX`.
- Inputs: keep label tint + focus glow; add an accent underline that scales in
  on focus. No floating labels.
- Submit: spinner and arrow/label transition inside a fixed-size button; never
  delay `router.push()` after a successful login.
- Errors: keep the card shake and reveal the `role="alert"` error with a short
  fade/slide.
- Reduced motion: all login entrance, halo, underline, button, and error
  animations are static.

---

## 8. Accessibility

- Contrast: 4.5:1 for body text, 3:1 for large text and UI boundaries.
- Never convey state with color alone (add icon/text).
- Keyboard: every interactive element reachable and visibly focused.
- Touch targets ≥ 44×44px on touch layouts.
- Use semantic HTML (`button`, `nav`, `main`, `header`) before ARIA.
- Test dark mode and 200% zoom.

---

## 9. Vue implementation rules

- Use `<script setup lang="ts">` and `<style scoped>`.
- Put shared design tokens in `src/assets/base.css`; don't duplicate them.
- Prefer CSS variables over JS constants for anything color/spacing related.
- Component names: `PascalCase.vue`. Files that render a page live in
  `src/views/`, reusable pieces in `src/components/`.
- No inline `style=""` except for truly dynamic values (e.g. computed widths).
- Keep templates accessible: real `<button>`/`<a>` elements, labeled inputs.
- Run `npm run type-check` and `npm run build` after UI changes.

---

## 10. Do / Don't

| Do | Don't |
| --- | --- |
| Use tokens (`var(--color-accent)`) | Hardcode `#00bd7e` in components |
| One accent, neutral everything else | Multiple saturated colors competing |
| Soft borders + minimal shadow | Heavy shadows and glows |
| Generous whitespace | Cramped 8px gaps everywhere |
| Sentence case labels | ALL CAPS or Title Case Every Word |
| Verify light + dark mode | Design only for one theme |

---

## 11. Prompt snippets

When asking OpenCode for UI work, reference this file, e.g.:

- "Build a settings page following DESIGN.md. Use the card and input patterns,
  one primary action, and verify dark mode."
- "Redesign the about page using DESIGN.md tokens only; don't add new colors."
- "Review this component for DESIGN.md compliance: spacing scale, contrast,
  focus states, and dark mode."
