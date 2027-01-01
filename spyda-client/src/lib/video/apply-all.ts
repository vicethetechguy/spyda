import { withColor } from './color'
import { NEUTRAL_GRADE } from './renderer'
import { TITLE_DEFAULTS, clipLength, type AudioTrackItem, type Clip, type Title, type VideoProject } from './timeline'

/**
 * "Apply to all": what was set on one clip, text or sound, given to the others
 * like it. Only the named part is copied; everything else about them stays.
 */

export type ClipPart = 'speed' | 'sound' | 'fades' | 'framing' | 'colour' | 'effect' | 'transition' | 'frame' | 'moves'
export type TitlePart = 'style' | 'place'
export type SoundPart = 'volume' | 'fades'

/** Where a clip sits, its border and how it arrives mean something else on the main track, so they stay among clips of its own kind. */
const OWN_KIND: readonly ClipPart[] = ['framing', 'frame', 'moves']

const clipParts: Record<ClipPart, (from: Clip, to: Clip) => Partial<Clip>> = {
  speed: from => ({ speed: from.speed }),
  sound: from => ({ volume: from.volume, muted: from.muted }),
  fades: (from, to) => ({ fadeIn: Math.min(from.fadeIn ?? 0, clipLength(to) / 2), fadeOut: Math.min(from.fadeOut ?? 0, clipLength(to) / 2) }),
  framing: from => ({ fit: from.fit, transform: { ...from.transform }, motion: from.motion, opacity: from.opacity }),
  colour: from => ({ grade: { ...NEUTRAL_GRADE, ...from.grade }, color: structuredClone(withColor(from.color)) }),
  effect: from => ({ effect: from.effect, amount: from.amount }),
  transition: from => ({ transition: { ...from.transition } }),
  frame: from => ({ style: from.style && { ...from.style } }),
  moves: from => ({ enter: from.enter && { ...from.enter }, exit: from.exit && { ...from.exit } }),
}

/** How many clips (or cuts, for a transition) `part` of this clip would reach, itself included. */
export function clipReach(project: VideoProject, id: string, part: ClipPart) {
  const main = project.clips.length, over = project.overlays?.length ?? 0
  const onMain = project.clips.some(clip => clip.id === id)
  if (part === 'transition') return onMain ? Math.max(0, main - 1) : 0
  return OWN_KIND.includes(part) ? (onMain ? main : over) : main + over
}

export function applyClipPart(project: VideoProject, id: string, part: ClipPart): VideoProject {
  const onMain = project.clips.some(clip => clip.id === id)
  const from = [...project.clips, ...(project.overlays ?? [])].find(clip => clip.id === id)
  if (!from) return project
  const own = OWN_KIND.includes(part)
  const give = (clip: Clip) => (clip.id === id ? clip : { ...clip, ...clipParts[part](from, clip) })
  return {
    ...project,
    clips: own && !onMain ? project.clips : project.clips.map(give),
    ...(project.overlays ? { overlays: part === 'transition' || (own && onMain) ? project.overlays : project.overlays.map(give) } : {}),
  }
}

const STYLE = ['size', 'color', 'font', 'weight', 'animation', 'background', 'backgroundColor', 'lineHeight', 'paragraphSpacing', 'letterSpacing', 'italic', 'uppercase', 'outlineColor', 'outlineWidth', 'shadow', 'accent', 'look'] as const
const PLACE = ['x', 'y', 'align', 'maxWidth', 'rotate', 'free'] as const

/** Texts and captions are styled apart: each only reaches its own. */
const alike = (from: Title) => (title: Title) => Boolean(title.caption) === Boolean(from.caption)
export const titleReach = (project: VideoProject, from: Title) => project.titles.filter(alike(from)).length

export function applyTitlePart(project: VideoProject, id: string, part: TitlePart): VideoProject {
  const from = project.titles.find(title => title.id === id)
  if (!from) return project
  const full = { ...TITLE_DEFAULTS, ...from }
  const patch = Object.fromEntries((part === 'style' ? STYLE : PLACE).map(key => [key, full[key]])) as Partial<Title>
  const same = alike(from)
  return {
    ...project,
    // Text that follows something in the picture keeps following it.
    titles: project.titles.map(title => (title.id === id || !same(title) || (part === 'place' && title.tracking) ? title : { ...title, ...patch })),
  }
}

const laneOf = (track: AudioTrackItem) => track.lane ?? 'music'
export const soundReach = (project: VideoProject, from: AudioTrackItem) => project.audio.filter(track => laneOf(track) === laneOf(from)).length

/** Reaches the sounds on the same track: music, voice or sound effects. */
export function applySoundPart(project: VideoProject, id: string, part: SoundPart): VideoProject {
  const from = project.audio.find(track => track.id === id)
  if (!from) return project
  const give = (track: AudioTrackItem): AudioTrackItem => {
    const half = (track.out - track.in) / 2
    return part === 'volume' ? { ...track, volume: from.volume } : { ...track, fadeIn: Math.min(from.fadeIn, half), fadeOut: Math.min(from.fadeOut, half) }
  }
  return { ...project, audio: project.audio.map(track => (track.id === id || laneOf(track) !== laneOf(from) ? track : give(track))) }
}
