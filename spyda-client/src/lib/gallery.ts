import { createStore, delMany, set, values } from 'idb-keyval'

/**
 * The editor's gallery: photos the person has brought into Spyda on this
 * device, newest first, ready to use again. A website can't list the phone's
 * own photos, so new ones still come through the phone's picker or camera.
 */
export type GalleryPhoto = { id: string; name: string; file: Blob; thumb: Blob; addedAt: number }

const store = createStore('spyda-gallery', 'photos')

/** Older photos make room for new ones. Designs keep their own copy, so nothing on a canvas is lost. */
const MOST = 80
const MOST_BYTES = 160 * 1024 * 1024

export function overflowing(photos: Pick<GalleryPhoto, 'id' | 'addedAt' | 'file'>[], most = MOST, mostBytes = MOST_BYTES): string[] {
  let bytes = 0
  return [...photos].sort((a, b) => b.addedAt - a.addedAt).filter((photo, index) => {
    bytes += photo.file.size
    return index >= most || (index > 0 && bytes > mostBytes)
  }).map(photo => photo.id)
}

export async function listGallery(): Promise<GalleryPhoto[]> {
  const all = await values<GalleryPhoto>(store).catch(() => [] as GalleryPhoto[])
  return all.sort((a, b) => b.addedAt - a.addedAt)
}

/** A small square for the grid. */
async function squareThumb(file: Blob, side = 320): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const cut = Math.min(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = Math.min(side, cut)
  canvas.getContext('2d')?.drawImage(bitmap, (bitmap.width - cut) / 2, (bitmap.height - cut) / 2, cut, cut, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('That picture could not be opened.')), 'image/webp', 0.82))
}

/** Keeps the photos and returns how many could not be opened. */
export async function addToGallery(files: File[]): Promise<number> {
  const now = Date.now()
  let failed = 0
  for (const [index, file] of files.entries()) {
    try {
      const photo: GalleryPhoto = { id: `${now.toString(36)}-${index}-${Math.random().toString(36).slice(2, 8)}`, name: file.name, file, thumb: await squareThumb(file), addedAt: now - index }
      // Out of room on the phone: the photo can still be placed, it just isn't kept here.
      await set(photo.id, photo, store)
    } catch { failed++ }
  }
  const extra = overflowing(await listGallery())
  if (extra.length) await delMany(extra, store).catch(() => undefined)
  return failed
}

export const removeFromGallery = (id: string) => delMany([id], store)
