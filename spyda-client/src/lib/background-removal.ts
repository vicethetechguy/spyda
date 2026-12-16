/**
 * Remove background: the picture comes back as a PNG at its full size, the
 * subject's own pixels kept and everything behind it made see-through.
 *
 * Two changes from the first version, which left parts of the background in:
 * - the model runs on its full-quality weights (isnet_fp16) instead of the
 *   compressed ones (isnet_quint8), which lost detail at the subject's edge;
 * - its mask is cleaned before it is applied (see `cleanMask`): a faint veil
 *   of leftover background is cleared and stray scraps away from the subject
 *   are dropped.
 *
 * A stronger model (BiRefNet Lite on WebGPU) was tried and taken out: on a test
 * machine its WebGPU path returned an empty mask, the same fault the SAM worker
 * records, and nothing here can tell a broken graphics driver from a good one.
 */

/** The mask is worked on at this size at most; it is scaled up smoothly after. */
const MODEL_EDGE = 1024

/** The cut-out model's alpha for the picture, at `width` × `height`. */
async function modelMask(source: Blob, width: number, height: number): Promise<Uint8Array> {
  const { removeBackground } = await import('@imgly/background-removal')
  const cut = await removeBackground(source, { model: 'isnet_fp16' })
  const bitmap = await createImageBitmap(cut)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, width, height)
  bitmap.close()
  const { data } = context.getImageData(0, 0, width, height)
  const alpha = new Uint8Array(width * height)
  for (let index = 0; index < alpha.length; index += 1) alpha[index] = data[index * 4 + 3]
  return alpha
}

/**
 * Cleans a 0-255 mask in place:
 * - near-clear becomes clear and near-solid becomes solid, so a faint veil of
 *   background does not survive and the subject has no see-through patches;
 * - small islands that are not joined to the subject are dropped (the scraps
 *   of background a model sometimes keeps), while anything sizeable stays, so
 *   two people or a product and its shadow both survive.
 */
export function cleanMask(alpha: Uint8Array, width: number, height: number) {
  const LOW = 20, HIGH = 235
  for (let index = 0; index < alpha.length; index += 1) {
    const value = alpha[index]
    if (value <= LOW) alpha[index] = 0
    else if (value >= HIGH) alpha[index] = 255
    else alpha[index] = Math.round(((value - LOW) / (HIGH - LOW)) * 255)
  }

  // Connected areas of anything not clear, 4-neighbour flood fill.
  const label = new Int32Array(alpha.length)
  const sizes: number[] = [0]
  const stack: number[] = []
  for (let start = 0; start < alpha.length; start += 1) {
    if (!alpha[start] || label[start]) continue
    const id = sizes.length
    let size = 0
    label[start] = id
    stack.push(start)
    while (stack.length) {
      const at = stack.pop()!
      size += 1
      const x = at % width
      if (at >= width && alpha[at - width] && !label[at - width]) { label[at - width] = id; stack.push(at - width) }
      if (at + width < alpha.length && alpha[at + width] && !label[at + width]) { label[at + width] = id; stack.push(at + width) }
      if (x > 0 && alpha[at - 1] && !label[at - 1]) { label[at - 1] = id; stack.push(at - 1) }
      if (x < width - 1 && alpha[at + 1] && !label[at + 1]) { label[at + 1] = id; stack.push(at + 1) }
    }
    sizes.push(size)
  }
  const largest = Math.max(0, ...sizes)
  if (!largest) return alpha
  // An island survives if it is a real part of the picture: at least half a
  // percent of the frame or a tenth of the main subject.
  const keep = sizes.map(size => size >= Math.min(largest * 0.1, alpha.length * 0.005))
  for (let index = 0; index < alpha.length; index += 1) {
    if (alpha[index] && !keep[label[index]]) alpha[index] = 0
  }
  return alpha
}

/** The picture with its background removed, as a full-size PNG. */
export async function removePictureBackground(source: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(source)
  const width = bitmap.width, height = bitmap.height
  const scale = Math.min(1, MODEL_EDGE / Math.max(width, height))
  const mw = Math.max(1, Math.round(width * scale)), mh = Math.max(1, Math.round(height * scale))

  const alpha = await modelMask(source, mw, mh)
  cleanMask(alpha, mw, mh)

  // The mask, scaled up smoothly to the picture's own size.
  const maskCanvas = document.createElement('canvas')
  maskCanvas.width = mw
  maskCanvas.height = mh
  const maskImage = new ImageData(mw, mh)
  for (let index = 0; index < alpha.length; index += 1) maskImage.data[index * 4 + 3] = alpha[index]
  maskCanvas.getContext('2d')!.putImageData(maskImage, 0, 0)

  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const context = out.getContext('2d')!
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  context.globalCompositeOperation = 'destination-in'
  context.imageSmoothingEnabled = true
  context.imageSmoothingQuality = 'high'
  context.drawImage(maskCanvas, 0, 0, width, height)
  context.globalCompositeOperation = 'source-over'
  return new Promise((resolve, reject) => out.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The cut-out could not be saved.'))), 'image/png'))
}
