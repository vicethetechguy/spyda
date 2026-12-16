import { createStore, del, get, keys, set } from 'idb-keyval'
import { mentionedBrands, plainBrandText } from './brands'

/**
 * The motion design production pipeline: ten stages from creative discovery to
 * delivery, with a review gate before production. A pipeline (and its uploaded
 * files) is saved on this device; the AI stages run on the server
 * (api/_motion-pipeline.ts) and only see what each stage sends.
 */

export const STAGES = [
  { id: 'discovery', tab: 'Discovery', n: 1, title: 'Creative discovery', model: 'Claude Opus 5.5', short: 'Your website: brand, fonts, colours, message' },
  { id: 'direction', tab: 'Direction', n: 2, title: 'Creative direction', model: 'GPT', short: 'Concepts and art direction' },
  { id: 'research', tab: 'Research', n: 3, title: 'Visual research', model: 'Claude Opus 5.5', short: 'Study references and templates' },
  { id: 'script', tab: 'Script', n: 4, title: 'Script and storytelling', model: 'Groq', short: 'Hook, story, call to action' },
  { id: 'storyboard', tab: 'Storyboard', n: 5, title: 'Storyboard', model: 'Claude Opus 5.5', short: 'What each scene shows' },
  { id: 'spec', tab: 'Spec', n: 6, title: 'Motion specification', model: 'Claude Opus 5.5', short: 'Timing, easing, camera, sound' },
  { id: 'assets', tab: 'Assets', n: 7, title: 'Asset preparation', model: 'You', short: 'Logos, photos, fonts, audio' },
  { id: 'production', tab: 'Production', n: 8, title: 'Animation production', model: 'Claude Opus 5.5', short: 'Build and assemble the video' },
  { id: 'qc', tab: 'QC', n: 9, title: 'Preview and quality control', model: 'Claude Opus 5.5', short: 'Inspect scenes and refine' },
  { id: 'delivery', tab: 'Delivery', n: 10, title: 'Final rendering and delivery', model: 'Spyda', short: 'Export platform versions' },
] as const

export type StageId = typeof STAGES[number]['id']

/**
 * One motion design costs 6,800 credits for the whole process, split across the
 * stages that use AI (the database keeps the same table: motion_stage_price in
 * supabase/migrations/20261223000000_claude_prices.sql).
 * A stage is paid on its first run in a project; the next two runs (reworks,
 * refines) are free, then a new paid round starts.
 */
export const STAGE_PRICES = {
  discovery: 400,
  direction: 150,
  research: 800,
  script: 100,
  storyboard: 800,
  spec: 800,
  production: 3000,
  qc: 750,
} as const
export type ChargedStage = keyof typeof STAGE_PRICES
export const MOTION_TOTAL_CREDITS = 6800
export const FREE_REWORKS = 2

/** What the next run of a stage costs in this project (0 = a free rework). */
export function stageCost(p: Pipeline, stage: ChargedStage) {
  return (p.runs?.[stage] ?? 0) % (FREE_REWORKS + 1) === 0 ? STAGE_PRICES[stage] : 0
}

/** Free reworks left in the current paid round of a stage. */
export function freeReworksLeft(p: Pipeline, stage: ChargedStage) {
  const runs = p.runs?.[stage] ?? 0
  return runs === 0 ? 0 : (FREE_REWORKS + 1 - (runs % (FREE_REWORKS + 1))) % (FREE_REWORKS + 1)
}

/** Credits this project has used so far. */
export function creditsSpent(p: Pipeline) {
  return (Object.keys(STAGE_PRICES) as ChargedStage[])
    .reduce((sum, stage) => sum + Math.ceil((p.runs?.[stage] ?? 0) / (FREE_REWORKS + 1)) * STAGE_PRICES[stage], 0)
}

/** A successful run, counted the way the server counts it. */
export function countRun(p: Pipeline, stage: ChargedStage): Pipeline {
  return { ...p, runs: { ...p.runs, [stage]: (p.runs?.[stage] ?? 0) + 1 } }
}

export type Brief = { brand: string; audience: string; purpose: string; message: string; emotion: string; tone: string; palette: string[]; fonts?: string[]; keywords: string[] }
/** What creative discovery read from the brand's website. */
export type SiteRead = { url: string; name: string; fonts: string[]; colors: string[]; at: number }
export type Concept = { name: string; idea: string; artDirection: string; visualStyle: string; animationLanguage: string; typography: string; palette: string[] }
export type Research = { summary: string; typography: string; composition: string; colour: string; transitions: string; motionStyles: string; techniques: string[] }
export type Script = { hook: string; narrative: string; cta: string; scenes: Array<{ title: string; onScreenText: string; purpose: string; seconds: number }> }
export type Scene = { title: string; visual: string; action: string; onScreenText: string; seconds: number }
export type SoundCue = { at: number; effect: string; note: string }
export type SpecScene = {
  title: string; start: number; end: number
  elements: Array<{ element: string; animation: string; easing: string; timing: string }>
  transitionIn: string; camera: string; soundCues: SoundCue[]
}
export type Spec = { overview: string; easing: string; tempo: string; scenes: SpecScene[] }
export type QcIssue = { scene: string; time: number; severity: 'high' | 'medium' | 'low'; problem: string; fix: string }
export type Qc = { summary: string; score: number; issues: QcIssue[] }

export type AssetKind = 'brand' | 'reference' | 'logo' | 'photo' | 'illustration' | 'icon' | 'texture' | 'font' | 'audio'
export type PipelineAsset = { id: string; kind: AssetKind; name: string; type: string; size: number; thumb?: string; family?: string; duration?: number }
export type TemplatePick = { id: string; name: string; description: string; image: string }

export type PipelineFormat = 'portrait' | 'story' | 'square' | 'landscape'
export const PIPELINE_FORMATS: Record<PipelineFormat, { width: number; height: number; label: string; platforms: string }> = {
  portrait: { width: 1080, height: 1350, label: '4:5', platforms: 'Instagram and Facebook feed' },
  story: { width: 1080, height: 1920, label: '9:16', platforms: 'Reels, TikTok, Stories, Shorts' },
  square: { width: 1080, height: 1080, label: '1:1', platforms: 'Square posts, LinkedIn' },
  landscape: { width: 1920, height: 1080, label: '16:9', platforms: 'YouTube, X, websites' },
}

export type Delivery = { format: PipelineFormat; ok: boolean; checks: string[]; size: number; extension: string; at: number }

export type Pipeline = {
  id: string
  name: string
  createdAt: number
  updatedAt: number
  duration: number
  format: PipelineFormat
  assets: PipelineAsset[]
  discovery: { notes: string; website?: string; site?: SiteRead; brief?: Brief }
  direction: { notes: string; concepts?: Concept[]; chosen?: number; approved: boolean }
  research: { notes: string; templates: TemplatePick[]; analysis?: Research }
  script: { notes: string; script?: Script }
  storyboard: { message: string; scenes: Scene[]; note?: string; approved: boolean }
  spec: { notes: string; spec?: Spec; approved: boolean }
  production: { notes: string; title?: string; code?: string; version: number; error?: string }
  qc: { qc?: Qc; checkedVersion?: number }
  delivery: { formats: PipelineFormat[]; music: boolean; results: Delivery[] }
  /** Successful runs per stage, for the price of the next one. */
  runs?: Partial<Record<ChargedStage, number>>
}

export function newPipeline(name = 'Untitled motion'): Pipeline {
  const now = Date.now()
  return {
    id: `motion-${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name, createdAt: now, updatedAt: now, duration: 15, format: 'portrait', assets: [],
    discovery: { notes: '' },
    direction: { notes: '', approved: false },
    research: { notes: '', templates: [] },
    script: { notes: '' },
    storyboard: { message: '', scenes: [], approved: false },
    spec: { notes: '', approved: false },
    production: { notes: '', version: 0 },
    qc: {},
    delivery: { formats: ['portrait', 'story'], music: true, results: [] },
  }
}

/* ── the review gate ─────────────────────────────────────────────── */

export function approvals(p: Pipeline) {
  return { concept: p.direction.approved && p.direction.chosen != null, storyboard: p.storyboard.approved, spec: p.spec.approved }
}

/** Production only opens once the concept, storyboard and motion spec are approved. */
export function productionUnlocked(p: Pipeline) {
  const a = approvals(p)
  return a.concept && a.storyboard && a.spec
}

export function chosenConcept(p: Pipeline): Concept | undefined {
  return p.direction.chosen != null ? p.direction.concepts?.[p.direction.chosen] : undefined
}

/**
 * Changing an approved stage withdraws the approvals that depend on it: a new
 * concept needs a new storyboard sign-off, a new storyboard a new spec sign-off.
 */
export function invalidateFrom(p: Pipeline, stage: 'direction' | 'storyboard' | 'spec'): Pipeline {
  const next = { ...p }
  if (stage === 'direction') {
    next.storyboard = { ...next.storyboard, approved: false }
    next.spec = { ...next.spec, approved: false }
  }
  if (stage === 'storyboard') next.spec = { ...next.spec, approved: false }
  return next
}

export type StageStatus = 'done' | 'approved' | 'ready' | 'locked' | 'waiting'

export function stageStatus(p: Pipeline, id: StageId): StageStatus {
  switch (id) {
    case 'discovery': return p.discovery.brief ? 'done' : 'ready'
    case 'direction': return p.direction.approved ? 'approved' : p.discovery.brief ? 'ready' : 'waiting'
    case 'research': return p.research.analysis ? 'done' : 'ready'
    case 'script': return p.script.script ? 'done' : approvals(p).concept ? 'ready' : 'waiting'
    case 'storyboard': return p.storyboard.approved ? 'approved' : p.script.script ? 'ready' : 'waiting'
    case 'spec': return p.spec.approved ? 'approved' : p.storyboard.approved ? 'ready' : 'waiting'
    case 'assets': return p.assets.some(a => a.kind !== 'brand' && a.kind !== 'reference') ? 'done' : 'ready'
    case 'production': return !productionUnlocked(p) ? 'locked' : p.production.code ? 'done' : 'ready'
    case 'qc': return !p.production.code ? 'locked' : p.qc.qc && p.qc.checkedVersion === p.production.version ? 'done' : 'ready'
    case 'delivery': return !p.production.code ? 'locked' : p.delivery.results.some(r => r.ok) ? 'done' : 'ready'
  }
}

/** Seconds from 0, one scene after another, with the lengths scaled to fill the video. */
export function sceneTimes(scenes: Array<{ seconds: number }>, duration: number) {
  const total = scenes.reduce((sum, scene) => sum + Math.max(0.1, scene.seconds), 0) || 1
  let at = 0
  return scenes.map(scene => {
    const length = (Math.max(0.1, scene.seconds) / total) * duration
    const range = { start: Math.round(at * 100) / 100, end: Math.round((at + length) * 100) / 100 }
    at += length
    return range
  })
}

/** Frame times for quality control: each scene's middle and just after it lands. */
export function qcTimes(spec: Spec | undefined, duration: number): Array<{ t: number; scene: string }> {
  const scenes = spec?.scenes?.length ? spec.scenes : [{ title: 'Whole video', start: 0, end: duration }]
  return scenes.flatMap(scene => {
    const length = Math.max(0.2, scene.end - scene.start)
    return [
      { t: Math.min(duration - 0.05, scene.start + Math.min(0.6, length * 0.3)), scene: scene.title },
      { t: Math.min(duration - 0.05, scene.start + length * 0.75), scene: scene.title },
    ]
  }).slice(0, 14)
}

/* ── saving on this device ───────────────────────────────────────── */

const pipelineStore = createStore('spyda-motion-pipelines', 'pipelines')
const fileStore = createStore('spyda-motion-files', 'files')

export async function listPipelines(): Promise<Pipeline[]> {
  const ids = await keys(pipelineStore)
  const all = await Promise.all(ids.map(id => get<Pipeline>(id, pipelineStore)))
  return all.filter((p): p is Pipeline => Boolean(p)).sort((a, b) => b.updatedAt - a.updatedAt)
}

export const loadPipeline = (id: string) => get<Pipeline>(id, pipelineStore)
export const savePipeline = (p: Pipeline) => set(p.id, { ...p, updatedAt: Date.now() }, pipelineStore)

export async function deletePipeline(p: Pipeline) {
  await Promise.all(p.assets.map(asset => del(asset.id, fileStore)))
  await del(p.id, pipelineStore)
}

export const saveFile = (id: string, blob: Blob) => set(id, blob, fileStore)
export const loadFile = (id: string) => get<Blob>(id, fileStore)
export const removeFile = (id: string) => del(id, fileStore)

/* ── files ───────────────────────────────────────────────────────── */

export const IMAGE_KINDS: AssetKind[] = ['brand', 'logo', 'photo', 'illustration', 'icon', 'texture']

export function kindForFile(file: File, fallback: AssetKind): AssetKind {
  if (/^audio\//.test(file.type) || /\.(mp3|wav|m4a|aac|ogg)$/i.test(file.name)) return 'audio'
  if (/^font\//.test(file.type) || /\.(ttf|otf|woff2?)$/i.test(file.name)) return 'font'
  if (/^video\//.test(file.type)) return 'reference'
  return fallback
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

/** An image, scaled to fit `max` pixels, as a data URL (PNG keeps transparency for logos and icons). */
export async function shrinkImage(blob: Blob, max = 1024, keepAlpha = false): Promise<string> {
  const bitmap = await createImageBitmap(blob)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return keepAlpha ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', 0.85)
}

/** Stills from a reference video, evenly spaced, for visual research. */
export async function videoFrames(blob: Blob, count = 6, max = 768): Promise<Array<{ t: number; image: string }>> {
  const url = URL.createObjectURL(blob)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadeddata = () => resolve()
      video.onerror = () => reject(new Error('This video could not be read.'))
    })
    const duration = Number.isFinite(video.duration) ? video.duration : 1
    const scale = Math.min(1, max / Math.max(video.videoWidth, video.videoHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
    const context = canvas.getContext('2d')!
    const frames: Array<{ t: number; image: string }> = []
    for (let index = 0; index < count; index++) {
      const t = Math.min(duration - 0.05, ((index + 0.5) / count) * duration)
      await new Promise<void>(resolve => { video.onseeked = () => resolve(); video.currentTime = Math.max(0, t) })
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      frames.push({ t: Math.round(t * 10) / 10, image: canvas.toDataURL('image/jpeg', 0.8) })
    }
    return frames
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function audioDuration(blob: Blob): Promise<number> {
  return new Promise(resolve => {
    const url = URL.createObjectURL(blob)
    const audio = new Audio()
    audio.preload = 'metadata'
    audio.onloadedmetadata = () => { resolve(Number.isFinite(audio.duration) ? audio.duration : 0); URL.revokeObjectURL(url) }
    audio.onerror = () => { resolve(0); URL.revokeObjectURL(url) }
    audio.src = url
  })
}

/** "Gilroy-Bold.otf" -> "Gilroy Bold". */
export function fontFamilyName(fileName: string) {
  return fileName.replace(/\.(ttf|otf|woff2?)$/i, '').replace(/[_\-.]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Brand font'
}

/* ── starting from the chat ──────────────────────────────────────── */

/** "@motion design" (or "@motion-design", "@motiondesign") in a chat message starts the pipeline. */
export const MOTION_MENTION = /(^|\s)@motion[\s_-]?design\b/i

export function isMotionMention(text: string) {
  return MOTION_MENTION.test(text)
}

const LENGTHS = [6, 10, 15, 20, 30, 45, 60]

/** "a 20 second video", "30s", "1 minute" -> the nearest length the studio offers. */
export function lengthFromText(text: string): number | null {
  const match = /(\d{1,3})\s*(s|sec|secs|second|seconds|min|mins|minute|minutes)\b/i.exec(text)
  if (!match) return null
  const seconds = Number(match[1]) * (/^m/i.test(match[2]) ? 60 : 1)
  return LENGTHS.reduce((best, value) => (Math.abs(value - seconds) < Math.abs(best - seconds) ? value : best), LENGTHS[0])
}

/** The partly typed mention at the end of a draft ("@", "@mo", "@motion d"), or null. */
export function partialMotionMention(text: string) {
  const match = /(^|\s)@([a-z -]{0,13})$/i.exec(text)
  if (!match) return null
  const typed = match[2].toLowerCase().replace(/[_-]/g, ' ')
  return 'motion design'.startsWith(typed) && typed !== 'motion design' ? match[2] : null
}

/**
 * A new pipeline from a chat message: the words (without the mention) become
 * the creative discovery notes and any attached pictures its brand assets.
 */
export async function startPipelineFromChat(input: { text: string; images: Array<{ dataUrl: string; name: string }>; format?: PipelineFormat }) {
  const notes = input.text.replace(new RegExp(MOTION_MENTION.source, 'gi'), ' ').replace(/\s{2,}/g, ' ').trim()
  const named = plainBrandText(notes).trim()
  const title = (named === mentionedBrands(notes).map(brand => brand.name).join(' ') && named ? `${named} motion design` : named).replace(/[.!?].*$/s, '').slice(0, 48).trim()
  const pipeline = newPipeline(title ? title[0].toUpperCase() + title.slice(1) : 'New motion design')
  pipeline.discovery.notes = notes
  const seconds = lengthFromText(notes)
  if (seconds) pipeline.duration = seconds
  if (input.format) pipeline.format = input.format
  const brandLogos = mentionedBrands(input.text)
    .flatMap(brand => brand.assets.filter(asset => asset.kind === 'image').slice(0, 2).map(asset => ({ dataUrl: asset.value, name: `${brand.name} ${asset.name}.png` })))
  const images = [...input.images, ...brandLogos.filter(logo => !input.images.some(image => image.dataUrl === logo.dataUrl))]
  for (const [index, image] of images.slice(0, 6).entries()) {
    const blob = await (await fetch(image.dataUrl)).blob()
    const id = `${pipeline.id}-chat-${index}`
    await saveFile(id, blob)
    pipeline.assets.push({ id, kind: 'brand', name: image.name || `brand-${index + 1}.png`, type: blob.type, size: blob.size, thumb: await shrinkImage(blob, 240, true) })
  }
  await savePipeline(pipeline)
  return pipeline.id
}
