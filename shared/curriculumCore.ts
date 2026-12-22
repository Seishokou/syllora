export const LEGACY_VERSION_IDS: string[] = ['cpe-old-2018', 'cpe-new-2022']

export function isLegacyVersionId(id: string): boolean {
  return LEGACY_VERSION_IDS.includes(id)
}
