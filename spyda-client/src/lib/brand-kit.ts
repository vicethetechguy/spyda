export type BrandProfile = { id: string; name: string }
export const defaultProfile = { id: 'default', name: 'Workspace kit' }
export const profileKey = 'spyda.brandKits.v1'
export function assetKey(id: string) {
  return id === defaultProfile.id ? 'spyda.brandAssets.v1' : 'spyda.brandAssets.v1.' + id
}
export function profiles(db: Pick<Storage,'getItem'>): BrandProfile[] {
  return [defaultProfile, ...JSON.parse(db.getItem(profileKey) || '[]')]
}
export function createProfile(db: Pick<Storage,'getItem'|'setItem'>, input: string) {
  const name = input.trim(), current = profiles(db)
  if (!name || current.some(k => k.name.toLowerCase() === name.toLowerCase())) throw new Error('Choose a unique kit name.')
  const kit = {id:crypto.randomUUID(), name}
  db.setItem(profileKey, JSON.stringify([...current.slice(1),kit]))
  return kit
}
