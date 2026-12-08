/**
 * Word, Excel and PowerPoint files in and out of Spyda Drive.
 *
 * Office files are zip folders of XML. Imports read the parts Spyda can show
 * (text, styles, tables, pictures, formulas, slide boxes) and turn them into
 * a Doc, a Sheet or Studio slides; exports write the same parts back out, so
 * the files open in Word, Excel, Google Docs and Numbers.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { sanitizeHtml, escapeHtml } from './sanitize'
import {
  Evaluator, addr, isErrorValue, makeSheet, parseAddr, shiftFormula, usedCols, usedRows,
  type CellStyle, type NumFmt, type Sheet, type Workbook,
} from './sheet-engine'
import { makeElement, makePage, newStudioId, SIZES, type StudioDoc, type StudioElement } from '../studio/model'
import { putAsset, assetIdToRef } from '../asset-store'

type Files = Record<string, Uint8Array>

const xml = (text: string) => new DOMParser().parseFromString(text, 'application/xml')
const read = (files: Files, path: string) => (files[path] ? strFromU8(files[path]) : null)
const readXml = (files: Files, path: string) => { const text = read(files, path); return text ? xml(text) : null }

/** Direct children with a local name (namespace prefixes vary between apps). */
const kids = (el: Element | Document | null | undefined, name: string) => (el ? [...el.childNodes].filter((node): node is Element => node.nodeType === 1 && (node as Element).localName === name) : [])
const kid = (el: Element | Document | null | undefined, name: string) => kids(el, name)[0] ?? null
const all = (el: Element | Document | null | undefined, name: string) => (el ? [...el.getElementsByTagNameNS('*', name)] : [])
/** An attribute by local name, whatever its prefix. */
function attr(el: Element | null | undefined, name: string) {
  if (!el) return null
  for (const item of [...el.attributes]) if (item.localName === name) return item.value
  return null
}

const esc = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
// Characters XML 1.0 does not allow.
// eslint-disable-next-line no-control-regex
const xmlSafe = (text: string) => esc(text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''))

function relsFor(files: Files, partPath: string) {
  const dir = partPath.slice(0, partPath.lastIndexOf('/') + 1)
  const name = partPath.slice(partPath.lastIndexOf('/') + 1)
  const doc = readXml(files, `${dir}_rels/${name}.rels`)
  const map = new Map<string, { target: string; external: boolean; type: string }>()
  for (const rel of all(doc, 'Relationship')) {
    const target = rel.getAttribute('Target') ?? ''
    const external = rel.getAttribute('TargetMode') === 'External'
    map.set(rel.getAttribute('Id') ?? '', { target: external ? target : resolvePath(dir, target), external, type: rel.getAttribute('Type') ?? '' })
  }
  return map
}

function resolvePath(dir: string, target: string) {
  if (target.startsWith('/')) return target.slice(1)
  const parts = (dir + target).split('/')
  const out: string[] = []
  for (const part of parts) { if (part === '..') out.pop(); else if (part !== '.') out.push(part) }
  return out.join('/')
}

const MEDIA_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' }
const mediaType = (path: string) => MEDIA_TYPES[path.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream'

function toBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

function fromBase64(text: string) {
  const binary = atob(text)
  const out = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

export function unzipOffice(buffer: ArrayBuffer) {
  try {
    return unzipSync(new Uint8Array(buffer))
  } catch {
    throw new Error('This file is not a valid Office file, or it is protected with a password.')
  }
}

/* ══ Word (.docx) → HTML ═════════════════════════════════════════════ */

const HIGHLIGHT: Record<string, string> = { yellow: '#fff59d', green: '#b9f6ca', cyan: '#a7ffeb', magenta: '#f8bbd0', blue: '#90caf9', red: '#ef9a9a', darkBlue: '#5c6bc0', darkCyan: '#4db6ac', darkGreen: '#81c784', darkMagenta: '#ba68c8', darkRed: '#e57373', darkYellow: '#fff176', darkGray: '#9e9e9e', lightGray: '#e0e0e0', black: '#000000', white: '#ffffff' }

export function docxToHtml(buffer: ArrayBuffer) {
  const files = unzipOffice(buffer)
  const main = 'word/document.xml'
  const doc = readXml(files, main)
  if (!doc) throw new Error('This Word file has no document inside.')
  const rels = relsFor(files, main)

  // Style ids to readable names ("Heading1" may be called "heading 1" or translated).
  const styleNames = new Map<string, string>()
  for (const style of all(readXml(files, 'word/styles.xml'), 'style')) {
    const id = attr(style, 'styleId')
    const name = attr(kid(style, 'name'), 'val')
    if (id) styleNames.set(id, (name ?? id).toLowerCase())
  }

  // Which numbered lists are bullets.
  const numbering = readXml(files, 'word/numbering.xml')
  const abstractFormats = new Map<string, string[]>()
  for (const abs of all(numbering, 'abstractNum')) {
    const formats: string[] = []
    for (const lvl of kids(abs, 'lvl')) formats[Number(attr(lvl, 'ilvl') ?? 0)] = attr(kid(lvl, 'numFmt'), 'val') ?? 'decimal'
    abstractFormats.set(attr(abs, 'abstractNumId') ?? '', formats)
  }
  const numFormats = new Map<string, string[]>()
  for (const num of kids(kid(numbering, 'numbering'), 'num')) numFormats.set(attr(num, 'numId') ?? '', abstractFormats.get(attr(kid(num, 'abstractNumId'), 'val') ?? '') ?? [])

  const image = (blip: Element | null, extent: Element | null) => {
    const id = attr(blip, 'embed')
    const rel = id ? rels.get(id) : null
    if (!rel || rel.external || !files[rel.target]) return ''
    const type = mediaType(rel.target)
    if (!type.startsWith('image/') || type === 'image/svg+xml') return ''
    const cx = Number(attr(extent, 'cx') ?? 0), cy = Number(attr(extent, 'cy') ?? 0)
    const width = cx ? Math.round(cx / 9525) : 0
    const height = cy ? Math.round(cy / 9525) : 0
    return `<img src="data:${type};base64,${toBase64(files[rel.target])}"${width ? ` width="${width}"` : ''}${height ? ` height="${height}"` : ''}>`
  }

  const runHtml = (run: Element) => {
    const props = kid(run, 'rPr')
    let text = ''
    for (const node of [...run.childNodes] as Element[]) {
      if (node.nodeType !== 1) continue
      switch (node.localName) {
        case 't': text += escapeHtml(node.textContent ?? ''); break
        case 'tab': text += '&emsp;'; break
        case 'br': case 'cr': text += '<br>'; break
        case 'noBreakHyphen': text += '‑'; break
        case 'drawing': text += image(all(node, 'blip')[0] ?? null, all(node, 'extent')[0] ?? null); break
        case 'pict': text += image(all(node, 'imagedata')[0] ?? null, null); break
      }
    }
    if (!text || !props) return text
    const on = (name: string) => { const el = kid(props, name); if (!el) return false; const val = attr(el, 'val'); return val !== '0' && val !== 'false' && val !== 'none' }
    const styles: string[] = []
    const color = attr(kid(props, 'color'), 'val')
    if (color && color !== 'auto' && /^[0-9a-f]{6}$/i.test(color)) styles.push(`color: #${color}`)
    const highlight = attr(kid(props, 'highlight'), 'val')
    const shade = attr(kid(props, 'shd'), 'fill')
    if (highlight && HIGHLIGHT[highlight]) styles.push(`background-color: ${HIGHLIGHT[highlight]}`)
    else if (shade && /^[0-9a-f]{6}$/i.test(shade)) styles.push(`background-color: #${shade}`)
    const size = Number(attr(kid(props, 'sz'), 'val') ?? 0)
    if (size) styles.push(`font-size: ${size / 2}pt`)
    const font = attr(kid(props, 'rFonts'), 'ascii')
    if (font) styles.push(`font-family: ${font.replace(/[;"<>]/g, '')}`)
    if (styles.length) text = `<span style="${styles.join('; ')}">${text}</span>`
    if (on('b')) text = `<strong>${text}</strong>`
    if (on('i')) text = `<em>${text}</em>`
    if (on('u')) text = `<u>${text}</u>`
    if (on('strike') || on('dstrike')) text = `<s>${text}</s>`
    const vert = attr(kid(props, 'vertAlign'), 'val')
    if (vert === 'superscript') text = `<sup>${text}</sup>`
    if (vert === 'subscript') text = `<sub>${text}</sub>`
    return text
  }

  const inlineHtml = (para: Element): string => {
    let out = ''
    for (const node of [...para.childNodes] as Element[]) {
      if (node.nodeType !== 1) continue
      if (node.localName === 'r') out += runHtml(node)
      else if (node.localName === 'hyperlink') {
        const rel = rels.get(attr(node, 'id') ?? '')
        const inner = kids(node, 'r').map(runHtml).join('')
        out += rel?.external ? `<a href="${escapeHtml(rel.target)}">${inner}</a>` : inner
      } else if (['ins', 'smartTag', 'sdt', 'sdtContent', 'fldSimple', 'customXml'].includes(node.localName)) out += inlineHtml(node)
    }
    return out
  }

  type ListItem = { level: number; ordered: boolean; html: string }
  const out: string[] = []
  let list: ListItem[] = []

  const flushList = () => {
    if (!list.length) return
    let html = ''
    const stack: Array<'ul' | 'ol'> = []
    for (const item of list) {
      const tag = item.ordered ? 'ol' : 'ul'
      while (stack.length > item.level + 1) html += `</li></${stack.pop()}>`
      // A bulleted list followed by a numbered one at the same level is two lists.
      if (stack.length === item.level + 1 && stack[item.level] !== tag) html += `</li></${stack.pop()}>`
      if (stack.length === item.level + 1) html += '</li>'
      while (stack.length < item.level + 1) { stack.push(tag); html += `<${tag}>` }
      html += `<li>${item.html || '<br>'}`
    }
    while (stack.length) html += `</li></${stack.pop()}>`
    out.push(html)
    list = []
  }

  const paragraph = (para: Element) => {
    const props = kid(para, 'pPr')
    const styleId = attr(kid(props, 'pStyle'), 'val') ?? ''
    const style = styleNames.get(styleId) ?? styleId.toLowerCase()
    const content = inlineHtml(para)
    const numPr = kid(props, 'numPr')
    const numId = attr(kid(numPr, 'numId'), 'val')
    if (numPr && numId && numId !== '0') {
      const level = Number(attr(kid(numPr, 'ilvl'), 'val') ?? 0)
      list.push({ level: Math.min(level, 5), ordered: (numFormats.get(numId)?.[level] ?? 'bullet') !== 'bullet', html: content })
      return
    }
    if (/list (bullet|number)/.test(style)) { list.push({ level: 0, ordered: style.includes('number'), html: content }); return }
    flushList()
    const jc = attr(kid(props, 'jc'), 'val')
    const align = jc === 'center' ? 'center' : jc === 'right' || jc === 'end' ? 'right' : jc === 'both' || jc === 'distribute' ? 'justify' : ''
    const alignAttr = align ? ` style="text-align: ${align}"` : ''
    const heading = /^(heading|überschrift|titre|título|kop)\s*(\d)/.exec(style)
    let tag = 'p'
    if (style === 'title') tag = 'h1'
    else if (style === 'subtitle') tag = 'h3'
    else if (heading) tag = `h${Math.min(3, Number(heading[2]))}`
    else if (/quote/.test(style)) tag = 'blockquote'
    out.push(`<${tag}${alignAttr}>${content || '<br>'}</${tag}>`)
  }

  const table = (tbl: Element) => {
    flushList()
    const rows = kids(tbl, 'tr').map(tr => `<tr>${kids(tr, 'tc').map(tc => {
      const span = Number(attr(kid(kid(tc, 'tcPr'), 'gridSpan'), 'val') ?? 1)
      const inner = kids(tc, 'p').map(p => inlineHtml(p)).filter(Boolean).join('<br>')
      return `<td${span > 1 ? ` colspan="${span}"` : ''}>${inner || '<br>'}</td>`
    }).join('')}</tr>`).join('')
    out.push(`<table><tbody>${rows}</tbody></table>`)
  }

  const body = kid(kid(doc, 'document'), 'body')
  const walk = (parent: Element | null) => {
    if (!parent) return
    for (const node of [...parent.childNodes] as Element[]) {
      if (node.nodeType !== 1) continue
      if (node.localName === 'p') paragraph(node)
      else if (node.localName === 'tbl') table(node)
      else if (node.localName === 'sdt') walk(kid(node, 'sdtContent'))
    }
  }
  walk(body)
  flushList()
  return sanitizeHtml(out.join(''))
}

/* ══ HTML → Word (.docx) ═════════════════════════════════════════════ */

type RunFormat = { b?: boolean; i?: boolean; u?: boolean; s?: boolean; color?: string; fill?: string; size?: number; font?: string; sup?: boolean; sub?: boolean; code?: boolean; link?: string }

function cssColor(value: string | null | undefined) {
  if (!value) return null
  const text = value.trim().toLowerCase()
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/.exec(text)
  if (hex) return hex[1].length === 3 ? hex[1].split('').map(c => c + c).join('').toUpperCase() : hex[1].toUpperCase()
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(text)
  if (rgb) { if (rgb[4] !== undefined && Number(rgb[4]) === 0) return null; return [rgb[1], rgb[2], rgb[3]].map(n => Number(n).toString(16).padStart(2, '0')).join('').toUpperCase() }
  return null
}

function fontSizePt(value: string | null | undefined) {
  if (!value) return undefined
  const match = /^([\d.]+)(px|pt|em|rem)?$/.exec(value.trim())
  if (!match) return undefined
  const n = Number(match[1])
  const unit = match[2] ?? 'px'
  return unit === 'pt' ? n : unit === 'px' ? n * 0.75 : n * 11
}

async function imageSize(src: string): Promise<{ width: number; height: number } | null> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => resolve(null)
    img.src = src
  })
}

const DOCX_STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="400" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="40"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="360" w:after="120"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="80"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="28"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/><w:pBdr><w:left w:val="single" w:sz="18" w:space="12" w:color="9DFAB0"/></w:pBdr></w:pPr><w:rPr><w:i/><w:color w:val="555555"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/><w:pPr><w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/><w:spacing w:after="0"/></w:pPr><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="40"/></w:pPr></w:style>
<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="1A73E8"/><w:u w:val="single"/></w:rPr></w:style>
<w:style w:type="table" w:styleId="TableGrid"><w:name w:val="Table Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="BFBFBF"/><w:left w:val="single" w:sz="4" w:color="BFBFBF"/><w:bottom w:val="single" w:sz="4" w:color="BFBFBF"/><w:right w:val="single" w:sz="4" w:color="BFBFBF"/><w:insideH w:val="single" w:sz="4" w:color="BFBFBF"/><w:insideV w:val="single" w:sz="4" w:color="BFBFBF"/></w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`

function numberingXml() {
  const levels = (format: 'bullet' | 'decimal') => Array.from({ length: 6 }, (_, level) => {
    const bullets = ['•', '◦', '▪']
    const text = format === 'bullet' ? bullets[level % 3] : `%${level + 1}.`
    const fmt = format === 'bullet' ? 'bullet' : ['decimal', 'lowerLetter', 'lowerRoman'][level % 3]
    return `<w:lvl w:ilvl="${level}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${text}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 * (level + 1)}" w:hanging="360"/></w:pPr></w:lvl>`
  }).join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>${levels('bullet')}</w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="hybridMultilevel"/>${levels('decimal')}</w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>
<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`
}

export async function htmlToDocx(html: string, title = 'Document') {
  const root = new DOMParser().parseFromString(`<body>${html}`, 'text/html').body
  const media: Array<{ name: string; data: Uint8Array; type: string }> = []
  const links: string[] = []
  const rels: string[] = []
  let drawingId = 1

  const runXml = (text: string, format: RunFormat) => {
    const props: string[] = []
    if (format.code) props.push('<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/>')
    else if (format.font) props.push(`<w:rFonts w:ascii="${xmlSafe(format.font)}" w:hAnsi="${xmlSafe(format.font)}"/>`)
    if (format.b) props.push('<w:b/>')
    if (format.i) props.push('<w:i/>')
    if (format.s) props.push('<w:strike/>')
    if (format.link) props.push('<w:rStyle w:val="Hyperlink"/>')
    if (format.color) props.push(`<w:color w:val="${format.color}"/>`)
    if (format.size) props.push(`<w:sz w:val="${Math.round(format.size * 2)}"/>`)
    if (format.u || format.link) props.push('<w:u w:val="single"/>')
    if (format.fill) props.push(`<w:shd w:val="clear" w:color="auto" w:fill="${format.fill}"/>`)
    if (format.sup) props.push('<w:vertAlign w:val="superscript"/>')
    if (format.sub) props.push('<w:vertAlign w:val="subscript"/>')
    // Word wants rStyle first inside rPr.
    props.sort((a, b) => Number(b.startsWith('<w:rStyle')) - Number(a.startsWith('<w:rStyle')))
    const rPr = props.length ? `<w:rPr>${props.join('')}</w:rPr>` : ''
    return text.split('\t').map((part, index) => `${index ? `<w:r>${rPr}<w:tab/></w:r>` : ''}${part ? `<w:r>${rPr}<w:t xml:space="preserve">${xmlSafe(part)}</w:t></w:r>` : ''}`).join('')
  }

  const imageXml = async (img: HTMLImageElement) => {
    const src = img.getAttribute('src') ?? ''
    const match = /^data:image\/(png|jpe?g|gif);base64,(.+)$/i.exec(src)
    let data: Uint8Array | null = null
    let ext = 'png'
    if (match) { data = fromBase64(match[2]); ext = match[1].toLowerCase().replace('jpeg', 'jpg') }
    else if (/^(blob:|https?:)/.test(src)) {
      try {
        const blob = await (await fetch(src)).blob()
        if (/image\/(png|jpe?g|gif)/.test(blob.type)) { data = new Uint8Array(await blob.arrayBuffer()); ext = blob.type.split('/')[1].replace('jpeg', 'jpg') }
      } catch { data = null }
    }
    if (!data) return ''
    const natural = await imageSize(src)
    let width = Number(img.getAttribute('width')) || natural?.width || 400
    let height = Number(img.getAttribute('height')) || (natural ? (natural.height / natural.width) * width : 300)
    const maxWidth = 624 // 6.5 in at 96 dpi
    if (width > maxWidth) { height = (height * maxWidth) / width; width = maxWidth }
    const name = `image${media.length + 1}.${ext}`
    media.push({ name, data, type: ext === 'jpg' ? 'image/jpeg' : `image/${ext}` })
    const rid = `rIdImg${media.length}`
    rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${name}"/>`)
    const cx = Math.round(width * 9525), cy = Math.round(height * 9525)
    const id = drawingId++
    return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${name}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
  }

  const inlines = async (node: Node, format: RunFormat): Promise<string> => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? '').replace(/[\r\n]+/g, ' ').replace(/ /g, '\t')
      return text ? runXml(text, format) : ''
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return ''
    const el = node as HTMLElement
    const tag = el.tagName.toLowerCase()
    if (tag === 'br') return '<w:r><w:br/></w:r>'
    if (tag === 'img') return imageXml(el as HTMLImageElement)
    if (tag === 'input') return runXml((el as HTMLInputElement).hasAttribute('checked') ? '☑ ' : '☐ ', format)
    const next: RunFormat = { ...format }
    if (tag === 'b' || tag === 'strong') next.b = true
    if (tag === 'i' || tag === 'em') next.i = true
    if (tag === 'u') next.u = true
    if (tag === 's' || tag === 'strike' || tag === 'del') next.s = true
    if (tag === 'sup') next.sup = true
    if (tag === 'sub') next.sub = true
    if (tag === 'code') next.code = true
    if (tag === 'mark') next.fill = 'FFF59D'
    if (tag === 'font') { const color = cssColor(el.getAttribute('color')); if (color) next.color = color }
    const style = el.style
    if (style) {
      if (/bold|[6-9]00/.test(style.fontWeight)) next.b = true
      if (style.fontWeight === 'normal' || style.fontWeight === '400') next.b = false
      if (style.fontStyle === 'italic') next.i = true
      const deco = style.textDecorationLine || style.textDecoration
      if (/underline/.test(deco)) next.u = true
      if (/line-through/.test(deco)) next.s = true
      const color = cssColor(style.color); if (color) next.color = color
      const fill = cssColor(style.backgroundColor); if (fill) next.fill = fill
      const size = fontSizePt(style.fontSize); if (size) next.size = size
      if (style.fontFamily) next.font = style.fontFamily.split(',')[0].replace(/["']/g, '').trim()
    }
    let inner = ''
    for (const child of [...el.childNodes]) inner += await inlines(child, tag === 'a' ? { ...next, link: el.getAttribute('href') ?? '' } : next)
    if (tag === 'a') {
      const href = el.getAttribute('href') ?? ''
      if (/^(https?:|mailto:)/i.test(href)) {
        links.push(href)
        const rid = `rIdLink${links.length}`
        rels.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${xmlSafe(href)}" TargetMode="External"/>`)
        return `<w:hyperlink r:id="${rid}">${inner}</w:hyperlink>`
      }
    }
    return inner
  }

  const paragraphXml = async (el: Element, extra: { style?: string; num?: { id: number; level: number } } = {}) => {
    const props: string[] = []
    if (extra.style) props.push(`<w:pStyle w:val="${extra.style}"/>`)
    if (extra.num) props.push(`<w:numPr><w:ilvl w:val="${extra.num.level}"/><w:numId w:val="${extra.num.id}"/></w:numPr>`)
    const align = (el as HTMLElement).style?.textAlign
    const jc = align === 'center' ? 'center' : align === 'right' ? 'right' : align === 'justify' ? 'both' : ''
    if (jc) props.push(`<w:jc w:val="${jc}"/>`)
    let content = ''
    for (const child of [...el.childNodes]) {
      // Nested lists are written after their item.
      if (child instanceof Element && /^(ul|ol)$/i.test(child.tagName)) continue
      content += await inlines(child, {})
    }
    return `<w:p>${props.length ? `<w:pPr>${props.join('')}</w:pPr>` : ''}${content}</w:p>`
  }

  const body: string[] = []
  const listXml = async (list: Element, level: number) => {
    const id = list.tagName.toLowerCase() === 'ol' ? 2 : 1
    for (const item of [...list.children]) {
      if (item.tagName.toLowerCase() !== 'li') continue
      body.push(await paragraphXml(item, { style: 'ListParagraph', num: { id, level: Math.min(level, 5) } }))
      for (const nested of [...item.children]) if (/^(ul|ol)$/i.test(nested.tagName)) await listXml(nested, level + 1)
    }
  }

  const tableXml = async (table: Element) => {
    const rows = [...table.querySelectorAll('tr')]
    const cols = Math.max(1, ...rows.map(row => [...row.children].reduce((n, cell) => n + (Number(cell.getAttribute('colspan')) || 1), 0)))
    const width = Math.floor(9360 / cols)
    let out = `<w:tbl><w:tblPr><w:tblStyle w:val="TableGrid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr><w:tblGrid>${`<w:gridCol w:w="${width}"/>`.repeat(cols)}</w:tblGrid>`
    for (const row of rows) {
      out += '<w:tr>'
      for (const cell of [...row.children]) {
        const span = Number(cell.getAttribute('colspan')) || 1
        const header = cell.tagName.toLowerCase() === 'th'
        const fill = cssColor((cell as HTMLElement).style?.backgroundColor)
        const inner = await paragraphXml(cell)
        out += `<w:tc><w:tcPr><w:tcW w:w="${width * span}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : header ? '<w:shd w:val="clear" w:color="auto" w:fill="F3F4F6"/>' : ''}</w:tcPr>${header ? inner.replace(/<w:r>(<w:rPr>)?/g, (_m, rpr) => (rpr ? '<w:r><w:rPr><w:b/>' : '<w:r><w:rPr><w:b/></w:rPr>')) : inner}</w:tc>`
      }
      out += '</w:tr>'
    }
    return `${out}</w:tbl><w:p/>`
  }

  const blocks = async (parent: Element) => {
    for (const node of [...parent.childNodes]) {
      if (node.nodeType === Node.TEXT_NODE) { if (node.textContent?.trim()) body.push(`<w:p>${runXml(node.textContent.trim(), {})}</w:p>`); continue }
      if (!(node instanceof Element)) continue
      const tag = node.tagName.toLowerCase()
      if (/^h[1-6]$/.test(tag)) body.push(await paragraphXml(node, { style: `Heading${Math.min(3, Number(tag[1]))}` }))
      else if (tag === 'ul' || tag === 'ol') await listXml(node, 0)
      else if (tag === 'blockquote') body.push(await paragraphXml(node, { style: 'Quote' }))
      else if (tag === 'pre') for (const line of (node.textContent ?? '').split('\n')) body.push(`<w:p><w:pPr><w:pStyle w:val="Code"/></w:pPr>${runXml(line, {})}</w:p>`)
      else if (tag === 'table') body.push(await tableXml(node))
      else if (tag === 'hr') body.push('<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr></w:pPr></w:p>')
      else if (tag === 'div' && [...node.children].some(child => /^(p|h\d|ul|ol|table|blockquote|pre|div|hr)$/i.test(child.tagName))) await blocks(node)
      else body.push(await paragraphXml(node))
    }
  }
  await blocks(root)

  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body.join('') || '<w:p/>'}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`

  const mediaTypes = [...new Set(media.map(item => item.name.split('.').pop()!))].map(ext => `<Default Extension="${ext}" ContentType="${ext === 'jpg' ? 'image/jpeg' : `image/${ext}`}"/>`).join('')
  const files: Files = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${mediaTypes}<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`),
    'docProps/core.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlSafe(title)}</dc:title><dc:creator>Spyda Docs</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString()}</dcterms:created></cp:coreProperties>`),
    'word/document.xml': strToU8(document),
    'word/styles.xml': strToU8(DOCX_STYLES),
    'word/numbering.xml': strToU8(numberingXml()),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdNumbering" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>${rels.join('')}</Relationships>`),
  }
  for (const item of media) files[`word/media/${item.name}`] = item.data
  return new Blob([zipSync(files) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}

/* ══ Excel (.xlsx) → Workbook ════════════════════════════════════════ */

function argbToHex(value: string | null) {
  if (!value || !/^[0-9a-f]{6,8}$/i.test(value)) return undefined
  return `#${value.slice(-6).toUpperCase()}`
}

const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47])

function formatFromCode(id: number, code: string | undefined): { fmt?: NumFmt; dp?: number; cur?: string } {
  if (BUILTIN_DATE.has(id)) return { fmt: 'date' }
  if (id === 9) return { fmt: 'percent', dp: 0 }
  if (id === 10) return { fmt: 'percent', dp: 2 }
  if (id === 2) return { fmt: 'number', dp: 2 }
  if (id === 3) return { fmt: 'number', dp: 0 }
  if (id === 4) return { fmt: 'number', dp: 2 }
  if (id === 49) return { fmt: 'text' }
  if (!code) return {}
  const clean = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, match => (/[$€£₦¥]/.test(match) ? match : ''))
  const decimals = /0\.(0+)/.exec(code)?.[1].length ?? 0
  if (/%/.test(clean)) return { fmt: 'percent', dp: decimals }
  const currency = /[$€£₦¥]/.exec(code)?.[0]
  if (currency) return { fmt: 'currency', dp: decimals, cur: currency }
  if (/[dmyh]/i.test(clean) && !/0/.test(clean)) return { fmt: 'date' }
  if (/0/.test(clean)) return { fmt: 'number', dp: decimals }
  if (clean.trim() === '@') return { fmt: 'text' }
  return {}
}

export function xlsxToWorkbook(buffer: ArrayBuffer): Workbook {
  const files = unzipOffice(buffer)
  const bookPath = 'xl/workbook.xml'
  const book = readXml(files, bookPath)
  if (!book) throw new Error('This Excel file has no workbook inside.')
  const rels = relsFor(files, bookPath)

  const shared = all(readXml(files, 'xl/sharedStrings.xml'), 'si').map(si => all(si, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent ?? '').join(''))

  const stylesDoc = readXml(files, 'xl/styles.xml')
  const numFmts = new Map<number, string>()
  for (const fmt of all(stylesDoc, 'numFmt')) numFmts.set(Number(attr(fmt, 'numFmtId')), attr(fmt, 'formatCode') ?? '')
  const fonts = kids(kid(kid(stylesDoc, 'styleSheet'), 'fonts'), 'font')
  const fills = kids(kid(kid(stylesDoc, 'styleSheet'), 'fills'), 'fill')
  const xfs = kids(kid(kid(stylesDoc, 'styleSheet'), 'cellXfs'), 'xf')
  const styleCache = new Map<number, CellStyle | undefined>()
  const styleFor = (index: number) => {
    if (styleCache.has(index)) return styleCache.get(index)
    const xf = xfs[index]
    let style: CellStyle | undefined
    if (xf) {
      const s: CellStyle = {}
      const font = fonts[Number(attr(xf, 'fontId') ?? 0)]
      if (font && Number(attr(xf, 'fontId') ?? 0) > 0) {
        if (kid(font, 'b') && attr(kid(font, 'b'), 'val') !== '0') s.b = true
        if (kid(font, 'i') && attr(kid(font, 'i'), 'val') !== '0') s.i = true
        if (kid(font, 'u') && attr(kid(font, 'u'), 'val') !== 'none') s.u = true
        if (kid(font, 'strike') && attr(kid(font, 'strike'), 'val') !== '0') s.s = true
        const color = argbToHex(attr(kid(font, 'color'), 'rgb'))
        if (color && color !== '#000000') s.color = color
      }
      const fill = kid(fills[Number(attr(xf, 'fillId') ?? 0)], 'patternFill')
      if (fill && attr(fill, 'patternType') === 'solid') { const color = argbToHex(attr(kid(fill, 'fgColor'), 'rgb')); if (color) s.fill = color }
      const align = attr(kid(xf, 'alignment'), 'horizontal')
      if (align === 'center' || align === 'left' || align === 'right') s.align = align
      if (attr(kid(xf, 'alignment'), 'wrapText') === '1') s.wrap = true
      const numId = Number(attr(xf, 'numFmtId') ?? 0)
      if (numId) Object.assign(s, formatFromCode(numId, numFmts.get(numId)))
      style = Object.keys(s).length ? s : undefined
    }
    styleCache.set(index, style)
    return style
  }

  const sheets: Sheet[] = []
  for (const entry of all(book, 'sheet')) {
    const rel = rels.get(attr(entry, 'id') ?? '')
    const doc = rel ? readXml(files, rel.target) : null
    if (!doc) continue
    const sheet = makeSheet(attr(entry, 'name') ?? `Sheet${sheets.length + 1}`)
    const sharedFormulas = new Map<string, { formula: string; row: number; col: number }>()
    for (const c of all(doc, 'c')) {
      const ref = attr(c, 'r')
      const pos = ref ? parseAddr(ref) : null
      if (!pos) continue
      const key = addr(pos.row, pos.col)
      const type = attr(c, 't') ?? 'n'
      const f = kid(c, 'f')
      const v = kid(c, 'v')?.textContent ?? ''
      const style = styleFor(Number(attr(c, 's') ?? 0))
      let value = ''
      if (f) {
        const text = f.textContent ?? ''
        const si = attr(f, 'si')
        if (attr(f, 't') === 'shared' && si != null) {
          if (text) { sharedFormulas.set(si, { formula: `=${text}`, row: pos.row, col: pos.col }); value = `=${text}` }
          else { const master = sharedFormulas.get(si); if (master) value = shiftFormula(master.formula, pos.row - master.row, pos.col - master.col) }
        } else if (text) value = `=${text}`
      }
      if (!value) {
        if (type === 's') value = shared[Number(v)] ?? ''
        else if (type === 'inlineStr') value = all(c, 't').map(t => t.textContent ?? '').join('')
        else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE'
        else value = v
      }
      // Text that looks like a number stays text, as Excel showed it.
      const s = type === 's' || type === 'inlineStr' || type === 'str' ? (/^[-+]?[\d.,]+%?$|^(true|false)$/i.test(value) && !value.startsWith('=') ? { ...style, fmt: 'text' as const } : style) : style
      if (value !== '' || s) sheet.cells[key] = s ? { v: value, s } : { v: value }
    }
    for (const col of all(doc, 'col')) {
      const width = Number(attr(col, 'width') ?? 0)
      if (!width || attr(col, 'customWidth') === '0') continue
      const min = Number(attr(col, 'min') ?? 1) - 1, max = Math.min(Number(attr(col, 'max') ?? 1) - 1, min + 200)
      for (let c = min; c <= max; c++) sheet.colWidths[c] = Math.round(Math.min(600, Math.max(24, width * 7 + 5)))
    }
    const frozen = all(doc, 'pane')[0]
    if (frozen && attr(frozen, 'state') === 'frozen') sheet.frozenRows = Number(attr(frozen, 'ySplit') ?? 0) || 0
    sheet.rows = Math.max(100, usedRows(sheet) + 20)
    sheet.cols = Math.max(26, usedCols(sheet) + 2)
    sheets.push(sheet)
  }
  if (!sheets.length) throw new Error('No sheets were found in this Excel file.')
  return { sheets }
}

/* ══ Workbook → Excel (.xlsx) ════════════════════════════════════════ */

export function workbookToXlsx(workbook: Workbook) {
  const evaluator = new Evaluator(workbook)
  const fonts: string[] = ['<font><sz val="11"/><name val="Calibri"/></font>']
  const fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>']
  const numFmts: string[] = []
  const xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>']
  const xfIndex = new Map<string, number>()
  const fontIndex = new Map<string, number>()
  const fillIndex = new Map<string, number>()
  const fmtIndex = new Map<string, number>()

  const styleId = (style: CellStyle | undefined, hint?: NumFmt) => {
    const fmt = style?.fmt && style.fmt !== 'auto' ? style.fmt : hint
    if (!style && !fmt) return 0
    const key = JSON.stringify([style?.b, style?.i, style?.u, style?.s, style?.color, style?.fill, style?.align, style?.wrap, fmt, style?.dp, style?.cur])
    const cached = xfIndex.get(key)
    if (cached !== undefined) return cached
    let fontId = 0
    if (style?.b || style?.i || style?.u || style?.s || style?.color) {
      const font = `<font>${style.b ? '<b/>' : ''}${style.i ? '<i/>' : ''}${style.s ? '<strike/>' : ''}${style.u ? '<u/>' : ''}<sz val="11"/>${style.color ? `<color rgb="FF${style.color.replace('#', '').toUpperCase()}"/>` : ''}<name val="Calibri"/></font>`
      fontId = fontIndex.get(font) ?? (fonts.push(font), fontIndex.set(font, fonts.length - 1), fonts.length - 1)
    }
    let fillId = 0
    if (style?.fill) {
      const fill = `<fill><patternFill patternType="solid"><fgColor rgb="FF${style.fill.replace('#', '').toUpperCase()}"/><bgColor indexed="64"/></patternFill></fill>`
      fillId = fillIndex.get(fill) ?? (fills.push(fill), fillIndex.set(fill, fills.length - 1), fills.length - 1)
    }
    let numFmtId = 0
    if (fmt && fmt !== 'auto') {
      const dp = style?.dp ?? (fmt === 'percent' ? 0 : 2)
      const decimals = dp > 0 ? `.${'0'.repeat(dp)}` : ''
      const code = fmt === 'number' ? `#,##0${decimals}` : fmt === 'currency' ? `"${style?.cur ?? '$'}"#,##0${decimals}` : fmt === 'percent' ? `0${decimals}%` : fmt === 'date' ? 'yyyy-mm-dd' : '@'
      numFmtId = fmt === 'text' ? 49 : fmtIndex.get(code) ?? (() => { const id = 164 + numFmts.length; numFmts.push(`<numFmt numFmtId="${id}" formatCode="${xmlSafe(code)}"/>`); fmtIndex.set(code, id); return id })()
    }
    const align = style?.align || style?.wrap ? `<alignment${style.align ? ` horizontal="${style.align}"` : ''}${style.wrap ? ' wrapText="1"' : ''}/>` : ''
    xfs.push(`<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0"${numFmtId ? ' applyNumberFormat="1"' : ''}${fontId ? ' applyFont="1"' : ''}${fillId ? ' applyFill="1"' : ''}${align ? ' applyAlignment="1">' + align + '</xf>' : '/>'}`)
    xfIndex.set(key, xfs.length - 1)
    return xfs.length - 1
  }

  const usedNames = new Set<string>()
  const sheetNames = workbook.sheets.map((sheet, index) => {
    let name = sheet.name.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || `Sheet${index + 1}`
    while (usedNames.has(name.toLowerCase())) name = `${name.slice(0, 28)} ${index + 1}`
    usedNames.add(name.toLowerCase())
    return name
  })

  const sheetXml = workbook.sheets.map(sheet => {
    const byRow = new Map<number, Array<{ col: number; key: string }>>()
    for (const key of Object.keys(sheet.cells)) {
      const p = parseAddr(key)
      if (!p) continue
      if (!byRow.has(p.row)) byRow.set(p.row, [])
      byRow.get(p.row)!.push({ col: p.col, key })
    }
    const rows = [...byRow.entries()].sort((a, b) => a[0] - b[0]).map(([row, cells]) => {
      const inner = cells.sort((a, b) => a.col - b.col).map(({ key }) => {
        const cell = sheet.cells[key]
        const raw = cell.v
        const s = styleId(cell.s, evaluator.hint(sheet, key))
        const sAttr = s ? ` s="${s}"` : ''
        if (raw.startsWith('=') && raw.length > 1) {
          const value = evaluator.value(sheet, key)
          const f = `<f>${xmlSafe(raw.slice(1))}</f>`
          if (typeof value === 'number') return `<c r="${key}"${sAttr}>${f}<v>${value}</v></c>`
          if (typeof value === 'boolean') return `<c r="${key}"${sAttr} t="b">${f}<v>${value ? 1 : 0}</v></c>`
          if (isErrorValue(value)) return `<c r="${key}"${sAttr} t="e">${f}<v>${value.code === '#CIRC!' || value.code === '#ERROR!' ? '#VALUE!' : value.code}</v></c>`
          return `<c r="${key}"${sAttr} t="str">${f}<v>${xmlSafe(String(value ?? ''))}</v></c>`
        }
        if (raw === '') return `<c r="${key}"${sAttr}/>`
        const value = evaluator.value(sheet, key)
        if (typeof value === 'number') return `<c r="${key}"${sAttr}><v>${value}</v></c>`
        if (typeof value === 'boolean') return `<c r="${key}"${sAttr} t="b"><v>${value ? 1 : 0}</v></c>`
        return `<c r="${key}"${sAttr} t="inlineStr"><is><t xml:space="preserve">${xmlSafe(raw)}</t></is></c>`
      }).join('')
      return `<row r="${row + 1}">${inner}</row>`
    }).join('')
    const widths = Object.entries(sheet.colWidths).map(([col, px]) => ({ col: Number(col), width: Math.max(1, (px - 5) / 7) })).sort((a, b) => a.col - b.col)
    const cols = widths.length ? `<cols>${widths.map(item => `<col min="${item.col + 1}" max="${item.col + 1}" width="${item.width.toFixed(2)}" customWidth="1"/>`).join('')}</cols>` : ''
    const frozen = sheet.frozenRows ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${sheet.frozenRows}" topLeftCell="A${sheet.frozenRows + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : ''
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${frozen}<sheetFormatPr defaultRowHeight="15"/>${cols}<sheetData>${rows}</sheetData></worksheet>`
  })

  const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${numFmts.length ? `<numFmts count="${numFmts.length}">${numFmts.join('')}</numFmts>` : ''}<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`

  const files: Files = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheetXml.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheetNames.map((name, i) => `<sheet name="${xmlSafe(name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheetXml.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'xl/styles.xml': strToU8(styles),
  }
  sheetXml.forEach((text, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(text) })
  return new Blob([zipSync(files) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/* ══ PowerPoint (.pptx) → Studio slides ══════════════════════════════ */

const EMU_PER_PT = 12700

type Box = { x: number; y: number; w: number; h: number }

function xfrmBox(el: Element | null): Box | null {
  const xfrm = el ? all(el, 'xfrm')[0] : null
  const off = kid(xfrm, 'off'), ext = kid(xfrm, 'ext')
  if (!off || !ext) return null
  return { x: Number(attr(off, 'x') ?? 0), y: Number(attr(off, 'y') ?? 0), w: Number(attr(ext, 'cx') ?? 0), h: Number(attr(ext, 'cy') ?? 0) }
}

function solidColor(el: Element | null) {
  const fill = el ? kid(el, 'solidFill') : null
  const rgb = attr(kid(fill, 'srgbClr'), 'val')
  return rgb && /^[0-9a-f]{6}$/i.test(rgb) ? `#${rgb.toUpperCase()}` : null
}

function placeholderKey(sp: Element) {
  const ph = all(sp, 'ph')[0]
  if (!ph) return null
  return { type: attr(ph, 'type') ?? 'body', idx: attr(ph, 'idx') }
}

export async function pptxToStudio(buffer: ArrayBuffer, title: string): Promise<StudioDoc> {
  const files = unzipOffice(buffer)
  const presPath = 'ppt/presentation.xml'
  const pres = readXml(files, presPath)
  if (!pres) throw new Error('This PowerPoint file has no presentation inside.')
  const presRels = relsFor(files, presPath)
  const sldSz = all(pres, 'sldSz')[0]
  const cx = Number(attr(sldSz, 'cx') ?? 12192000), cy = Number(attr(sldSz, 'cy') ?? 6858000)
  const aspect = cx / cy
  const preset = SIZES.presentation.find(size => Math.abs(size.width / size.height - aspect) < 0.02)
  const size = preset ?? { id: 'imported', name: 'Imported size', width: 1920, height: Math.round(1920 / aspect) }

  const layoutCache = new Map<string, { boxes: Map<string, Box>; bg: string | null; master?: string }>()
  const layoutInfo = (path: string) => {
    const cached = layoutCache.get(path)
    if (cached) return cached
    const doc = readXml(files, path)
    const boxes = new Map<string, Box>()
    for (const sp of all(doc, 'sp')) {
      const key = placeholderKey(sp)
      const box = xfrmBox(kid(sp, 'spPr'))
      if (key && box) { boxes.set(`type:${key.type}`, box); if (key.idx) boxes.set(`idx:${key.idx}`, box) }
    }
    const bg = solidColor(all(doc, 'bgPr')[0] ?? null)
    const rels = relsFor(files, path)
    const master = [...rels.values()].find(rel => rel.type.endsWith('/slideMaster') || rel.type.endsWith('/slideLayout'))?.target
    const info = { boxes, bg, master }
    layoutCache.set(path, info)
    return info
  }

  const slidePaths = all(pres, 'sldId').map(el => presRels.get(attr(el, 'id') ?? '')?.target).filter((path): path is string => !!path && !!files[path])
  const pct = (value: number, total: number) => Math.round((value / total) * 10000) / 100
  const pages = []
  for (const path of slidePaths) {
    const doc = readXml(files, path)
    if (!doc) continue
    const rels = relsFor(files, path)
    const layoutPath = [...rels.values()].find(rel => rel.type.endsWith('/slideLayout'))?.target
    const layout = layoutPath ? layoutInfo(layoutPath) : null
    const master = layout?.master ? layoutInfo(layout.master) : null
    const findBox = (sp: Element) => {
      const own = xfrmBox(kid(sp, 'spPr'))
      if (own) return own
      const key = placeholderKey(sp)
      if (!key) return null
      const lookups = [key.idx ? `idx:${key.idx}` : '', `type:${key.type}`, key.type === 'ctrTitle' ? 'type:title' : '', key.type === 'subTitle' ? 'type:body' : ''].filter(Boolean)
      for (const source of [layout, master]) for (const lookup of lookups) { const box = source?.boxes.get(lookup); if (box) return box }
      return null
    }

    const elements: StudioElement[] = []
    const tree = all(doc, 'spTree')[0]
    const shapes = tree ? [...tree.getElementsByTagNameNS('*', '*')].filter(el => (el.localName === 'sp' || el.localName === 'pic') && el.parentElement?.localName !== 'AlternateContent') : []
    for (const shape of shapes) {
      const box = findBox(shape)
      if (!box || box.w <= 0 || box.h <= 0) continue
      const place = { x: pct(box.x, cx), y: pct(box.y, cy), w: pct(box.w, cx), h: pct(box.h, cy) }
      if (shape.localName === 'pic') {
        const id = attr(all(shape, 'blip')[0], 'embed')
        const rel = id ? rels.get(id) : null
        if (!rel || rel.external || !files[rel.target]) continue
        const type = mediaType(rel.target)
        if (!type.startsWith('image/')) continue
        const assetId = await putAsset(new Blob([files[rel.target] as BlobPart], { type }))
        elements.push(makeElement('image', { name: 'Picture', ...place, src: assetIdToRef(assetId), style: { ...makeElement('image').style, fit: 'contain' } }))
        continue
      }
      const body = kid(shape, 'txBody')
      const paragraphs = kids(body, 'p')
      const text = paragraphs.map(p => [...p.childNodes].map(node => (node as Element).localName === 'r' ? all(node as Element, 't').map(t => t.textContent ?? '').join('') : (node as Element).localName === 'br' ? '\n' : (node as Element).localName === 'fld' ? all(node as Element, 't').map(t => t.textContent ?? '').join('') : '').join('')).join('\n').replace(/\n+$/, '')
      const spPr = kid(shape, 'spPr')
      const fill = solidColor(spPr)
      if (!text.trim()) {
        if (fill) elements.push(makeElement('shape', { name: 'Shape', ...place, shape: attr(all(spPr, 'prstGeom')[0], 'prst') === 'ellipse' ? 'ellipse' : 'rect', style: { ...makeElement('shape').style, fill } }))
        continue
      }
      const run = all(body, 'rPr')[0] ?? all(body, 'defRPr')[0] ?? null
      const key = placeholderKey(shape)
      const isTitle = key?.type === 'title' || key?.type === 'ctrTitle'
      const sizePt = Number(attr(run, 'sz') ?? 0) / 100 || (isTitle ? 40 : 20)
      const color = solidColor(run) ?? '#111111'
      const algn = attr(kid(paragraphs[0], 'pPr'), 'algn')
      const anchor = attr(kid(body, 'bodyPr'), 'anchor')
      const base = makeElement('text').style
      elements.push(makeElement('text', {
        name: isTitle ? 'Title' : 'Text',
        ...place,
        text,
        style: {
          ...base,
          size: Math.round(((sizePt * EMU_PER_PT) / cx) * size.width),
          weight: attr(run, 'b') === '1' || isTitle ? 700 : 400,
          italic: attr(run, 'i') === '1',
          color,
          fill: fill ?? '',
          align: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'just' ? 'justify' : 'left',
          valign: anchor === 'ctr' ? 'middle' : anchor === 'b' ? 'bottom' : 'top',
          lineHeight: 1.2,
        },
      }))
    }
    const bg = solidColor(all(doc, 'bgPr')[0] ?? null) ?? layout?.bg ?? master?.bg ?? '#FFFFFF'
    pages.push(makePage('presentation', { background: { color: bg, gradient: null, image: null, dim: 0 }, elements }))
  }
  if (!pages.length) throw new Error('No slides were found in this PowerPoint file.')
  const stamp = new Date().toISOString()
  return { id: newStudioId('doc'), kind: 'presentation', title, size, pages, createdAt: stamp, updatedAt: stamp }
}

export const OFFICE_MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

