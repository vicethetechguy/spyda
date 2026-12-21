/**
 * Spyda AI on the video studio's Color, Sound, Photo, Export, Media and
 * Mixer pages. Each page describes itself to Claude (context), Claude returns
 * a plan in the page's own settings (api/_video-assist.ts), and the page
 * applies it in one step that can be undone. Pure data; the editor owns the
 * media elements and the conversation.
 */
import { call } from './cut-ai'
import { withColor, type ClipColor, type Wheel } from './color'
import { NEUTRAL_GRADE, type BlendMode, type Grade } from './renderer'
import { layout, placeOverlays, withSound, withStyle, type Clip, type ClipMoveType, type MediaItem, type SoundLane, type SoundMix, type VideoProject } from './timeline'
import { NEUTRAL_ADJUST, type Adjust, type PhotoEdit, type PhotoText } from '../photo-edit'

export type AssistPage = 'color' | 'sound' | 'photo' | 'export' | 'media' | 'mixer'
export const ASSIST_CREDITS = 250

export type ColorPlan = { summary: string; looks: Array<{ clips: number[]; grade: Grade; lift: Wheel; gamma: Wheel; gain: Wheel; reason: string }> }
export type SoundPlan = { summary: string; lanes: Record<SoundLane, { volume: number; pan: number; mute: boolean; enhance: boolean }>; master: number; limiter: boolean; duck: { on: boolean; amount: number } }
export type PhotoPlan = { summary: string; filter: string; adjust: Adjust; aspect: string; remove_background: boolean; texts: Array<{ text: string; x: number; y: number; size: number; color: string; weight: number; shadow: boolean }> }
export type ExportPlan = { summary: string; format: 'landscape' | 'portrait' | 'square' | 'post'; fps: 24 | 30 | 60; quality: 'standard' | 'high' | 'max' }
export type MediaPlan = { summary: string; folders: Array<{ name: string; items: string[] }>; favourites: string[]; add_to_timeline: string[]; found: string[] }
type MoveSetting = { type: ClipMoveType; duration: number }
export type MixerPlan = {
  summary: string
  overlays: Array<{
    overlay: number; blend: BlendMode; opacity: number
    green_screen: { on: boolean; color: string; tolerance: number; softness: number; spill: number }
    style: { radius: number; border: number; border_color: string; shadow: number }
    enter: MoveSetting; exit: MoveSetting
    position: { scale: number; x: number; y: number }
  }>
}
export type AssistPlans = { color: ColorPlan; sound: SoundPlan; photo: PhotoPlan; export: ExportPlan; media: MediaPlan; mixer: MixerPlan }
export type AnyPlan = AssistPlans[AssistPage]

export type AssistRequest = {
  page: AssistPage
  request: string
  context: string
  frames: Array<{ label: string; image: string }>
  history: Array<{ role: 'user' | 'assistant'; text: string }>
  limits?: { clips?: number; overlays?: number; mediaIds?: string[] }
}

export async function requestAssist<P extends AssistPage>(input: AssistRequest & { page: P }) {
  return call<{ plan: AssistPlans[P]; billing?: { creditsCharged: number; walletBalance: number } }>({ action: 'assist', ...input })
}

const r2 = (value: number) => Math.round(value * 100) / 100
const secs = (value: number) => `${r2(value)} s`

/* ── Color ───────────────────────────────────────────────────────── */

export function colorContext(project: VideoProject, media: MediaItem[]) {
  const { placed } = layout(project.clips)
  const lines = placed.map((item, index) => {
    const name = media.find(entry => entry.id === item.clip.mediaId)?.name ?? 'clip'
    const color = withColor(item.clip.color)
    return `${index}: ${secs(item.start)}-${secs(item.end)} ${name}; grade ${JSON.stringify(item.clip.grade)}; lift ${JSON.stringify(color.lift)} gamma ${JSON.stringify(color.gamma)} gain ${JSON.stringify(color.gain)}`
  })
  return `Clips on the main track (number: time, name, current grade and wheels):\n${lines.join('\n') || '(none)'}`
}

/** One still per clip (its middle), at most `max`, for Claude to look at. */
export function colorStillTimes(project: VideoProject, max = 6) {
  const { placed } = layout(project.clips)
  const step = Math.max(1, Math.ceil(placed.length / max))
  return placed.filter((_, index) => index % step === 0).slice(0, max).map(item => ({ t: (item.start + item.end) / 2, label: `Still of clip ${placed.indexOf(item)}` }))
}

export function applyColorPlan(project: VideoProject, plan: ColorPlan): VideoProject {
  const looks = new Map<number, ColorPlan['looks'][number]>()
  for (const look of plan.looks) for (const index of look.clips) looks.set(index, look)
  return {
    ...project,
    clips: project.clips.map((clip, index) => {
      const look = looks.get(index)
      if (!look) return clip
      const color: ClipColor = { ...withColor(clip.color), lift: look.lift, gamma: look.gamma, gain: look.gain }
      return { ...clip, grade: { ...NEUTRAL_GRADE, ...look.grade }, color }
    }),
  }
}

const GRADE_WORDS: Partial<Record<keyof Grade, [string, string]>> = {
  exposure: ['darker', 'brighter'], contrast: ['softer contrast', 'more contrast'], saturation: ['less colour', 'more colour'],
  temperature: ['cooler', 'warmer'], vibrance: ['muted', 'more vibrant'], highlights: ['highlights down', 'highlights up'], shadows: ['shadows down', 'shadows lifted'],
}

export function colorChanges(plan: ColorPlan, clipCount: number) {
  return plan.looks.map(look => {
    const who = look.clips.length === clipCount ? 'Every clip' : look.clips.length === 1 ? `Clip ${look.clips[0] + 1}` : `Clips ${look.clips.map(index => index + 1).join(', ')}`
    const words = (Object.keys(GRADE_WORDS) as Array<keyof Grade>).filter(key => Math.abs(look.grade[key]) >= 0.05).map(key => GRADE_WORDS[key]![look.grade[key] > 0 ? 1 : 0])
    if (look.grade.vignette >= 0.05) words.push('vignette')
    if (look.grade.fade >= 0.05) words.push('faded blacks')
    if ([look.lift, look.gamma, look.gain].some(wheel => Math.hypot(wheel.x, wheel.y) >= 0.05)) words.push('colour wheels toned')
    return `${who}: ${words.join(', ') || 'neutral grade'}`
  })
}

/* ── Sound ───────────────────────────────────────────────────────── */

export function soundContext(project: VideoProject, media: MediaItem[]) {
  const sound = withSound(project.sound)
  const on = (lane: SoundLane) => lane === 'video'
    ? project.clips.filter(clip => media.find(item => item.id === clip.mediaId)?.kind === 'video' && !clip.muted).length + ' video clips with sound'
    : project.audio.filter(item => (item.lane ?? 'music') === lane).map(item => media.find(entry => entry.id === item.mediaId)?.name ?? 'audio').join(', ') || 'nothing'
  const lanes = (['video', 'voice', 'music', 'sfx'] as SoundLane[]).map(lane => `${lane}: ${JSON.stringify(sound.lanes[lane])}; on it: ${on(lane)}`)
  return `Tracks:\n${lanes.join('\n')}\nMaster ${sound.master}, limiter ${sound.limiter ? 'on' : 'off'}. Ducking: ${JSON.stringify(project.duck ?? { on: false, amount: 0.6 })}.`
}

export function applySoundPlan(project: VideoProject, plan: SoundPlan): VideoProject {
  const current = withSound(project.sound)
  const lanes = Object.fromEntries((Object.keys(current.lanes) as SoundLane[]).map(lane => [lane, { ...current.lanes[lane], ...plan.lanes[lane] }])) as SoundMix['lanes']
  return { ...project, sound: { lanes, master: plan.master, limiter: plan.limiter }, duck: plan.duck }
}

const LANE_NAME: Record<SoundLane, string> = { video: 'Clip sound', voice: 'Voice', music: 'Music', sfx: 'Effects' }
export function soundChanges(plan: SoundPlan, before: VideoProject) {
  const old = withSound(before.sound)
  const lines = (Object.keys(plan.lanes) as SoundLane[]).flatMap(lane => {
    const next = plan.lanes[lane], was = old.lanes[lane]
    const parts: string[] = []
    if (Math.abs(next.volume - was.volume) >= 0.02) parts.push(`${Math.round(was.volume * 100)}% → ${Math.round(next.volume * 100)}%`)
    if (next.mute !== was.mute) parts.push(next.mute ? 'muted' : 'unmuted')
    if (next.enhance !== was.enhance) parts.push(next.enhance ? 'voice clean-up on' : 'clean-up off')
    if (Math.abs(next.pan - was.pan) >= 0.05) parts.push(`pan ${next.pan > 0 ? 'right' : next.pan < 0 ? 'left' : 'centre'}`)
    return parts.length ? [`${LANE_NAME[lane]}: ${parts.join(', ')}`] : []
  })
  const duck = before.duck ?? { on: false, amount: 0.6 }
  if (plan.duck.on !== duck.on || (plan.duck.on && Math.abs(plan.duck.amount - duck.amount) >= 0.05)) lines.push(plan.duck.on ? `Music dips ${Math.round(plan.duck.amount * 100)}% under speech` : 'Music ducking off')
  if (Math.abs(plan.master - old.master) >= 0.02) lines.push(`Master ${Math.round(plan.master * 100)}%`)
  if (plan.limiter !== old.limiter) lines.push(plan.limiter ? 'Limiter on' : 'Limiter off')
  return lines
}

/* ── Photo ───────────────────────────────────────────────────────── */

export function photoContext(edit: PhotoEdit, photo: { name: string; width: number; height: number }, cutOut: boolean) {
  return `Photo "${photo.name}", ${photo.width} × ${photo.height}. Current filter ${edit.filter}; adjustments ${JSON.stringify(edit.adjust)}; crop ${JSON.stringify(edit.crop)}; ${edit.texts.length} text${edit.texts.length === 1 ? '' : 's'} on it; background ${cutOut ? 'already removed' : 'still there'}.`
}

/** The photo with the plan's look and text (background removal and cropping are the page's own steps). */
export function applyPhotoPlan(edit: PhotoEdit, plan: PhotoPlan, newId: () => string): PhotoEdit {
  const texts: PhotoText[] = plan.texts.map(item => ({ id: newId(), text: item.text, x: item.x, y: item.y, size: item.size, color: item.color, font: 'Inter', weight: item.weight, shadow: item.shadow, background: null }))
  return { ...edit, filter: plan.filter, adjust: { ...NEUTRAL_ADJUST, ...plan.adjust }, texts: [...edit.texts, ...texts] }
}

export function photoChanges(plan: PhotoPlan, filters: Array<{ id: string; name: string }>) {
  const lines: string[] = []
  const filter = filters.find(item => item.id === plan.filter)
  if (plan.filter !== 'custom' && filter) lines.push(`Filter: ${filter.name}`)
  const moved = (Object.keys(plan.adjust) as Array<keyof Adjust>).filter(key => Math.abs(plan.adjust[key]) >= 0.05)
  if (moved.length) lines.push(`Adjust: ${moved.map(key => `${key} ${plan.adjust[key] > 0 ? '+' : ''}${Math.round(plan.adjust[key] * 100)}`).join(', ')}`)
  if (plan.aspect !== 'keep' && plan.aspect !== 'free') lines.push(`Crop to ${plan.aspect === 'original' ? 'the original shape' : plan.aspect}`)
  if (plan.remove_background) lines.push('Remove the background')
  for (const text of plan.texts) lines.push(`Add text “${text.text}”`)
  return lines
}

/* ── Export ──────────────────────────────────────────────────────── */

export const FORMAT_LABEL: Record<ExportPlan['format'], string> = { landscape: '16:9 landscape', portrait: '9:16 vertical', square: '1:1 square', post: '4:5 feed post' }
export const QUALITY_LABEL: Record<ExportPlan['quality'], string> = { standard: 'Standard quality', high: 'High quality', max: 'Maximum quality' }

export function exportContext(settings: { format: string; fps: number; quality: string; length: number; clips: number }) {
  const own = /^source-(\d+)x(\d+)$/.exec(settings.format)
  const format = own ? `the footage's own shape (${own[1]} × ${own[2]}); only change it when the person asks for a platform's shape` : settings.format
  return `Current export settings: format ${format}, ${settings.fps} fps, quality ${settings.quality}. The edit is ${secs(settings.length)} long with ${settings.clips} clips.`
}

export function exportChanges(plan: ExportPlan, before: { format: string; fps: number; quality: string }) {
  const lines: string[] = []
  if (plan.format !== before.format) lines.push(`Frame: ${FORMAT_LABEL[plan.format]}`)
  if (plan.fps !== before.fps) lines.push(`${plan.fps} frames a second`)
  if (plan.quality !== before.quality) lines.push(QUALITY_LABEL[plan.quality])
  return lines
}

/* ── Media ───────────────────────────────────────────────────────── */

export function mediaContext(media: MediaItem[], usage: Map<string, number>, folders: string[]) {
  const files = media.filter(item => !item.sfx).map(item => `${item.id} | ${item.name} | ${item.kind}${item.kind === 'image' ? '' : ` ${secs(item.duration)}`} | ${item.width}×${item.height} | folder ${item.folder ?? '-'} | ${item.favourite ? 'starred' : '-'} | used ${usage.get(item.id) ?? 0}×`)
  return `Folders: ${folders.join(', ') || '(none)'}\nFiles (id | name | kind and length | size | folder | starred | times used in the edit):\n${files.join('\n') || '(none)'}`
}

/** Small pictures of visual files, for "find" questions. */
export function mediaFrames(media: MediaItem[], max = 6) {
  return media.filter(item => !item.sfx && item.kind !== 'audio' && item.thumbnail?.startsWith('data:image/')).slice(0, max).map(item => ({ label: `File ${item.id} (${item.name}):`, image: item.thumbnail! }))
}

export function mediaChanges(plan: MediaPlan, media: MediaItem[]) {
  const name = (id: string) => media.find(item => item.id === id)?.name ?? 'a file'
  const lines = plan.folders.map(folder => `Folder “${folder.name}”: ${folder.items.length} file${folder.items.length === 1 ? '' : 's'}`)
  if (plan.favourites.length) lines.push(`Star ${plan.favourites.length === 1 ? name(plan.favourites[0]) : `${plan.favourites.length} files`}`)
  if (plan.add_to_timeline.length) lines.push(`Add ${plan.add_to_timeline.length === 1 ? name(plan.add_to_timeline[0]) : `${plan.add_to_timeline.length} files`} to the edit`)
  return lines
}

/** The media list with the plan's folders and stars (adding to the edit is the editor's own step). */
export function applyMediaPlan(media: MediaItem[], folders: string[], plan: MediaPlan) {
  const folderOf = new Map<string, string>()
  for (const folder of plan.folders) for (const id of folder.items) folderOf.set(id, folder.name)
  const stars = new Set(plan.favourites)
  return {
    media: media.map(item => (folderOf.has(item.id) || stars.has(item.id) ? { ...item, ...(folderOf.has(item.id) ? { folder: folderOf.get(item.id) } : {}), ...(stars.has(item.id) ? { favourite: true } : {}) } : item)),
    folders: [...new Set([...folders, ...plan.folders.map(folder => folder.name)])],
  }
}

/* ── Mixer ───────────────────────────────────────────────────────── */

export function mixerContext(project: VideoProject, media: MediaItem[]) {
  const placed = placeOverlays(project.overlays)
  const lines = placed.map((item, index) => {
    const clip = item.clip
    const style = withStyle(clip.style)
    return `${index}: ${media.find(entry => entry.id === clip.mediaId)?.name ?? 'overlay'} on V${clip.track ?? 2}, ${secs(item.start)}-${secs(item.end)}; blend ${clip.mix?.blend ?? 'normal'}; opacity ${clip.opacity ?? 1}; green screen ${JSON.stringify(clip.mix?.key ?? { on: false })}; style ${JSON.stringify(style)}; enter ${JSON.stringify(clip.enter ?? { type: 'none', duration: 0.5 })}; exit ${JSON.stringify(clip.exit ?? { type: 'none', duration: 0.5 })}; position ${JSON.stringify({ scale: clip.transform.scale, x: clip.transform.x, y: clip.transform.y })}`
  })
  return `Overlay clips (number: name, track, time, current settings):\n${lines.join('\n') || '(none: put a clip on a track above the main one first)'}`
}

export function mixerStillTimes(project: VideoProject, max = 4) {
  return placeOverlays(project.overlays).slice(0, max).map((item, index) => ({ t: (item.start + item.end) / 2, label: `Still while overlay ${index} is on screen` }))
}

const DEFAULT_KEY = { on: false, color: '#00b140', tolerance: 0.4, softness: 0.1, spill: 0.3 }
const DEFAULT_MASK = { shape: 'none' as const, x: 0.5, y: 0.5, width: 0.6, height: 0.6, feather: 0.05, invert: false }

export function applyMixerPlan(project: VideoProject, plan: MixerPlan): VideoProject {
  const order = placeOverlays(project.overlays).map(item => item.clip.id)
  const byId = new Map(plan.overlays.map(item => [order[item.overlay], item]))
  return {
    ...project,
    overlays: (project.overlays ?? []).map((clip: Clip) => {
      const item = byId.get(clip.id)
      if (!item) return clip
      return {
        ...clip,
        opacity: item.opacity,
        mix: { blend: item.blend, key: { ...DEFAULT_KEY, ...clip.mix?.key, ...item.green_screen }, mask: clip.mix?.mask ?? DEFAULT_MASK },
        style: { ...withStyle(clip.style), radius: item.style.radius, border: item.style.border, borderColor: item.style.border_color, shadow: item.style.shadow },
        enter: item.enter, exit: item.exit,
        transform: { ...clip.transform, scale: item.position.scale, x: item.position.x, y: item.position.y },
      }
    }),
  }
}

export function mixerChanges(plan: MixerPlan, project: VideoProject, media: MediaItem[]) {
  const placed = placeOverlays(project.overlays)
  return plan.overlays.map(item => {
    const clip = placed[item.overlay]?.clip
    const name = (clip && media.find(entry => entry.id === clip.mediaId)?.name) || `Overlay ${item.overlay + 1}`
    const parts: string[] = []
    if (item.green_screen.on && !clip?.mix?.key?.on) parts.push('green screen removed')
    if (item.blend !== (clip?.mix?.blend ?? 'normal')) parts.push(`${item.blend} blend`)
    if (Math.abs(item.opacity - (clip?.opacity ?? 1)) >= 0.02) parts.push(`${Math.round(item.opacity * 100)}% opacity`)
    if (item.style.radius >= 0.01 || item.style.shadow >= 0.05) parts.push('picture-in-picture style')
    if (item.enter.type !== (clip?.enter?.type ?? 'none')) parts.push(`enters with ${item.enter.type}`)
    if (item.exit.type !== (clip?.exit?.type ?? 'none')) parts.push(`leaves with ${item.exit.type}`)
    if (clip && (Math.abs(item.position.scale - clip.transform.scale) >= 0.02 || Math.abs(item.position.x - clip.transform.x) >= 0.02 || Math.abs(item.position.y - clip.transform.y) >= 0.02)) parts.push('moved and resized')
    return `${name}: ${parts.join(', ') || 'settings tidied'}`
  })
}
