import { createStore, get, set, del } from 'idb-keyval'
import { assetKey, defaultProfile, profileKey, profiles, type BrandProfile } from './brand-kit'

/**
 * Brands: everything Spyda knows about a brand, one kit per brand.
 *
 * A kit's logos, colours, fonts and contacts stay in the brand-kit storage the
 * design editor's Brand panel reads (assetKey). The rest of the brand (story,
 * audience, voice, messaging, guidelines, roles) lives beside it here, and its
 * imagery in IndexedDB because photos are too large for localStorage.
 *
 * "@brand/<handle>" in any Spyda AI prompt (chat, Motion studio, the video
 * editor's assistants, the design editor's assistant) adds the brand's brief to
 * what the AI reads.
 */

export type BrandAssetItem = { id: string; kind: 'image' | 'color' | 'font' | 'contact'; name: string; value: string; createdAt: string }

export type BrandDetails = {
  handle: string
  tagline: string
  description: string
  industry: string
  website: string
  location: string
  mission: string
  vision: string
  story: string
  values: string[]
  audience: string
  audienceNeeds: string
  personality: string[]
  voice: string
  wordsUse: string[]
  wordsAvoid: string[]
  messages: string[]
  cta: string
  offer: string
  competitors: string
  imagery: string
  motion: string
  dos: string[]
  donts: string[]
  socials: Array<{ platform: string; handle: string }>
  /** Logo, colour and font roles by asset id (Primary, Icon, Headings...). */
  roles: Record<string, string>
  updatedAt: number
}

export type BrandImage = { id: string; name: string; image: string; createdAt: number }

export type Brand = BrandProfile & { details: BrandDetails; assets: BrandAssetItem[] }

const DETAILS_KEY = 'spyda.brandDetails.v1.'
export const BRANDS_EVENT = 'spyda:brands'

export const LOGO_ROLES = ['Primary logo', 'Icon / mark', 'Wordmark', 'Light version', 'Dark version', 'Other'] as const
export const COLOUR_ROLES = ['Primary', 'Secondary', 'Accent', 'Background', 'Text', 'Neutral'] as const
export const FONT_ROLES = ['Headings', 'Body', 'Accent'] as const
export const PERSONALITY_IDEAS = ['Bold', 'Playful', 'Premium', 'Friendly', 'Trustworthy', 'Innovative', 'Calm', 'Energetic', 'Minimal', 'Warm', 'Rebellious', 'Expert']

export function slugify(text: string) {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'brand'
}

export function emptyDetails(name: string): BrandDetails {
  return {
    handle: slugify(name), tagline: '', description: '', industry: '', website: '', location: '',
    mission: '', vision: '', story: '', values: [], audience: '', audienceNeeds: '',
    personality: [], voice: '', wordsUse: [], wordsAvoid: [], messages: [], cta: '', offer: '', competitors: '',
    imagery: '', motion: '', dos: [], donts: [], socials: [], roles: {}, updatedAt: 0,
  }
}

function readJson<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback } catch { return fallback }
}

function announce(key: string) {
  try { window.dispatchEvent(new StorageEvent('storage', { key })) } catch { /* older browsers */ }
  window.dispatchEvent(new CustomEvent(BRANDS_EVENT))
}

export function readDetails(profile: BrandProfile): BrandDetails {
  return { ...emptyDetails(profile.name), ...readJson<Partial<BrandDetails>>(DETAILS_KEY + profile.id, {}) }
}

export function readAssets(id: string): BrandAssetItem[] {
  return readJson<BrandAssetItem[]>(assetKey(id), [])
}

export function listBrands(): Brand[] {
  return profiles(localStorage).map(profile => ({ ...profile, details: readDetails(profile), assets: readAssets(profile.id) }))
}

/** A handle no other brand uses. */
export function uniqueHandle(wanted: string, ownId?: string) {
  const taken = new Set(listBrands().filter(brand => brand.id !== ownId).map(brand => brand.details.handle))
  const base = slugify(wanted)
  let handle = base
  for (let n = 2; taken.has(handle); n++) handle = `${base}-${n}`
  return handle
}

export function saveDetails(id: string, details: BrandDetails) {
  localStorage.setItem(DETAILS_KEY + id, JSON.stringify({ ...details, updatedAt: Date.now() }))
  announce(DETAILS_KEY + id)
}

export function saveAssets(id: string, assets: BrandAssetItem[]) {
  localStorage.setItem(assetKey(id), JSON.stringify(assets))
  announce(assetKey(id))
}

export function newAssetId() {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `asset-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
}

export function createBrand(name: string): Brand {
  const clean = name.trim().slice(0, 60)
  if (!clean) throw new Error('Give the brand a name.')
  const all = profiles(localStorage)
  if (all.some(item => item.name.toLowerCase() === clean.toLowerCase())) throw new Error('You already have a brand with that name.')
  const profile = { id: newAssetId(), name: clean }
  localStorage.setItem(profileKey, JSON.stringify([...all.slice(1), profile]))
  const details = { ...emptyDetails(clean), handle: uniqueHandle(clean, profile.id) }
  saveDetails(profile.id, details)
  return { ...profile, details, assets: [] }
}

export function renameBrand(id: string, name: string) {
  const clean = name.trim().slice(0, 60)
  if (!clean || id === defaultProfile.id) return
  const rest = profiles(localStorage).slice(1)
  localStorage.setItem(profileKey, JSON.stringify(rest.map(item => (item.id === id ? { ...item, name: clean } : item))))
  announce(profileKey)
}

export async function deleteBrand(id: string) {
  if (id === defaultProfile.id) {
    localStorage.removeItem(assetKey(id))
    localStorage.removeItem(DETAILS_KEY + id)
  } else {
    localStorage.setItem(profileKey, JSON.stringify(profiles(localStorage).slice(1).filter(item => item.id !== id)))
    localStorage.removeItem(assetKey(id))
    localStorage.removeItem(DETAILS_KEY + id)
  }
  await del(id, imageStore).catch(() => undefined)
  announce(profileKey)
}

/* ── imagery (IndexedDB) ─────────────────────────────────────────── */

const imageStore = createStore('spyda-brand-imagery', 'images')

export async function readImagery(id: string): Promise<BrandImage[]> {
  return (await get<BrandImage[]>(id, imageStore).catch(() => undefined)) ?? []
}

export async function saveImagery(id: string, images: BrandImage[]) {
  await set(id, images.slice(0, 40), imageStore)
  announce(`imagery:${id}`)
}

/* ── how complete a brand is ─────────────────────────────────────── */

export function brandChecklist(brand: Brand, imageryCount = 0) {
  const d = brand.details
  const logos = brand.assets.filter(asset => asset.kind === 'image').length
  const colours = brand.assets.filter(asset => asset.kind === 'color').length
  const fonts = brand.assets.filter(asset => asset.kind === 'font').length
  return [
    { id: 'identity', label: 'Name, tagline and what you do', done: Boolean(d.tagline && d.description) },
    { id: 'story', label: 'Mission and story', done: Boolean(d.mission || d.story) },
    { id: 'audience', label: 'Who it is for', done: Boolean(d.audience) },
    { id: 'voice', label: 'Personality and tone of voice', done: Boolean(d.personality.length && d.voice) },
    { id: 'messaging', label: 'Key messages and call to action', done: Boolean(d.messages.length && d.cta) },
    { id: 'logos', label: 'At least one logo', done: logos > 0 },
    { id: 'colours', label: 'Two or more brand colours', done: colours >= 2 },
    { id: 'type', label: 'Brand fonts', done: fonts > 0 },
    { id: 'imagery', label: 'Imagery and its style', done: imageryCount > 0 || Boolean(d.imagery) },
    { id: 'guidelines', label: "Do's and don'ts", done: Boolean(d.dos.length || d.donts.length) },
    { id: 'contacts', label: 'Contacts or socials', done: brand.assets.some(asset => asset.kind === 'contact') || d.socials.length > 0 || Boolean(d.website) },
  ]
}

export function brandScore(brand: Brand, imageryCount = 0) {
  const list = brandChecklist(brand, imageryCount)
  return Math.round((list.filter(item => item.done).length / list.length) * 100)
}

/* ── the brief the AI reads ──────────────────────────────────────── */

const cut = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text)
const list = (items: string[], max = 8) => items.map(item => item.trim()).filter(Boolean).slice(0, max).join(', ')

export function brandBrief(brand: Brand, max = 1800): string {
  const d = brand.details
  const role = (id: string) => d.roles[id]
  const colours = brand.assets.filter(asset => asset.kind === 'color')
    .map(asset => `${role(asset.id) || asset.name} ${asset.value}${role(asset.id) && asset.name !== role(asset.id) && asset.name !== asset.value ? ` (${asset.name})` : ''}`)
  const fonts = brand.assets.filter(asset => asset.kind === 'font').map(asset => `${role(asset.id) ? `${role(asset.id)}: ` : ''}${asset.value}`)
  const logos = brand.assets.filter(asset => asset.kind === 'image').map(asset => role(asset.id) || asset.name)
  const contacts = [
    ...brand.assets.filter(asset => asset.kind === 'contact').map(asset => `${asset.name} ${asset.value}`),
    ...(d.website ? [`Website ${d.website}`] : []),
    ...d.socials.filter(item => item.handle).map(item => `${item.platform} ${item.handle}`),
  ]
  const lines = [
    `Brand "${brand.name}" (@brand/${d.handle}). Follow this brand faithfully:`,
    d.tagline && `Tagline: ${cut(d.tagline, 120)}`,
    d.description && `What it is: ${cut(d.description, 280)}`,
    (d.industry || d.location) && `Industry: ${[d.industry, d.location].filter(Boolean).join(', ')}`,
    d.mission && `Mission: ${cut(d.mission, 200)}`,
    d.story && `Story: ${cut(d.story, 240)}`,
    d.values.length && `Values: ${list(d.values)}`,
    d.audience && `Audience: ${cut(d.audience, 200)}${d.audienceNeeds ? `. They want: ${cut(d.audienceNeeds, 160)}` : ''}`,
    d.personality.length && `Personality: ${list(d.personality)}`,
    d.voice && `Tone of voice: ${cut(d.voice, 200)}`,
    d.wordsUse.length && `Words to use: ${list(d.wordsUse)}`,
    d.wordsAvoid.length && `Never say: ${list(d.wordsAvoid)}`,
    d.messages.length && `Key messages: ${d.messages.filter(Boolean).slice(0, 4).map(item => cut(item, 90)).join(' | ')}`,
    d.cta && `Call to action: ${cut(d.cta, 80)}`,
    d.offer && `Products and offer: ${cut(d.offer, 200)}`,
    colours.length && `Colours: ${colours.slice(0, 8).join('; ')}`,
    fonts.length && `Fonts: ${fonts.slice(0, 4).join('; ')}`,
    logos.length && `Logos on file: ${list(logos, 5)}`,
    d.imagery && `Imagery style: ${cut(d.imagery, 180)}`,
    d.motion && `Motion style: ${cut(d.motion, 180)}`,
    d.dos.length && `Do: ${d.dos.filter(Boolean).slice(0, 5).map(item => cut(item, 80)).join('; ')}`,
    d.donts.length && `Don't: ${d.donts.filter(Boolean).slice(0, 5).map(item => cut(item, 80)).join('; ')}`,
    contacts.length && `Contacts: ${contacts.slice(0, 6).join('; ')}`,
  ].filter(Boolean) as string[]
  return cut(lines.join('\n'), max)
}

/* ── @brand mentions ─────────────────────────────────────────────── */

/** "@brand/brewlab", "@brand asset/brewlab", "@brand-assets/\"Brew Lab\"". */
const MENTION = /(^|\s)@brand(?:[\s_-]?assets?)?\/(?:"([^"]{1,60})"|“([^”]{1,60})”|([a-z0-9][a-z0-9-]{0,40}))/gi

export function findBrand(key: string, brands = listBrands()) {
  const wanted = key.trim().toLowerCase()
  return brands.find(brand => brand.details.handle === slugify(wanted))
    ?? brands.find(brand => brand.name.toLowerCase() === wanted)
    ?? brands.find(brand => slugify(brand.name) === slugify(wanted))
}

/** The brands a text mentions, in order, each once. */
export function mentionedBrands(text: string, brands = listBrands()): Brand[] {
  const found: Brand[] = []
  for (const match of text.matchAll(MENTION)) {
    const brand = findBrand(match[2] || match[3] || match[4] || '', brands)
    if (brand && !found.some(item => item.id === brand.id)) found.push(brand)
  }
  return found
}

export function hasBrandMention(text: string) {
  return new RegExp(MENTION.source, 'i').test(text)
}

/**
 * The text with each "@brand/..." turned into the brand's name and the
 * brands' briefs appended, for an AI to read. Unchanged when nothing matches.
 */
export function withBrandContext(text: string, maxTotal = 8000): string {
  if (!text || !hasBrandMention(text)) return text
  const brands = mentionedBrands(text)
  if (!brands.length) return text
  const plain = plainBrandText(text, brands)
  const room = Math.max(400, maxTotal - plain.length - 40)
  const each = Math.floor(room / brands.length)
  return `${plain}\n\n[Brand kits]\n${brands.map(brand => brandBrief(brand, each)).join('\n\n')}`
}

/** The text with each "@brand/..." replaced by the brand's name. */
export function plainBrandText(text: string, brands = listBrands()) {
  return text.replace(MENTION, (whole, space: string, a?: string, b?: string, c?: string) => {
    const brand = findBrand(a || b || c || '', brands)
    return brand ? `${space}${brand.name}` : whole
  })
}

/** The partly typed mention at the end of a draft ("@b", "@brand/", "@brand/br"), or null. */
export function partialBrandMention(text: string): { start: number; query: string } | null {
  const match = /(^|\s)(@[a-z -]{0,12}(?:\/[a-z0-9-]{0,40})?)$/i.exec(text)
  if (!match) return null
  const token = match[2]
  const [head, query = ''] = token.slice(1).split('/')
  const typed = head.toLowerCase().replace(/[_-]/g, ' ')
  const isBrand = token.includes('/') ? /^brand( ?assets?)?$/.test(typed.trim()) : 'brand asset'.startsWith(typed) || 'brand'.startsWith(typed)
  if (!isBrand || (!token.includes('/') && typed.length === 0)) return null
  return { start: text.length - token.length, query }
}

/** Replaces the partly typed mention with "@brand/<handle> ". */
export function completeBrandMention(text: string, handle: string) {
  const partial = partialBrandMention(text)
  const head = partial ? text.slice(0, partial.start) : `${text}${text && !/\s$/.test(text) ? ' ' : ''}`
  return `${head}@brand/${handle} `
}
