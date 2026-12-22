import type { UnzipFileInfo } from 'fflate'

/** The pictures inside a zip of elements, ready to be added one by one. */

const TYPES: Record<string, string> = { png: 'image/png', svg: 'image/svg+xml', webp: 'image/webp', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' }
export const ELEMENT_ACCEPT = 'image/png,image/svg+xml,image/webp,image/jpeg,image/gif,.zip,application/zip,application/x-zip-compressed'

/** Enough for a big sticker pack, while a huge or hostile zip can't fill the computer's memory. */
const MAX_PICTURES = 300
const MAX_PICTURE_BYTES = 30 * 1024 * 1024
const MAX_TOTAL_BYTES = 400 * 1024 * 1024

export const isZip = (file: File) => /\.zip$/i.test(file.name) || /^application\/(x-)?zip(-compressed)?$/.test(file.type)

export type ZipPictures = {
  pictures: File[]
  /** Files that are not pictures Spyda can use, such as AI, PSD or text files. */
  other: number
  /** Pictures left out because they, or the zip, are too big. */
  tooBig: number
}

export async function picturesInZip(file: File): Promise<ZipPictures> {
  const { unzip } = await import('fflate')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let count = 0, total = 0, other = 0, tooBig = 0
  const wanted = ({ name, originalSize }: UnzipFileInfo) => {
    const parts = name.split(/[\\/]/)
    const base = parts[parts.length - 1]
    // Folders, and the hidden files macOS and Windows slip into zips.
    if (!base || parts.includes('__MACOSX') || base.startsWith('.') || /^(thumbs\.db|desktop\.ini)$/i.test(base)) return false
    if (!TYPES[base.split('.').pop()!.toLowerCase()]) { other += 1; return false }
    if (originalSize > MAX_PICTURE_BYTES || total + originalSize > MAX_TOTAL_BYTES || count >= MAX_PICTURES) { tooBig += 1; return false }
    count += 1
    total += originalSize
    return true
  }
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(bytes, { filter: wanted }, (error, data) => {
      if (error) reject(new Error(`${file.name} could not be opened. It may be damaged or locked with a password.`))
      else resolve(data)
    })
  })
  const pictures = Object.keys(files)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map(path => {
      const base = path.split(/[\\/]/).pop()!
      return new File([files[path] as Uint8Array<ArrayBuffer>], base, { type: TYPES[base.split('.').pop()!.toLowerCase()] })
    })
  return { pictures, other, tooBig }
}
