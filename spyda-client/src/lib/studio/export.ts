import type { StudioDoc, StudioElement, StudioPage } from './model'
import { mediaRefs } from './model'
import { STUDIO_CSS, animationStyle, elementBoxStyle, elementContentStyle, pageBackgroundStyle, toCssText } from './style'
import { blobToDataUrl, loadDocFonts, refToBlob, renderPage, resolveDocMedia, videoPosters } from './render'

/**
 * Studio exports. Interactive HTML and EPUB 3 keep video, audio, effects and
 * transitions; PDF, PNG and PowerPoint are drawn from the same page model
 * (PowerPoint keeps video and audio as embedded media and the speaker notes).
 */

export type ExportFormat = 'html' | 'epub' | 'pdf' | 'pptx' | 'png'

export const EXPORT_FORMATS: Array<{ id: ExportFormat; name: string; ext: string; detail: string }> = [
  { id: 'html', name: 'Interactive web book (HTML)', ext: 'html', detail: 'Plays video, audio, effects and transitions in any browser. One file.' },
  { id: 'epub', name: 'Ebook (EPUB 3)', ext: 'epub', detail: 'Apple Books, Kobo, Google Play Books, Thorium. Keeps video and audio.' },
  { id: 'pdf', name: 'PDF', ext: 'pdf', detail: 'Print-ready pages. Video shows its first frame.' },
  { id: 'pptx', name: 'PowerPoint (PPTX)', ext: 'pptx', detail: 'Editable slides with embedded video, audio and speaker notes.' },
  { id: 'png', name: 'Images (PNG, zipped)', ext: 'zip', detail: 'Every page as a high-resolution picture.' },
]

const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const EXT_BY_TYPE: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'weba', 'audio/aac': 'aac',
}

/** Markup for one element. `src` turns a media reference into a URL or path. */
function elementMarkup(element: StudioElement, doc: StudioDoc, src: (ref: string | null) => string | null, xhtml: boolean) {
  const outer = toCssText(elementBoxStyle(element))
  const inner = toCssText(elementContentStyle(element, doc))
  const flag = (name: string, on: boolean) => (on ? (xhtml ? ` ${name}="${name}"` : ` ${name}`) : '')
  let body = ''
  if (element.type === 'text') body = `<div style="${escapeHtml(inner)}">${escapeHtml(element.text)}</div>`
  else if (element.type === 'shape') body = `<div style="${escapeHtml(inner)}"></div>`
  else if (element.type === 'image') {
    const url = src(element.src)
    body = url ? `<img src="${escapeHtml(url)}" alt="${escapeHtml(element.name)}" style="${escapeHtml(inner)}"${xhtml ? ' /' : ''}>` : ''
  } else if (element.type === 'video') {
    const url = src(element.src), poster = src(element.poster)
    body = url ? `<video src="${escapeHtml(url)}"${poster ? ` poster="${escapeHtml(poster)}"` : ''} style="${escapeHtml(inner)}"${flag('controls', element.media.controls)}${flag('loop', element.media.loop)}${flag('muted', element.media.muted)}${flag('playsinline', true)} data-autoplay="${element.media.autoplay ? 1 : 0}" preload="metadata"></video>` : ''
  } else if (element.type === 'audio') {
    const url = src(element.src)
    body = url ? `<div style="${escapeHtml(inner)}"><span style="flex:none">♪</span><span style="flex:none;max-width:30%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(element.name)}</span><audio src="${escapeHtml(url)}" style="flex:1;min-width:0;height:70%"${flag('controls', element.media.controls)}${flag('loop', element.media.loop)} data-autoplay="${element.media.autoplay ? 1 : 0}" preload="metadata"></audio></div>` : ''
  }
  const anim = element.animation.type !== 'none' ? ` sp-fx-${element.animation.type}` : ''
  return `<div class="sp-el" style="${escapeHtml(outer)}"><div class="sp-anim${anim}" style="${escapeHtml(toCssText(animationStyle(element)))}">${body}</div></div>`
}

function pageMarkup(page: StudioPage, doc: StudioDoc, src: (ref: string | null) => string | null, xhtml = false) {
  const background = toCssText(pageBackgroundStyle(page, src(page.background.image)))
  return `<div class="sp-page" style="${escapeHtml(background)}">${page.elements.map(element => elementMarkup(element, doc, src, xhtml)).join('')}</div>`
}

function fontLink(doc: StudioDoc) {
  const families = [...new Set(doc.pages.flatMap(page => page.elements.map(element => element.style.font)))]
  if (!families.length) return ''
  return `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${families.map(family => `family=${family.replace(/ /g, '+')}:ital,wght@0,300;0,400;0,500;0,600;0,700;0,800;1,400;1,700`).join('&')}&display=swap">`
}

async function dataUrls(doc: StudioDoc) {
  const urls = new Map<string, string>()
  for (const ref of mediaRefs(doc)) {
    const blob = await refToBlob(ref)
    if (blob) urls.set(ref, await blobToDataUrl(blob))
  }
  return urls
}

/* ── interactive HTML ──────────────────────────────────────────────── */

export async function exportHtml(doc: StudioDoc, report?: (progress: number) => void) {
  const urls = await dataUrls(doc)
  report?.(0.6)
  const src = (ref: string | null) => (ref ? urls.get(ref) ?? null : null)
  const pages = doc.pages.map(page => `<template data-transition="${page.transition.type}" data-duration="${page.transition.duration}" data-notes="${escapeHtml(page.notes)}">${pageMarkup(page, doc, src)}</template>`).join('\n')
  const ratio = `${doc.size.width} / ${doc.size.height}`
  const html = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(doc.title)}</title>${fontLink(doc)}
<style>
html,body{margin:0;height:100%;background:#0b0c0e;color:#fff;font-family:system-ui,sans-serif;overflow:hidden}
.sp-viewer{position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:56px 16px 72px;box-sizing:border-box}
.sp-stage{width:min(100%, calc((100vh - 128px) * ${doc.size.width} / ${doc.size.height}));aspect-ratio:${ratio};box-shadow:0 30px 80px rgba(0,0,0,.5);border-radius:6px;background:#000}
.sp-bar{position:fixed;left:0;right:0;bottom:0;height:64px;display:flex;align-items:center;justify-content:center;gap:14px}
.sp-bar button{width:44px;height:44px;border-radius:999px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#fff;font-size:18px;cursor:pointer}
.sp-bar button:hover{background:rgba(157,250,176,.2)}
.sp-count{min-width:70px;text-align:center;font:600 13px system-ui;color:#cfd8d4}
.sp-top{position:fixed;top:0;left:0;right:0;height:48px;display:flex;align-items:center;justify-content:space-between;padding:0 18px;font:600 14px system-ui;color:#e6efe9}
.sp-progress{position:fixed;left:0;bottom:0;height:3px;background:#9dfab0;transition:width .4s}
${STUDIO_CSS}
</style></head>
<body>
<div class="sp-top"><span>${escapeHtml(doc.title)}</span><span style="opacity:.6;font-weight:500">Made with Spyda</span></div>
<div class="sp-viewer"><div class="sp-stage" id="stage"></div></div>
<div class="sp-bar"><button id="prev" aria-label="Previous">‹</button><span class="sp-count" id="count"></span><button id="next" aria-label="Next">›</button><button id="full" aria-label="Full screen">⛶</button></div>
<div class="sp-progress" id="progress"></div>
${pages}
<script>
(function(){
  var pages=[].slice.call(document.querySelectorAll('template')),stage=document.getElementById('stage'),index=-1,busy=false;
  function layer(i){var t=pages[i],d=document.createElement('div');d.className='sp-layer sp-play';d.appendChild(t.content.cloneNode(true));return d}
  function media(root,play){[].forEach.call(root.querySelectorAll('video,audio'),function(m){if(play){if(m.getAttribute('data-autoplay')==='1'){m.currentTime=0;var p=m.play();if(p&&p.catch)p.catch(function(){})}}else{m.pause()}})}
  function show(i){if(i<0||i>=pages.length||i===index||busy)return;var t=pages[i],type=t.getAttribute('data-transition')||'none',dur=parseFloat(t.getAttribute('data-duration')||'0.7'),old=stage.lastElementChild,next=layer(i);
    if(old&&type!=='none'){busy=true;media(old,false);old.style.setProperty('--td',dur+'s');next.style.setProperty('--td',dur+'s');old.classList.add('sp-tr-'+type+'-out');next.classList.add('sp-tr-'+type+'-in');stage.appendChild(next);setTimeout(function(){if(old.parentNode)old.parentNode.removeChild(old);next.classList.remove('sp-tr-'+type+'-in');busy=false},dur*1000+60)}
    else{if(old){media(old,false);stage.removeChild(old)}stage.appendChild(next)}
    index=i;media(next,true);document.getElementById('count').textContent=(i+1)+' / '+pages.length;document.getElementById('progress').style.width=((i+1)/pages.length*100)+'%'}
  document.getElementById('prev').onclick=function(){show(index-1)};document.getElementById('next').onclick=function(){show(index+1)};
  document.getElementById('full').onclick=function(){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen()};
  document.addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key==='PageDown'||e.key===' '){e.preventDefault();show(index+1)}if(e.key==='ArrowLeft'||e.key==='PageUp'){e.preventDefault();show(index-1)}if(e.key==='Home')show(0);if(e.key==='End')show(pages.length-1)});
  var x0=null;stage.addEventListener('touchstart',function(e){x0=e.touches[0].clientX});stage.addEventListener('touchend',function(e){if(x0==null)return;var dx=e.changedTouches[0].clientX-x0;if(Math.abs(dx)>40)show(index+(dx<0?1:-1));x0=null});
  show(0);
})();
</script>
</body></html>`
  report?.(1)
  return new Blob([html], { type: 'text/html' })
}

/* ── EPUB 3 ────────────────────────────────────────────────────────── */

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

/** A ZIP of stored (uncompressed) files: right for EPUB (mimetype first) and already-compressed media. */
export function zipStore(files: Array<{ name: string; data: Uint8Array }>) {
  const encoder = new TextEncoder()
  const chunks: Uint8Array[] = []
  const central: Uint8Array[] = []
  let offset = 0
  for (const file of files) {
    const name = encoder.encode(file.name)
    const crc = crc32(file.data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true); local.setUint16(8, 0, true)
    local.setUint16(10, 0, true); local.setUint16(12, 0x21, true); local.setUint32(14, crc, true)
    local.setUint32(18, file.data.length, true); local.setUint32(22, file.data.length, true); local.setUint16(26, name.length, true); local.setUint16(28, 0, true)
    chunks.push(new Uint8Array(local.buffer), name, file.data)
    const entry = new DataView(new ArrayBuffer(46))
    entry.setUint32(0, 0x02014b50, true); entry.setUint16(4, 20, true); entry.setUint16(6, 20, true); entry.setUint16(8, 0x0800, true); entry.setUint16(10, 0, true)
    entry.setUint16(12, 0, true); entry.setUint16(14, 0x21, true); entry.setUint32(16, crc, true); entry.setUint32(20, file.data.length, true); entry.setUint32(24, file.data.length, true)
    entry.setUint16(28, name.length, true); entry.setUint32(42, offset, true)
    central.push(new Uint8Array(entry.buffer), name)
    offset += 30 + name.length + file.data.length
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true)
  end.setUint32(12, centralSize, true); end.setUint32(16, offset, true)
  return new Blob([...chunks, ...central, new Uint8Array(end.buffer)].map(part => part.buffer.slice(part.byteOffset, part.byteOffset + part.byteLength) as ArrayBuffer), { type: 'application/zip' })
}

export async function exportEpub(doc: StudioDoc, report?: (progress: number) => void) {
  const encoder = new TextEncoder()
  const files: Array<{ name: string; data: Uint8Array }> = [{ name: 'mimetype', data: encoder.encode('application/epub+zip') }]
  const manifest: string[] = []
  const paths = new Map<string, string>()
  const refs = mediaRefs(doc)
  for (const [i, ref] of refs.entries()) {
    const blob = await refToBlob(ref)
    if (!blob) continue
    const type = blob.type || 'application/octet-stream'
    const path = `media/m${i + 1}.${EXT_BY_TYPE[type] ?? 'bin'}`
    paths.set(ref, path)
    files.push({ name: `OEBPS/${path}`, data: new Uint8Array(await blob.arrayBuffer()) })
    manifest.push(`<item id="m${i + 1}" href="${path}" media-type="${type}"/>`)
    report?.(0.6 * ((i + 1) / refs.length))
  }
  const src = (ref: string | null) => (ref ? paths.get(ref) ?? null : null)
  const css = `${STUDIO_CSS}\nhtml,body{margin:0;padding:0;width:${doc.size.width}px;height:${doc.size.height}px;overflow:hidden}.sp-page{width:${doc.size.width}px;height:${doc.size.height}px}`
  files.push({ name: 'OEBPS/style.css', data: encoder.encode(css) })
  const spine: string[] = []
  doc.pages.forEach((page, index) => {
    const name = `page-${index + 1}.xhtml`
    const hasMedia = page.elements.some(element => (element.type === 'video' || element.type === 'audio') && element.src)
    files.push({ name: `OEBPS/${name}`, data: encoder.encode(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><meta charset="UTF-8"/><meta name="viewport" content="width=${doc.size.width}, height=${doc.size.height}"/><title>${escapeHtml(doc.title)} · ${index + 1}</title><link rel="stylesheet" href="style.css" type="text/css"/></head>
<body class="sp-play">${pageMarkup(page, doc, src, true)}</body>
</html>`) })
    manifest.push(`<item id="p${index + 1}" href="${name}" media-type="application/xhtml+xml"${hasMedia ? '' : ''}/>`)
    spine.push(`<itemref idref="p${index + 1}"/>`)
  })
  files.push({ name: 'OEBPS/nav.xhtml', data: encoder.encode(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en"><head><meta charset="UTF-8"/><title>Contents</title></head>
<body><nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${doc.pages.map((page, index) => `<li><a href="page-${index + 1}.xhtml">${escapeHtml(page.elements.find(element => element.type === 'text')?.text.split('\n')[0].slice(0, 60) || `Page ${index + 1}`)}</a></li>`).join('')}</ol></nav></body></html>`) })
  const id = `urn:uuid:${doc.id}`
  files.push({ name: 'OEBPS/content.opf', data: encoder.encode(`<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" prefix="rendition: http://www.idpf.org/vocab/rendition/#">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="bookid">${id}</dc:identifier><dc:title>${escapeHtml(doc.title)}</dc:title><dc:language>en</dc:language><dc:creator>Made with Spyda</dc:creator>
<meta property="dcterms:modified">${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}</meta>
<meta property="rendition:layout">pre-paginated</meta><meta property="rendition:spread">none</meta>
</metadata>
<manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="css" href="style.css" media-type="text/css"/>${manifest.join('')}</manifest>
<spine>${spine.join('')}</spine>
</package>`) })
  files.splice(1, 0, { name: 'META-INF/container.xml', data: encoder.encode('<?xml version="1.0" encoding="UTF-8"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>') })
  report?.(1)
  return new Blob([zipStore(files)], { type: 'application/epub+zip' })
}

/* ── PDF, PNG, PowerPoint ──────────────────────────────────────────── */

async function renderAll(doc: StudioDoc, scale: number, report?: (progress: number) => void) {
  await loadDocFonts(doc)
  const urls = await resolveDocMedia(doc)
  const posters = await videoPosters(doc, urls)
  const canvases: HTMLCanvasElement[] = []
  for (const [i, page] of doc.pages.entries()) {
    canvases.push(await renderPage(doc, page, scale, urls, posters))
    report?.((i + 1) / doc.pages.length)
  }
  return canvases
}

export async function exportPdf(doc: StudioDoc, report?: (progress: number) => void) {
  const { jsPDF } = await import('jspdf')
  const canvases = await renderAll(doc, 1, progress => report?.(progress * 0.9))
  const { width, height } = doc.size
  const pdf = new jsPDF({ unit: 'px', format: [width, height], orientation: width > height ? 'landscape' : 'portrait', hotfixes: ['px_scaling'], compress: true })
  canvases.forEach((canvas, index) => {
    if (index) pdf.addPage([width, height], width > height ? 'landscape' : 'portrait')
    pdf.addImage(canvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, width, height)
  })
  pdf.setProperties({ title: doc.title, creator: 'Spyda' })
  report?.(1)
  return pdf.output('blob')
}

export async function exportPng(doc: StudioDoc, report?: (progress: number) => void) {
  const canvases = await renderAll(doc, 1, progress => report?.(progress * 0.9))
  const files: Array<{ name: string; data: Uint8Array }> = []
  for (const [index, canvas] of canvases.entries()) {
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (blob) files.push({ name: `${String(index + 1).padStart(2, '0')}.png`, data: new Uint8Array(await blob.arrayBuffer()) })
  }
  report?.(1)
  return zipStore(files)
}

const hex = (color: string) => (color.startsWith('#') ? color.slice(1, 7).toUpperCase() : 'FFFFFF')
const pptData = (dataUrl: string) => dataUrl.replace(/^data:/, '')

export async function exportPptx(doc: StudioDoc, report?: (progress: number) => void) {
  const { default: PptxGenJS } = await import('pptxgenjs')
  await loadDocFonts(doc)
  const urls = await resolveDocMedia(doc)
  const posters = await videoPosters(doc, urls)
  const pptx = new PptxGenJS()
  const inchW = doc.size.width / 144, inchH = doc.size.height / 144
  pptx.defineLayout({ name: 'SPYDA', width: inchW, height: inchH })
  pptx.layout = 'SPYDA'
  pptx.title = doc.title
  pptx.company = 'Spyda'
  const pt = (px: number) => px / 2 // 144 px per inch, 72 pt per inch
  for (const [index, page] of doc.pages.entries()) {
    const slide = pptx.addSlide()
    // The background (colour, gradient, picture) as one picture: PowerPoint has no CSS gradients.
    const bg = await renderPage(doc, page, 1, urls, posters, true)
    slide.background = { data: pptData(bg.toDataURL('image/jpeg', 0.92)) }
    for (const element of page.elements) {
      const box = { x: (element.x / 100) * inchW, y: (element.y / 100) * inchH, w: (element.w / 100) * inchW, h: (element.h / 100) * inchH, rotate: element.rotation || undefined }
      const s = element.style
      if (element.type === 'text') {
        slide.addText(element.text, {
          ...box, fontFace: s.font, fontSize: pt(s.size), color: hex(s.color), bold: s.weight >= 600, italic: s.italic, underline: s.underline ? { style: 'sng' } : undefined,
          align: s.align === 'justify' ? 'justify' : s.align, valign: s.valign, lineSpacingMultiple: s.lineHeight, charSpacing: s.letterSpacing ? pt(s.letterSpacing) : undefined,
          fill: s.fill ? { color: hex(s.fill) } : undefined, margin: pt(s.padding), transparency: Math.round((1 - element.opacity) * 100),
        })
      } else if (element.type === 'shape') {
        const shape = element.shape === 'ellipse' ? pptx.ShapeType.ellipse : element.shape === 'line' ? pptx.ShapeType.line : s.radius ? pptx.ShapeType.roundRect : pptx.ShapeType.rect
        slide.addShape(shape, { ...box, fill: s.fill ? { color: hex(s.fill), transparency: Math.round((1 - element.opacity) * 100) } : undefined, line: s.borderWidth || element.shape === 'line' ? { color: hex(element.shape === 'line' ? s.fill || s.borderColor : s.borderColor), width: pt(Math.max(2, s.borderWidth || 6)) } : undefined, rectRadius: s.radius ? Math.min(0.5, s.radius / Math.min(element.w * doc.size.width / 100, element.h * doc.size.height / 100)) : undefined })
      } else if (element.type === 'image' && element.src) {
        const blob = await refToBlob(element.src)
        if (blob) slide.addImage({ ...box, data: pptData(await blobToDataUrl(blob)), sizing: { type: s.fit === 'cover' ? 'cover' : 'contain', w: box.w, h: box.h } })
      } else if ((element.type === 'video' || element.type === 'audio') && element.src) {
        const blob = await refToBlob(element.src)
        if (!blob) continue
        const poster = element.type === 'video' ? (element.poster ? await blobToDataUrl((await refToBlob(element.poster))!) : posters.get(element.id)) : undefined
        slide.addMedia({ ...box, type: element.type, data: pptData(await blobToDataUrl(blob)), extn: EXT_BY_TYPE[blob.type] ?? (element.type === 'video' ? 'mp4' : 'mp3'), cover: poster ? pptData(poster) : undefined })
      }
    }
    if (page.notes) slide.addNotes(page.notes)
    report?.((index + 1) / doc.pages.length * 0.9)
  }
  const blob = await pptx.write({ outputType: 'blob' }) as Blob
  report?.(1)
  return blob
}

export async function exportDoc(doc: StudioDoc, format: ExportFormat, report?: (progress: number) => void) {
  switch (format) {
    case 'html': return exportHtml(doc, report)
    case 'epub': return exportEpub(doc, report)
    case 'pdf': return exportPdf(doc, report)
    case 'pptx': return exportPptx(doc, report)
    case 'png': return exportPng(doc, report)
  }
}
