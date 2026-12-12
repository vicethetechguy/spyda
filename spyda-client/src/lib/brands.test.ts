import { beforeEach, describe, expect, it, vi } from 'vitest'

// Node has no localStorage or window: give the module small stand-ins.
const data = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => { data.set(key, value) },
  removeItem: (key: string) => { data.delete(key) },
})
vi.stubGlobal('window', { dispatchEvent: () => true })
vi.stubGlobal('StorageEvent', class { type: string; constructor(type: string) { this.type = type } })
vi.stubGlobal('CustomEvent', class { type: string; constructor(type: string) { this.type = type } })

const brands = await import('./brands')

describe('brand kits and @brand mentions', () => {
  beforeEach(() => data.clear())

  it('creates brands with unique handles', () => {
    const a = brands.createBrand('Brew Lab')
    expect(a.details.handle).toBe('brew-lab')
    expect(() => brands.createBrand('brew lab')).toThrow()
    expect(brands.uniqueHandle('Brew Lab')).toBe('brew-lab-2')
    expect(brands.listBrands().map(brand => brand.name)).toEqual(['Workspace kit', 'Brew Lab'])
  })

  it('finds mentions in every spelling', () => {
    brands.createBrand('Brew Lab')
    brands.createBrand('Kola')
    expect(brands.mentionedBrands('make a flyer for @brand/brew-lab').map(b => b.name)).toEqual(['Brew Lab'])
    expect(brands.mentionedBrands('@brand asset/"Brew Lab" and @brand-assets/kola').map(b => b.name)).toEqual(['Brew Lab', 'Kola'])
    expect(brands.mentionedBrands('@brand/nobody')).toEqual([])
    expect(brands.mentionedBrands('mail me@brand/kola')).toEqual([])
  })

  it('adds the brand brief for the AI and names the brand in the text', () => {
    const made = brands.createBrand('Brew Lab')
    brands.saveDetails(made.id, { ...made.details, tagline: 'Cold brew for the city', personality: ['Bold'], voice: 'Short and witty' })
    brands.saveAssets(made.id, [{ id: 'c1', kind: 'color', name: 'Primary', value: '#22C55E', createdAt: '' }])
    const out = brands.withBrandContext('A launch post for @brand/brew-lab please')
    expect(out.startsWith('A launch post for Brew Lab please')).toBe(true)
    expect(out).toContain('Tagline: Cold brew for the city')
    expect(out).toContain('Tone of voice: Short and witty')
    expect(out).toContain('#22C55E')
    expect(brands.withBrandContext('no mention here')).toBe('no mention here')
  })

  it('keeps the brief inside the room it is given', () => {
    const made = brands.createBrand('Long')
    brands.saveDetails(made.id, { ...made.details, story: 'x'.repeat(5000), description: 'y'.repeat(5000) })
    expect(brands.withBrandContext('@brand/long', 1500).length).toBeLessThanOrEqual(1600)
  })

  it('completes a partly typed mention', () => {
    expect(brands.partialBrandMention('use @br')).toEqual({ start: 4, query: '' })
    expect(brands.partialBrandMention('use @brand/ko')).toEqual({ start: 4, query: 'ko' })
    expect(brands.partialBrandMention('use @motion')).toBeNull()
    expect(brands.partialBrandMention('use @')).toBeNull()
    expect(brands.completeBrandMention('use @brand/ko', 'kola')).toBe('use @brand/kola ')
  })

  it('scores how well the brand is understood', () => {
    const made = brands.createBrand('Score')
    expect(brands.brandScore(made)).toBe(0)
    brands.saveDetails(made.id, { ...made.details, tagline: 't', description: 'd', audience: 'a' })
    const [brand] = brands.listBrands().filter(item => item.id === made.id)
    expect(brands.brandScore(brand)).toBe(18)
  })
})
