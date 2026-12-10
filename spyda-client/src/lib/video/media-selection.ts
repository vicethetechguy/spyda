/**
 * Selecting files in a list, the way a desktop file browser does:
 * click picks one, Ctrl/Cmd/Alt-click adds or removes one, Shift-click picks
 * everything from the last click to this one (keeping what was already picked
 * when Ctrl/Cmd/Alt is held too), and Ctrl/Cmd+A picks the whole list.
 */

export type Picked = { ids: string[]; anchor: string | null }
export type Modifiers = { shift?: boolean; toggle?: boolean }

export const NOTHING: Picked = { ids: [], anchor: null }

/** The selection after clicking `id`. `order` is the list as shown. */
export function pick(current: Picked, order: string[], id: string, mods: Modifiers = {}): Picked {
  if (mods.shift) {
    const from = current.anchor != null ? order.indexOf(current.anchor) : -1
    const to = order.indexOf(id)
    if (from < 0 || to < 0) return { ids: [id], anchor: id }
    const range = order.slice(Math.min(from, to), Math.max(from, to) + 1)
    const ids = mods.toggle ? [...current.ids, ...range.filter(item => !current.ids.includes(item))] : range
    // The anchor stays, so the next Shift-click grows or shrinks from the same file.
    return { ids, anchor: current.anchor }
  }
  if (mods.toggle) {
    const ids = current.ids.includes(id) ? current.ids.filter(item => item !== id) : [...current.ids, id]
    return { ids, anchor: id }
  }
  return { ids: [id], anchor: id }
}

export function pickAll(order: string[]): Picked {
  return { ids: [...order], anchor: order[0] ?? null }
}

/** Drops ids that are no longer in the list (deleted, or moved out of the bin). */
export function keepShown(current: Picked, order: string[]): Picked {
  const ids = current.ids.filter(id => order.includes(id))
  if (ids.length === current.ids.length) return current
  return { ids, anchor: current.anchor && order.includes(current.anchor) ? current.anchor : ids[0] ?? null }
}
