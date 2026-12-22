export const WALLPAPER_IDS = ['cjc-building', 'norbert-building'] as const

export type WallpaperId = (typeof WALLPAPER_IDS)[number]

export const DEFAULT_WALLPAPER_ID: WallpaperId = 'cjc-building'

export interface WallpaperOption {
  id: WallpaperId
  label: string
  description: string
  src: string
}

const WALLPAPER_OPTIONS: Record<WallpaperId, WallpaperOption> = {
  'cjc-building': {
    id: 'cjc-building',
    label: 'Cor Jesu College building',
    description: 'Front view of the main campus building',
    src: '/brand/cjc-building.jpg',
  },
  'norbert-building': {
    id: 'norbert-building',
    label: 'Norbert building',
    description: 'Campus view of the Norbert building',
    src: '/brand/cjc-norbert-building.jpg',
  },
}

export const WALLPAPERS: WallpaperOption[] = WALLPAPER_IDS.map((id) => WALLPAPER_OPTIONS[id])
