import { createRouter, createWebHistory } from 'vue-router'
import type { RouteRecordRaw } from 'vue-router'
import { waitForAuth, useAuth } from '@/composables/useAuth'
import AppShell from '@/components/layout/AppShell.vue'
import type { Role } from '@/types'

declare module 'vue-router' {
  interface RouteMeta {
    requiresAuth?: boolean
    guestOnly?: boolean
    roles?: Role[]
    title?: string
  }
}

const routes: RouteRecordRaw[] = [
  {
    path: '/login',
    name: 'login',
    component: () => import('@/views/LoginView.vue'),
    meta: { guestOnly: true, title: 'Sign in' },
  },
  {
    path: '/about',
    redirect: { name: 'settings', query: { tab: 'about' } },
  },
  {
    path: '/access-denied',
    name: 'access-denied',
    component: () => import('@/views/AccessDeniedView.vue'),
    meta: { title: 'Access restricted' },
  },
  {
    path: '/',
    component: AppShell,
    meta: { requiresAuth: true },
    children: [
      { path: '', name: 'dashboard', component: () => import('@/views/DashboardView.vue'), meta: { title: 'Dashboard', roles: ['admin', 'faculty'] } },
      { path: 'curriculums', name: 'curriculums', component: () => import('@/views/CurriculumView.vue'), meta: { title: 'CpE Curriculums', roles: ['admin', 'faculty'] } },
      { path: 'curriculums/import', name: 'curriculum-import', component: () => import('@/views/OcrImportView.vue'), meta: { title: 'Import prospectus', roles: ['admin'] } },
      { path: 'curriculums/:id', name: 'curriculum-detail', component: () => import('@/views/CurriculumView.vue'), meta: { title: 'Prospectus', roles: ['admin', 'faculty'] } },
      { path: 'roster/:studentId?', name: 'roster', component: () => import('@/views/RosterView.vue'), meta: { title: 'Student roster', roles: ['admin', 'faculty'] } },
      { path: 'students/:id', redirect: (to) => ({ name: 'roster', params: { studentId: String(to.params.id) }, query: to.query }) },
      { path: 'petitions', name: 'petitions', component: () => import('@/views/PetitionsView.vue'), meta: { title: 'Academic Review', roles: ['admin'] } },
      { path: 'reports', name: 'reports', component: () => import('@/views/ReportsView.vue'), meta: { title: 'Reports', roles: ['admin', 'faculty'] } },
      // Faculty may open Profile and About here; the Settings tab itself is admin-only.
      { path: 'settings', name: 'settings', component: () => import('@/views/SettingsView.vue'), meta: { title: 'Settings', roles: ['admin', 'faculty'] } },
      { path: 'tutorial', name: 'tutorial', component: () => import('@/views/TutorialView.vue'), meta: { title: 'Tutorial', roles: ['admin', 'faculty'] } },
      { path: 'account', redirect: { name: 'settings', query: { tab: 'profile' } } },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes,
  // Stay put when only the query changes on the same page (e.g. picking a
  // term in the Subject Registry, switching tabs, changing version) instead
  // of jumping to the top. Real page changes still start at the top, and
  // Back/Forward restores the previous position.
  scrollBehavior(to, from, savedPosition) {
    if (savedPosition) return savedPosition
    if (to.hash) return { el: to.hash }
    if (to.path === from.path && to.name === from.name) return false
    return { top: 0 }
  },
})

router.beforeEach(async (to) => {
  await waitForAuth()
  const { user, profile } = useAuth()
  const demoMode = localStorage.getItem('syllora:demo-mode') === 'true'
  const signedIn = demoMode || Boolean(user.value)

  if (to.meta.requiresAuth && !signedIn) {
    return { name: 'login', query: { redirect: to.fullPath } }
  }
  // Allow the preview role set in the UI to be used for client-side gating.
  const preview = localStorage.getItem('syllora:preview-role')?.replace(/"/g, '') as Role | null
  const effectiveRole = preview ?? (demoMode ? 'admin' : profile.value?.role ?? 'student')
  const staff = effectiveRole === 'admin' || effectiveRole === 'faculty'

  if (to.meta.guestOnly && signedIn) {
    return staff ? { name: 'dashboard' } : { name: 'access-denied' }
  }
  if (to.meta.roles?.length && !to.meta.roles.includes(effectiveRole)) {
    if (to.name === 'access-denied') return true
    return { name: 'access-denied', query: { redirect: to.fullPath } }
  }
  return true
})

export default router
