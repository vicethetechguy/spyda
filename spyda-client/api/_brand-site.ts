import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { HttpError } from './_billing.js';

/**
 * Reads a brand's website for creative discovery: the home page and its
 * stylesheets, from which it pulls the facts Claude cannot see in a screenshot,
 * namely the exact colours (with their CSS variable names), the font families,
 * the logo, and the words the brand uses about itself. Claude turns these into
 * the brand brief (api/_motion-pipeline.ts, discovery).
 *
 * The address comes from the person, so the server only fetches public
 * http(s) pages: every hop's host must resolve to public addresses only, with
 * few redirects, a short timeout and capped sizes.
 */

const TIMEOUT_MS = 8000;
const MAX_HTML = 1_500_000;
const MAX_CSS = 400_000;
const MAX_LOGO = 600_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = 'Mozilla/5.0 (compatible; SpydaBrandReader/1.0; +https://spydadesign.xyz)';

export type SiteColor = { hex: string; count: number; names: string[] };
export type SiteFacts = {
  url: string;
  name: string;
  title: string;
  description: string;
  headings: string[];
  text: string;
  fonts: string[];
  googleFonts: string[];
  colors: SiteColor[];
  themeColor: string;
  logo?: { dataUrl: string; type: string; source: string };
};

/* ── where the server may go ─────────────────────────────────────── */

export function isPrivateAddress(address: string): boolean {
  const kind = isIP(address);
  if (kind === 4) {
    const [a, b] = address.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || (a === 192 && b === 0)
      || (a === 198 && (b === 18 || b === 19));
  }
  if (kind === 6) {
    const value = address.toLowerCase();
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(value);
    if (mapped) return isPrivateAddress(mapped[1]);
    return value === '::' || value === '::1' || /^f[cd]/.test(value) || /^fe[89ab]/.test(value) || /^ff/.test(value);
  }
  return true;
}

/** The address as a URL, if it is one the server may read. */
export function websiteUrl(raw: string): URL {
  let text = String(raw || '').trim();
  if (!text) throw new HttpError(400, 'Enter your website address.');
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = `https://${text}`;
  let url: URL;
  try { url = new URL(text); } catch { throw new HttpError(400, 'That website address does not look right.'); }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new HttpError(400, 'Use a website address starting with https://');
  if (url.username || url.password) throw new HttpError(400, 'That website address does not look right.');
  if (url.port && url.port !== '80' && url.port !== '443') throw new HttpError(400, 'Use the website\'s normal address, without a port.');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal') || !host.includes('.') && !isIP(host)) {
    throw new HttpError(400, 'Spyda can only read public websites.');
  }
  if (isIP(host) && isPrivateAddress(host)) throw new HttpError(400, 'Spyda can only read public websites.');
  url.hash = '';
  return url;
}

async function checkHost(url: URL) {
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host)) {
    if (isPrivateAddress(host)) throw new HttpError(400, 'Spyda can only read public websites.');
    return;
  }
  let addresses: Array<{ address: string }>;
  try { addresses = await lookup(host, { all: true }); } catch { throw new HttpError(400, `Spyda could not find ${host}. Check the address.`); }
  if (!addresses.length || addresses.some(item => isPrivateAddress(item.address))) {
    throw new HttpError(400, 'Spyda can only read public websites.');
  }
}

/** Fetches a public URL, following up to three redirects, each checked again. */
export async function fetchPublic(start: URL, accept: string, maxBytes: number) {
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    url = websiteUrl(url.href);
    await checkHost(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let response: Response;
    try {
      response = await fetch(url, { redirect: 'manual', signal: controller.signal, headers: { 'User-Agent': USER_AGENT, Accept: accept } });
    } catch {
      clearTimeout(timer);
      throw new HttpError(502, `Spyda could not open ${url.hostname}. Check the address, or try again.`);
    }
    if (response.status >= 300 && response.status < 400 && response.headers.get('location')) {
      clearTimeout(timer);
      url = new URL(response.headers.get('location')!, url);
      continue;
    }
    try {
      if (!response.ok) throw new HttpError(502, `${url.hostname} answered with an error (${response.status}).`);
      const declared = Number(response.headers.get('content-length') || 0);
      if (declared > maxBytes) throw new HttpError(502, `${url.hostname} sent a page too large to read.`);
      const bytes = await readCapped(response, maxBytes);
      return { url, bytes, type: (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase() };
    } finally {
      clearTimeout(timer);
    }
  }
  throw new HttpError(502, 'The website redirected too many times.');
}

/** Where a short link leads, without reading any page: each hop is checked like fetchPublic's. */
export async function followLink(start: URL, arrived: (url: URL) => boolean): Promise<URL> {
  let url = start;
  for (let hop = 0; hop < 5 && !arrived(url); hop += 1) {
    url = websiteUrl(url.href);
    await checkHost(url);
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'User-Agent': USER_AGENT } });
    await response.body?.cancel().catch(() => {});
    const next = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null;
    if (!next) break;
    url = new URL(next, url);
  }
  return url;
}

async function readCapped(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) { await reader.cancel().catch(() => {}); break; }
    chunks.push(value);
  }
  const out = new Uint8Array(Math.min(size, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const piece = chunk.subarray(0, Math.max(0, out.length - offset));
    out.set(piece, offset);
    offset += piece.length;
  }
  return out;
}

/* ── reading the page ────────────────────────────────────────────── */

const decodeEntities = (value: string) => value
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)));
const squash = (value: string) => decodeEntities(value).replace(/\s+/g, ' ').trim();

export function attr(tag: string, name: string) {
  const match = new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return match ? decodeEntities(match[2] ?? match[3] ?? match[4] ?? '').trim() : '';
}

export function metaContent(html: string, key: string) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    if ((attr(tag, 'name') || attr(tag, 'property')).toLowerCase() === key) return attr(tag, 'content');
  }
  return '';
}

/** Visible words: scripts, styles and tags removed. */
export function pageText(html: string, max = 9000) {
  return squash(html
    .replace(/<(script|style|noscript|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|section|br|tr)>/gi, '. ')
    .replace(/<[^>]+>/g, ' ')).slice(0, max);
}

const GENERIC_FONTS = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-sans-serif', 'ui-serif', 'ui-monospace', 'ui-rounded',
  '-apple-system', 'blinkmacsystemfont', 'segoe ui', 'roboto', 'helvetica neue', 'helvetica', 'arial', 'noto sans', 'sans',
  'apple color emoji', 'segoe ui emoji', 'segoe ui symbol', 'noto color emoji', 'emoji', 'math', 'fangsong', 'inherit', 'initial',
  'unset', 'revert', 'var', 'times new roman', 'times', 'courier new', 'courier', 'georgia', 'verdana', 'tahoma', 'menlo', 'monaco', 'consolas',
  'liberation mono', 'sfmono-regular', 'icons', 'fontawesome', 'font awesome 5 free', 'font awesome 6 free', 'material icons', 'material symbols outlined',
]);

const cleanFamily = (value: string) => value.trim().replace(/^['"]|['"]$/g, '').replace(/\\/g, '').trim();
const isRealFont = (family: string) => family.length > 1 && family.length < 60 && !GENERIC_FONTS.has(family.toLowerCase())
  && !/^var\(|^__|fallback|icon|glyph|awesome|^\d/i.test(family);

/** Font families by how much the CSS uses them; Google Fonts and @font-face first. */
export function extractFonts(css: string, googleFonts: string[]) {
  const counts = new Map<string, number>();
  const add = (family: string, weight: number) => {
    const clean = cleanFamily(family);
    if (!isRealFont(clean)) return;
    const key = [...counts.keys()].find(name => name.toLowerCase() === clean.toLowerCase()) ?? clean;
    counts.set(key, (counts.get(key) ?? 0) + weight);
  };
  for (const family of googleFonts) add(family, 50);
  for (const match of css.matchAll(/@font-face\s*{[^}]*?font-family\s*:\s*([^;}]+)/gi)) add(match[1], 5);
  for (const match of css.matchAll(/font-family\s*:\s*([^;}{]+)/gi)) add(match[1].split(',')[0], 1);
  for (const match of css.matchAll(/(?:^|[;{\s])font\s*:[^;}{]*?\d(?:px|rem|em|%|pt)[^;}{,]*?\s(['"]?[A-Za-z][^,;}{]*)/gi)) add(match[1], 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name).slice(0, 6);
}

/** Google Fonts families named in <link> or @import URLs. */
export function googleFontFamilies(source: string) {
  const families = new Set<string>();
  for (const match of source.matchAll(/fonts\.googleapis\.com\/css2?\?([^"')\s>]+)/gi)) {
    const query = decodeEntities(match[1]);
    for (const part of query.split('&')) {
      const [key, value = ''] = part.split('=');
      if (key !== 'family') continue;
      for (const family of decodeURIComponent(value.replace(/\+/g, ' ')).split('|')) {
        const name = family.split(':')[0].trim();
        if (name) families.add(name);
      }
    }
  }
  return [...families].slice(0, 8);
}

function toHex(value: string): string | null {
  const text = value.trim().toLowerCase();
  let match = /^#([0-9a-f]{3,8})$/.exec(text);
  if (match) {
    let hex = match[1];
    if (hex.length === 3 || hex.length === 4) hex = hex.slice(0, 3).split('').map(ch => ch + ch).join('');
    else if (hex.length === 8) {
      if (parseInt(hex.slice(6), 16) < 128) return null;
      hex = hex.slice(0, 6);
    } else if (hex.length !== 6) return null;
    return `#${hex}`;
  }
  match = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(text);
  if (match) {
    const alpha = match[4] ? (match[4].endsWith('%') ? Number(match[4].slice(0, -1)) / 100 : Number(match[4])) : 1;
    if (alpha < 0.5) return null;
    return `#${[match[1], match[2], match[3]].map(n => Math.min(255, Number(n)).toString(16).padStart(2, '0')).join('')}`;
  }
  return null;
}

/** Colours by use, each with the CSS custom properties that name it (--primary, --brand ...). */
export function extractColors(css: string): SiteColor[] {
  const colors = new Map<string, SiteColor>();
  const add = (hex: string | null, weight: number, name?: string) => {
    if (!hex) return;
    const entry = colors.get(hex) ?? { hex, count: 0, names: [] };
    entry.count += weight;
    if (name && entry.names.length < 4 && !entry.names.includes(name)) entry.names.push(name);
    colors.set(hex, entry);
  };
  for (const match of css.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{3,8}\b|rgba?\([^)]*\))/gi)) {
    const named = /brand|primary|accent|secondary|main|theme|highlight|cta/i.test(match[1]);
    add(toHex(match[2]), named ? 12 : 3, match[1]);
  }
  for (const match of css.matchAll(/#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/gi)) add(toHex(match[0]), 1);
  return [...colors.values()].sort((a, b) => b.count - a.count).slice(0, 14);
}

function logoCandidates(html: string, base: URL) {
  const found: Array<{ url: string; source: string; score: number }> = [];
  const push = (href: string, source: string, score: number) => {
    if (!href || href.startsWith('data:')) return;
    try { found.push({ url: new URL(href, base).href, source, score }); } catch { /* bad URL */ }
  };
  for (const tag of html.match(/<img\b[^>]*>/gi) ?? []) {
    const hints = `${attr(tag, 'src')} ${attr(tag, 'alt')} ${attr(tag, 'class')} ${attr(tag, 'id')}`;
    if (/logo|brand/i.test(hints)) push(attr(tag, 'src') || attr(tag, 'data-src'), 'logo on the page', /logo/i.test(attr(tag, 'src')) ? 10 : 8);
  }
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    const rel = attr(tag, 'rel').toLowerCase();
    if (rel.includes('apple-touch-icon')) push(attr(tag, 'href'), 'app icon', 6);
    else if (/\bicon\b/.test(rel)) push(attr(tag, 'href'), 'site icon', /\.svg|192|256|512/i.test(attr(tag, 'href')) ? 5 : 3);
  }
  push(metaContent(html, 'og:logo'), 'logo', 9);
  return found.sort((a, b) => b.score - a.score).slice(0, 4);
}

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml']);

async function readLogo(html: string, base: URL): Promise<SiteFacts['logo']> {
  for (const candidate of logoCandidates(html, base)) {
    try {
      const { bytes, type } = await fetchPublic(new URL(candidate.url), 'image/*', MAX_LOGO);
      if (!IMAGE_TYPES.has(type) || bytes.byteLength < 200 || bytes.byteLength >= MAX_LOGO) continue;
      return { dataUrl: `data:${type};base64,${Buffer.from(bytes).toString('base64')}`, type, source: candidate.source };
    } catch { /* try the next */ }
  }
  return undefined;
}

/** Reads the home page and up to four stylesheets of a public website. */
export async function readWebsite(raw: string): Promise<SiteFacts> {
  const page = await fetchPublic(websiteUrl(raw), 'text/html,application/xhtml+xml', MAX_HTML);
  if (page.type && !/html|xml|text\/plain/.test(page.type)) throw new HttpError(400, 'That address is not a web page.');
  const html = new TextDecoder().decode(page.bytes);
  const base = page.url;

  const sheetUrls: string[] = [];
  for (const tag of html.match(/<link\b[^>]*>/gi) ?? []) {
    if (!/stylesheet/i.test(attr(tag, 'rel')) || /fonts\.googleapis\.com/i.test(attr(tag, 'href'))) continue;
    try { sheetUrls.push(new URL(attr(tag, 'href'), base).href); } catch { /* bad URL */ }
  }
  const inline = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(match => match[1]).join('\n');
  const styleAttrs = [...html.matchAll(/\sstyle\s*=\s*"([^"]*)"/gi)].map(match => `x{${match[1]}}`).join('\n');
  const sheets = await Promise.all(sheetUrls.slice(0, 4).map(async href => {
    try { return new TextDecoder().decode((await fetchPublic(new URL(href), 'text/css,*/*', MAX_CSS)).bytes); } catch { return ''; }
  }));
  const css = [inline, styleAttrs, ...sheets].join('\n');
  const googleFonts = googleFontFamilies(`${html}\n${css}`);

  const title = squash(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '').slice(0, 200);
  const headings = [...html.matchAll(/<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1>/gi)]
    .map(match => squash(match[2].replace(/<[^>]+>/g, ' ')))
    .filter(Boolean).slice(0, 14).map(text => text.slice(0, 160));

  return {
    url: base.href,
    name: (metaContent(html, 'og:site_name') || metaContent(html, 'application-name') || title.split(/[|\-–—:]/)[0] || base.hostname).trim().slice(0, 80),
    title,
    description: (metaContent(html, 'description') || metaContent(html, 'og:description')).slice(0, 400),
    headings,
    text: pageText(html),
    fonts: extractFonts(css, googleFonts),
    googleFonts,
    colors: extractColors(css),
    themeColor: toHex(metaContent(html, 'theme-color')) ?? '',
    logo: await readLogo(html, base),
  };
}

/** The facts as text for Claude (the logo goes separately, as a picture). */
export function siteFactsText(site: SiteFacts) {
  return [
    `Website: ${site.url}`,
    `Name: ${site.name}`,
    site.title && `Page title: ${site.title}`,
    site.description && `Description: ${site.description}`,
    site.themeColor && `Theme colour: ${site.themeColor}`,
    `Colours used in its CSS, most used first (with the CSS variables that name them): ${site.colors.map(color => `${color.hex} x${color.count}${color.names.length ? ` (${color.names.join(', ')})` : ''}`).join('; ') || '(none found)'}`,
    `Font families in its CSS, most used first: ${site.fonts.join(', ') || '(none found)'}`,
    site.googleFonts.length ? `Loaded from Google Fonts: ${site.googleFonts.join(', ')}` : '',
    site.headings.length ? `Headings: ${site.headings.join(' / ')}` : '',
    `Page text:\n${site.text}`,
  ].filter(Boolean).join('\n');
}
