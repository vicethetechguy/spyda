import { supabase } from './supabase'

/**
 * The Browser beside Elements. Pinterest, Dribbble, Behance and the like do
 * not let other sites show their pages inside them, so each opens as itself
 * (its app on a phone that has it) and the picture comes back by sharing it to
 * Spyda, pasting it, pasting its link, or dragging it over.
 */

export type DesignSite = { name: string; kind: 'design' | 'motion' | 'free'; color: string; ink?: string; mark: string; home: string; search?: string }

/** `%s` is where the search words go. */
export const DESIGN_SITES: DesignSite[] = [
  { name: 'Pinterest', kind: 'design', color: '#e60023', mark: 'P', home: 'https://www.pinterest.com/', search: 'https://www.pinterest.com/search/pins/?q=%s' },
  { name: 'Dribbble', kind: 'design', color: '#ea4c89', mark: 'Dr', home: 'https://dribbble.com/', search: 'https://dribbble.com/search/%s' },
  { name: 'Behance', kind: 'design', color: '#1769ff', mark: 'Bē', home: 'https://www.behance.net/', search: 'https://www.behance.net/search/projects?search=%s' },
  { name: 'Instagram', kind: 'design', color: '#c13584', mark: 'Ig', home: 'https://www.instagram.com/', search: 'https://www.instagram.com/explore/search/keyword/?q=%s' },
  { name: 'Designspiration', kind: 'design', color: '#d7373f', mark: 'Ds', home: 'https://www.designspiration.com/', search: 'https://www.designspiration.com/search/saves/?q=%s' },
  { name: 'Savee', kind: 'design', color: '#111111', mark: 'Sv', home: 'https://savee.it/', search: 'https://savee.it/search/?q=%s' },
  { name: 'Cosmos', kind: 'design', color: '#f4f1ea', ink: '#111', mark: 'Co', home: 'https://www.cosmos.so/' },
  { name: 'ArtStation', kind: 'design', color: '#13aff0', mark: 'As', home: 'https://www.artstation.com/', search: 'https://www.artstation.com/search?query=%s' },
  { name: 'DeviantArt', kind: 'design', color: '#05cc47', ink: '#06250f', mark: 'Da', home: 'https://www.deviantart.com/', search: 'https://www.deviantart.com/search?q=%s' },
  { name: 'Awwwards', kind: 'design', color: '#2f3437', mark: 'W.', home: 'https://www.awwwards.com/' },
  { name: 'Mobbin', kind: 'design', color: '#ffffff', ink: '#111', mark: 'Mo', home: 'https://mobbin.com/' },
  { name: 'Figma Community', kind: 'design', color: '#a259ff', mark: 'Fg', home: 'https://www.figma.com/community', search: 'https://www.figma.com/community/search?query=%s' },
  { name: '99designs', kind: 'design', color: '#fe5f50', mark: '99', home: 'https://99designs.com/discover' },
  { name: 'LottieFiles', kind: 'motion', color: '#00ddb3', ink: '#032b24', mark: 'Lo', home: 'https://lottiefiles.com/', search: 'https://lottiefiles.com/search?q=%s' },
  { name: 'Vimeo', kind: 'motion', color: '#1ab7ea', ink: '#04222c', mark: 'V', home: 'https://vimeo.com/', search: 'https://vimeo.com/search?q=%s' },
  { name: 'YouTube', kind: 'motion', color: '#ff0033', mark: 'Yt', home: 'https://www.youtube.com/', search: 'https://www.youtube.com/results?search_query=%s' },
  { name: 'TikTok', kind: 'motion', color: '#000000', mark: 'Tk', home: 'https://www.tiktok.com/', search: 'https://www.tiktok.com/search?q=%s' },
  { name: 'Motion Array', kind: 'motion', color: '#4a3aff', mark: 'Ma', home: 'https://motionarray.com/', search: 'https://motionarray.com/browse/?q=%s' },
  { name: 'Unsplash', kind: 'free', color: '#ffffff', ink: '#111', mark: 'Un', home: 'https://unsplash.com/', search: 'https://unsplash.com/s/photos/%s' },
  { name: 'Pexels', kind: 'free', color: '#05a081', mark: 'Px', home: 'https://www.pexels.com/', search: 'https://www.pexels.com/search/%s/' },
  { name: 'Pixabay', kind: 'free', color: '#1f2b37', mark: 'Pb', home: 'https://pixabay.com/', search: 'https://pixabay.com/images/search/%s/' },
  { name: 'Freepik', kind: 'free', color: '#1273eb', mark: 'Fk', home: 'https://www.freepik.com/', search: 'https://www.freepik.com/search?query=%s' },
  { name: 'unDraw', kind: 'free', color: '#6c63ff', mark: 'uD', home: 'https://undraw.co/illustrations' },
]

export const siteAddress = (site: DesignSite, words: string) => (words.trim() && site.search ? site.search.replace('%s', encodeURIComponent(words.trim())) : site.home)

/** The web address in what was typed, pasted or shared, or null for ordinary words. */
export function linkIn(text: string): string | null {
  const found = /https?:\/\/[^\s<>"']+/i.exec(text)?.[0]?.replace(/[),.;!]+$/, '')
  if (found) return found
  const bare = text.trim()
  return /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(\/\S*)?$/i.test(bare) ? `https://${bare}` : null
}

let beside: Window | null = null
/** Opens a site: its app or a new tab on phones, a window beside Spyda on computers. */
export function openSite(address: string) {
  if (window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 1024) { window.open(address, '_blank', 'noopener,noreferrer'); return }
  const width = Math.min(620, Math.round(screen.availWidth * 0.42)), height = Math.round(screen.availHeight * 0.92)
  const next = window.open('about:blank', 'spyda-browser', `popup,width=${width},height=${height},left=${screen.availWidth - width},top=${Math.round((screen.availHeight - height) / 2)}`)
  if (!next) { window.open(address, '_blank', 'noopener,noreferrer'); return }
  // The site must not be able to steer the Spyda page that opened it.
  next.opener = null
  next.location.href = address
  next.focus()
  beside = next
}
export const closeSite = () => { try { beside?.close() } catch { /* already gone */ } beside = null }

/** `thumb` is a lighter copy for the list. */
export type FoundPicture = { url: string; name: string; thumb?: string; credit?: string }

async function ask(action: 'look' | 'take', url: string) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  const response = await fetch('/api/grab', { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ action, url }) })
  if (response.ok) return response
  const reply = await response.json().catch(() => null) as { error?: string } | null
  throw new Error(reply?.error || 'That link could not be opened. Try copying the picture itself.')
}

export async function lookAtLink(url: string): Promise<{ site: string; pictures: FoundPicture[] }> {
  return (await ask('look', url)).json()
}

const fileFrom = (blob: Blob, name: string) => {
  const ext = blob.type.split('/')[1]?.replace('jpeg', 'jpg') || 'png'
  return new File([blob], `${name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) || 'Picture'}.${ext}`, { type: blob.type })
}

export async function takePicture(picture: FoundPicture): Promise<File> {
  // Straight from the site when it allows that, otherwise through Spyda.
  const direct = await fetch(picture.url, { referrerPolicy: 'no-referrer', credentials: 'omit' }).then(r => (r.ok ? r.blob() : null)).catch(() => null)
  const blob = direct && /^image\/(png|jpeg|webp)$/.test(direct.type) ? direct : await (await ask('take', picture.url)).blob()
  return fileFrom(blob, picture.name)
}

type CommonsPage = { index: number; title: string; imageinfo?: Array<{ url: string; thumburl?: string; mime: string; width: number; extmetadata?: Record<string, { value: string }> }> }
const plain = (html = '') => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()

export function commonsPictures(pages: CommonsPage[]) {
  return pages.sort((a, b) => a.index - b.index).flatMap(page => {
    const info = page.imageinfo?.[0]
    if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime)) return []
    const by = plain(info.extmetadata?.Artist?.value).slice(0, 50), license = plain(info.extmetadata?.LicenseShortName?.value)
    const url = info.thumburl ?? info.url
    return [{ url, thumb: url.replace('/1280px-', '/500px-'), name: page.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), credit: [by, license].filter(Boolean).join(' · ') }]
  })
}

/** Free-to-use pictures from Wikimedia Commons, shown right inside Spyda. */
export async function searchFreePictures(words: string, offset = 0): Promise<FoundPicture[]> {
  const params = new URLSearchParams({ action: 'query', format: 'json', formatversion: '2', origin: '*', generator: 'search', gsrsearch: `filetype:bitmap ${words}`, gsrnamespace: '6', gsrlimit: '24', gsroffset: String(offset), prop: 'imageinfo', iiprop: 'url|mime|size|extmetadata', iiextmetadatafilter: 'Artist|LicenseShortName', iiurlwidth: '1280' })
  const response = await fetch(`https://commons.wikimedia.org/w/api.php?${params}`)
  if (!response.ok) throw new Error('The search did not answer. Try again in a moment.')
  const reply = await response.json() as { query?: { pages?: CommonsPage[] } }
  return commonsPictures(reply.query?.pages ?? [])
}

export type Dropped = { files: File[]; link: string | null }
/** Pictures or a link in something pasted or dropped. A dragged web picture arrives as its address. */
export function droppedIn(data: DataTransfer): Dropped {
  const files = [...data.files].filter(file => file.type.startsWith('image/'))
  if (files.length) return { files, link: null }
  const picture = /<img\b[^>]*\ssrc="(https?:[^"]+)"/i.exec(data.getData('text/html'))?.[1]?.replace(/&amp;/g, '&')
  return { files, link: picture ?? linkIn(data.getData('text/uri-list') || data.getData('text/plain')) }
}

/** What the clipboard holds, after the person pressed Paste. */
export async function readClipboard(): Promise<Dropped> {
  for (const item of await navigator.clipboard.read()) {
    const type = item.types.find(name => /^image\/(png|jpeg|webp)$/.test(name))
    if (type) return { files: [fileFrom(await item.getType(type), 'Pasted picture')], link: null }
    if (item.types.includes('text/plain')) return { files: [], link: linkIn(await (await item.getType('text/plain')).text()) }
  }
  return { files: [], link: null }
}

/* ── shared from another app ─────────────────────────────────────── */

const SHARED = 'spyda-shared'
const LINK_KEY = 'spyda.sharedLink'

/** Takes what the service worker kept from the phone's Share menu. */
export async function collectShared(): Promise<Dropped> {
  const cache = await caches.open(SHARED)
  const files: File[] = []
  let link: string | null = null
  for (const request of await cache.keys()) {
    const response = await cache.match(request)
    if (!response) continue
    if (request.url.endsWith('/text')) link = linkIn(await response.text())
    else files.push(fileFrom(await response.blob(), decodeURIComponent(response.headers.get('x-name') || 'Shared picture')))
  }
  await caches.delete(SHARED)
  return { files, link }
}
export const keepSharedLink = (link: string) => { try { sessionStorage.setItem(LINK_KEY, link) } catch { /* private mode */ } }
export function takeSharedLink() {
  try { const link = sessionStorage.getItem(LINK_KEY); sessionStorage.removeItem(LINK_KEY); return link } catch { return null }
}
