import type { NavGroup, NavItem } from '@/types'

export const pinnedItems: NavItem[] = [
  { label: 'Dashboard', to: '/', icon: 'grid' },
  { label: 'Academic Review', to: '/petitions', icon: 'file', roles: ['admin'] },
]

export const navGroups: NavGroup[] = [
  {
    label: 'CpE Curriculums',
    accent: 'var(--color-accent)',
    items: [
      { label: 'Curriculum versions', to: '/curriculums', icon: 'layers', roles: ['admin', 'faculty'] },
      { label: 'Import prospectus', to: '/curriculums/import', icon: 'file', roles: ['admin'] },
    ],
  },
  {
    label: 'Academic Tracking',
    accent: 'var(--color-success)',
    items: [
      { label: 'Student roster', to: '/roster', icon: 'users', roles: ['admin', 'faculty'] },
      { label: 'Reports', to: '/reports', icon: 'chart', roles: ['admin', 'faculty'] },
    ],
  },
  {
    label: 'Administration',
    accent: 'var(--color-warning)',
    items: [
      { label: 'Settings', to: '/settings', icon: 'settings', roles: ['admin'] },
      { label: 'Tutorial', to: '/tutorial', icon: 'info', roles: ['admin', 'faculty'] },
    ],
  },
]
