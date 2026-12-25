import type { ElementIcon } from './element-icons.generated'
import type { FlyerElement, LibraryShape } from './shape-library'
import { findShape } from './shape-library'
import { paintAura } from './color-glow'
import type { MyElement } from './my-elements'
import { getAssetBlob } from './asset-store'

/** Elements as clear-background pictures, for the studios that take pictures: video, motion, ebooks, NFTs and Spyda AI. */

const SIDE = 1000

function sheet(aspect: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(40, Math.round(SIDE * Math.min(1, aspect)))
  canvas.height = Math.max(24, Math.round(SIDE / Math.max(1, aspect)))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('This browser could not draw that element.')
  return { canvas, context }
}
const toFile = (canvas: HTMLCanvasElement, name: string) => new Promise<File>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(new File([blob], `${name}.png`, { type: 'image/png' })) : reject(new Error('That element could not be made.')), 'image/png'))

function drawShape(context: CanvasRenderingContext2D, item: LibraryShape, width: number, height: number, color: string) {
  const line = item.open || item.native === 'line'
  const stroke = Math.max(6, Math.min(width, height) * 0.08)
  context.beginPath()
  if (item.native === 'ellipse') context.ellipse(width / 2, height / 2, width / 2, height / 2, 0, 0, Math.PI * 2)
  else if (item.native === 'rounded') context.roundRect(0, 0, width, height, Math.min(width, height) * 0.18)
  else if (item.native === 'rect') context.rect(0, 0, width, height)
  else {
    const inset = line ? stroke / 2 : 0
    const points = item.native === 'line' ? [[0, 0.5], [1, 0.5]] : item.points
    points.forEach(([x, y], index) => context[index ? 'lineTo' : 'moveTo'](inset + x * (width - inset * 2), inset + y * (height - inset * 2)))
    if (!line) context.closePath()
  }
  context.fillStyle = context.strokeStyle = color
  if (line) { context.lineWidth = stroke; context.lineCap = context.lineJoin = 'round'; context.stroke() } else context.fill()
}

export function shapePicture(item: LibraryShape, color: string) {
  const { canvas, context } = sheet(item.native === 'line' ? 12 : item.aspect)
  drawShape(context, item, canvas.width, canvas.height, color)
  return toFile(canvas, item.name)
}

export async function flyerPicture(element: FlyerElement) {
  const item = findShape(element.shapeId)
  if (!item) throw new Error('That element could not be made.')
  const { canvas, context } = sheet(item.aspect)
  drawShape(context, item, canvas.width, canvas.height, element.fill)
  const box = element.textBox ?? { x: 0.1, y: 0.1, width: 0.8, height: 0.8 }
  const lines = element.text.split('\n'), wide = box.width * canvas.width, tall = box.height * canvas.height
  const family = `"${element.fontFamily ?? 'Montserrat'}", Montserrat, sans-serif`, weight = element.fontWeight ?? '800'
  await document.fonts?.load(`${weight} 40px ${family}`).catch(() => undefined)
  context.font = `${weight} 100px ${family}`
  const size = Math.min((wide / Math.max(...lines.map(text => context.measureText(text).width), 1)) * 100, tall / lines.length / 1.12)
  context.font = `${weight} ${size}px ${family}`
  context.fillStyle = element.textColor
  context.textAlign = 'center'; context.textBaseline = 'middle'
  const middle = (box.y + box.height / 2) * canvas.height
  lines.forEach((text, index) => context.fillText(text, (box.x + box.width / 2) * canvas.width, middle + (index - (lines.length - 1) / 2) * size * 1.12))
  return toFile(canvas, element.name)
}

export function glowPicture(colors: string[], name: string) {
  const { canvas, context } = sheet(1)
  paintAura(context, canvas.width, canvas.height, { colors, softness: 0.75 })
  return toFile(canvas, `${name} glow`)
}

export async function iconPicture(icon: ElementIcon, color: string) {
  const url = URL.createObjectURL(new Blob([`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${SIDE}" height="${SIDE}" color="${color}">${icon.svg}</svg>`], { type: 'image/svg+xml' }))
  try {
    const picture = new Image()
    picture.src = url
    await picture.decode()
    const { canvas, context } = sheet(1)
    context.drawImage(picture, 0, 0, SIDE, SIDE)
    return await toFile(canvas, icon.name)
  } finally { URL.revokeObjectURL(url) }
}

/** A saved element: the picture itself when it is one, otherwise its preview. */
export async function minePicture(element: MyElement) {
  const only = element.objects.length === 1 ? element.objects[0].content.assetRef : null
  const blob = only?.startsWith('asset:') ? await getAssetBlob(only.slice(6)).catch(() => undefined) : undefined
  if (blob && /^image\/(png|jpeg|webp)$/.test(blob.type)) return new File([blob], element.name, { type: blob.type })
  const preview = await (await fetch(element.preview)).blob()
  return new File([preview], `${element.name}.png`, { type: preview.type || 'image/png' })
}
