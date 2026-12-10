/**
 * Spyda AI on the Edit page: captions from the transcript, on-screen titles
 * and transitions, planned by Claude Opus 5.5 on the server and applied here
 * as one undoable change.
 */
import { call, type Word } from './cut-ai'
import { TITLE_DEFAULTS, layout, newId, type MediaItem, type Title, type VideoProject } from './timeline'
import type { TransitionId } from './renderer'

export type TitleStyle = 'big' | 'headline' | 'lower-third' | 'label'
export type EditPlan = {
  summary: string
  captions: Array<{ start: number; end: number; text: string }>
  titles: Array<{ start: number; duration: number; text: string; style: TitleStyle; reason: string }>
  transitions: Array<{ after_clip: number; type: TransitionId; reason: string }>
}

export const TITLE_STYLE_LABEL: Record<TitleStyle, string> = { big: 'Title card', headline: 'Headline', 'lower-third': 'Lower third', label: 'Label' }

/** How each kind of text looks; portrait frames get smaller type (sizes are a share of the frame height). */
export function styleFor(kind: TitleStyle | 'caption', portrait: boolean): Partial<Title> {
  const p = (wide: number, tall: number) => (portrait ? tall : wide)
  switch (kind) {
    case 'caption': return { size: p(0.055, 0.034), y: p(0.86, 0.72), weight: 700, background: true, backgroundColor: '#000000', animation: 'fade', shadow: false, maxWidth: 0.86 }
    case 'big': return { size: p(0.12, 0.07), y: 0.5, weight: 800, animation: 'pop' }
    case 'headline': return { size: p(0.09, 0.055), y: 0.42, weight: 800, uppercase: true, animation: 'zoom' }
    case 'lower-third': return { size: p(0.045, 0.03), y: p(0.82, 0.78), x: p(0.3, 0.5), align: portrait ? 'center' : 'left', background: true, animation: 'slide', weight: 600, paragraphSpacing: 0.15 }
    case 'label': return { size: p(0.04, 0.026), y: p(0.12, 0.14), background: true, animation: 'fade', weight: 600, uppercase: true, letterSpacing: 0.08 }
  }
}

/** Applies the parts of the plan that are switched on. New captions replace Spyda AI's earlier captions. */
export function applyEditPlan(project: VideoProject, plan: EditPlan, use: { captions: boolean; titles: boolean[]; transitions: boolean[] }): VideoProject {
  const portrait = project.height > project.width
  const make = (start: number, duration: number, text: string, kind: TitleStyle | 'caption'): Title => ({
    ...TITLE_DEFAULTS, id: newId('title'), text, start, duration, ...styleFor(kind, portrait), ...(kind === 'caption' ? { caption: true } : {}),
  })
  let titles = project.titles
  if (use.captions && plan.captions.length) {
    titles = titles.filter(title => !title.caption)
    titles = [...titles, ...plan.captions.map(item => make(item.start, item.end - item.start, item.text, 'caption'))]
  }
  titles = [...titles, ...plan.titles.filter((_, index) => use.titles[index]).map(item => make(item.start, item.duration, item.text, item.style))]
  const placed = layout(project.clips).placed
  const changes = new Map<string, TransitionId>()
  plan.transitions.forEach((item, index) => {
    const clip = placed[item.after_clip]?.clip
    if (use.transitions[index] && clip && item.after_clip < placed.length - 1) changes.set(clip.id, item.type)
  })
  const clips = changes.size
    ? project.clips.map(clip => {
        const type = changes.get(clip.id)
        if (!type) return clip
        return { ...clip, transition: { type, duration: type === 'cut' ? 0 : clip.transition.duration > 0 ? clip.transition.duration : 0.6 } }
      })
    : project.clips
  return { ...project, clips, titles: [...titles].sort((a, b) => a.start - b.start) }
}

export async function requestEditPlan(input: {
  request: string
  duration: number
  words: Word[]
  clips: Array<{ start: number; end: number; name: string; transition: string }>
  titles: Array<{ start: number; duration: number; text: string }>
  frames: Array<{ t: number; image: string }>
}) {
  return call<EditPlan & { billing?: { creditsCharged: number; walletBalance: number } }>({ action: 'edit', ...input })
}

/** Clips with their current transition, numbered in timeline order (the plan refers to them by number). */
export function editClipList(project: VideoProject, media: MediaItem[]) {
  return layout(project.clips).placed.map(item => ({
    start: Math.round(item.start * 100) / 100,
    end: Math.round(item.end * 100) / 100,
    name: media.find(entry => entry.id === item.clip.mediaId)?.name ?? 'Clip',
    transition: item.clip.transition.type,
  }))
}
