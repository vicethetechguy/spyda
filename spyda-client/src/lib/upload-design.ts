import { putAsset } from './asset-store'
import { adaptBreakdownToDesignDocument, designDocumentToLegacyBreakdown } from '../core/design-document'
import { FORMATS } from './design-formats'
import { blankBreakdown, makeLayer } from './editor-objects'
import { encodeCanvas, hasTransparency, loadDrawable, pictureAt4K, UHD_LONG_EDGE } from './image-4k'
import { saveProject } from './project-store'

/**
 * "Upload" in Create a design: a picture or PDF opens on a canvas of exactly
 * its own size, filling it edge to edge. A PDF's pages become artboards.
 */

export const UPLOAD_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/svg+xml,application/pdf,.pdf,.svg'
const MAX_BYTES = 60 * 1024 * 1024
const MAX_SIDE = 8000
const MIN_SIDE = 16
export const MAX_PDF_PAGES = 20
/** PDFs measure in points, 72 to the inch; Spyda's paper sizes are 150 dots to the inch (A4 is 1240 × 1754). */
const PDF_SCALE = 150 / 72

type Size = { width: number; height: number }

/** The canvas for a picture: its own pixels, only made smaller past what the canvas can hold. */
export function canvasSizeFor({ width, height }: Size): Size {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height))
  return { width: Math.max(MIN_SIDE, Math.round(width * scale)), height: Math.max(MIN_SIDE, Math.round(height * scale)) }
}

/** "4:5", or null when the shape has no simple name. */
export function ratioName({ width, height }: Size): string | null {
  const shape = width / height
  for (const [w, h] of [[1, 1], [4, 5], [5, 4], [9, 16], [16, 9], [2, 3], [3, 2], [3, 4], [4, 3], [5, 7], [7, 5], [1, 2], [2, 1], [21, 9]]) {
    if (Math.abs(shape / (w / h) - 1) < 0.004) return `${w}:${h}`
  }
  return null
}

/** "1080 × 1350 · 4:5 · Instagram post": what Spyda found, in words. */
export function describeSize(size: Size) {
  const known = FORMATS.find(format => format.width === size.width && format.height === size.height)
  return [`${size.width} × ${size.height}`, ratioName(size), known?.name].filter(Boolean).join(' · ')
}

export const isPdf = (file: Pick<File, 'name' | 'type'>) => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)
const isSvg = (file: Pick<File, 'name' | 'type'>) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name)

type Sheet = { blob: Blob; size: Size }

const drawn = (width: number, height: number) => {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  return canvas
}

async function svgSheet(file: File): Promise<Sheet> {
  const url = URL.createObjectURL(new Blob([file], { type: 'image/svg+xml' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const size = canvasSizeFor({ width: image.naturalWidth || 1000, height: image.naturalHeight || 1000 })
    // Drawn from the vector at 4K, so it is sharp however small the file says it is.
    const scale = Math.max(1, UHD_LONG_EDGE / Math.max(size.width, size.height))
    const canvas = drawn(size.width * scale, size.height * scale)
    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
    return { blob: await encodeCanvas(canvas, true), size }
  } finally { URL.revokeObjectURL(url) }
}

async function pictureSheet(file: File): Promise<Sheet> {
  const picture = await loadDrawable(file)
  const size = canvasSizeFor({ width: picture.width, height: picture.height })
  const long = Math.max(picture.width, picture.height)
  if ('close' in picture) picture.close()
  // A picture that is already large keeps its own file, untouched.
  const keep = long >= UHD_LONG_EDGE && /^image\/(png|jpeg|webp)$/.test(file.type)
  return { blob: keep ? file : (await pictureAt4K(file)).blob, size }
}

async function pdfSheets(file: File, report: (text: string) => void): Promise<{ sheets: Sheet[]; total: number }> {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) })
  try {
    const pdf = await task.promise
    const sheets: Sheet[] = []
    const count = Math.min(pdf.numPages, MAX_PDF_PAGES)
    for (let number = 1; number <= count; number += 1) {
      report(count > 1 ? `Reading page ${number} of ${count}` : 'Reading your PDF')
      const page = await pdf.getPage(number)
      const paper = page.getViewport({ scale: PDF_SCALE })
      const size = canvasSizeFor(paper)
      // One page is drawn at 4K; many are drawn a little smaller so a phone can hold them.
      const sharp = (count > 4 ? 2600 : UHD_LONG_EDGE) / Math.max(paper.width, paper.height)
      const viewport = page.getViewport({ scale: PDF_SCALE * sharp })
      const canvas = drawn(viewport.width, viewport.height)
      const context = canvas.getContext('2d')!
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, canvas.width, canvas.height)
      await page.render({ canvas, canvasContext: context, viewport }).promise
      sheets.push({ blob: await encodeCanvas(canvas, hasTransparency(canvas)), size })
      canvas.width = canvas.height = 1
    }
    return { sheets, total: pdf.numPages }
  } finally { void task.destroy() }
}

function breakdownWith(assetId: string, name: string, size: Size) {
  const blank = blankBreakdown({ id: 'upload', name, detail: '', ...size })
  const design = adaptBreakdownToDesignDocument(blank, { id: 'upload', provider: 'spyda-editor', sourceAsset: { fileName: name, mimeType: null } })
  const layer = makeLayer(design, 'image', { assetRef: `asset:${assetId}`, name, bounds: { x: 0, y: 0, width: 100, height: 100 } })
  return designDocumentToLegacyBreakdown({ ...design, objects: [...design.objects, layer] }, blank)
}

/** The small picture the design lists and the artboards beside the open one show. */
async function thumbnail(blob: Blob, size: Size) {
  const picture = await loadDrawable(blob)
  const scale = Math.min(1, 360 / size.width)
  const canvas = drawn(size.width * scale, size.height * scale)
  const context = canvas.getContext('2d')!
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  if ('close' in picture) picture.close()
  return canvas.toDataURL('image/jpeg', 0.8)
}

const newId = () => `spyda-${crypto.randomUUID()}`

/** Reads the file, saves it as a design of its own size and returns the design to open. */
export async function designFromUpload(file: File, report: (text: string) => void = () => {}): Promise<{ id: string; size: Size; pages: number; left: number }> {
  if (!file.size) throw new Error('That file is empty.')
  if (file.size > MAX_BYTES) throw new Error('That file is over 60 MB. Try a smaller one.')
  if (!isPdf(file) && !isSvg(file) && file.type && !file.type.startsWith('image/')) throw new Error('Upload a picture (PNG, JPG, WebP, SVG) or a PDF.')
  report('Reading its size')
  let sheets: Sheet[]
  let total = 1
  try {
    if (isPdf(file)) ({ sheets, total } = await pdfSheets(file, report))
    else sheets = [isSvg(file) ? await svgSheet(file) : await pictureSheet(file)]
  } catch (error) {
    console.warn('Spyda could not read the upload.', error)
    if ((error as Error)?.name === 'PasswordException') throw new Error('That PDF is locked with a password. Unlock it first, then upload it.')
    throw new Error(/\.hei[cf]$/i.test(file.name) ? 'This browser cannot open HEIC photos. Save it as JPG, then upload it.' : 'Spyda could not open that file. Try a PNG, JPG, WebP, SVG or PDF.')
  }
  if (!sheets.length) throw new Error('That PDF has no pages.')
  report(`Opening at ${describeSize(sheets[0].size)}`)
  const name = file.name.replace(/\.[a-z0-9]+$/i, '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Uploaded design'
  const now = new Date().toISOString()
  const assets = await Promise.all(sheets.map(sheet => putAsset(sheet.blob)))
  const thumbs: string[] = []
  for (const sheet of sheets) thumbs.push(await thumbnail(sheet.blob, sheet.size))
  const ids = sheets.map(newId)
  // Last page first, so the first page is the newest and leads the list.
  for (let index = sheets.length - 1; index >= 0; index -= 1) {
    saveProject({
      id: ids[index],
      name: index ? `${name} · Page ${index + 1}` : name,
      createdAt: now,
      updatedAt: now,
      referencePreview: null,
      generatedImage: null,
      pagePreview: thumbs[index],
      breakdown: breakdownWith(assets[index], name.slice(0, 40), sheets[index].size),
      ...(sheets.length > 1 ? { pageGroup: ids[0], pageNumber: index + 1 } : {}),
    })
  }
  return { id: ids[0], size: sheets[0].size, pages: sheets.length, left: total - sheets.length }
}
