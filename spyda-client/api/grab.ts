import sharp from 'sharp';
import { requireUser, sendError, HttpError } from './_billing.js';
import { attr, fetchPublic, followLink, metaContent, websiteUrl } from './_brand-site.js';

/**
 * The Browser beside Elements: a link the person copied from Pinterest,
 * Dribbble, Behance or anywhere else comes back as pictures.
 *
 *   { action: 'look', url }  the pictures the page itself puts forward
 *   { action: 'take', url }  one picture's bytes, checked to be a picture
 *
 * Only public addresses are read (see _brand-site.ts), one page per request,
 * as any link preview does. A site that refuses is left alone.
 */

export const config = { maxDuration: 30 };

const MAX_PAGE = 2_500_000;
const MAX_PICTURE = 20 * 1024 * 1024;
/** Vercel will not send back more than 4.5 MB. */
const MAX_REPLY = 4_000_000;
const MOST = 40;

export type PagePicture = { url: string; name: string };

/** The biggest version named in a srcset. */
function largest(srcset: string) {
  let best = '', most = 0;
  for (const part of srcset.split(/,\s+/)) {
    const [url, size = '1x'] = part.trim().split(/\s+/);
    const value = parseFloat(size) || 1;
    if (url && value >= most) { most = value; best = url; }
  }
  return best;
}

/** The pictures on a page, its own cover first; icons, avatars and trackers are left out. */
export function picturesOnPage(html: string, base: URL): PagePicture[] {
  const found = new Map<string, PagePicture>();
  const add = (href: string, name: string) => {
    if (!href || /^(data|blob|javascript):/i.test(href) || found.size >= MOST) return;
    let url: URL;
    try { url = new URL(href, base); } catch { return; }
    if (!/^https?:$/.test(url.protocol) || /\.(svg|ico)$/i.test(url.pathname)) return;
    const key = url.href.split('?')[0];
    if (!found.has(key)) found.set(key, { url: url.href, name: name.replace(/\s+/g, ' ').trim().slice(0, 90) });
  };
  const title = metaContent(html, 'og:title') || /<title[^>]*>([^<]*)/i.exec(html)?.[1] || base.hostname;
  add(metaContent(html, 'og:image:secure_url') || metaContent(html, 'og:image'), title);
  add(metaContent(html, 'twitter:image') || metaContent(html, 'twitter:image:src'), title);
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const width = Number.parseInt(attr(tag, 'width'), 10), height = Number.parseInt(attr(tag, 'height'), 10);
    if ((width && width < 100) || (height && height < 100)) continue;
    if (/avatar|logo|icon|sprite|pixel|badge|emoji/i.test(`${attr(tag, 'class')} ${attr(tag, 'src')} ${attr(tag, 'alt')}`)) continue;
    add(largest(attr(tag, 'srcset') || attr(tag, 'data-srcset')) || attr(tag, 'data-src') || attr(tag, 'src'), attr(tag, 'alt') || title);
  }
  return [...found.values()];
}

/** Sites with an official address for a post's picture, for sharing it elsewhere. */
const OEMBED: Array<[RegExp, string]> = [
  [/^https:\/\/([a-z]+\.)?pinterest\.[a-z.]+\/pin\/\d/i, 'https://www.pinterest.com/oembed.json?url='],
  [/^https:\/\/((www|m)\.)?youtube\.com\/(watch|shorts)|^https:\/\/youtu\.be\//i, 'https://www.youtube.com/oembed?format=json&url='],
  [/^https:\/\/vimeo\.com\/\d/i, 'https://vimeo.com/api/oembed.json?url='],
  [/^https:\/\/(www\.)?tiktok\.com\/@/i, 'https://www.tiktok.com/oembed?url='],
];
export const oembedAddress = (url: string) => { const site = OEMBED.find(([match]) => match.test(url)); return site ? site[1] + encodeURIComponent(url) : null; };

/** The links phone apps copy are short ones: this is the post they stand for. */
const SHORT = /^(pin\.it|v[mt]\.tiktok\.com)$/i;
export async function postAddress(url: URL): Promise<URL> {
  if (!SHORT.test(url.hostname)) return tidyPin(url);
  return tidyPin(await followLink(url, at => Boolean(oembedAddress(at.href))).catch(() => url));
}
function tidyPin(url: URL): URL {
  // Shared pins carry who sent them; only the pin itself matters.
  const pin = /(^|\.)pinterest\.[a-z.]+$/i.test(url.hostname) ? /^\/pin\/(?:[^/]*--)?(\d+)/.exec(url.pathname)?.[1] : null;
  return pin ? new URL(`https://www.pinterest.com/pin/${pin}/`) : url;
}

async function officialPicture(url: string): Promise<PagePicture[]> {
  const address = oembedAddress(url);
  if (!address) return [];
  try {
    const { bytes } = await fetchPublic(new URL(address), 'application/json', 400_000);
    const post = JSON.parse(new TextDecoder().decode(bytes)) as { title?: string; thumbnail_url?: string };
    // Pinterest names a small copy; the pin's normal size is next to it.
    return post.thumbnail_url ? [{ url: post.thumbnail_url.replace(/(i\.pinimg\.com)\/\d+x\//, '$1/736x/'), name: String(post.title || 'Picture').replace(/\s+/g, ' ').trim().slice(0, 90) || 'Picture' }] : [];
  } catch { return []; }
}

/** Checks the bytes are a picture and makes them small enough to send. */
export async function readyPicture(bytes: Uint8Array): Promise<{ bytes: Buffer; type: string }> {
  try {
    const input = sharp(Buffer.from(bytes), { limitInputPixels: 60_000_000, pages: 1 });
    const { format, hasAlpha } = await input.metadata();
    if (!format || !['jpeg', 'png', 'webp', 'gif', 'heif', 'avif'].includes(format)) throw new Error('format');
    if ((format === 'jpeg' || format === 'png' || format === 'webp') && bytes.byteLength <= MAX_REPLY) return { bytes: Buffer.from(bytes), type: `image/${format}` };
    for (const [side, quality] of [[3000, 90], [2200, 84], [1600, 78]] as const) {
      const small = input.clone().rotate().resize(side, side, { fit: 'inside', withoutEnlargement: true });
      const out = await (hasAlpha ? small.webp({ quality }) : small.jpeg({ quality })).toBuffer();
      if (out.byteLength <= MAX_REPLY) return { bytes: out, type: hasAlpha ? 'image/webp' : 'image/jpeg' };
    }
  } catch { /* falls through */ }
  throw new HttpError(415, 'That link is not a picture Spyda can use.');
}

export default async function handler(req: any, res: any) {
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Use POST.' });
  try {
    await requireUser(req);
    const { action, url: raw } = req.body ?? {};
    const url = websiteUrl(String(raw ?? '').slice(0, 2000));
    if (action === 'take') {
      const { bytes } = await fetchPublic(url, 'image/webp,image/png,image/jpeg,image/*', MAX_PICTURE);
      const picture = await readyPicture(bytes);
      res.setHeader('Content-Type', picture.type);
      return res.status(200).end(picture.bytes);
    }
    if (action !== 'look') throw new HttpError(400, 'Unknown request.');
    const post = await postAddress(url);
    const site = post.hostname.replace(/^www\./, '');
    const official = await officialPicture(post.href);
    if (official.length) return res.status(200).json({ ok: true, site, pictures: official });
    let page: Awaited<ReturnType<typeof fetchPublic>>;
    try {
      page = await fetchPublic(post, 'text/html,application/xhtml+xml,image/*', MAX_PAGE);
    } catch (error) {
      if (error instanceof HttpError && error.status === 400) throw error;
      // Many design sites only answer people, not other sites.
      throw new HttpError(502, `${site} does not let Spyda read its links. Copy the picture itself, then press Paste.`);
    }
    const pictures = page.type.startsWith('image/')
      ? [{ url: page.url.href, name: decodeURIComponent(page.url.pathname.split('/').pop() || 'Picture').slice(0, 90) }]
      : picturesOnPage(new TextDecoder().decode(page.bytes), page.url);
    return res.status(200).json({ ok: true, site: page.url.hostname.replace(/^www\./, ''), pictures });
  } catch (error) {
    return sendError(res, error, 'That link could not be opened.');
  }
}
