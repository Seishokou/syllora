<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import Sidebar from './Sidebar.vue'
import TopBar from './TopBar.vue'
import CommandPalette from '@/components/ui/CommandPalette.vue'
import { useCurriculumStore } from '@/stores/curriculum'
import { useSettingsStore } from '@/stores/settings'
import { useAcademicReviewStore } from '@/stores/academicReview'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const curriculum = useCurriculumStore()
const settings = useSettingsStore()
const academicReview = useAcademicReviewStore()
const auth = useAuthStore()
const commandOpen = ref(false)
const railWidth = ref(260)

// Direction follows the sidebar's visual order so pages glide consistently.
const pageOrder: Record<string, number> = {
  dashboard: 0,
  petitions: 1,
  curriculums: 2,
  'curriculum-detail': 2,
  'curriculum-import': 3,
  roster: 4,
  reports: 5,
  settings: 6,
  tutorial: 7,
}
const pageTransition = ref<'page-forward' | 'page-back' | 'page-fade'>('page-fade')

watch(
  () => route.name,
  (toName, fromName) => {
    const from = typeof fromName === 'string' ? pageOrder[fromName] : undefined
    const to = typeof toName === 'string' ? pageOrder[toName] : undefined
    if (from === undefined || to === undefined || from === to) {
      pageTransition.value = 'page-fade'
      return
    }
    pageTransition.value = to > from ? 'page-forward' : 'page-back'
  },
  { flush: 'pre' },
)

onMounted(() => {
  void curriculum.load()
  settings.listen()
  if (auth.isAdmin) academicReview.listen()
})

onUnmounted(() => {
  // Signing out unmounts the shell; drop listeners/data so the next account
  // starts from a clean Realtime Database subscription.
  curriculum.stop()
  settings.stop()
  academicReview.stop()
})
</script>

<template>
  <div class="shell">
    <Sidebar @width-change="railWidth = $event" />
    <div class="rail-spacer" :style="{ width: `${railWidth}px` }" aria-hidden="true" />
    <div class="shell__main">
      <TopBar @open-command="commandOpen = true" />
      <main class="shell__content">
        <RouterView v-slot="{ Component }">
          <Transition :name="pageTransition" mode="out-in">
            <component :is="Component" />
          </Transition>
        </RouterView>
      </main>
    </div>
    <CommandPalette :open="commandOpen" @update:open="commandOpen = $event" />
  </div>
</template>

<style scoped>
.shell { display: flex; min-height: 100vh; position: relative; z-index: 1; }
/* Reserves the fixed rail's width in normal flow so content never shifts. */
.rail-spacer { flex: 0 0 auto; align-self: stretch; }
.shell__main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.shell__content {
  flex: 1;
  padding: 28px 32px 48px;
  max-width: 1600px;
  width: 100%;
  margin-inline: auto;
}
@media (max-width: 640px) {
  .shell__content { padding: 20px 16px 40px; }
}
</style>
