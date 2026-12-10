/**
 * Picture downloads in the format the user picked. Whatever the source is
 * (a stored WebP flyer, a canvas PNG), the bytes are decoded and written again
 * as a real PNG, JPG, WebP or PDF, so the file is what its name says.
 */

export type ImageFormat = 'png' | 'jpg' | 'webp' | 'pdf'

export const IMAGE_FORMATS: Array<{ id: ImageFormat; label: string; hint: string }> = [
  { id: 'png', label: 'PNG', hint: 'Sharpest. Keeps transparency' },
  { id: 'jpg', label: 'JPG', hint: 'Smaller. Opens everywhere' },
  { id: 'webp', label: 'WebP', hint: 'Smallest. For websites' },
  { id: 'pdf', label: 'PDF', hint: 'For printing and sharing' },
]

export const MIME: Record<ImageFormat, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', pdf: 'application/pdf' }

/** The format a file name says it is, if it is one of ours. */
export function formatOfName(name: string): ImageFormat | null {
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase()
  if (ext === 'jpeg' || ext === 'jpg') return 'jpg'
  return ext === 'png' || ext === 'webp' || ext === 'pdf' ? ext : null
}

export function withExtension(name: string, format: ImageFormat) {
  const base = name.replace(/\.[a-z0-9]+$/i, '') || 'spyda-design'
  return `${base}.${format}`
}

let webp: boolean | null = null
/** Some browsers (older Safari) cannot write WebP. */
export function canWriteWebp() {
  if (webp == null) {
    try {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = 1
      webp = canvas.toDataURL('image/webp').startsWith('data:image/webp')
    } catch { webp = false }
  }
  return webp
}

/** The picture drawn on a canvas, plus whether any of it is see-through. */
export async function decodeToCanvas(blob: Blob) {
  const bitmap = await createImageBitmap(blob).catch(() => { throw new Error('This picture could not be read, so it could not be converted. Nothing was charged.') })
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data
  let transparent = false
  for (let i = 3; i < data.length; i += 4 * 7) if (data[i] < 255) { transparent = true; break }
  return { canvas, transparent }
}

/** A copy on white, for formats that cannot hold transparency. */
function onWhite(source: HTMLCanvasElement) {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const context = canvas.getContext('2d')!
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0)
  return canvas
}

/** How round the corners of a rounded download are: a share of the picture's shorter side, like the board in the editor. */
export const CORNER_SHARE = 0.04

/** A copy with rounded corners; outside them is see-through. */
export function roundCorners(source: HTMLCanvasElement, share = CORNER_SHARE) {
  const canvas = document.createElement('canvas')
  canvas.width = source.width
  canvas.height = source.height
  const context = canvas.getContext('2d')!
  const radius = Math.round(Math.min(source.width, source.height) * share)
  context.beginPath()
  context.roundRect(0, 0, canvas.width, canvas.height, radius)
  context.clip()
  context.drawImage(source, 0, 0)
  return canvas
}

export function encodeCanvas(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => {
    if (blob && blob.type === type) resolve(blob)
    else reject(new Error(`This browser cannot save ${type.split('/')[1].toUpperCase()} files. Pick another format. Nothing was charged.`))
  }, type, quality))
}

/**
 * The picture as a real file of `format`. Already right? The bytes are kept untouched.
 * `rounded` cuts the corners round: see-through in PNG, WebP and PDF; JPG cannot be see-through, so its corners are white.
 */
export async function convertImage(blob: Blob, format: ImageFormat, quality = 0.95, rounded = false): Promise<Blob> {
  if (!rounded && format !== 'pdf' && blob.type === MIME[format]) return blob
  const decoded = await decodeToCanvas(blob)
  const canvas = rounded ? roundCorners(decoded.canvas) : decoded.canvas
  const transparent = decoded.transparent || rounded
  if (format === 'png') return encodeCanvas(canvas, 'image/png')
  if (format === 'webp') return encodeCanvas(canvas, 'image/webp', quality)
  if (format === 'jpg') return encodeCanvas(transparent ? onWhite(canvas) : canvas, 'image/jpeg', quality)
  // PDF: one page the size of the picture.
  const { jsPDF } = await import('jspdf')
  const { width, height } = canvas
  const pdf = new jsPDF({ unit: 'px', format: [width, height], orientation: width > height ? 'landscape' : 'portrait', hotfixes: ['px_scaling'], compress: true })
  if (transparent) pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, 0, width, height)
  else pdf.addImage(canvas.toDataURL('image/jpeg', quality), 'JPEG', 0, 0, width, height)
  return pdf.output('blob')
}
