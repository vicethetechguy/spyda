import type { BetaTrack } from './beta'

/** The post a new tester shares on X, and what the browser can do to put the flyer on it. */

export const FLYER_URL = '/assets/spyda-beta-flyer.jpg'

/** Free X accounts get 280 characters. */
export const X_LIMIT = 280
/** X counts any link as 23 characters, and emoji and most non-Latin letters as 2. */
export function xLength(text: string) {
  let count = 0
  for (const char of text.replace(/https?:\/\/\S+/g, 'x'.repeat(23)).normalize('NFC')) {
    const code = char.codePointAt(0) ?? 0
    count += code <= 4351 || (code >= 8192 && code <= 8205) || (code >= 8208 && code <= 8223) || (code >= 8242 && code <= 8247) ? 1 : 2
  }
  return count
}

const TESTING: Record<BetaTrack, { what: string; how: string }> = {
  graphics: { what: 'Graphic Design', how: 'Flyers, posters and social posts' },
  motion: { what: 'Motion Design', how: 'Still designs brought to life' },
  video: { what: 'Video Editing', how: 'AI cuts, captions and fast exports' },
}

export function postText(track: BetaTrack, link: string) {
  const { what, how } = TESTING[track]
  return `I just joined Spyda to test out ${what} in the @spydadesign beta program 💚\n\n${how}, all in one place, and I get to try it before everyone else.\n\nThe next round is open. Join here:\n${link}`
}

export const xPostUrl = (text: string) => `https://x.com/intent/post?text=${encodeURIComponent(text)}`

const POST_LINK = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15}|i\/web)\/status(?:es)?\/[0-9]{5,25}(?:[/?#].*)?$/i
/** What is wrong with a pasted post link, or null when it is fine. The database checks the same. */
export function postLinkProblem(link: string, handle: string): string | null {
  const from = POST_LINK.exec(link.trim())?.[1]
  if (!from) return 'That is not a link to a post on X. Open your post, tap Share, then Copy link.'
  if (/^i(\/web)?$/i.test(from) || from.toLowerCase() === handle.toLowerCase()) return null
  return `That post is from @${from}, but you joined as @${handle}.`
}

/** Phones can hand the flyer and the text to the X app together. */
export function canShareFlyer(flyer: Blob | null) {
  if (!flyer || !window.matchMedia('(pointer: coarse)').matches || typeof navigator.canShare !== 'function') return false
  return navigator.canShare({ files: [flyerFile(flyer)] })
}
export const flyerFile = (flyer: Blob) => new File([flyer], 'spyda-beta.jpg', { type: 'image/jpeg' })

/** Browsers only copy pictures as PNG. */
export async function flyerPng(flyer: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(flyer)
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The flyer could not be copied.')), 'image/png'))
}
