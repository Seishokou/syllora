<script setup lang="ts">
import { RouterLink } from 'vue-router'
import AppIcon from '@/components/ui/AppIcon.vue'
</script>

<template>
  <div class="about-panel">
    <section class="card hero">
      <img class="hero__logo" src="/brand/cjc-logo.png" alt="Cor Jesu College logo" />
      <span class="badge badge--accent">Computer Engineering · Student evaluation</span>
      <h2>Evaluation and academic review for irregular students.</h2>
      <p>Syllora combines curriculum tracking, student diagnostics, and academic review to support irregular Computer Engineering students.</p>
    </section>

    <section class="features">
      <article v-for="feature in [
        { icon: 'layers', title: 'Versioned curricula', text: 'Maintain imported prospectuses (for example 2019 and 2023) side by side, with every student bound to their matriculation version.' },
        { icon: 'sparkles', title: 'AI advising', text: 'Analyses failed subjects and prerequisite chains to recommend retakes, flag blocked subjects, and build a catch-up plan.' },
        { icon: 'file', title: 'Academic review', text: 'Professor-managed requested-to-open and tutorial lists with candidate students and approvals.' },
      ]" :key="feature.title" class="card feature">
        <span class="feature__icon"><AppIcon :name="feature.icon" :size="20" /></span>
        <h3>{{ feature.title }}</h3>
        <p>{{ feature.text }}</p>
      </article>
    </section>

    <section class="card roles">
      <h3>Built for the department</h3>
      <ul>
        <li><AppIcon name="shield" :size="16" /><strong>Administrator</strong><span>Manages curricula, prospectus imports, cohort evaluations, and tutorial approvals.</span></li>
        <li><AppIcon name="user" :size="16" /><strong>Faculty advisor</strong><span>Inspects diagnostics, failed chains, and advising loads.</span></li>
      </ul>
    </section>

    <section class="card roles">
      <h3>Learn the workflow</h3>
      <RouterLink class="tutorial-link" to="/tutorial"><AppIcon name="info" :size="16" /> Open the tutorial <AppIcon name="arrowRight" :size="14" /></RouterLink>
    </section>

    <footer class="footer">
      <span>SYLLORA · v0.1.0</span>
      <span>Vue 3 · TypeScript · Firebase</span>
    </footer>
  </div>
</template>

<style scoped>
.about-panel { display: flex; flex-direction: column; gap: 20px; }
.hero { display: flex; flex-direction: column; align-items: flex-start; gap: 12px; }
.hero__logo { width: 72px; height: 72px; object-fit: contain; }
.hero h2 { font-size: 1.375rem; }
.hero p { font-size: 0.875rem; color: var(--color-text-muted); max-width: 68ch; }
.features { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 16px; }
.feature { display: flex; flex-direction: column; gap: 10px; }
.feature__icon { width: 40px; height: 40px; display: grid; place-items: center; border-radius: var(--radius-md); background: var(--color-accent-soft); color: var(--color-accent-text); }
.feature h3 { font-size: 1rem; }
.feature p { font-size: 0.8125rem; color: var(--color-text-muted); }
.roles h3 { font-size: 1rem; margin-bottom: 14px; }
.roles ul { display: flex; flex-direction: column; gap: 12px; }
.roles li { display: grid; grid-template-columns: 20px 130px 1fr; align-items: center; gap: 12px; font-size: 0.8125rem; }
.roles li svg { color: var(--color-accent-text); }
.roles li span { color: var(--color-text-muted); }
.footer { display: flex; justify-content: space-between; gap: 16px; font-size: 0.75rem; color: var(--color-text-subtle); border-top: 1px solid var(--color-border); padding-top: 16px; }
.tutorial-link { display: inline-flex; align-items: center; gap: 8px; margin-top: 12px; padding: 8px 12px; border-radius: var(--radius-md); border: 1px solid var(--color-border-strong); background: var(--color-surface-2); color: var(--color-accent-text); font-size: 0.8125rem; text-decoration: none; }
.tutorial-link:hover { border-color: var(--color-accent); background: var(--color-accent-soft); }
@media (max-width: 600px) { .roles li { grid-template-columns: 20px 1fr; } .roles li span { grid-column: 2; } }
</style>
