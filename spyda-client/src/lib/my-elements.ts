import { createStore, del, set, values } from 'idb-keyval'
import type { DesignObject } from '../core/design-document'

/**
 * My elements: layers the user saves (a logo lock-up, a badge, a styled
 * headline, an uploaded sticker) to drop into any design later. Stored in this
 * browser with a small preview; pictures stay in the local asset store, so the
 * saved layers keep pointing at them.
 */
export type MyElement = {
  id: string
  name: string
  /** A PNG data URL for the library tile. */
  preview: string
  /** The layers as they were, positioned on the design they came from. */
  objects: DesignObject[]
  /** That design's size in pixels, to keep the element's size when it goes into another format. */
  canvas: { width: number; height: number }
  createdAt: number
}

const store = createStore('spyda-my-elements', 'elements')

export async function listMyElements() {
  const all = await values<MyElement>(store).catch(() => [] as MyElement[])
  return all.sort((a, b) => b.createdAt - a.createdAt)
}

export async function saveMyElement(input: Omit<MyElement, 'id' | 'createdAt'>, createdAt = Date.now()) {
  const element: MyElement = { ...input, id: `element-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, createdAt }
  await set(element.id, element, store)
  return element
}

export const removeMyElement = (id: string) => del(id, store)

type Box = { x: number; y: number; width: number; height: number }

/** The box around all the layers, in percent of their canvas. */
export function unionBox(objects: DesignObject[]): Box | null {
  const boxes = objects.map(object => object.transform.bounds).filter((box): box is Box => Boolean(box))
  if (!boxes.length) return null
  const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y))
  const right = Math.max(...boxes.map(box => box.x + box.width)), bottom = Math.max(...boxes.map(box => box.y + box.height))
  return { x, y, width: right - x, height: bottom - y }
}

/**
 * Fresh copies of a saved element for a design of `target` pixels: new ids
 * and groups, centred, the same size relative to the canvas as when it was
 * saved (shrunk if it would not fit), with type and outlines scaled to match.
 */
export function placeMyElement(element: MyElement, target: { width: number; height: number }, topZ: number, newId: () => string): DesignObject[] {
  const union = unionBox(element.objects)
  if (!union) return []
  const src = element.canvas
  const unionW = (union.width / 100) * src.width, unionH = (union.height / 100) * src.height
  let scale = Math.min(target.width, target.height) / Math.max(1, Math.min(src.width, src.height))
  // Never wider or taller than 85% of the new canvas.
  scale = Math.min(scale, (target.width * 0.85) / Math.max(1, unionW), (target.height * 0.85) / Math.max(1, unionH))
  const offsetX = (target.width - unionW * scale) / 2, offsetY = (target.height - unionH * scale) / 2
  const groups = new Map<string, string>()
  const ordered = [...element.objects].sort((a, b) => a.zIndex - b.zIndex)
  // Several loose layers come back as one group, so they move together.
  const sharedGroup = ordered.length > 1 && ordered.some(object => !object.relationships.groupId) ? `group-${newId().slice(6)}` : null
  let z = topZ
  return ordered.map(source => {
    const copy: DesignObject = structuredClone(source)
    copy.id = newId()
    copy.zIndex = ++z
    copy.status = { visible: true, removed: false, consumed: false }
    copy.protection = { ...copy.protection, locked: false }
    const group = source.relationships.groupId
    if (group) {
      if (!groups.has(group)) groups.set(group, `group-${newId().slice(6)}`)
      copy.relationships = { ...copy.relationships, groupId: groups.get(group)! }
    } else if (sharedGroup) {
      copy.relationships = { ...copy.relationships, groupId: sharedGroup }
    }
    const box = source.transform.bounds
    if (box) {
      const px = ((box.x - union.x) / 100) * src.width * scale + offsetX
      const py = ((box.y - union.y) / 100) * src.height * scale + offsetY
      copy.transform.bounds = {
        x: (px / target.width) * 100,
        y: (py / target.height) * 100,
        width: ((box.width / 100) * src.width * scale / target.width) * 100,
        height: ((box.height / 100) * src.height * scale / target.height) * 100,
      }
    }
    if (copy.style.fontSize) copy.style.fontSize = Math.max(4, Math.round(copy.style.fontSize * scale * 10) / 10)
    if (copy.style.strokeWidth) copy.style.strokeWidth = Math.round(copy.style.strokeWidth * scale * 10) / 10
    if (copy.style.letterSpacing) copy.style.letterSpacing = Math.round(copy.style.letterSpacing * scale * 100) / 100
    if (copy.style.borderRadius) copy.style.borderRadius = Math.round(copy.style.borderRadius * scale)
    return copy
  })
}
