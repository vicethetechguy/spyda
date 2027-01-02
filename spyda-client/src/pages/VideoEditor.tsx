import { ColorInput } from '../components/ui/ColorPicker'
import ElementsButton from '../components/editor/ElementsButton'
import AiDirector from '../components/video/AiDirector'
import { PanelHead, StudioDock, useStudioPanels, type DockItem } from '../components/video/StudioShell'
import Waveform from '../components/video/Waveform'
import MusicLibrary from '../components/video/MusicLibrary'
import { watermarkLayer, watermarkVideo } from '../lib/watermark'
import { fetchSong, musicCredits, songCredit, songPlacement, type Song } from '../lib/video/songs'
import { ApplyAll, ApplyAllRow } from '../components/video/ApplyAll'
import { applyClipPart, applySoundPart, applyTitlePart, clipReach, soundReach, titleReach, type ClipPart, type SoundPart, type TitlePart } from '../lib/video/apply-all'
import { CardArt, Filmstrip, type Art } from '../components/video/ClipPictures'
import { isDull, pickPicture, pictureAt, restFrames, stillOf } from '../lib/video/frames'
import VideoCutout from '../components/video/VideoCutout'
import { MATTE_TYPE, matteIds, openMatte, type Matte } from '../lib/video/cutout'
import CaptionStudio from '../components/video/CaptionStudio'
import { drawTitle, titleBounds } from '../lib/video/draw-title'
import { clipBox, type StageItem, type StageMove } from '../lib/video/stage'
import { edgeScroll } from '../lib/video/scrub'
import StageHandles from '../components/video/StageHandles'
import { PREMIUM_EFFECTS, PREMIUM_TRANSITIONS, isPremiumEffect, isPremiumTransition } from '../lib/video/premium-fx'
import { TITLE_LOOKS, titleLook } from '../lib/video/title-looks'
import { EFFECT_LENGTH, EFFECT_MIN, effectRows, effectsAt, fitEffect, type TimedEffect } from '../lib/video/timed-effects'
import { PreviewPanel, loadTitleFonts, easePreviews, type PreviewGroups, type TileDrag } from '../components/video/MotionPreview'
import MotionTools from '../components/video/MotionTools'
import { projectPoint, sampleAt, stabilise } from '../lib/video/motion'
import { useProxies } from '../lib/video/use-proxies'
import { playbackUrl, previewSize, type PreviewMode } from '../lib/video/preview'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  Clapperboard, Copy, Download, ImagePlus, Layers, Loader2, LogOut, Maximize2, Palette, Pause, Play, Plus, Redo2, Sparkles, Trash2, Type, Undo2, Upload, Wand2, X,
  Library, ListCheck, Mic, MusicNote, Shapes, SlidersHorizontal, Store, Transition, Zap,
} from '../components/ui/icons'
import SpydaSelect from '../components/ui/SpydaSelect'
import ZoomViewport from '../components/ui/ZoomViewport'
import { DownloadCancelled, useDownload } from '../components/DownloadProvider'
import WindowControls from '../components/editor/WindowControls'
import {
  EFFECTS, IDENTITY_TRANSFORM, NEUTRAL_GRADE, TRANSITIONS, VideoRenderer,
  type ClipFit, type ClipLayer, type ClipTransform, type EffectId, type Grade, type TransitionId,
} from '../lib/video/renderer'
import {
  CLIP_MOTIONS, FORMATS, TITLE_DEFAULTS, activeAt, audioFade, clipLength, clipOpacity, clipTransformAt, formatById, formatFor, formatTime, layout, makeClip, makeTitle,
  newId, sourceTime, splitAt, syncTrackedTitles, titleFrame,
  CLIP_MOVES, DEFAULT_KEY, DEFAULT_MASK, DEFAULT_STYLE, MARKER_COLORS, channelGain, clipMoveAt, withSound, withStyle, type ClipMoveType, type ClipStyle, type SoundLane, type SoundMix, OVERLAY_TRACKS, hexToRgb, withMix, type ClipKey, type ClipMask, duckingAt, keyframeValues, placeOverlays, splitAudioAt, type AudioTrackItem, type Clip, type Keyframe, type ClipMotion, type MediaItem, type Placed, type Title, type TitleAnimation, type VideoProject, type VideoFormat,
} from '../lib/video/timeline'
import { BUNDLED_FAMILIES, loadFontPreviews, preloadFonts, previewFamily } from '../lib/fonts'
import VoiceStudio from '../components/video/VoiceStudio'
import NoiseRemover from '../components/video/NoiseRemover'
import CutAssistant from '../components/video/CutAssistant'
import EditAssistant from '../components/video/EditAssistant'
import PageAssistant from '../components/video/PageAssistant'
import { SPYDA_AI_ASIDE } from '../components/video/SpydaAiPanel'
import { applyEditPlan } from '../lib/video/edit-ai'
import { fastExport, fastExportExtension, type FrameSource } from '../lib/video/fast-export'
import { rippleCut, savedSeconds, type Range as CutRange } from '../lib/video/cut-ai'
import DeleteMediaButton from '../components/video/DeleteMediaButton'
import { renderSoundEffects } from '../lib/video/sound-effects'
import { BLEND_MODES } from '../lib/video/renderer'
import { NEUTRAL_COLOR, NEUTRAL_WHEEL, autoBalance, curveLut, curvesAreNeutral, pictureStats, wheelUniforms, wheelsAreNeutral, withColor, type ClipColor } from '../lib/video/color'
import { ColorWheel, CurvesEditor, Scopes } from '../components/video/ColorTools'
import SellDesignDialog from '../components/marketplace/SellDesignDialog'
import PageBar from '../components/video/PageBar'
import { PAGE_KEYS, type StudioPage } from '../lib/video/studio-pages'
import MediaPage from '../components/video/MediaPage'
import VideoHome from '../components/video/VideoHome'
import ExportPage, { type ExportRecord, type ExportRequest } from '../components/video/ExportPage'
import SoundPage from '../components/video/SoundPage'
import PhotoPage from '../components/video/PhotoPage'
import VolumeSlider from '../components/video/VolumeSlider'
import SliderValue from '../components/ui/SliderValue'
import {
  VIDEO_PROJECTS_EVENT, blankVideoProject, currentVideoProjectId, deleteVideoProject, forgetMediaFile, listVideoProjects,
  loadMediaFile, readVideoProject, saveVideoProject, setCurrentVideoProject, startVideoProject, storeMediaFile, type SavedVideoProject,
} from '../lib/video/video-projects'
import { decodePackage, encodePackage, type PackageFile } from '../lib/design-package'
import { deleteAsset, getAssetBlob } from '../lib/asset-store'

/** What a video project package carries besides the media files. */
type VideoPackageData = {
  format: string
  fps: number
  quality: string
  project: VideoProject
  media: Array<{ key: string; name: string; kind: MediaItem['kind']; sfx?: boolean }>
}

/**
 * Spyda's video editor: import clips, cut them on a timeline, frame and move
 * them, grade them (exposure to hue), add effects, transitions, titles and
 * music, and export an MP4 (WebM where MP4 is unavailable) with sound.
 * Rendering runs on the GPU, so preview and export look the same.
 */

type Selection = { kind: 'clip' | 'title' | 'audio' | 'transition' | 'effect'; id: string } | null
const transportButton = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-white/[0.08] hover:text-foreground'
const toolButton = 'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md px-2 text-[11px] font-medium leading-none transition-colors hover:bg-white/[0.08] disabled:opacity-40'

/** Matching playback icons, drawn on the same grid so they line up. */
function TransportGlyph({ name }: { name: 'start' | 'back' | 'forward' | 'end' }) {
  const paths = {
    start: <><path d="M6 6v12" /><path d="M18 6.5v11a.6.6 0 0 1-.92.5L9.5 12.5a.6.6 0 0 1 0-1l7.58-5.5a.6.6 0 0 1 .92.5Z" fill="currentColor" stroke="none" /></>,
    back: <path d="M14.5 6.5 9 12l5.5 5.5" />,
    forward: <path d="M9.5 6.5 15 12l-5.5 5.5" />,
    end: <><path d="M18 6v12" /><path d="M6 6.5v11a.6.6 0 0 0 .92.5l7.58-5.5a.6.6 0 0 0 0-1L6.92 6a.6.6 0 0 0-.92.5Z" fill="currentColor" stroke="none" /></>,
  }
  return <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}

/** The renderer's colour inputs for a clip's wheels and curves (none when neutral). */
function colourOf(color: ClipColor): Pick<ClipLayer, 'wheels' | 'curve'> {
  const full = withColor(color)
  return { wheels: wheelsAreNeutral(full) ? null : wheelUniforms(full), curve: curvesAreNeutral(full.curves) ? null : curveLut(full.curves) }
}

/** Where a clip is and how visible, with an overlay's entrance and exit on top. */
function movedLayer(item: Placed, t: number, media: MediaItem, aspect: number) {
  const base = clipTransformAt(item, t)
  const data = item.clip.stabilisation
  const transform = data?.path.length ? stabilise(base, data, sourceTime(item, t), item.clip.fit, media.width / media.height, aspect) : base
  const opacity = clipOpacity(item, t)
  if (!item.clip.track || (!item.clip.enter && !item.clip.exit)) return { transform, opacity }
  const move = clipMoveAt(item.clip, t - item.start, item.length)
  return { transform: { ...transform, x: transform.x + move.dx, y: transform.y + move.dy, scale: transform.scale * move.scale, rotate: transform.rotate + move.rotate }, opacity: opacity * move.opacity }
}

/** The renderer's inputs for an overlay's corners, border and shadow. */
function styleOf(style: Partial<ClipStyle>): NonNullable<ClipLayer['style']> {
  const full = withStyle(style)
  return { radius: full.radius, border: full.border, borderColor: hexToRgb(full.borderColor), shadow: full.shadow, shadowSoftness: full.shadowSoftness, shadowX: full.shadowX, shadowY: full.shadowY }
}

/** Designs already added from the canvas (the effect can run twice in development). */
const handledStills = new Set<string>()

/** The renderer's inputs for an overlay clip's green screen and mask. */
function mixOf(mix: NonNullable<Clip['mix']>): Pick<ClipLayer, 'key' | 'mask'> {
  const full = withMix(mix)
  return {
    key: full.key.on ? { color: hexToRgb(full.key.color), tolerance: full.key.tolerance, softness: full.key.softness, spill: full.key.spill } : null,
    mask: full.mask.shape === 'none' ? null : { shape: full.mask.shape, x: full.mask.x, y: full.mask.y, width: full.mask.width, height: full.mask.height, feather: full.mask.feather, invert: full.mask.invert },
  }
}

/** A clip's keyframes, as diamonds along the bottom of its block on the timeline. */
function KeyframeMarks({ clip, zoom }: { clip: Clip; zoom: number }) {
  if (!clip.keyframes?.length) return null
  return (
    <>
      {clip.keyframes.map(frame => (
        <span key={frame.id} aria-hidden="true" className="pointer-events-none absolute bottom-3.5 h-2 w-2 -translate-x-1/2 rotate-45 rounded-[1px] border border-black/60 bg-[#ffe066]" style={{ left: frame.at * zoom }} />
      ))}
    </>
  )
}

/** A small waveform drawing for a sound effect card, the same for the same name. */
function SoundWave({ seed }: { seed: string }) {
  let value = [...seed].reduce((sum, char) => sum * 31 + char.charCodeAt(0), 7) >>> 0
  const bars = Array.from({ length: 22 }, () => { value = (value * 1103515245 + 12345) >>> 0; return 0.2 + ((value >>> 8) % 100) / 125 })
  return (
    <span className="flex h-full items-center justify-center gap-[2px] bg-[radial-gradient(circle_at_50%_40%,rgba(124,199,255,0.18),transparent_70%)] px-3" aria-hidden="true">
      {bars.map((height, index) => <span key={index} className="w-[3px] rounded-full bg-[#7cc7ff]/80" style={{ height: `${height * 60}%` }} />)}
    </span>
  )
}

type LeftTab = 'media' | 'music' | 'timeline' | 'effects' | 'transitions' | 'titles' | 'captions'
type MediaFilter = 'all' | 'video' | 'image' | 'audio' | 'sfx' | 'unused'
type AudioLane = 'voice' | 'music' | 'sfx'
type LaneId = 'video' | AudioLane | 'v2' | 'v3'
type Format = VideoFormat

/** Drag payloads inside the editor. */
const MEDIA_MIME = 'application/x-spyda-media'
const CLIP_MIME = 'application/x-spyda-clip'

const MIN_ZOOM = 2
const MAX_ZOOM = 400
const TRACK_HEAD = 40
/** Track heights on the timeline: slim on computers, so the picture gets the room; easier to touch on phones. */
const SLIM_LANES = { ruler: 19, overlay: 30, video: 58, titles: 27, sound: 30, sfx: 26, foot: 26 }
const TOUCH_LANES = { ruler: 30, overlay: 36, video: 72, titles: 34, sound: 40, sfx: 34, foot: 26 }
/** Space before 0:00 and after the end, shared by the timeline and its scrubber so both start in line. */
const GUTTER = 12

const GRADE_CONTROLS: Array<{ key: keyof Grade; label: string; min: number; max: number; step: number }> = [
  { key: 'exposure', label: 'Exposure', min: -2, max: 2, step: 0.01 },
  { key: 'brightness', label: 'Brightness', min: -1, max: 1, step: 0.01 },
  { key: 'contrast', label: 'Contrast', min: -1, max: 1, step: 0.01 },
  { key: 'highlights', label: 'Highlights', min: -1, max: 1, step: 0.01 },
  { key: 'shadows', label: 'Shadows', min: -1, max: 1, step: 0.01 },
  { key: 'saturation', label: 'Saturation', min: -1, max: 1, step: 0.01 },
  { key: 'vibrance', label: 'Vibrance', min: -1, max: 1, step: 0.01 },
  { key: 'temperature', label: 'Temperature', min: -1, max: 1, step: 0.01 },
  { key: 'tint', label: 'Tint', min: -1, max: 1, step: 0.01 },
  { key: 'hue', label: 'Hue', min: -180, max: 180, step: 1 },
  { key: 'fade', label: 'Fade', min: 0, max: 1, step: 0.01 },
  { key: 'vignette', label: 'Vignette', min: 0, max: 1, step: 0.01 },
]

const GRADE_PRESETS: Array<{ name: string; grade: Partial<Grade> }> = [
  { name: 'Natural', grade: {} },
  { name: 'Punchy', grade: { contrast: 0.25, saturation: 0.2, vibrance: 0.3, shadows: -0.1 } },
  { name: 'Warm sunset', grade: { temperature: 0.55, tint: 0.1, exposure: 0.1, highlights: -0.15, vignette: 0.3 } },
  { name: 'Cool night', grade: { temperature: -0.55, exposure: -0.2, contrast: 0.15, saturation: -0.15, vignette: 0.35 } },
  { name: 'Moody', grade: { exposure: -0.3, contrast: 0.3, saturation: -0.3, shadows: -0.2, fade: 0.15, vignette: 0.45 } },
  { name: 'Bright & airy', grade: { exposure: 0.35, contrast: -0.15, highlights: -0.2, shadows: 0.25, saturation: -0.05, fade: 0.1 } },
  { name: 'Matte film', grade: { contrast: -0.1, fade: 0.3, saturation: -0.2, temperature: 0.1 } },
  { name: 'Neon pop', grade: { saturation: 0.45, vibrance: 0.4, contrast: 0.2, hue: -8 } },
]

const TITLE_PRESETS: Array<{ name: string; patch: Partial<Title> }> = [
  { name: 'Big title', patch: { text: 'Big title', size: 0.13, y: 0.5, weight: 800, animation: 'pop' } },
  { name: 'Lower third', patch: { text: 'Name Surname\nRole · Company', size: 0.045, y: 0.82, x: 0.3, background: true, animation: 'slide', weight: 600, align: 'left', paragraphSpacing: 0.15 } },
  { name: 'Caption', patch: { text: 'Say it in a caption', size: 0.055, y: 0.88, background: true, animation: 'fade', weight: 600 } },
  { name: 'Typewriter', patch: { text: 'Typed out, letter by letter', size: 0.06, y: 0.5, animation: 'typewriter', font: 'Space Grotesk', weight: 500 } },
  { name: 'Zoom headline', patch: { text: 'GRAND OPENING', size: 0.11, y: 0.42, animation: 'zoom', font: 'Bebas Neue', weight: 400, color: '#9DFAB0', letterSpacing: 0.06 } },
  { name: 'Outlined', patch: { text: 'BOLD MOVE', size: 0.12, y: 0.5, weight: 800, animation: 'rise', color: '#FFFFFF', outlineColor: '#7C3AED', outlineWidth: 0.06, uppercase: true } },
]

/** The panels' groups: nothing first, then the premium ones, then the rest. */
const effectItem = ({ id, name }: { id: EffectId; name: string }) => ({ key: id, name, of: { kind: 'effect' as const, id } })
const EFFECT_GROUPS: PreviewGroups = [
  { items: EFFECTS.slice(0, 1).map(effectItem) },
  { title: 'Premium', items: PREMIUM_EFFECTS.map(effectItem) },
  { title: 'Classic', items: EFFECTS.slice(1).filter(effect => !isPremiumEffect(effect.id)).map(effectItem) },
]
const transitionItem = ({ id, name }: { id: TransitionId; name: string }) => ({ key: id, name, of: { kind: 'transition' as const, id } })
const TRANSITION_GROUPS: PreviewGroups = [
  { items: TRANSITIONS.slice(0, 1).map(transitionItem) },
  { title: 'Premium', items: PREMIUM_TRANSITIONS.map(transitionItem) },
  { title: 'Classic', items: TRANSITIONS.slice(1).filter(transition => !isPremiumTransition(transition.id)).map(transitionItem) },
]
const PREMIUM_TITLES: Array<{ name: string; patch: Partial<Title> }> = TITLE_LOOKS.map(look => ({ name: look.name, patch: { ...look.patch, text: look.text, look: look.id, y: 0.5 } }))
const titleItem = ({ name, patch }: { name: string; patch: Partial<Title> }) => ({ key: name, name, of: { kind: 'title' as const, patch } })
const TITLE_GROUPS: PreviewGroups = [
  { title: 'Premium', items: PREMIUM_TITLES.map(titleItem) },
  { title: 'Classic', items: TITLE_PRESETS.map(titleItem) },
]

const TITLE_ANIMATIONS: TitleAnimation[] = ['fade', 'rise', 'pop', 'slide', 'zoom', 'typewriter']
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4]
const QUALITIES = [
  { value: 'standard', label: 'Standard', bits: 0.5 },
  { value: 'high', label: 'High', bits: 1 },
  { value: 'max', label: 'Maximum', bits: 2 },
] as const
const FRAME_RATES = [24, 30, 60] as const
const FITS: Array<{ id: ClipFit; name: string }> = [
  { id: 'contain', name: 'Fit inside' },
  { id: 'blur', name: 'Blur fill' },
  { id: 'cover', name: 'Fill frame' },
]

/**
 * Phones and tablets: their browsers often play a video's sound without handing its picture to WebGL
 * when the video is not on the page, so on touch devices each frame goes through a 2D canvas first.
 */
const TOUCH_DEVICE = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
/** The longest side a frame is copied at on touch devices (the preview is small there). */
const TOUCH_FRAME_SIZE = 1280

/** The preview's corner radius for the picture, a share of the frame height (matches the board's rounded corners). */
const PREVIEW_CORNER = 0.035

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

function Slider({ label, value, min, max, step, onChange, format, reset }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; format?: (value: number) => string; reset?: number }) {
  return (
    <label className="flex items-center gap-2 text-[10px] text-muted-foreground">
      <span className="w-[72px] shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={event => onChange(Number(event.target.value))} onDoubleClick={() => onChange(reset ?? (min < 0 ? 0 : min))} className="min-w-0 flex-1 accent-[#9dfab0]" aria-label={label} />
      <SliderValue value={value} min={min} max={max} step={step} onChange={onChange} format={format} label={label} className="w-12" />
    </label>
  )
}

const SWATCHES = ['#FFFFFF', '#111111', '#FF3B5C', '#FF8A00', '#FFD93B', '#3DDC84', '#22C7F2', '#4D6BFF', '#A45CFF', '#FF5FC1']
/** A colour as a row of ready ones, with the full picker first. */
function ColourRow({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return (
    <div>
      <p className="mb-1 text-[10px] text-muted-foreground">{label}</p>
      <div className="flex flex-wrap items-center gap-1.5">
        <ColorInput label={label} value={value} onChange={onChange} />
        {SWATCHES.map(colour => (
          <button key={colour} type="button" onClick={() => onChange(colour)} aria-label={`${label} ${colour}`} aria-pressed={value.toUpperCase() === colour}
            className={`h-6 w-6 rounded-full transition-transform active:scale-90 ${value.toUpperCase() === colour ? 'scale-110 shadow-[0_0_0_2px_hsl(var(--primary))]' : 'shadow-[inset_0_0_0_1px_rgba(255,255,255,0.18)]'}`} style={{ background: colour }} />
        ))}
      </div>
    </div>
  )
}

function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="border-b border-white/[0.06] px-3 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{title}</h3>
        {action}
      </div>
      <div className="space-y-1.5">{children}</div>
    </section>
  )
}

function Toggle({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active} onClick={onClick} className={`flex h-7 min-w-7 flex-1 items-center justify-center rounded px-1.5 text-[11px] transition-colors ${active ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>
      {children}
    </button>
  )
}

function ScissorsGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true">
      <circle cx="6" cy="6" r="3" /><circle cx="6" cy="18" r="3" /><path d="M8.5 7.5 20 18M8.5 16.5 20 6" />
    </svg>
  )
}

/** A heartbeat line: the mark of a sound effect on the timeline. */
function PulseGlyph() {
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2.5 12h4l2.5-7 5 14 2.5-7h5" />
    </svg>
  )
}

function readMedia(file: File): Promise<MediaItem> {
  const url = URL.createObjectURL(file)
  const kind: MediaItem['kind'] = file.type.startsWith('video/') ? 'video' : file.type.startsWith('audio/') ? 'audio' : 'image'
  const base = { id: newId('media'), name: file.name.replace(/\.[a-z0-9]+$/i, ''), kind, url }
  return new Promise((resolve, reject) => {
    if (kind === 'image') {
      const image = new Image()
      image.onload = () => {
        const canvas = document.createElement('canvas')
        canvas.width = 160; canvas.height = Math.max(1, Math.round(160 * image.naturalHeight / image.naturalWidth))
        canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
        resolve({ ...base, duration: 4, width: image.naturalWidth, height: image.naturalHeight, thumbnail: canvas.toDataURL('image/jpeg', 0.7) })
      }
      image.onerror = () => reject(new Error(`${file.name} could not be opened.`))
      image.src = url
      return
    }
    const element = document.createElement(kind === 'video' ? 'video' : 'audio') as HTMLVideoElement
    element.preload = 'auto'
    element.muted = true
    element.src = url
    element.onerror = () => reject(new Error(`${file.name} could not be opened.`))
    element.onloadedmetadata = async () => {
      // Recordings (MediaRecorder WebM, some phone exports) report no duration
      // until the end is sought once.
      if (!Number.isFinite(element.duration)) {
        await new Promise<void>(done => {
          const check = () => { if (Number.isFinite(element.duration)) { element.removeEventListener('durationchange', check); element.removeEventListener('timeupdate', check); done() } }
          element.addEventListener('durationchange', check)
          element.addEventListener('timeupdate', check)
          window.setTimeout(done, 4000)
          element.currentTime = 1e7
        })
      }
      const duration = Number.isFinite(element.duration) ? element.duration : 0
      if (!duration) { reject(new Error(`${file.name} has no readable length.`)); return }
      if (kind === 'audio') { resolve({ ...base, duration, width: 0, height: 0, thumbnail: null }); return }
      // Not simply the first moment: many videos start on black.
      const picture = await pickPicture(element, duration).catch(() => null)
      resolve({ ...base, duration, width: element.videoWidth, height: element.videoHeight, thumbnail: picture?.toDataURL('image/jpeg', 0.7) ?? null })
    }
  })
}

function waitSeek(element: HTMLMediaElement, time: number) {
  if (Math.abs(element.currentTime - time) < 0.02 && element.readyState >= 2) return Promise.resolve()
  return new Promise<void>(resolve => {
    const done = () => {
      window.clearTimeout(timeout)
      element.removeEventListener('seeked', done)
      element.removeEventListener('loadeddata', ready)
      resolve()
    }
    const ready = () => { if (!element.seeking && Math.abs(element.currentTime - time) < 0.02) done() }
    element.addEventListener('seeked', done)
    element.addEventListener('loadeddata', ready)
    const timeout = window.setTimeout(done, element.readyState === 0 ? 3500 : 700)
    element.currentTime = time
  })
}

/**
 * The timeline's scrollbar, as a mini-map: the whole edit in miniature (clips
 * in green, music in amber, the playhead in pink) under a glowing Spyda-green
 * lens showing the part in view. Drag the lens to scroll; click to jump.
 */
/** A slim bar at the side of the timeline while there are more tracks than fit. Drag it, or just scroll. */
function TrackScroll({ scroller, top, bottom, content }: { scroller: { current: HTMLDivElement | null }; top: number; bottom: number; content: number }) {
  const [at, setAt] = useState({ view: 0, down: 0 })
  useEffect(() => {
    const node = scroller.current
    if (!node) return
    const read = () => setAt(now => (now.view === node.clientHeight && now.down === node.scrollTop ? now : { view: node.clientHeight, down: node.scrollTop }))
    read()
    const watch = new ResizeObserver(read)
    watch.observe(node)
    node.addEventListener('scroll', read, { passive: true })
    return () => { watch.disconnect(); node.removeEventListener('scroll', read) }
  }, [scroller, content])
  const range = content - at.view
  const track = at.view - top - 4
  if (range <= 1 || track < 20) return null
  const thumb = Math.max(22, (track * at.view) / content)
  const grab = (event: ReactPointerEvent<HTMLDivElement>) => {
    const node = scroller.current
    if (!node) return
    event.preventDefault(); event.stopPropagation()
    const bar = event.currentTarget, y0 = event.clientY, start = node.scrollTop
    bar.setPointerCapture(event.pointerId)
    const move = (next: PointerEvent) => { node.scrollTop = start + ((next.clientY - y0) * range) / Math.max(1, track - thumb) }
    const up = () => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up) }
    bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up)
  }
  return (
    <div className="pointer-events-none absolute right-0 z-[35] w-3" style={{ top: top + 2, bottom }}>
      <div onPointerDown={grab} role="scrollbar" aria-label="Scroll the tracks" aria-orientation="vertical" aria-controls="spyda-timeline" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((at.down / range) * 100)}
        className="group pointer-events-auto absolute right-0 flex w-3 cursor-pointer touch-none justify-center" style={{ height: thumb, transform: `translateY(${(at.down / range) * (track - thumb)}px)` }}>
        <span className="h-full w-1 rounded-full bg-white/40 transition-[width,background-color] group-hover:w-1.5 group-hover:bg-white/70 group-active:bg-white/80" />
      </div>
    </div>
  )
}

function TimelineScrubber({ scroller, view, content, lane, zoom, time, placed, music }: {
  scroller: { current: HTMLDivElement | null }
  view: number
  content: number
  /** Width of the timeline itself (without its gutters): the mini-map's scale. */
  lane: number
  zoom: number
  time: number
  placed: Placed[]
  music: AudioTrackItem[]
}) {
  const track = useRef<HTMLDivElement | null>(null)
  const [width, setWidth] = useState(0)
  const [dragging, setDragging] = useState(false)
  // Kept here, so scrolling redraws this bar and not the whole editor.
  const [left, setLeft] = useState(0)
  useEffect(() => {
    const node = scroller.current
    if (!node) return
    const read = () => setLeft(node.scrollLeft)
    read()
    node.addEventListener('scroll', read, { passive: true })
    return () => node.removeEventListener('scroll', read)
  }, [scroller])
  useEffect(() => {
    const node = track.current
    if (!node) return
    const observer = new ResizeObserver(() => setWidth(node.clientWidth))
    observer.observe(node)
    setWidth(node.clientWidth)
    return () => observer.disconnect()
  }, [])
  const span = Math.max(1, lane)
  const range = Math.max(0, content - view)
  const lens = Math.min(width, Math.max(44, (view / Math.max(1, content)) * width))
  const travel = Math.max(1, width - lens)
  const x = range > 0 ? (left / range) * travel : 0
  const at = (seconds: number) => `${((seconds * zoom) / span) * 100}%`

  const grab = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    event.stopPropagation()
    const node = scroller.current
    if (!node || range <= 0) return
    const x0 = event.clientX, start = node.scrollLeft
    setDragging(true)
    const move = (moveEvent: PointerEvent) => { node.scrollLeft = start + ((moveEvent.clientX - x0) * range) / travel }
    const up = () => { setDragging(false); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const jump = (event: ReactPointerEvent<HTMLDivElement>) => {
    const node = scroller.current
    if (!node || range <= 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    node.scrollTo({ left: ((event.clientX - rect.left - lens / 2) / travel) * range, behavior: 'smooth' })
  }

  return (
    <div className="shrink-0 pb-2 pt-1" style={{ paddingLeft: GUTTER, paddingRight: GUTTER }}>
      <div
        ref={track}
        role="scrollbar"
        aria-label="Scroll the timeline"
        aria-orientation="horizontal"
        aria-controls="spyda-timeline"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={range > 0 ? Math.round((left / range) * 100) : 0}
        onPointerDown={jump}
        className="group relative h-3.5 cursor-pointer rounded-full bg-[linear-gradient(180deg,rgba(255,255,255,0.025),rgba(255,255,255,0.05))] ring-1 ring-inset ring-white/[0.06]"
      >
        {/* The edit in miniature */}
        {placed.map(item => <span key={item.clip.id} className="pointer-events-none absolute top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-[#9dfab0]/30" style={{ left: at(item.start), width: `max(2px, ${at(item.length)})` }} />)}
        {music.map(item => <span key={item.id} className="pointer-events-none absolute bottom-[2px] h-[2px] rounded-full bg-[#c9a2ff]/45" style={{ left: at(item.start), width: `max(2px, ${at(item.out - item.in)})` }} />)}
        <span className="pointer-events-none absolute inset-y-[2px] w-[2px] rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)]" style={{ left: at(time) }} />
        {/* The lens over the part in view */}
        <div
          onPointerDown={grab}
          className={`absolute inset-y-0 flex items-center justify-center gap-[3px] rounded-full border border-[#c9ffd5]/60 bg-[linear-gradient(180deg,rgba(157,250,176,0.42),rgba(61,220,151,0.22))] shadow-[0_0_14px_rgba(157,250,176,0.35)] backdrop-blur-[1px] transition-[box-shadow,transform,opacity] duration-200 ${range > 0 ? 'cursor-grab active:cursor-grabbing' : 'opacity-60'} ${dragging ? 'scale-y-[1.25] shadow-[0_0_22px_rgba(157,250,176,0.6)]' : 'group-hover:scale-y-[1.15]'}`}
          style={{ left: x, width: lens }}
        >
          {[0, 1, 2].map(index => <span key={index} className="h-[6px] w-[2px] rounded-full bg-[#0b1210]/55" />)}
        </div>
      </div>
    </div>
  )
}

/** A readable tick spacing for the ruler at `zoom` pixels per second. */
function tickStep(zoom: number) {
  return [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find(step => step * zoom >= 64) ?? 600
}

const videoPath = (id: string) => `/video?project=${encodeURIComponent(id)}`

function VideoStudio({ projectId, onOpenProject, onNewProject }: { projectId: string; onOpenProject: (id: string) => void; onNewProject: () => void }) {
  const navigate = useNavigate()
  const download = useDownload()
  // The saved project this studio opened (a blank one when it is new).
  const [initial] = useState<SavedVideoProject>(() => readVideoProject(projectId) ?? { ...blankVideoProject(), id: projectId })
  const [format, setFormat] = useState<Format>(() => formatById(initial.format))
  const [project, setProject] = useState<VideoProject>(initial.project)
  const [projectName, setProjectName] = useState(initial.name)
  const [folders, setFolders] = useState<string[]>(initial.folders ?? [])
  const [page, setPage] = useState<StudioPage>(() => (initial.project.clips.length ? 'edit' : 'media'))
  const mattes = useRef(new Map<string, Matte>())
  const [loaded, setLoaded] = useState(false)
  const [projects, setProjects] = useState<SavedVideoProject[]>(() => listVideoProjects())
  const [exportsDone, setExportsDone] = useState<ExportRecord[]>([])
  const [cover, setCover] = useState<string | null>(initial.cover ?? null)
  const [media, setMedia] = useState<MediaItem[]>([])
  const [selection, setSelection] = useState<Selection>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [tab, setTab] = useState<LeftTab>('media')
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>('all')
  const [previewing, setPreviewing] = useState<string | null>(null)
  const previewAudio = useRef<HTMLAudioElement | null>(null)
  const [mediaQuery, setMediaQuery] = useState('')
  const [mediaFocus, setMediaFocus] = useState<{ id: string; at: number } | null>(null)
  const [zoomState, setZoomState] = useState<{ fit: boolean; value: number }>({ fit: true, value: 60 })
  const [viewWidth, setViewWidth] = useState(900)
  const [exporting, setExporting] = useState<number | null>(null)
  const exportingRef = useRef(false)
  const [previewMode, setPreviewMode] = useState<PreviewMode>('auto')
  const proxies = useProxies(media, project, previewMode === 'proxy', exporting != null)
  const previewUrls = useRef(new Map<string, string>())
  // Defer switching sources until playback stops so a completed proxy never interrupts a take.
  if (!playing) previewUrls.current = proxies.urls
  const [notice, setNotice] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  /** Where a voice-over being recorded goes, fixed when the recorder opens (the playhead moves while the video plays along). */
  const [recordingVoice, setRecordingVoice] = useState<number | null>(null)
  // Spyda AI on the Cut page (one tap away in the dock, so the picture keeps its room); and the cuts it proposes, shown on the timeline.
  const [cutAiOpen, setCutAiOpen] = useState(false)
  const [cutPreview, setCutPreview] = useState<CutRange[] | null>(null)
  // Spyda AI on the Edit page; it takes the inspector's place while open.
  const [directorOpen, setDirectorOpen] = useState(false)
  const [editAiOpen, setEditAiOpen] = useState(false)
  // Spyda AI on the other pages (Media, Photo, Color, Mixer, Sound, Export): one switch, kept as you move between them.
  const [assistOpen, setAssistOpen] = useState(false)
  const [dropping, setDropping] = useState(false)
  // Side panels (sheets on phones). On the Edit page the details open with a selection, or when asked for.
  const shell = useStudioPanels()
  const [detailsAsked, setDetailsAsked] = useState(false)
  // Empty tracks stay out of the way until something is being dragged.
  const [carrying, setCarrying] = useState(false)
  useEffect(() => {
    const enter = (event: DragEvent) => {
      const types = [...(event.dataTransfer?.types ?? [])]
      if (types.includes(MEDIA_MIME) || types.includes('Files')) setCarrying(true)
    }
    const leave = (event: DragEvent) => { if (!event.relatedTarget) setCarrying(false) }
    const done = () => setCarrying(false)
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragend', done)
    window.addEventListener('drop', done, true)
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragleave', leave); window.removeEventListener('dragend', done); window.removeEventListener('drop', done, true) }
  }, [])
  const [dropMarker, setDropMarker] = useState<{ track: LaneId; x: number } | null>(null)
  const [quality, setQuality] = useState<(typeof QUALITIES)[number]['value']>(() => QUALITIES.find(item => item.value === initial.quality)?.value ?? 'high')
  const [fps, setFps] = useState<(typeof FRAME_RATES)[number]>(() => FRAME_RATES.find(rate => rate === initial.fps) ?? 30)
  const [, setHistoryTick] = useState(0)

  const outputRef = useRef<HTMLCanvasElement | null>(null)
  const previewRef = useRef<HTMLDivElement | null>(null)
  const glCanvas = useRef<HTMLCanvasElement | null>(null)
  /** A tiny copy of the picture, blurred behind it to fill the stage. */
  const ambientRef = useRef<HTMLCanvasElement | null>(null)
  const ambient = useRef({ at: 0, timer: 0 })
  useEffect(() => () => window.clearTimeout(ambient.current.timer), [])
  const paintAmbient = useCallback(() => {
    const paint = () => {
      const output = outputRef.current, glow = ambientRef.current
      if (!output || !glow || pageRef.current === 'color') return
      ambient.current.at = performance.now()
      const height = Math.max(1, Math.round((64 * output.height) / output.width))
      if (glow.width !== 64 || glow.height !== height) { glow.width = 64; glow.height = height }
      glow.getContext('2d')?.drawImage(output, 0, 0, 64, height)
    }
    // Ten times a second is plenty for a blur; the last frame always gets its turn.
    window.clearTimeout(ambient.current.timer)
    if (performance.now() - ambient.current.at > 100) paint()
    else ambient.current.timer = window.setTimeout(paint, 110)
  }, [])
  const pageRef = useRef<StudioPage>('edit')
  const [compareMode, setCompareMode] = useState<'off' | 'split' | 'before'>('off')
  const compareRef = useRef(compareMode)
  compareRef.current = compareMode
  const [wipe, setWipe] = useState(0.5)
  const wipeRef = useRef(wipe)
  wipeRef.current = wipe
  const [scopeSample, setScopeSample] = useState<ImageData | null>(null)
  const scopeAt = useRef(0)
  const scopeCanvas = useRef<HTMLCanvasElement | null>(null)
  const [lookClipboard, setLookClipboard] = useState<{ grade: Grade; color: ClipColor } | null>(null)
  const [picking, setPicking] = useState(false)
  const pickingRef = useRef(picking)
  pickingRef.current = picking
  const renderer = useRef<VideoRenderer | null>(null)
  const elements = useRef(new Map<string, HTMLVideoElement | HTMLImageElement>())
  const musicElements = useRef(new Map<string, HTMLAudioElement>())
  type Bus = { input: GainNode; highpass: BiquadFilterNode; presence: BiquadFilterNode; leveller: DynamicsCompressorNode; pan: StereoPannerNode; meter: AnalyserNode }
  const audio = useRef<{ context: AudioContext; recorder: MediaStreamAudioDestinationNode; gains: Map<HTMLMediaElement, GainNode>; lanes: Map<HTMLMediaElement, SoundLane>; buses: Record<SoundLane, Bus>; master: GainNode; limiter: DynamicsCompressorNode; meter: AnalyserNode } | null>(null)
  const fileRef = useRef<HTMLInputElement | null>(null)
  const scrollerRef = useRef<HTMLDivElement | null>(null)
  // How much of the window the timeline (or the Color page's clip strip) takes;
  // the viewer gets the rest. Dragged by the bar above it, kept between visits.
  const [viewportHeight, setViewportHeight] = useState(() => (typeof window === 'undefined' ? 900 : window.innerHeight))
  useEffect(() => {
    const onResize = () => setViewportHeight(window.innerHeight)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [bottomShare, setBottomShare] = useState(() => {
    const saved = typeof window === 'undefined' ? NaN : Number(window.localStorage.getItem('spyda.video.timelineShare'))
    return Number.isFinite(saved) && saved >= 0.15 && saved <= 0.6 ? saved : 0.32
  })
  useEffect(() => { window.localStorage.setItem('spyda.video.timelineShare', String(bottomShare)) }, [bottomShare])
  const bottomHeight = (natural: number) => Math.max(120, Math.min(natural, Math.round(viewportHeight * bottomShare)))
  const dragBottom = (event: ReactPointerEvent) => {
    event.preventDefault()
    const target = event.currentTarget as HTMLElement
    target.setPointerCapture(event.pointerId)
    const floor = target.closest('.studio-card')?.getBoundingClientRect().bottom ?? window.innerHeight
    const move = (next: PointerEvent) => setBottomShare(clamp((floor - next.clientY) / window.innerHeight, 0.15, 0.6))
    const up = () => { target.removeEventListener('pointermove', move); target.removeEventListener('pointerup', up) }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', up)
  }
  const lastSeek = useRef(new WeakMap<HTMLMediaElement, number>())
  const clock = useRef({ startedAt: 0, from: 0 })
  const history = useRef({ past: [] as VideoProject[], future: [] as VideoProject[], key: '', at: 0, /** A finger is down: the whole drag is one step, pauses and all. */ held: false, /** The project as it was when something on the picture was taken hold of: until it is let go, only the picture redraws. */ live: null as { project: VideoProject; future: VideoProject[] } | null })
  const pendingScroll = useRef<number | null>(null)
  const dragIndex = useRef<number | null>(null)
  const trimming = useRef(false)
  const projectRef = useRef(project)
  if (!history.current.live) projectRef.current = project
  const mediaRef = useRef(media)
  mediaRef.current = media
  const timeRef = useRef(time)
  /** The playhead is held: it moves by itself and the editor hears the time when it is let go. */
  const scrubbing = useRef(false)
  if (!scrubbing.current) timeRef.current = time
  const playheadRef = useRef<HTMLDivElement | null>(null)
  const clockText = useRef<HTMLSpanElement | null>(null)

  pageRef.current = page
  const { placed, total } = useMemo(() => layout(project.clips), [project.clips])
  const placedRef = useRef(placed)
  if (!history.current.live) placedRef.current = placed
  const overlays = useMemo(() => placeOverlays(project.overlays), [project.overlays])
  const overlaysRef = useRef(overlays)
  if (!history.current.live) overlaysRef.current = overlays
  const end = Math.max(total, ...overlays.map(item => item.end), ...project.titles.map(title => title.start + title.duration), ...project.audio.map(item => item.start + item.out - item.in), 0)
  // The timeline fits the whole edit by default; Shift/Ctrl + wheel (or the slider) zooms.
  const lane = Math.max(100, viewWidth - GUTTER * 2)
  const zoom = zoomState.fit ? clamp((lane * 0.94) / Math.max(end, 8), MIN_ZOOM, MAX_ZOOM) : zoomState.value
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  /** Where the ruler ends, in seconds: the playhead can rest anywhere on it, past the last clip too. */
  const rulerEnd = zoomState.fit ? lane / zoom : Math.max(lane / zoom, end + Math.max(2, end * 0.08))

  /* ── history (undo / redo) ───────────────────────────────────────── */

  /** Every edit goes through here. Edits with the same `key` in quick succession (a slider drag) are one undo step. */
  const change = useCallback((update: (current: VideoProject) => VideoProject, key = '') => {
    const current = projectRef.current
    const next = syncTrackedTitles(current, update(current))
    if (next === current) return
    const memory = history.current
    const now = performance.now()
    if (!(key && key === memory.key && (memory.held || now - memory.at < 900))) {
      memory.past.push(current)
      if (memory.past.length > 200) memory.past.shift()
    }
    memory.key = key
    memory.at = now
    memory.future = []
    projectRef.current = next
    if (memory.live) {
      placedRef.current = layout(next.clips).placed
      overlaysRef.current = placeOverlays(next.overlays)
      return
    }
    setProject(next)
    setHistoryTick(n => n + 1)
  }, [])

  const undo = useCallback(() => {
    const memory = history.current
    if (memory.live) return
    const previous = memory.past.pop()
    if (!previous) return
    const current = projectRef.current
    memory.future.push(current)
    memory.key = ''
    const next = { ...previous, width: current.width, height: current.height }
    projectRef.current = next
    setProject(next)
    setHistoryTick(n => n + 1)
  }, [])

  const redo = useCallback(() => {
    const memory = history.current
    if (memory.live) return
    const following = memory.future.pop()
    if (!following) return
    const current = projectRef.current
    memory.past.push(current)
    memory.key = ''
    const next = { ...following, width: current.width, height: current.height }
    projectRef.current = next
    setProject(next)
    setHistoryTick(n => n + 1)
  }, [])

  /* ── canvas and renderer ─────────────────────────────────────────── */

  // The video players sit on the page, tiny and invisible: phones only decode pictures for videos in the document.
  const videoHost = useRef<HTMLDivElement | null>(null)
  const touchFrames = useRef(new WeakMap<HTMLVideoElement, HTMLCanvasElement>())
  useEffect(() => {
    const host = document.createElement('div')
    host.setAttribute('aria-hidden', 'true')
    host.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;overflow:hidden;opacity:0.01;pointer-events:none;z-index:-1'
    document.body.appendChild(host)
    videoHost.current = host
    for (const element of elements.current.values()) if (element instanceof HTMLVideoElement) host.appendChild(element)
    // iPhones decode nothing until a video has been played from a tap: start and stop each one on the first touch.
    const prime = () => {
      for (const element of elements.current.values()) {
        if (!(element instanceof HTMLVideoElement) || element.readyState >= 2 || !element.paused) continue
        const wasMuted = element.muted
        element.muted = true
        void element.play().then(() => { element.pause(); element.muted = wasMuted }, () => { element.muted = wasMuted })
      }
    }
    window.addEventListener('pointerdown', prime, { once: true, capture: true })
    return () => { window.removeEventListener('pointerdown', prime, { capture: true }); host.remove(); videoHost.current = null }
  }, [])

  useEffect(() => {
    const canvas = document.createElement('canvas')
    glCanvas.current = canvas
    try { renderer.current = new VideoRenderer(canvas) } catch (error) { setNotice(error instanceof Error ? error.message : 'The video renderer could not start.') }
    // A phone can take the graphics away while Spyda is in the background. Everything is set up afresh when they return.
    canvas.addEventListener('webglcontextlost', event => event.preventDefault())
    canvas.addEventListener('webglcontextrestored', () => {
      try { renderer.current = new VideoRenderer(canvas) } catch { return }
      if (!exportingRef.current) drawAgain.current()
    })
    const clipElements = elements.current
    const music = musicElements.current
    return () => {
      for (const element of clipElements.values()) if (element instanceof HTMLVideoElement) { element.pause(); element.removeAttribute('src'); element.load() }
      for (const element of music.values()) { element.pause(); element.removeAttribute('src') }
      void audio.current?.context.close()
    }
  }, [])

  useEffect(() => {
    setProject(current => ({ ...current, width: format.width, height: format.height }))
  }, [format])

  const drawAgain = useRef(() => {})
  const sizeCanvas = useCallback((full: boolean) => {
    const { width, height } = previewSize(format.width, format.height, previewMode, full)
    for (const canvas of [glCanvas.current, outputRef.current]) {
      if (canvas && (canvas.width !== width || canvas.height !== height)) {
        canvas.width = width
        canvas.height = height
      }
    }
  }, [format, previewMode])
  useEffect(() => { if (!exportingRef.current) sizeCanvas(false) }, [sizeCanvas])
  useEffect(() => { drawAgain.current = () => draw(timeRef.current) })

  // Leaving with unsaved work asks first: the editor keeps media in memory only.
  useEffect(() => {
    if (!project.clips.length) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [project.clips.length])

  // The timeline's visible width, for fitting the edit into view.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const observer = new ResizeObserver(() => setViewWidth(scroller.clientWidth))
    observer.observe(scroller)
    setViewWidth(scroller.clientWidth)
    return () => observer.disconnect()
  }, [])

  // Zooming keeps the moment under the cursor in place.
  useLayoutEffect(() => {
    if (pendingScroll.current == null || !scrollerRef.current) return
    scrollerRef.current.scrollLeft = Math.max(0, pendingScroll.current)
    pendingScroll.current = null
  }, [zoom])

  // Shift or Ctrl/⌘ + wheel zooms the timeline; the plain wheel scrolls through the tracks, or sideways when they all fit.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const onWheel = (event: WheelEvent) => {
      const delta = Math.abs(event.deltaY) >= Math.abs(event.deltaX) ? event.deltaY : event.deltaX
      if (event.shiftKey || event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const x = event.clientX - scroller.getBoundingClientRect().left
        const at = Math.max(0, (scroller.scrollLeft + x - GUTTER) / zoomRef.current)
        const next = clamp(zoomRef.current * Math.exp(-delta * 0.0025), MIN_ZOOM, MAX_ZOOM)
        pendingScroll.current = at * next + GUTTER - x
        setZoomState({ fit: false, value: next })
      } else if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) {
        event.preventDefault()
        // Tracks above or below come first; with every track in view the wheel moves through time.
        const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : 1)
        if (scroller.scrollHeight > scroller.clientHeight + 1) scroller.scrollTop += pixels
        else scroller.scrollLeft += pixels
      }
    }
    scroller.addEventListener('wheel', onWheel, { passive: false })
    return () => scroller.removeEventListener('wheel', onWheel)
  }, [])

  // The track icons, the ruler and the playhead's head keep up with the tracks as they scroll.
  const headsRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return
    const follow = () => {
      const down = scroller.scrollTop
      if (headsRef.current) headsRef.current.style.transform = down ? `translateY(${-down}px)` : ''
      scroller.style.setProperty('--down', `${down}px`)
      scroller.toggleAttribute('data-down', down > 0)
    }
    follow()
    scroller.addEventListener('scroll', follow, { passive: true })
    return () => scroller.removeEventListener('scroll', follow)
  }, [])
  // Whatever is selected is brought into view, if its track is above or below.
  useEffect(() => {
    const scroller = scrollerRef.current
    const item = scroller?.querySelector('.timeline-tile.is-selected, .timeline-chip.is-selected')
    if (!scroller || !item) return
    const box = scroller.getBoundingClientRect(), at = item.getBoundingClientRect()
    const ruler = scroller.querySelector('.timeline-ruler')?.clientHeight ?? 0
    const by = at.top < box.top + ruler ? at.top - box.top - ruler - 2 : at.bottom > box.bottom ? at.bottom - box.bottom + 4 : 0
    if (by) scroller.scrollBy({ top: by, behavior: 'smooth' })
  }, [selection])

  const zoomBy = (factor: number) => {
    const scroller = scrollerRef.current
    const x = scroller ? scroller.clientWidth / 2 : 0
    const at = Math.max(0, ((scroller?.scrollLeft ?? 0) + x - GUTTER) / zoom)
    const next = clamp(zoom * factor, MIN_ZOOM, MAX_ZOOM)
    pendingScroll.current = at * next + GUTTER - x
    setZoomState({ fit: false, value: next })
  }

  /* ── media elements and sound ────────────────────────────────────── */

  const mediaFor = useCallback((clip: Clip) => mediaRef.current.find(item => item.id === clip.mediaId), [])

  const elementFor = useCallback((clip: Clip) => {
    let element = elements.current.get(clip.id)
    const item = mediaFor(clip)
    if (!item) return null
    const url = playbackUrl(item.url, previewUrls.current, exportingRef.current)
    if (element instanceof HTMLVideoElement && element.getAttribute('src') !== url) {
      element.pause()
      element.src = url
      lastSeek.current.delete(element)
    }
    if (!element) {
      if (item.kind === 'image') {
        const image = new Image()
        image.src = item.url
        element = image
      } else {
        const video = document.createElement('video')
        video.src = url
        video.preload = 'auto'
        video.playsInline = true
        video.crossOrigin = 'anonymous'
        video.setAttribute('playsinline', '')
        video.setAttribute('webkit-playsinline', '')
        video.style.cssText = 'width:2px;height:2px'
        videoHost.current?.appendChild(video)
        element = video
      }
      elements.current.set(clip.id, element)
    }
    return element
  }, [mediaFor])

  /** Sound goes through WebAudio, so the export can record it as well as play it. */
  /** Applies the Sound page's channels: each track's fader, pan, mute/solo and voice clean-up, the master and its limiter. */
  const applySound = useCallback((sound: SoundMix) => {
    const graph = audio.current
    if (!graph) return
    const now = graph.context.currentTime
    for (const lane of ['video', 'voice', 'music', 'sfx'] as const) {
      const bus = graph.buses[lane]
      const channel = sound.lanes[lane]
      bus.input.gain.setTargetAtTime(channelGain(sound, lane), now, 0.02)
      bus.pan.pan.setTargetAtTime(channel.pan, now, 0.02)
      // Clean up voice: cut rumble, lift clarity, even out loud and quiet words.
      bus.highpass.frequency.setTargetAtTime(channel.enhance ? 90 : 10, now, 0.02)
      bus.presence.gain.setTargetAtTime(channel.enhance ? 4 : 0, now, 0.02)
      bus.leveller.ratio.setTargetAtTime(channel.enhance ? 3.5 : 1, now, 0.02)
      bus.leveller.threshold.setTargetAtTime(channel.enhance ? -24 : 0, now, 0.02)
    }
    graph.master.gain.setTargetAtTime(sound.master, now, 0.02)
    // The limiter keeps very loud boosts from crackling: peaks are held just under full scale.
    graph.limiter.threshold.setTargetAtTime(sound.limiter ? -1.5 : 0, now, 0.02)
    graph.limiter.ratio.setTargetAtTime(sound.limiter ? 20 : 1, now, 0.02)
  }, [])

  const route = useCallback((element: HTMLMediaElement, volume: number, lane: SoundLane = 'video') => {
    if (!audio.current) {
      const context = new AudioContext()
      const recorder = context.createMediaStreamDestination()
      const master = context.createGain()
      const limiter = context.createDynamicsCompressor()
      limiter.knee.value = 0
      limiter.attack.value = 0.002
      limiter.release.value = 0.12
      const meter = context.createAnalyser()
      meter.fftSize = 1024
      master.connect(limiter)
      limiter.connect(context.destination)
      limiter.connect(recorder)
      limiter.connect(meter)
      const bus = (): Bus => {
        const input = context.createGain()
        const highpass = context.createBiquadFilter(); highpass.type = 'highpass'; highpass.frequency.value = 10
        const presence = context.createBiquadFilter(); presence.type = 'peaking'; presence.frequency.value = 3200; presence.Q.value = 0.9; presence.gain.value = 0
        const leveller = context.createDynamicsCompressor(); leveller.ratio.value = 1; leveller.threshold.value = 0; leveller.attack.value = 0.01; leveller.release.value = 0.2
        const pan = context.createStereoPanner()
        const busMeter = context.createAnalyser(); busMeter.fftSize = 1024
        input.connect(highpass); highpass.connect(presence); presence.connect(leveller); leveller.connect(pan); pan.connect(master); pan.connect(busMeter)
        return { input, highpass, presence, leveller, pan, meter: busMeter }
      }
      audio.current = { context, recorder, gains: new Map(), lanes: new Map(), buses: { video: bus(), voice: bus(), music: bus(), sfx: bus() }, master, limiter, meter }
      applySound(withSound(projectRef.current.sound))
    }
    const graph = audio.current
    let gain = graph.gains.get(element)
    if (!gain) {
      const source = graph.context.createMediaElementSource(element)
      gain = graph.context.createGain()
      source.connect(gain)
      graph.gains.set(element, gain)
    }
    if (graph.lanes.get(element) !== lane) {
      gain.disconnect()
      gain.connect(graph.buses[lane].input)
      graph.lanes.set(element, lane)
    }
    gain.gain.value = volume
    if (graph.context.state === 'suspended') void graph.context.resume()
  }, [applySound])

  // The Sound page's channels follow the project (undo included).
  useEffect(() => { applySound(withSound(project.sound)) }, [applySound, project.sound])

  /** Loudness of each track and of the master, 0..1, for the Sound page's meters. */
  const levels = useCallback(() => {
    const graph = audio.current
    const read = (analyser?: AnalyserNode) => {
      if (!analyser) return 0
      const data = new Float32Array(analyser.fftSize)
      analyser.getFloatTimeDomainData(data)
      let peak = 0
      for (const value of data) peak = Math.max(peak, Math.abs(value))
      return peak
    }
    return { video: read(graph?.buses.video.meter), voice: read(graph?.buses.voice.meter), music: read(graph?.buses.music.meter), sfx: read(graph?.buses.sfx.meter), master: read(graph?.meter) }
  }, [])

  /* ── drawing a frame ─────────────────────────────────────────────── */

  const followTitle = useCallback((title: Title, t: number, aspect: number) => {
    const tracking = title.tracking
    if (!tracking?.path.length) return title
    const item = placedRef.current.find(entry => entry.clip.id === tracking.clipId)
      ?? overlaysRef.current.find(entry => entry.clip.id === tracking.clipId)
    const info = item && mediaFor(item.clip)
    if (!item || !info || t < item.start || t >= item.end) return null
    const at = sourceTime(item, t)
    if (at < tracking.path[0].at - 0.001 || at > tracking.path[tracking.path.length - 1].at + 1 / 24) return null
    const point = projectPoint(sampleAt(tracking.path, at), movedLayer(item, t, info, aspect).transform,
      item.clip.fit, info.width / info.height, aspect)
    return { ...title, x: point.x + title.x - 0.5, y: point.y + title.y - 0.5 }
  }, [mediaFor])

  /** Draws the frame at `t`. An export passes its own decoded `frames` for the video clips, and the canvas to finish them on. */
  const draw = useCallback((t: number, frames?: Map<string, FrameSource>, target?: HTMLCanvasElement) => {
    const output = target ?? outputRef.current
    const gl = renderer.current
    if (!output || !gl || !glCanvas.current) return
    const { a, b, progress } = activeAt(placedRef.current, t)
    const layerOf = (item: Placed, before = false): ClipLayer | null => {
      const info = mediaFor(item.clip)
      if (!info) return null
      // Offline export already decodes originals. Avoid a second 4K decoder in the DOM.
      const decoded = frames?.get(item.clip.id)
      if (frames && info.kind === 'video' && !decoded) return null
      const element = decoded ? null : elementFor(item.clip)
      if (!element && !decoded) return null
      if (!decoded && element instanceof HTMLVideoElement && element.readyState < 2) return null
      if (element instanceof HTMLImageElement && !element.complete) return null
      let source: TexImageSource = decoded?.source ?? element!
      if (!decoded && TOUCH_DEVICE && element instanceof HTMLVideoElement && element.videoWidth) {
        // Copy the frame through a 2D canvas, which phones hand over reliably.
        const scale = exportingRef.current ? 1 : Math.min(1, TOUCH_FRAME_SIZE / Math.max(element.videoWidth, element.videoHeight))
        let copy = touchFrames.current.get(element)
        if (!copy) { copy = document.createElement('canvas'); touchFrames.current.set(element, copy) }
        const w = Math.max(1, Math.round(element.videoWidth * scale)), h = Math.max(1, Math.round(element.videoHeight * scale))
        if (copy.width !== w || copy.height !== h) { copy.width = w; copy.height = h }
        copy.getContext('2d')!.drawImage(element, 0, 0, w, h)
        source = copy
      }
      const cutout = item.clip.cutout
      const matte = cutout && mattes.current.get(cutout.id)
      return {
        ...(cutout && matte ? { cutout: {
          ...matte.sample(sourceTime(item, t)), mode: cutout.mode, edge: cutout.edge,
          feather: cutout.feather, colour: hexToRgb(cutout.colour),
        } } : {}),
        source,
        width: decoded?.width ?? (element instanceof HTMLVideoElement ? element.videoWidth : element!.naturalWidth),
        height: decoded?.height ?? (element instanceof HTMLVideoElement ? element.videoHeight : element!.naturalHeight),
        fit: item.clip.fit,
        grade: before ? NEUTRAL_GRADE : item.clip.grade,
        effect: item.clip.effect,
        amount: item.clip.amount,
        time: t - item.start,
        ...movedLayer(item, t, info, output.width / output.height),
        ...(before || !item.clip.color ? {} : colourOf(item.clip.color)),
        ...(item.clip.mix ? mixOf(item.clip.mix) : {}),
        ...(item.clip.track && item.clip.style ? { style: styleOf(item.clip.style) } : {}),
      }
    }
    const la = a ? layerOf(a) : null
    const lb = b ? layerOf(b) : null
    // A clip still decoding (just seeked) keeps the last good frame rather than flashing black.
    // In the preview the picture gets the board's rounded corners; an export stays square.
    gl.cornerRadius = exportingRef.current ? 0 : PREVIEW_CORNER
    if (!(a && !la)) {
      gl.draw(la, la && lb ? lb : null, a?.clip.transition.type ?? 'cut', progress)
      const above = overlaysRef.current.filter(item => t >= item.start && t < item.end).sort((x, y) => (x.clip.track ?? 2) - (y.clip.track ?? 2))
      for (const item of above) { const layer = layerOf(item); if (layer) gl.drawOverlay(layer, item.clip.mix?.blend ?? 'normal') }
      for (const item of effectsAt(projectRef.current.effects, t)) gl.applyEffect(item.effect, item.amount, t - item.start)
    }
    // Nothing goes over this frame: an export takes it straight from the renderer.
    if (target && !projectRef.current.titles.some(title => t >= title.start && t <= title.start + title.duration)) return glCanvas.current
    const context = output.getContext('2d')!
    context.drawImage(glCanvas.current, 0, 0, output.width, output.height)
    // Color page: the picture before colour, all of it or on the left of a wipe.
    const compare = compareRef.current
    if (!exportingRef.current && pageRef.current === 'color' && compare !== 'off' && !(a && !la)) {
      gl.draw(a ? layerOf(a, true) : null, b ? layerOf(b, true) : null, a?.clip.transition.type ?? 'cut', progress)
      const above = overlaysRef.current.filter(item => t >= item.start && t < item.end).sort((x, y) => (x.clip.track ?? 2) - (y.clip.track ?? 2))
      for (const item of above) { const layer = layerOf(item, true); if (layer) gl.drawOverlay(layer, item.clip.mix?.blend ?? 'normal') }
      const split = compare === 'split' ? wipeRef.current : 1
      const sw = glCanvas.current.width * split
      if (sw > 0) context.drawImage(glCanvas.current, 0, 0, sw, glCanvas.current.height, 0, 0, output.width * split, output.height)
      if (compare === 'split') {
        context.fillStyle = 'rgba(255,255,255,0.9)'
        context.fillRect(Math.round(output.width * split) - 1, 0, 2, output.height)
      }
    }
    for (const title of projectRef.current.titles) {
      const shown = followTitle(title, t, output.width / output.height)
      if (shown) drawTitle(context, shown, t, output.width, output.height)
    }
    if (target) return target
    if (!exportingRef.current) paintAmbient()
    // The scopes read a small copy of the frame, a few times a second.
    if (pageRef.current === 'color') {
      const now = performance.now()
      if (now - scopeAt.current > 120) {
        scopeAt.current = now
        const scratch = scopeCanvas.current ?? (scopeCanvas.current = document.createElement('canvas'))
        scratch.width = 192
        scratch.height = Math.max(1, Math.round((192 * output.height) / output.width))
        const small = scratch.getContext('2d', { willReadFrequently: true })
        if (small) { small.drawImage(output, 0, 0, scratch.width, scratch.height); setScopeSample(small.getImageData(0, 0, scratch.width, scratch.height)) }
      }
    }
  }, [elementFor, mediaFor, followTitle, paintAmbient])

  /** Puts every element at the right moment for `t`, playing or still. */
  const sync = useCallback(async (t: number, play: boolean) => {
    const main = placedRef.current
    const list = [...main, ...overlaysRef.current]
    const { a, b } = activeAt(main, t)
    const active = new Set([a?.clip.id, b?.clip.id, ...overlaysRef.current.filter(item => t >= item.start && t < item.end).map(item => item.clip.id)].filter(Boolean) as string[])
    const waits: Promise<void>[] = []
    for (const item of list) {
      const element = elementFor(item.clip)
      if (!(element instanceof HTMLVideoElement)) continue
      if (!active.has(item.clip.id)) { if (!element.paused) element.pause(); continue }
      const target = sourceTime(item, t)
      element.playbackRate = item.clip.speed
      route(element, item.clip.muted ? 0 : item.clip.volume * clipOpacity(item, t))
      if (play) {
        // Re-sync only on real drift, and not again while the last seek settles.
        const now = performance.now()
        if (Math.abs(element.currentTime - target) > 0.3 && now - (lastSeek.current.get(element) ?? 0) > 1000) {
          lastSeek.current.set(element, now)
          element.currentTime = target
        }
        if (element.paused) void element.play().catch(() => undefined)
      } else {
        if (!element.paused) element.pause()
        waits.push(waitSeek(element, target))
      }
    }
    for (const track of projectRef.current.audio) {
      const item = mediaRef.current.find(entry => entry.id === track.mediaId)
      if (!item) continue
      let element = musicElements.current.get(track.id)
      if (!element) { element = new Audio(item.url); element.crossOrigin = 'anonymous'; musicElements.current.set(track.id, element) }
      // The clip now uses another file (its noise removed): play that one.
      else if (element.src !== new URL(item.url, window.location.href).href) { element.pause(); element.src = item.url }
      const local = t - track.start
      const on = local >= 0 && local < track.out - track.in
      if (!on) { if (!element.paused) element.pause(); continue }
      route(element, track.volume * audioFade(track, local) * ((track.lane ?? 'music') === 'music' ? duckingAt(projectRef.current, t) : 1), track.lane ?? 'music')
      const target = track.in + local
      if (play) {
        if (Math.abs(element.currentTime - target) > 0.3) element.currentTime = target
        if (element.paused) void element.play().catch(() => undefined)
      } else {
        if (!element.paused) element.pause()
        element.currentTime = target
      }
    }
    if (waits.length) await Promise.all(waits)
  }, [elementFor, route])

  /** The size menu: the presets, the first footage's own shape, and the current size. */
  const formatOptions = (() => {
    const first = project.clips[0] ? media.find(item => item.id === project.clips[0].mediaId) : undefined
    const own = first?.width && first.height ? formatFor(first.width, first.height) : null
    const list: VideoFormat[] = [...FORMATS]
    for (const extra of [own, format]) if (extra && !list.some(item => item.id === extra.id)) list.unshift(extra)
    return list
  })()

  /* ── the clock ───────────────────────────────────────────────────── */

  const stop = useCallback(() => {
    setPlaying(false)
    for (const element of elements.current.values()) if (element instanceof HTMLVideoElement) element.pause()
    for (const element of musicElements.current.values()) element.pause()
  }, [])

  const play = useCallback(() => {
    if (!placedRef.current.length && !overlaysRef.current.length && !projectRef.current.audio.length) return
    const from = timeRef.current >= end - 0.05 ? 0 : timeRef.current
    clock.current = { startedAt: performance.now(), from }
    setPlaying(true)
    void sync(from, true)
  }, [end, sync])

  useEffect(() => {
    if (!playing) return
    let frame = 0
    let lastFrame = -1
    const tick = () => {
      if (scrubbing.current) return
      const t = clock.current.from + (performance.now() - clock.current.startedAt) / 1000
      if (t >= end) {
        setTime(end)
        stop()
        draw(end - 0.001)
        return
      }
      // High-refresh displays may request several repaints per project frame.
      const index = Math.floor(t * fps)
      if (index === lastFrame) { frame = requestAnimationFrame(tick); return }
      lastFrame = index
      setTime(t)
      void sync(t, true)
      draw(t)
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [draw, end, fps, playing, stop, sync])

  // Still: every change of time or of the project redraws the exact frame.
  useEffect(() => {
    if (playing || exporting != null || exportingRef.current || scrubbing.current) return
    let cancelled = false
    void sync(time, false).then(() => { if (!cancelled) draw(time) })
    return () => { cancelled = true }
  }, [draw, exporting, playing, project, sync, time, media, page, compareMode, wipe, proxies.urls, sizeCanvas])

  // Keep the playhead in view while playing.
  useEffect(() => {
    const scroller = scrollerRef.current
    if (!playing || !scroller) return
    const x = GUTTER + time * zoom
    if (x > scroller.scrollLeft + scroller.clientWidth - 40 || x < scroller.scrollLeft) scroller.scrollLeft = Math.max(0, x - 80)
  }, [playing, time, zoom])

  // Get every title's own font before it is needed, then redraw the frame with it.
  const titleFonts = [...new Set(project.titles.map(title => `${title.font}|${title.weight}`))].sort().join('\n')
  const fontsLoading = useRef<Promise<unknown>>(Promise.resolve())
  useEffect(() => {
    if (!titleFonts) return
    let current = true
    fontsLoading.current = preloadFonts(titleFonts.split('\n').map(entry => { const [family, weight] = entry.split('|'); return { family, weight } })).catch(() => undefined)
    void fontsLoading.current.then(() => { if (current && !exportingRef.current) draw(timeRef.current) })
    return () => { current = false }
  }, [titleFonts, draw])

  // Build the premium looks this project uses ahead of time, so playback never waits for one.
  const looksUsed = [...new Set([...project.clips, ...(project.overlays ?? [])].flatMap(clip => [`fx:${clip.effect}`, `mix:${clip.transition.type}`]).concat((project.effects ?? []).map(item => `fx:${item.effect}`)))].sort().join(' ')
  useEffect(() => {
    for (const entry of looksUsed.split(' ').filter(Boolean)) { const [kind, id] = entry.split(':'); renderer.current?.build(kind as 'fx' | 'mix', id) }
  }, [looksUsed])

  useEffect(() => { easePreviews(playing || exporting !== null); restFrames(playing || exporting !== null) }, [playing, exporting])
  useEffect(() => () => restFrames(false), [])
  useEffect(() => { if (tab === 'titles') loadTitleFonts(TITLE_PRESETS) }, [tab])

  /** Small stills of the edit at these moments, for Spyda AI (the playhead is put back afterwards). */
  const captureStills = async (times: number[]) => {
    const output = outputRef.current
    if (!output) return []
    stop()
    const back = timeRef.current
    const scratch = document.createElement('canvas')
    scratch.width = 384
    scratch.height = Math.max(1, Math.round((384 * output.height) / output.width))
    const context = scratch.getContext('2d')!
    const stills: Array<{ t: number; image: string }> = []
    for (const t of times) {
      await sync(t, false)
      draw(t)
      context.drawImage(output, 0, 0, scratch.width, scratch.height)
      stills.push({ t, image: scratch.toDataURL('image/jpeg', 0.6) })
    }
    await sync(back, false)
    draw(back)
    return stills
  }

  const seek = useCallback((t: number) => {
    const next = Math.max(0, Math.min(Math.max(end, rulerEnd), t))
    if (playing) clock.current = { startedAt: performance.now(), from: next }
    // Set now, so a play() straight after starts here (the voice recorder seeks, then plays).
    timeRef.current = next
    setTime(next)
  }, [end, playing, rulerEnd])

  /* ── editing ─────────────────────────────────────────────────────── */

  const updateClip = (id: string, patch: Partial<Clip> | ((clip: Clip) => Partial<Clip>), key?: string) => change(current => ({
    ...current,
    clips: current.clips.map(clip => (clip.id === id ? { ...clip, ...(typeof patch === 'function' ? patch(clip) : patch) } : clip)),
    ...(current.overlays?.some(clip => clip.id === id) ? { overlays: current.overlays.map(clip => (clip.id === id ? { ...clip, ...(typeof patch === 'function' ? patch(clip) : patch) } : clip)) } : {}),
  }), key ?? `clip:${id}:${typeof patch === 'function' ? 'fn' : Object.keys(patch).join(',')}`)
  const updateTitle = (id: string, patch: Partial<Title>, key?: string) => change(current => ({ ...current, titles: current.titles.map(title => (title.id === id ? { ...title, ...patch } : title)) }), key ?? `title:${id}:${Object.keys(patch).join(',')}`)
  const updateEffect = (id: string, patch: Partial<TimedEffect>, key?: string) => change(current => ({ ...current, effects: (current.effects ?? []).map(item => (item.id === id ? { ...item, ...patch } : item)) }), key ?? `effect:${id}:${Object.keys(patch).join(',')}`)
  const updateAudio = (id: string, patch: Partial<AudioTrackItem>, key?: string) => change(current => ({ ...current, audio: current.audio.map(item => (item.id === id ? { ...item, ...patch } : item)) }), key ?? `audio:${id}:${Object.keys(patch).join(',')}`)
  /** Where a clip sits on the timeline (main or overlay track). */
  const placedOf = (id: string) => placedRef.current.find(item => item.clip.id === id) ?? overlaysRef.current.find(item => item.clip.id === id) ?? null
  /** Seconds into the clip at the playhead, kept inside it. */
  const localTime = (clip: Clip) => { const item = placedOf(clip.id); return item ? clamp(timeRef.current - item.start, 0, item.length) : 0 }
  const FRAME = 1 / 30

  /** With keyframes, a change of position, size, rotation or opacity is keyed at the playhead. */
  const upsertKeyframe = (current: Clip, patch: Partial<Omit<Keyframe, 'id' | 'at'>>) => {
    const at = localTime(current)
    const frames = current.keyframes ?? []
    const move = { ...IDENTITY_TRANSFORM, ...current.transform }
    const here = keyframeValues(current, at) ?? { scale: move.scale, x: move.x, y: move.y, rotate: move.rotate, opacity: current.opacity ?? 1 }
    const existing = frames.find(frame => Math.abs(frame.at - at) < FRAME / 2 + 0.001)
    return existing
      ? frames.map(frame => (frame === existing ? { ...frame, ...patch } : frame))
      : [...frames, { id: newId('key'), at, ...here, ...patch }].sort((x, y) => x.at - y.at)
  }

  const updateTransform = (clip: Clip, patch: Partial<ClipTransform>, key?: string) => updateClip(clip.id, current => {
    const { flipX, flipY, ...animated } = patch
    if (current.keyframes?.length && Object.keys(animated).length) {
      return { keyframes: upsertKeyframe(current, animated), transform: { ...IDENTITY_TRANSFORM, ...current.transform, ...(flipX != null ? { flipX } : {}), ...(flipY != null ? { flipY } : {}) } }
    }
    return { transform: { ...IDENTITY_TRANSFORM, ...current.transform, ...patch } }
  }, key ?? `clip:${clip.id}:transform:${Object.keys(patch).join(',')}`)

  const updateOpacity = (clip: Clip, opacity: number) => updateClip(clip.id, current => (current.keyframes?.length ? { keyframes: upsertKeyframe(current, { opacity }) } : { opacity }), `clip:${clip.id}:opacity`)

  const addKeyframe = (clip: Clip) => updateClip(clip.id, current => ({ keyframes: upsertKeyframe(current, {}) }))
  const removeKeyframe = (clip: Clip, id: string) => updateClip(clip.id, current => {
    const frames = (current.keyframes ?? []).filter(frame => frame.id !== id)
    if (frames.length) return { keyframes: frames }
    // The last keyframe gone: the clip keeps the pose it had there.
    const gone = (current.keyframes ?? []).find(frame => frame.id === id)
    return gone ? { keyframes: [], opacity: gone.opacity, transform: { ...IDENTITY_TRANSFORM, ...current.transform, scale: gone.scale, x: gone.x, y: gone.y, rotate: gone.rotate } } : { keyframes: [] }
  })

  /* ── markers ── */
  const addMarker = () => {
    const at = timeRef.current
    change(current => {
      const markers = current.markers ?? []
      if (markers.some(marker => Math.abs(marker.t - at) < 0.05)) return current
      return { ...current, markers: [...markers, { id: newId('marker'), t: at, label: `Marker ${markers.length + 1}`, color: MARKER_COLORS[markers.length % MARKER_COLORS.length] }].sort((x, y) => x.t - y.t) }
    })
  }
  const updateMarker = (id: string, patch: Partial<{ label: string; color: string; t: number }>) => change(current => ({ ...current, markers: (current.markers ?? []).map(marker => (marker.id === id ? { ...marker, ...patch } : marker)) }), `marker:${id}`)
  const removeMarker = (id: string) => change(current => ({ ...current, markers: (current.markers ?? []).filter(marker => marker.id !== id) }))

  /** Places footage on the timeline (at `index`, else the end); music goes on the music track at `at`. */
  const placeMedia = useCallback((item: MediaItem, options: { index?: number; at?: number; lane?: AudioLane; track?: number } = {}) => {
    if (options.track && item.kind !== 'audio') {
      // On top: picture-in-picture in the top-right corner, ready to move and resize.
      const clip: Clip = { ...makeClip(item), track: options.track, start: Math.max(0, options.at ?? 0), fit: 'contain', transform: { ...IDENTITY_TRANSFORM, scale: 0.4, x: 0.27, y: -0.27 } }
      change(current => ({ ...current, overlays: [...(current.overlays ?? []), clip] }))
      setSelection({ kind: 'clip', id: clip.id })
      return
    }
    if (item.kind === 'audio') {
      const lane: AudioLane = options.lane ?? (item.sfx ? 'sfx' : 'music')
      const track: AudioTrackItem = { id: newId('audio'), mediaId: item.id, start: Math.max(0, options.at ?? 0), volume: item.sfx ? 1 : 0.8, in: 0, out: item.duration, fadeIn: 0, fadeOut: 0, lane }
      change(current => ({ ...current, audio: [...current.audio, track] }))
      setSelection({ kind: 'audio', id: track.id })
      return
    }
    // The first footage sets the project's shape, so nothing is cropped or boxed in.
    if (!projectRef.current.clips.length && item.width && item.height) {
      const best = formatFor(item.width, item.height)
      if (best.id !== format.id && !format.id.endsWith('-4k')) {
        setFormat(best)
        const what = item.kind === 'image' ? 'picture' : 'video'
        setNotice(best.id.startsWith('source-')
          ? `Made the frame your ${what}'s own shape (${best.width} × ${best.height}), so it fills it edge to edge. Change it in the size menu.`
          : `Matched the size to your ${what} (${best.name.split(' · ')[0]}). Change it in the size menu.`)
      }
    }
    const clip = makeClip(item)
    change(current => {
      const clips = [...current.clips]
      clips.splice(clamp(options.index ?? clips.length, 0, clips.length), 0, clip)
      return { ...current, clips }
    })
    setSelection({ kind: 'clip', id: clip.id })
  }, [change, format.id])

  // Spyda's own sound effects sit in the media library beside imported files.
  useEffect(() => {
    let cancelled = false
    void renderSoundEffects().then(async effects => {
      const items: MediaItem[] = []
      for (const { effect, file } of effects) {
        if (mediaRef.current.some(item => item.sfx && item.name === effect.name)) continue
        try { items.push({ ...(await readMedia(file)), id: `sfx-${effect.id}`, sfx: true, sfxCategory: effect.category }) } catch { /* skip one that will not decode */ }
      }
      if (cancelled) { for (const item of items) URL.revokeObjectURL(item.url); return }
      mediaRef.current = [...mediaRef.current, ...items]
      setMedia(mediaRef.current)
    })
    return () => { cancelled = true }
  }, [])

  // The project's own files come back from this device's storage.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const items: MediaItem[] = []
      let missing = 0
      for (const id of matteIds(initial.project)) {
        try {
          const blob = await loadMediaFile(id)
          if (blob) mattes.current.set(id, openMatte(await blob.arrayBuffer()))
          else missing++
        } catch { missing++ }
      }
      for (const meta of initial.media) {
        if (meta.sfx) continue
        const blob = await loadMediaFile(meta.id).catch(() => undefined)
        if (!blob) { missing += 1; continue }
        items.push({ ...meta, url: URL.createObjectURL(blob) })
      }
      if (cancelled) { for (const item of items) URL.revokeObjectURL(item.url); return }
      mediaRef.current = [...items, ...mediaRef.current.filter(item => !items.some(entry => entry.id === item.id))]
      setMedia(mediaRef.current)
      setLoaded(true)
      // Thumbnails saved as plain black (the moment before a video starts) get a real picture.
      void (async () => {
        for (const item of items) {
          if (cancelled) return
          if (item.kind !== 'video' || !await isDull(item.thumbnail)) continue
          const thumbnail = await stillOf(item.url, item.duration, 0, item.duration, 160)
          if (!cancelled && thumbnail && !await isDull(thumbnail)) updateMedia(item.id, { thumbnail })
        }
      })()
      if (missing) setNotice(`${missing} ${missing === 1 ? 'file' : 'files'} of this project are no longer on this device. Import ${missing === 1 ? 'it' : 'them'} again to fill the gaps.`)
    })()
    return () => { cancelled = true }
    // Loads once, for the project this studio opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const snapshot = useCallback((): SavedVideoProject => ({
    id: projectId,
    name: projectName.trim() || 'Untitled video',
    createdAt: initial.createdAt,
    updatedAt: new Date().toISOString(),
    format: format.id,
    fps,
    quality,
    project,
    media: media.filter(item => !item.sfx).map(({ url: _url, ...rest }) => rest),
    folders,
    cover: media.find(item => item.id === project.clips[0]?.mediaId)?.thumbnail ?? cover ?? null,
  }), [cover, folders, format.id, fps, initial.createdAt, media, project, projectId, projectName, quality])
  const snapshotRef = useRef(snapshot)
  snapshotRef.current = snapshot
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'failed'>('saved')
  useEffect(() => {
    if (!loaded) return
    setSaveState('saving')
    const timer = window.setTimeout(() => {
      const ok = saveVideoProject(snapshotRef.current())
      setSaveState(ok ? 'saved' : 'failed')
      if (ok) setCurrentVideoProject(projectId)
    }, 500)
    return () => window.clearTimeout(timer)
  }, [loaded, snapshot, projectId])
  // Leaving the page saves straight away, not after the delay.
  useEffect(() => {
    const flush = () => { if (loaded) saveVideoProject(snapshotRef.current()) }
    window.addEventListener('beforeunload', flush)
    return () => { window.removeEventListener('beforeunload', flush); flush() }
  }, [loaded])
  useEffect(() => {
    const refresh = () => setProjects(listVideoProjects())
    window.addEventListener(VIDEO_PROJECTS_EVENT, refresh)
    return () => window.removeEventListener(VIDEO_PROJECTS_EVENT, refresh)
  }, [])

  const updateMedia = (id: string, patch: Partial<MediaItem>) => {
    mediaRef.current = mediaRef.current.map(item => (item.id === id ? { ...item, ...patch } : item))
    setMedia(mediaRef.current)
  }

  const previewSound = (item: MediaItem) => {
    previewAudio.current?.pause()
    if (previewing === item.id) { setPreviewing(null); return }
    const audio = new Audio(item.url)
    previewAudio.current = audio
    setPreviewing(item.id)
    audio.onended = () => setPreviewing(current => (current === item.id ? null : current))
    void audio.play().catch(() => setPreviewing(null))
  }

  const importFiles = async (files: File[], place?: { index?: number; at?: number; track?: number; lane?: AudioLane }) => {
    const usable = files.filter(file => /^(video|image|audio)\//.test(file.type))
    if (!usable.length) { setNotice('Add video (MP4, WebM, MOV), image or audio files.'); return }
    setImporting(true)
    let index = place?.index
    const failed: string[] = []
    try {
      for (const file of usable) {
        // One file that will not open does not stop the others.
        let read: MediaItem
        try { read = await readMedia(file) } catch { failed.push(file.name); continue }
        const item = { ...read, size: file.size, addedAt: new Date().toISOString() }
        void storeMediaFile(item.id, file).catch(() => setNotice('This device is out of space: the file is in the edit but will not be there after a refresh.'))
        mediaRef.current = [...mediaRef.current, item]
        setMedia(mediaRef.current)
        if (place) {
          placeMedia(item, { index, at: place.at, track: place.track, lane: place.lane })
          if (index != null && item.kind !== 'audio') index += 1
        } else if (item.kind !== 'audio' && !projectRef.current.clips.length) {
          // The first footage goes straight onto the timeline, so there is something to edit at once.
          placeMedia(item)
        }
      }
      if (failed.length) setNotice(`${failed.join(', ')} could not be opened. ${failed.length === 1 ? 'It may be damaged, or in a format this browser cannot play' : 'They may be damaged, or in a format this browser cannot play'} (MP4, WebM and MOV work best).`)
      else if (!place) setNotice(current => current?.startsWith('Matched') ? current : null)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'That file could not be opened.')
    } finally {
      setImporting(false)
    }
  }

  /** A new file (an edited photo) into the media library, kept on this device. */
  const addMediaFile = async (file: File, extra: Partial<MediaItem> = {}) => {
    const item = { ...(await readMedia(file)), size: file.size, addedAt: new Date().toISOString(), ...extra }
    await storeMediaFile(item.id, file).catch(() => setNotice('This device is out of space: the photo is in the edit but will not be there after a refresh.'))
    mediaRef.current = [...mediaRef.current, item]
    setMedia(mediaRef.current)
    return item
  }

  /** A song from the music library: kept with the project like an imported file, so it mixes and exports the same way. */
  const addSong = async (song: Song, progress: (share: number) => void) => {
    const credit = songCredit(song.title)
    let item = mediaRef.current.find(entry => entry.credit === credit)
    if (!item) {
      item = await addMediaFile(await fetchSong(song, progress), { name: song.title, credit })
    }
    const mediaId = item.id, duration = item.duration
    const id = newId('audio')
    change(current => {
      const picture = Math.max(layout(current.clips).total, ...placeOverlays(current.overlays).map(entry => entry.end))
      const place = songPlacement(duration, picture, timeRef.current, current.audio.some(track => (track.lane ?? 'music') === 'music'))
      return { ...current, audio: [...current.audio, { id, mediaId, volume: 0.8, in: 0, fadeIn: 0, lane: 'music', ...place }] }
    })
    setSelection({ kind: 'audio', id })
    setNotice(`Added “${song.title}”. Its credit is ready to copy on the Export page.`)
  }

  const removeSelected = () => {
    if (!selection) return
    if (selection.kind === 'clip' || selection.kind === 'transition') {
      if (selection.kind === 'transition') { updateClip(selection.id, { transition: { type: 'cut', duration: 0 } }); setSelection(null); return }
      change(current => ({ ...current, clips: current.clips.filter(clip => clip.id !== selection.id), overlays: (current.overlays ?? []).filter(clip => clip.id !== selection.id) }))
    }
    if (selection.kind === 'title') change(current => ({ ...current, titles: current.titles.filter(title => title.id !== selection.id) }))
    if (selection.kind === 'effect') change(current => ({ ...current, effects: (current.effects ?? []).filter(item => item.id !== selection.id) }))
    if (selection.kind === 'audio') {
      musicElements.current.get(selection.id)?.pause()
      change(current => ({ ...current, audio: current.audio.filter(item => item.id !== selection.id) }))
    }
    setSelection(null)
  }

  /** Splits the selected music or sound effect at the playhead, else the clip there, else music there. */
  const split = () => {
    const splitAudio = (item: AudioTrackItem) => {
      const parts = splitAudioAt(item, time, () => newId('audio'))
      if (!parts) return false
      change(current => {
        const index = current.audio.findIndex(entry => entry.id === item.id)
        if (index < 0) return current
        const audio = [...current.audio]
        audio.splice(index, 1, ...parts)
        return { ...current, audio }
      })
      setSelection({ kind: 'audio', id: parts[1].id })
      return true
    }
    if (selection?.kind === 'audio') {
      const item = project.audio.find(entry => entry.id === selection.id)
      if (item && splitAudio(item)) return
      setNotice('Move the playhead inside the selected music to split it.')
      return
    }
    const overlay = selection?.kind === 'clip' ? overlays.find(item => item.clip.id === selection.id) : undefined
    if (overlay) {
      if (time <= overlay.start + 0.1 || time >= overlay.end - 0.1) { setNotice('Move the playhead inside the selected clip to split it.'); return }
      const at = sourceTime(overlay, time)
      const left: Clip = { ...overlay.clip, out: at, keyframes: (overlay.clip.keyframes ?? []).filter(frame => frame.at <= time - overlay.start) }
      const right: Clip = { ...structuredClone(overlay.clip), id: newId('clip'), in: at, start: time, keyframes: (overlay.clip.keyframes ?? []).filter(frame => frame.at > time - overlay.start).map(frame => ({ ...frame, at: frame.at - (time - overlay.start) })) }
      change(current => ({ ...current, overlays: (current.overlays ?? []).flatMap(clip => (clip.id === overlay.clip.id ? [left, right] : [clip])) }))
      setSelection({ kind: 'clip', id: right.id })
      return
    }
    const next = splitAt(project.clips, time)
    if (next) { change(current => ({ ...current, clips: next })); return }
    const under = project.audio.find(item => time > item.start && time < item.start + item.out - item.in)
    if (under && splitAudio(under)) return
    setNotice('Move the playhead inside a clip or music to split it.')
  }

  const duplicateSelected = () => {
    const overlay = selection?.kind === 'clip' ? project.overlays?.find(clip => clip.id === selection.id) : undefined
    if (overlay) {
      const copy = { ...structuredClone(overlay), id: newId('clip'), start: (overlay.start ?? 0) + clipLength(overlay) }
      change(current => ({ ...current, overlays: [...(current.overlays ?? []), copy] }))
      setSelection({ kind: 'clip', id: copy.id })
      return
    }
    if (selection?.kind === 'clip') {
      const copyId = newId('clip')
      change(current => {
        const index = current.clips.findIndex(clip => clip.id === selection.id)
        if (index < 0) return current
        const clips = [...current.clips]
        clips.splice(index + 1, 0, { ...structuredClone(current.clips[index]), id: copyId })
        return { ...current, clips }
      })
      setSelection({ kind: 'clip', id: copyId })
    } else if (selection?.kind === 'title') {
      const source = project.titles.find(title => title.id === selection.id)
      if (!source) return
      const copy = { ...structuredClone(source), id: newId('title'), start: source.start + source.duration }
      change(current => ({ ...current, titles: [...current.titles, copy] }))
      setSelection({ kind: 'title', id: copy.id })
    } else if (selection?.kind === 'effect') {
      const source = project.effects?.find(item => item.id === selection.id)
      if (!source) return
      const copy = fitEffect({ ...source, id: newId('effect'), start: source.start + source.duration }, end)
      change(current => ({ ...current, effects: [...(current.effects ?? []), copy] }))
      setSelection({ kind: 'effect', id: copy.id })
    }
  }

  const moveClip = (from: number, to: number) => change(current => {
    if (to < 0 || to >= current.clips.length || from === to) return current
    const clips = [...current.clips]
    const [moved] = clips.splice(from, 1)
    clips.splice(to, 0, moved)
    return { ...current, clips }
  })

  const setTransition = (id: string, type: TransitionId) => updateClip(id, clip => ({
    // The premium ones have more to show, so they start a little longer.
    transition: { type, duration: type === 'cut' ? 0 : clip.transition.type !== 'cut' && clip.transition.duration !== 0.6 ? clip.transition.duration : isPremiumTransition(type) ? 1 : 0.6 },
  }))
  /** The words of the selected title, in the Titles panel. */
  const titleWords = useRef<HTMLTextAreaElement>(null)
  const editWords = () => window.setTimeout(() => {
    titleWords.current?.closest('.studio-panel-body')?.scrollTo({ top: 0 })
    // On a phone the keyboard would cover everything, so it waits for a tap.
    if (!shell.compact) { titleWords.current?.focus(); titleWords.current?.select() }
  }, 60)
  const addTitle = (patch: Partial<Title> = {}, at = time) => {
    const title = { ...makeTitle(at, project.width, project.height), ...patch }
    change(current => ({ ...current, titles: [...current.titles, title] }))
    setSelection({ kind: 'title', id: title.id })
    // Past its entrance, so the words you are about to edit are on screen.
    if (!playing) seek(title.start + Math.min(1.2, title.duration / 2))
    editWords()
  }
  /** Gives a title another style: its words, size, place and time stay. */
  const restyleTitle = (id: string, patch: Partial<Title>) => {
    const { text: _text, x: _x, y: _y, size: _size, ...style } = patch
    updateTitle(id, { look: undefined, accent: undefined, color: TITLE_DEFAULTS.color, font: makeTitle(0, 1920, 1080).font, background: false, outlineWidth: 0, italic: false, uppercase: false, letterSpacing: 0, ...style }, `style:${id}`)
  }
  const addEffect = (effect: EffectId, at = time) => {
    if (end <= 0) return
    const item = fitEffect<TimedEffect>({ id: newId('effect'), effect, amount: 0.8, start: at, duration: EFFECT_LENGTH }, end)
    change(current => ({ ...current, effects: [...(current.effects ?? []), item] }))
    setSelection({ kind: 'effect', id: item.id })
    if (at !== time || item.start > time) seek(item.start)
  }

  const selectedClip = selection?.kind === 'clip' || selection?.kind === 'transition' ? project.clips.find(clip => clip.id === selection.id) ?? project.overlays?.find(clip => clip.id === selection.id) ?? null : null
  const selectedTitle = selection?.kind === 'title' ? project.titles.find(title => title.id === selection.id) ?? null : null
  const selectedEffect = selection?.kind === 'effect' ? project.effects?.find(item => item.id === selection.id) ?? null : null
  const selectedAudio = selection?.kind === 'audio' ? project.audio.find(item => item.id === selection.id) ?? null : null
  const target = selectedClip ?? (placed.length ? activeAt(placed, time).a?.clip ?? null : null)
  /** Where a tile being dragged would land, drawn on the timeline. */
  const [dropAt, setDropAt] = useState<{ kind: 'effect' | 'title'; start: number; length: number } | null>(null)
  /** Where the playhead was before the drag, to go back to if it is called off. */
  const dragFrom = useRef<number | null>(null)
  /** The time under a point on the timeline; over the picture, the playhead's. Null anywhere else. */
  const timeUnder = (x: number, y: number) => {
    if (end <= 0) return null
    const inside = (box: DOMRect | undefined) => box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom
    const scroller = scrollerRef.current
    const tracks = scroller?.querySelector<HTMLElement>('[data-tracks]')
    if (scroller && tracks && inside(scroller.getBoundingClientRect())) return clamp(snap((x - tracks.getBoundingClientRect().left) / zoom, undefined, false), 0, Math.max(0, end - EFFECT_MIN))
    return inside(outputRef.current?.getBoundingClientRect()) ? clamp(dragFrom.current ?? time, 0, Math.max(0, end - EFFECT_MIN)) : null
  }
  // What the preview tiles do. They stay the same functions, so playing never re-renders the tiles.
  const pick = useRef({ effect: (_: string) => {}, transition: (_: string) => {}, title: (_: string) => {}, drag: (() => {}) as (kind: 'effect' | 'title', ...rest: Parameters<TileDrag>) => void })
  useEffect(() => {
    pick.current = {
      // A placed effect that is selected changes; otherwise a new one goes in at the playhead.
      effect: id => {
        if (id === 'none') { if (selectedEffect) removeSelected(); else if (target) updateClip(target.id, { effect: 'none' }) }
        else if (selectedEffect) updateEffect(selectedEffect.id, { effect: id as EffectId })
        else addEffect(id as EffectId)
      },
      transition: id => { if (target) setTransition(target.id, id as TransitionId) },
      title: name => {
        const preset = [...PREMIUM_TITLES, ...TITLE_PRESETS].find(item => item.name === name); if (!preset) return
        if (selectedTitle && !selectedTitle.caption) restyleTitle(selectedTitle.id, preset.patch)
        else addTitle(preset.patch)
      },
      drag: (kind, phase, key, x, y) => {
        if (phase === 'move' && dragFrom.current === null) { if (playing) stop(); dragFrom.current = time }
        const at = phase === 'cancel' || key === 'none' ? null : timeUnder(x, y)
        if (phase === 'move') {
          const length = kind === 'effect' ? EFFECT_LENGTH : 3
          setDropAt(current => (at === null ? null : current?.start === at && current.kind === kind ? current : { kind, start: at, length: kind === 'effect' ? Math.min(length, end - at) : length }))
          // The picture follows, so you see the moment you are about to drop on.
          if (at !== null) seek(at)
          return
        }
        const from = dragFrom.current
        dragFrom.current = null
        setDropAt(null)
        if (at === null) { if (from !== null) seek(from); return }
        if (kind === 'effect') addEffect(key as EffectId, at)
        else { const preset = [...PREMIUM_TITLES, ...TITLE_PRESETS].find(item => item.name === key); if (preset) addTitle(preset.patch, at) }
      },
    }
  })
  const dragEffect = useCallback<TileDrag>((...rest) => pick.current.drag('effect', ...rest), [])
  const dragTitle = useCallback<TileDrag>((...rest) => pick.current.drag('title', ...rest), [])
  const pickEffect = useCallback((id: string) => pick.current.effect(id), [])
  const pickTransition = useCallback((id: string) => pick.current.transition(id), [])
  const pickTitle = useCallback((name: string) => pick.current.title(name), [])

  /* ── export ──────────────────────────────────────────────────────── */

  const [sellOpen, setSellOpen] = useState(false)

  /** The cover buyers see: the frame under the playhead (the first frame if it is at the end). */
  const makeVideoCover = async () => {
    const output = outputRef.current
    if (!output) throw new Error('The preview is not ready yet.')
    if (time >= end - 0.05) await seek(Math.min(0.5, end / 2))
    return new Promise<Blob>((resolve, reject) => output.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The cover could not be made.'))), 'image/jpeg', 0.88))
  }

  /** The whole edit and only the media it uses, as one Spyda design file. */
  const makeVideoPackage = async () => {
    const current = projectRef.current
    const used = new Set([...current.clips.map(clip => clip.mediaId), ...(current.overlays ?? []).map(clip => clip.mediaId), ...current.audio.map(track => track.mediaId)])
    const items = mediaRef.current.filter(item => used.has(item.id))
    const files: PackageFile[] = []
    for (const key of matteIds(current)) {
      const blob = await loadMediaFile(key)
      if (!blob) throw new Error('A foreground mask is missing. Rebuild the mask before sharing.')
      files.push({ key, name: 'foreground.mask', type: MATTE_TYPE, blob })
    }
    for (const item of items) {
      const blob = await fetch(item.url).then(response => response.blob())
      files.push({ key: item.id, name: item.name, type: blob.type || (item.kind === 'audio' ? 'audio/wav' : item.kind === 'image' ? 'image/png' : 'video/mp4'), blob })
    }
    const data: VideoPackageData = {
      format: format.id, fps, quality, project: current,
      media: items.map(item => ({ key: item.id, name: item.name, kind: item.kind, sfx: item.sfx })),
    }
    return encodePackage({ kind: 'video', name: 'Spyda video project', data, files })
  }

  // A design sent from the canvas (the Photo page) arrives as `/video?still=<key>&name=…`: it goes at the end of the edit.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const key = params.get('still')
    if (!key || handledStills.has(key)) return
    handledStills.add(key)
    void (async () => {
      const blob = await getAssetBlob(key).catch(() => undefined)
      if (!blob) { setNotice('That design is no longer on this device. Send it again from the canvas.'); return }
      const name = (params.get('name') || 'Design').replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Design'
      await importFiles([new File([blob], `${name}.png`, { type: blob.type || 'image/png' })], { index: projectRef.current.clips.length })
      void deleteAsset(key)
      setPage('edit')
      navigate(videoPath(projectId), { replace: true })
      setNotice(`“${name}” is at the end of your edit. To lay it over a clip instead, use On top on the Cut page.`)
    })()
    // Runs once, when the studio opens with a design to add.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // A project bought on the marketplace arrives as `/video?open=<key>`.
  useEffect(() => {
    const key = new URLSearchParams(window.location.search).get('open')
    if (!key) return
    let cancelled = false
    void (async () => {
      try {
        setImporting(true)
        const blob = await getAssetBlob(key)
        if (!blob) throw new Error('That project is no longer on this device. Open it again from the marketplace.')
        const pkg = await decodePackage(blob)
        if (pkg.kind !== 'video') throw new Error('That design is a flyer. It opens in the canvas.')
        const data = pkg.data as VideoPackageData
        const ids = new Map<string, string>()
        const added: MediaItem[] = []
        const masks = new Map<string, string>()
        for (const file of pkg.files) {
          if (file.type === MATTE_TYPE) {
            const id = newId('matte')
            const matte = openMatte(await file.blob.arrayBuffer())
            await storeMediaFile(id, file.blob)
            mattes.current.set(id, matte)
            masks.set(file.key, id)
            continue
          }
          const meta = data.media.find(item => item.key === file.key)
          const existing = meta?.sfx ? mediaRef.current.find(item => item.sfx && item.name === meta.name) : undefined
          if (existing) { ids.set(file.key, existing.id); continue }
          const item = await readMedia(new File([file.blob], `${meta?.name ?? file.name}.${(file.type.split('/')[1] || 'bin').replace(/[^a-z0-9]/gi, '')}`, { type: file.type }))
          const named = { ...item, name: meta?.name ?? item.name, sfx: meta?.sfx, size: file.blob.size, addedAt: new Date().toISOString() }
          if (!named.sfx) void storeMediaFile(named.id, file.blob).catch(() => undefined)
          ids.set(file.key, named.id)
          added.push(named)
        }
        if (cancelled) return
        mediaRef.current = [...mediaRef.current, ...added]
        setMedia(mediaRef.current)
        const remap = (id: string) => ids.get(id) ?? id
        const remapClip = (clip: Clip) => {
          const id = clip.cutout && masks.get(clip.cutout.id)
          if (clip.cutout && !id) throw new Error('The project is missing a foreground mask.')
          return { ...clip, mediaId: remap(clip.mediaId), cutout: clip.cutout && id ? { ...clip.cutout, id } : undefined }
        }
        const next: VideoProject = {
          ...data.project,
          clips: data.project.clips.map(remapClip),
          overlays: (data.project.overlays ?? []).map(remapClip),
          audio: data.project.audio.map(track => ({ ...track, mediaId: remap(track.mediaId) })),
        }
        if (data.format) setFormat(formatById(data.format))
        if (FRAME_RATES.includes(data.fps as (typeof FRAME_RATES)[number])) setFps(data.fps as (typeof FRAME_RATES)[number])
        const nextQuality = QUALITIES.find(item => item.value === data.quality)
        if (nextQuality) setQuality(nextQuality.value)
        history.current = { past: [], future: [], key: '', at: 0, held: false, live: null }
        projectRef.current = next
        setProject(next)
        setProjectName('Marketplace project')
        setPage('edit')
        setLoaded(true)
        setNotice('Opened your copy of this project. It is saved on this device: edit anything, then export.')
        void deleteAsset(key)
        navigate(videoPath(projectId), { replace: true })
      } catch (error) {
        if (!cancelled) setNotice(error instanceof Error ? error.message : 'That project could not be opened.')
      } finally {
        if (!cancelled) setImporting(false)
      }
    })()
    return () => { cancelled = true }
    // Runs once, when the editor opens with a project to load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const masksReady = () => {
    for (const id of matteIds(projectRef.current)) {
      if (!mattes.current.has(id)) {
        setNotice('A foreground mask is unavailable. Rebuild it or restore the original before exporting.')
        setPage('edit')
        return false
      }
    }
    return true
  }
  const saveFrame = () => {
    if (!masksReady()) return
    const output = outputRef.current
    if (!output) return
    void download({
      name: `spyda-frame-${formatTime(time).replace(/[:.]/g, '-')}.png`,
      kind: 'image',
      project: `video:${projectId}`,
      title: 'Download this frame',
      preview: () => output.toDataURL('image/jpeg', 0.8),
      produce: async () => {
        stop()
        exportingRef.current = true
        try {
          await fontsLoading.current
          sizeCanvas(true)
          await sync(timeRef.current, false)
          draw(timeRef.current)
          return await new Promise<Blob>((resolve, reject) => output.toBlob(blob => blob ? resolve(blob) : reject(new Error('This frame could not be saved.')), 'image/png'))
        } finally {
          exportingRef.current = false
          sizeCanvas(false)
          void sync(timeRef.current, false).then(() => draw(timeRef.current))
        }
      },
    })
  }

  /* ── Cut tools ── */
  const mainAt = (at: number) => placed.find(item => at >= item.start && at < item.end) ?? null
  /** Cuts the clip under the playhead so it starts (or ends) right here; the rest closes up. */
  const trimToPlayhead = (side: 'start' | 'end') => {
    const item = mainAt(time)
    if (!item) { setNotice('Move the playhead over a clip on the main track.'); return }
    const at = sourceTime(item, time)
    if (side === 'start') { updateClip(item.clip.id, { in: Math.min(at, item.clip.out - 0.2) }); seek(item.start) }
    else updateClip(item.clip.id, { out: Math.max(at, item.clip.in + 0.2) })
  }
  /** Moves the playhead to the previous or next cut. */
  const jumpCut = (direction: 1 | -1) => {
    const edges = [...new Set([0, ...placed.flatMap(item => [item.start, item.end]), ...overlays.flatMap(item => [item.start, item.end])])].sort((x, y) => x - y)
    const target = direction > 0 ? edges.find(edge => edge > time + 0.02) : [...edges].reverse().find(edge => edge < time - 0.02)
    if (target != null) seek(target)
  }
  /** Puts footage in at the playhead: inside a clip, it is cut there and the new clip goes in between. */
  const insertAtPlayhead = (item: MediaItem) => {
    const inside = mainAt(time)
    if (!inside || time <= inside.start + 0.1 || time >= inside.end - 0.1) { placeMedia(item, { index: insertIndex(time) }); return }
    const split = splitAt(project.clips, time)
    if (!split) { placeMedia(item, { index: inside.index + 1 }); return }
    const clip = makeClip(item)
    change(current => ({ ...current, clips: [...split.slice(0, inside.index + 1), clip, ...split.slice(inside.index + 1)] }))
    setSelection({ kind: 'clip', id: clip.id })
  }
  /** Puts footage on the first overlay track free at the playhead. */
  const freeTrack = () => {
    const busy = (track: number) => overlays.some(entry => (entry.clip.track ?? 2) === track && time >= entry.start - 0.05 && time < entry.end)
    return OVERLAY_TRACKS.find(candidate => !busy(candidate)) ?? OVERLAY_TRACKS[OVERLAY_TRACKS.length - 1]
  }
  const placeOnTop = (item: MediaItem) => placeMedia(item, { track: freeTrack(), at: time })
  /** An element or a picture from the Browser: on top at the playhead, or the first clip of an empty edit. */
  const addElementPicture = (file: File) => importFiles([file], projectRef.current.clips.length ? { track: freeTrack(), at: time } : undefined)
  /**
   * Pictures and videos start where the playhead is, in order. Inside a clip, it is cut there and they go
   * in between; past the end of the main track they go on V2 from the playhead, full frame.
   */
  const addAtPlayhead = (items: MediaItem[]) => {
    const footage = items.filter(item => item.kind !== 'audio')
    if (!footage.length) return
    const at = timeRef.current
    const main = projectRef.current.clips
    if (!main.length && at < 0.05) { footage.forEach(item => placeMedia(item)); return }
    const { placed: laid, total: length } = layout(main)
    if (at > length + 0.05) {
      let start = at
      const added = footage.map(item => {
        const clip: Clip = { ...makeClip(item), track: 2, start, fit: 'contain', transition: { type: 'cut', duration: 0 } }
        start += clipLength(clip)
        return clip
      })
      change(current => ({ ...current, overlays: [...(current.overlays ?? []), ...added] }))
      setSelection({ kind: 'clip', id: added[0].id })
      return
    }
    const inside = laid.find(item => at > item.start + 0.1 && at < item.end - 0.1)
    // A clean cut in, so the first one starts exactly at the playhead (a transition would pull it earlier).
    const added = footage.map((item, index) => (index === 0 && at > 0.05 ? { ...makeClip(item), transition: { type: 'cut' as const, duration: 0 } } : makeClip(item)))
    change(current => {
      const split = inside ? splitAt(current.clips, at) : null
      const clips = split ?? current.clips
      const index = inside ? inside.index + 1 : layout(clips).placed.filter(item => (item.start + item.end) / 2 < at).length
      return { ...current, clips: [...clips.slice(0, index), ...added, ...clips.slice(index)] }
    })
    setSelection({ kind: 'clip', id: added[0].id })
  }

  /* ── Color page ── */
  const setColor = (clip: Clip, patch: Partial<ClipColor>, key?: string) => updateClip(clip.id, current => ({ color: { ...withColor(current.color), ...patch } }), key ?? `color:${clip.id}:${Object.keys(patch).join(',')}`)
  const allClips = [...placed, ...overlays].sort((x, y) => x.start - y.start || (x.clip.track ?? 1) - (y.clip.track ?? 1))
  const isGraded = (clip: Clip) => Object.entries(clip.grade).some(([, value]) => Math.abs(value) > 0.001) || (clip.color ? !wheelsAreNeutral(withColor(clip.color)) || !curvesAreNeutral(withColor(clip.color).curves) : false)
  /** Reads the clip's own picture at the playhead and sets exposure, white balance and contrast from it. */
  const autoBalanceClip = (clip: Clip) => {
    const element = elementFor(clip)
    if (!element) return
    const scratch = document.createElement('canvas')
    scratch.width = 96; scratch.height = 54
    const context = scratch.getContext('2d', { willReadFrequently: true })
    try {
      context?.drawImage(element, 0, 0, scratch.width, scratch.height)
      const stats = pictureStats(context!.getImageData(0, 0, scratch.width, scratch.height).data)
      updateClip(clip.id, current => ({ grade: { ...current.grade, ...autoBalance(stats) } }))
      setNotice('Balanced exposure, white balance and contrast from this frame. Fine-tune with the sliders.')
    } catch {
      setNotice('This clip could not be read for balancing.')
    }
  }
  /* ── One clip's, text's or sound's settings for all the others ── */
  const CLIP_PARTS: Record<ClipPart, string> = { speed: 'This speed', sound: 'This volume', fades: 'These fades', framing: 'This framing', colour: 'This colour', effect: 'This effect', transition: 'This transition', frame: 'This frame', moves: 'These animations' }
  const reachOf = (clip: Clip, part: ClipPart) => {
    const count = clipReach(project, clip.id, part)
    const over = (part === 'framing' || part === 'frame' || part === 'moves') && project.overlays?.some(item => item.id === clip.id)
    return { count, words: part === 'transition' ? `all ${count} cuts` : over ? `all ${count} clips on top` : `all ${count} clips` }
  }
  const clipToAll = (clip: Clip, part: ClipPart) => {
    change(current => applyClipPart(current, clip.id, part))
    setNotice(`${part === 'effect' && clip.effect === 'none' ? 'No effect' : CLIP_PARTS[part]}: on ${reachOf(clip, part).words}. Undo takes it back.`)
  }
  /** The button for a section's header. Nothing when there is no other clip to give it to. */
  const allClipsButton = (clip: Clip, part: ClipPart, big = false) => {
    const { count, words } = reachOf(clip, part)
    return count < 2 ? null : <ApplyAll key={`${clip.id}:${part}`} big={big} label={part === 'transition' ? 'Apply to all cuts' : 'Apply to all'} hint={`Use it on ${words}`} onApply={() => clipToAll(clip, part)} />
  }
  const allClipsRow = (clip: Clip, parts: Array<[string, ClipPart]>) => (reachOf(clip, parts[0][1]).count < 2 ? null
    : <ApplyAllRow key={clip.id} title="Apply to all clips" parts={parts.map(([label, part]) => ({ label, hint: `Use it on ${reachOf(clip, part).words}`, onApply: () => clipToAll(clip, part) }))} />)
  const allTitlesRow = (title: Title) => {
    const count = titleReach(project, title), words = `all ${count} ${title.caption ? 'captions' : 'texts'}`
    const give = (part: TitlePart) => { change(current => applyTitlePart(current, title.id, part)); setNotice(`This ${part === 'style' ? 'style' : 'position'} is on ${words}. Undo takes it back.`) }
    return count < 2 ? null : <ApplyAllRow key={title.id} title={`Apply to ${words}`} parts={[{ label: 'Style', hint: `Same font, colours, size and animation on ${words}`, onApply: () => give('style') }, { label: 'Position', hint: `Same place on ${words}`, onApply: () => give('place') }]} />
  }
  const allSoundsRow = (track: AudioTrackItem) => {
    const count = soundReach(project, track), words = `all ${count} ${track.lane === 'voice' ? 'voice clips' : track.lane === 'sfx' ? 'sound effects' : 'songs'}`
    const give = (part: SoundPart) => { change(current => applySoundPart(current, track.id, part)); setNotice(`${part === 'volume' ? 'This volume is' : 'These fades are'} on ${words}. Undo takes it back.`) }
    return count < 2 ? null : <ApplyAllRow key={track.id} title={`Apply to ${words}`} parts={[{ label: 'Volume', hint: `Same volume on ${words}`, onApply: () => give('volume') }, { label: 'Fades', hint: `Same fades on ${words}`, onApply: () => give('fades') }]} />
  }
  /** An effect placed on the timeline reaches every clip by covering the whole video. */
  const wholeVideoButton = (item: TimedEffect) => (item.start <= 0.01 && item.duration >= end - 0.01 ? null
    : <ApplyAll key={item.id} big label="Apply to the whole video" hint="Stretch it from the first second to the last" onApply={() => { updateEffect(item.id, { start: 0, duration: end }); setNotice('This effect now covers the whole video. Undo takes it back.') }} />)
  const applyLookToAll = (look: { grade: Grade; color: ClipColor }) => change(current => ({
    ...current,
    clips: current.clips.map(clip => ({ ...clip, grade: { ...look.grade }, color: structuredClone(look.color) })),
    overlays: (current.overlays ?? []).map(clip => ({ ...clip, grade: { ...look.grade }, color: structuredClone(look.color) })),
  }))

  /* ── Mixer page ── */
  const setMix = (clip: Clip, patch: { blend?: NonNullable<Clip['mix']>['blend']; key?: Partial<ClipKey>; mask?: Partial<ClipMask> }, key?: string) => updateClip(clip.id, current => {
    const mix = withMix(current.mix)
    return { mix: { blend: patch.blend ?? mix.blend, key: { ...mix.key, ...patch.key }, mask: { ...mix.mask, ...patch.mask } } }
  }, key ?? `mix:${clip.id}:${Object.keys(patch).join(',')}`)
  /** A clip on the main track goes up to V2, where it can be keyed, masked and blended. */
  const moveToOverlay = (clip: Clip) => {
    const item = placed.find(entry => entry.clip.id === clip.id)
    if (!item) return
    change(current => ({ ...current, clips: current.clips.filter(entry => entry.id !== clip.id), overlays: [...(current.overlays ?? []), { ...clip, track: 2, start: item.start, transition: { type: 'cut', duration: 0 } }] }))
    setNotice('Moved to V2. Put something on the main track (V1) to show underneath it.')
  }
  const layersHere = [
    ...overlays.filter(item => time >= item.start && time < item.end).sort((x, y) => (y.clip.track ?? 2) - (x.clip.track ?? 2)),
    ...(mainAt(time) ? [mainAt(time)!] : []),
  ]

  const goToPage = (next: StudioPage) => {
    setPicking(false)
    if (next === 'mixer' && !(selection?.kind === 'clip' && overlays.some(item => item.clip.id === selection.id))) {
      const top = overlays.find(item => time >= item.start && time < item.end) ?? overlays[0]
      if (top) setSelection({ kind: 'clip', id: top.clip.id })
    }
    if (next === 'color' && selection?.kind !== 'clip') {
      const target = mainAt(time) ?? placed[0]
      if (target) setSelection({ kind: 'clip', id: target.clip.id })
    }
    if (next !== 'edit' && next !== 'sound' && playing) stop()
    if (next === 'export') {
      const output = outputRef.current
      try { if (output && placed.length) setCover(output.toDataURL('image/jpeg', 0.7)) } catch { /* the frame stays the last one */ }
    }
    shell.closeSheet()
    setPage(next)
  }

  const exportVideo = async (request: ExportRequest = { from: 0, to: end, name: projectName }) => {
    const output = outputRef.current
    if (!output || !placed.length || exporting != null || !masksReady()) return
    const from = Math.max(0, Math.min(request.from, end))
    const to = Math.max(from + 0.1, Math.min(request.to, end))
    const length = to - from
    const fileBase = request.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || `spyda-video-${format.id}`
    const bits = QUALITIES.find(item => item.value === quality)?.bits ?? 1
    // Fast: rendered offline, frame by frame, with the browser's encoder. Older browsers record the edit as it plays.
    const fastExtension = await fastExportExtension(format.width, format.height).catch(() => null)
    const recordType = typeof MediaRecorder === 'undefined' ? undefined : (format.id.endsWith('-4k') ? ['video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'] : ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.4D0028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']).find(candidate => MediaRecorder.isTypeSupported(candidate))
    if (!fastExtension && !recordType) { setNotice('This browser cannot export video. Try Chrome or Edge.'); return }
    const extension = fastExtension ?? (recordType!.includes('mp4') ? 'mp4' : 'webm')
    const fileName = `${fileBase}.${extension}`

    const renderFast = async (report: (share: number, label: string) => void, watermark: boolean, show?: (frame: HTMLCanvasElement) => void) => {
      // Off screen, so the page is not repainted with every frame.
      const canvas = Object.assign(document.createElement('canvas'), { width: format.width, height: format.height })
      if (glCanvas.current) Object.assign(glCanvas.current, { width: format.width, height: format.height })
      let mark = watermark ? await watermarkLayer(format.width, format.height) : null
      let told = 0
      // Pictures on the timeline have to be loaded before their frames are drawn.
      const clips = [...placedRef.current, ...overlaysRef.current]
      await Promise.all(clips.map(item => {
        if (mediaFor(item.clip)?.kind !== 'image') return
        const element = elementFor(item.clip)
        return element instanceof HTMLImageElement ? element.decode().catch(() => undefined) : undefined
      }))
      const { blob } = await fastExport({
        project: projectRef.current,
        media: mediaRef.current,
        clips,
        from, to, fps, bits,
        canvas,
        restore: async () => {
          // The graphics come back a moment after the page does.
          for (let wait = 0; wait < 40 && renderer.current?.lost; wait++) await new Promise(resolve => window.setTimeout(resolve, 100))
          if (watermark) mark = await watermarkLayer(format.width, format.height)
        },
        drawFrame: (t, frames) => {
          const picture = draw(t, frames, canvas) ?? canvas
          // Without its graphics the page draws nothing and says nothing: that frame must not go in the video.
          if (!renderer.current || renderer.current.lost || (canvas.getContext('2d') as CanvasRenderingContext2D & { isContextLost?: () => boolean }).isContextLost?.()) throw new Error('The graphics were taken away.')
          if (!mark) { show?.(picture); return picture }
          const context = canvas.getContext('2d')!
          if (picture !== canvas) context.drawImage(picture, 0, 0)
          context.drawImage(mark, 0, 0)
          show?.(canvas)
          return canvas
        },
        onProgress: (share, label) => {
          // The download card shows the progress; the editor behind it is slow to redraw.
          if (performance.now() - told > 1000) { told = performance.now(); setExporting(share) }
          report(share, label)
        },
      })
      return blob
    }

    /** The edit played in real time and recorded from the preview. */
    const recordLive = async (report: (share: number, label: string) => void, type: string) => {
      sizeCanvas(true)
      // Make sure the sound graph exists before recording starts.
      for (const item of placed) { const element = elementFor(item.clip); if (element instanceof HTMLVideoElement) route(element, item.clip.muted ? 0 : item.clip.volume) }
      await sync(from, false)
      draw(from)
      const stream = output.captureStream(fps)
      const recorderAudio = audio.current?.recorder.stream.getAudioTracks() ?? []
      for (const track of recorderAudio) stream.addTrack(track)
      const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: Math.round(project.width * project.height * fps * 0.27 * bits) })
      const chunks: Blob[] = []
      recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      const finished = new Promise<void>(resolve => { recorder.onstop = () => resolve() })
      recorder.start(250)
      let startedAt = performance.now()
      // Nothing is drawn in the background, so the recording waits there and carries on after.
      let leftAt = 0
      const onLeave = () => {
        if (document.hidden) {
          leftAt = performance.now()
          if (recorder.state === 'recording') recorder.pause()
          stop()
        } else if (leftAt) {
          startedAt += performance.now() - leftAt
          leftAt = 0
          if (recorder.state === 'paused') recorder.resume()
        }
      }
      document.addEventListener('visibilitychange', onLeave)
      await sync(from, true)
      await new Promise<void>((resolve, reject) => {
        const frame = () => {
          if (leftAt) { requestAnimationFrame(frame); return }
          const t = from + (performance.now() - startedAt) / 1000
          if (t >= to) { resolve(); return }
          void sync(t, true)
          draw(t)
          const done = (t - from) / length
          setExporting(done)
          // Cancelled: the recording stops with it.
          try { report(done, 'Rendering your video…') } catch (error) { recorder.stop(); for (const track of recorderAudio) stream.removeTrack(track); reject(error); return }
          setTime(t)
          requestAnimationFrame(frame)
        }
        requestAnimationFrame(frame)
      }).finally(() => document.removeEventListener('visibilitychange', onLeave))
      recorder.stop()
      await finished
      for (const track of recorderAudio) stream.removeTrack(track)
      return new Blob(chunks, { type: type.split(';')[0] })
    }

    // The download card renders the edit, compresses it when asked, then charges for it.
    const saved = await download({
      name: fileName,
      kind: 'video',
      project: `video:${projectId}`,
      title: 'Download your video',
      preview: () => output.toDataURL('image/jpeg', 0.8),
      marksItself: true,
      produce: async (report, watermark = false, show) => {
        stop()
        setSelection(null)
        setExporting(0)
        exportingRef.current = true
        const startedAt = performance.now()
        try {
          await fontsLoading.current
          let result: Blob | null = null
          if (fastExtension) {
            try {
              result = await renderFast(report, watermark, show)
            } catch (error) {
              if (error instanceof DownloadCancelled) throw error
              // Only if the fast render fails, and the recorder can make the same kind of file.
              if (!recordType || (recordType.includes('mp4') ? 'mp4' : 'webm') !== extension) throw error
              console.warn('[export] fast render failed, recording instead', error)
            }
          }
          if (!result) {
            result = await recordLive((share, label) => { show?.(output); report(watermark ? share / 2 : share, label) }, recordType!)
            if (watermark) result = await watermarkVideo(result, share => report(0.5 + share / 2, 'Adding the Spyda watermark…'))
          }
          const megabytes = result.size / 1024 / 1024
          setExportsDone(current => [{ name: fileName, length, size: megabytes < 1 ? `${Math.max(1, Math.round(result.size / 1024))} KB` : `${megabytes.toFixed(1)} MB`, at: new Date().toISOString() }, ...current].slice(0, 8))
          console.info(`[export] ${formatTime(length)} at ${project.width}×${project.height} ${fps} fps in ${((performance.now() - startedAt) / 1000).toFixed(1)} s`)
          return result
        } finally {
          stop()
          setExporting(null)
          exportingRef.current = false
          sizeCanvas(false)
          void sync(timeRef.current, false).then(() => draw(timeRef.current))
        }
      },
    })
    if (saved) setNotice(`Exported a ${formatTime(length)} video at ${project.width} × ${project.height}, ${fps} fps.${musicCredits(projectRef.current.audio, mediaRef.current).length ? ' Copy the music credit on the Export page for its description.' : ''}`)
  }

  const nudgeRef = useRef((_dx: number, _dy: number) => {})

  /* ── keyboard ────────────────────────────────────────────────────── */

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as HTMLElement | null)?.tagName ?? '') || (event.target as HTMLElement | null)?.getAttribute('role') === 'combobox'
      if (typing || exporting != null || document.querySelector('dialog[open]')) return
      if (event.shiftKey && !event.metaKey && !event.ctrlKey && /^Digit[1-8]$/.test(event.code)) {
        const next = PAGE_KEYS[event.code.slice(5)]
        if (next) { event.preventDefault(); goToPage(next) }
        return
      }
      if (page !== 'edit' && page !== 'cut' && page !== 'color' && page !== 'mixer' && page !== 'sound') return
      // The Color, Mixer and Sound pages only play and move the playhead.
      if ((page === 'color' || page === 'mixer' || page === 'sound') && !['Space', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.code)) return
      const mod = event.metaKey || event.ctrlKey
      const key = event.key.toLowerCase()
      if (mod && key === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return }
      if (mod && key === 'y') { event.preventDefault(); redo(); return }
      if (mod && key === 'd') { event.preventDefault(); duplicateSelected(); return }
      if (mod) return
      if (event.altKey) {
        const step = event.shiftKey ? 0.02 : 0.002
        const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[event.key]
        if (way) { event.preventDefault(); nudgeRef.current(way[0] * step, way[1] * step * (format.width / format.height)) }
        return
      }
      if (event.key === ' ') { event.preventDefault(); if (playing) stop(); else play() }
      if (key === 's') { event.preventDefault(); split() }
      if (key === 'm') { event.preventDefault(); addMarker() }
      if (event.key === '[') { event.preventDefault(); trimToPlayhead('start') }
      if (event.key === ']') { event.preventDefault(); trimToPlayhead('end') }
      if (event.key === 'ArrowUp') { event.preventDefault(); jumpCut(-1) }
      if (event.key === 'ArrowDown') { event.preventDefault(); jumpCut(1) }
      if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); removeSelected() }
      if (event.key === 'ArrowLeft') { event.preventDefault(); seek(timeRef.current - (event.shiftKey ? 1 : 1 / 30)) }
      if (event.key === 'ArrowRight') { event.preventDefault(); seek(timeRef.current + (event.shiftKey ? 1 : 1 / 30)) }
      if (event.key === 'Home') { event.preventDefault(); seek(0) }
      if (event.key === 'End') { event.preventDefault(); seek(end) }
      if (event.key === '=' || event.key === '+') { event.preventDefault(); zoomBy(1.4) }
      if (event.key === '-' || event.key === '_') { event.preventDefault(); zoomBy(1 / 1.4) }
      if (event.key === '\\') { event.preventDefault(); setZoomState(current => ({ ...current, fit: true })) }
      if (event.key === 'Escape') setSelection(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  /* ── timeline dragging (trim edges, move titles and music) ────────── */

  /** Snaps a time to the playhead and clip, title and music edges within a few pixels. */
  const snap = (value: number, ignore?: string, playhead = true) => {
    const points = [0, ...(playhead ? [time] : []), ...placed.flatMap(item => [item.start, item.end]), ...project.titles.filter(title => title.id !== ignore).flatMap(title => [title.start, title.start + title.duration]), ...project.audio.filter(item => item.id !== ignore).flatMap(item => [item.start, item.start + item.out - item.in]), ...(project.effects ?? []).filter(item => item.id !== ignore).flatMap(item => [item.start, item.start + item.duration])]
    let best = value
    let distance = 8 / zoom
    for (const point of points) if (Math.abs(point - value) < distance) { best = point; distance = Math.abs(point - value) }
    return best
  }

  const dragStart = (event: ReactPointerEvent, apply: (dx: number) => void, key: string, onTap?: () => void) => {
    event.preventDefault()
    event.stopPropagation()
    const x0 = event.clientX, pointer = event.pointerId
    let moved = false
    history.current.key = ''
    history.current.held = true
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointer) return
      // A tap that trembles is still a tap.
      if (!moved && Math.abs(moveEvent.clientX - x0) < 3) return
      moved = true
      apply((moveEvent.clientX - x0) / zoomRef.current)
    }
    const up = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointer) return
      trimming.current = false
      history.current.key = ''
      history.current.held = false
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!moved && upEvent.type === 'pointerup') onTap?.()
    }
    void key
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }
  /**
   * Holds the playhead. Only the line and the clock move with the finger; the picture
   * follows as fast as the video can, always to the newest moment. At the edges the
   * timeline scrolls along. `from` is where the line jumps first (a press on the ruler);
   * without it the line is picked up where it stands, and a plain tap calls `onTap`.
   */
  const scrub = (event: ReactPointerEvent, from?: number, onTap?: () => void) => {
    const scroller = scrollerRef.current
    if (!scroller || scrubbing.current || event.button > 0) return
    event.preventDefault()
    event.stopPropagation()
    const pointer = event.pointerId, x0 = event.clientX, resume = playing
    const box = scroller.getBoundingClientRect()
    const limit = Math.max(end, rulerEnd)
    const timeAt = (x: number) => (scroller.scrollLeft + x - box.left - GUTTER) / zoomRef.current
    let x = x0, offset = 0, frame = 0, held = false
    /** Which edges may scroll: not the one the line was picked up at, until it is pushed further out. */
    let edge = 0
    /** Part of a pixel still to scroll: the browser only keeps whole ones. */
    let rest = 0
    let busy = false, pictured = -1

    const follow = async () => {
      if (busy) return
      busy = true
      while (scrubbing.current && pictured !== timeRef.current) {
        const t = timeRef.current
        await sync(t, false)
        if (!scrubbing.current) break
        draw(t)
        pictured = t
        await new Promise(resolve => requestAnimationFrame(resolve))
      }
      busy = false
    }
    const show = () => {
      const t = clamp(timeAt(x) + offset, 0, limit)
      if (t === timeRef.current && pictured >= 0) return
      timeRef.current = t
      if (playheadRef.current) playheadRef.current.style.transform = `translateX(${t * zoomRef.current}px)`
      if (clockText.current?.firstChild) clockText.current.firstChild.nodeValue = formatTime(t)
      void follow()
    }
    const roll = () => {
      const step = edgeScroll(x, box.left, box.right)
      if (step && Math.sign(step) === edge) {
        rest += step
        const whole = Math.trunc(rest), before = scroller.scrollLeft
        rest -= whole
        if (whole) scroller.scrollLeft += whole
        if (scroller.scrollLeft !== before) show()
      } else rest = 0
      frame = requestAnimationFrame(roll)
    }
    const hold = (at: number) => {
      held = true
      scrubbing.current = true
      offset = at - timeAt(x0)
      if (resume) stop()
      playheadRef.current?.classList.add('is-held')
      show()
      frame = requestAnimationFrame(roll)
    }
    const move = (moveEvent: PointerEvent) => {
      if (moveEvent.pointerId !== pointer) return
      const dx = moveEvent.clientX - x
      if (!held) {
        // A tap that trembles is still a tap.
        if (Math.abs(moveEvent.clientX - x0) < 3) return
        hold(timeRef.current)
      }
      x = moveEvent.clientX
      if (dx) edge = Math.sign(dx)
      show()
    }
    const up = (upEvent: PointerEvent) => {
      if (upEvent.pointerId !== pointer) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!held) { if (upEvent.type === 'pointerup') onTap?.(); return }
      cancelAnimationFrame(frame)
      playheadRef.current?.classList.remove('is-held')
      scrubbing.current = false
      const t = timeRef.current
      setTime(t)
      if (resume && t < end - 0.05) play()
      else void sync(t, false).then(() => { if (timeRef.current === t) draw(t) })
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    if (from != null) hold(from)
  }

  /** The line itself, over the tracks: drag it from anywhere; a tap goes to what is under it. */
  const grabPlayhead = (event: ReactPointerEvent<HTMLDivElement>) => {
    const { clientX: x, clientY: y, pointerId, pointerType } = event
    const strip = event.currentTarget
    const under = document.elementsFromPoint(x, y).find(node => node !== strip && scrollerRef.current?.contains(node))
    const pass = (type: 'pointerdown' | 'pointerup') => under?.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId, pointerType, isPrimary: true }))
    // The edge of the selected clip stays within reach when the line stands next to it.
    const box = strip.getBoundingClientRect()
    if (under?.matches('.is-selected > .timeline-grip') && Math.abs(x - (box.left + box.width / 2)) > 4) { event.stopPropagation(); event.preventDefault(); pass('pointerdown'); return }
    scrub(event, undefined, () => { pass('pointerdown'); pass('pointerup'); if (under instanceof HTMLElement) under.click() })
  }

  /** Brings the playhead to something tapped on the timeline, so it is on the picture, ready to move. */
  const showOnPicture = (start: number, length: number) => {
    if (playing || (timeRef.current >= start + Math.min(0.3, length / 3) && timeRef.current < start + length)) return
    seek(start + Math.min(1.2, length / 2))
  }

  const trimClip = (event: ReactPointerEvent, clip: Clip, side: 'in' | 'out') => {
    trimming.current = true
    const info = mediaFor(clip)
    const start = { in: clip.in, out: clip.out }
    const limit = info?.kind === 'image' ? 600 : info?.duration ?? clip.out
    dragStart(event, dx => {
      const delta = dx * clip.speed
      if (side === 'in') updateClip(clip.id, { in: Math.min(start.out - 0.2, Math.max(0, start.in + delta)) }, `trim:${clip.id}`)
      else updateClip(clip.id, { out: Math.max(start.in + 0.2, Math.min(limit, start.out + delta)) }, `trim:${clip.id}`)
    }, `trim:${clip.id}`)
  }

  const trimAudio = (event: ReactPointerEvent, track: AudioTrackItem, side: 'in' | 'out') => {
    const info = media.find(item => item.id === track.mediaId)
    const start = { in: track.in, out: track.out, at: track.start }
    dragStart(event, dx => {
      if (side === 'in') {
        const next = clamp(start.in + dx, 0, start.out - 0.3)
        updateAudio(track.id, { in: next, start: Math.max(0, start.at + (next - start.in)) }, `trim:${track.id}`)
      } else updateAudio(track.id, { out: clamp(start.out + dx, start.in + 0.3, info?.duration ?? start.out) }, `trim:${track.id}`)
    }, `trim:${track.id}`)
  }

  /** What the main track shows at a moment of the edit. */
  const pictureUnder = (t: number) => {
    const item = placed.find(entry => t >= entry.start && t < entry.end) ?? placed[placed.length - 1]
    return item ? pictureAt(mediaFor(item.clip), item.clip.in + clamp(t - item.start, 0, item.length) * item.clip.speed) : null
  }

  const LANE = shell.compact ? TOUCH_LANES : SLIM_LANES
  // Only tracks with something on them show; while a file is dragged every track opens to receive it.
  const overlayLanes = [3, 2].filter(track => carrying || overlays.some(item => (item.clip.track ?? 2) === track))
  const showTitles = project.titles.length > 0 || dropAt?.kind === 'title'
  const effectLanes = effectRows(project.effects)
  /** Titles on screen together each get a row, so none hides another. */
  const titleLanes = effectRows(project.titles)
  const titleRowCount = showTitles ? Math.max(1, titleLanes.count) : 0
  /** One row to receive an effect while one is being dragged in. */
  const effectRowCount = Math.max(effectLanes.count, dropAt?.kind === 'effect' ? 1 : 0)
  const soundLanes = (['voice', 'music', 'sfx'] as const).filter(lane => carrying || project.audio.some(track => (track.lane ?? 'music') === lane))
  const soundHeight = (lane: AudioLane) => (lane === 'sfx' ? LANE.sfx : LANE.sound)
  /** Every track, one under the other; the timeline shows as many as it has room for and scrolls to the rest. */
  const lanesHeight = LANE.ruler + LANE.overlay * overlayLanes.length + LANE.video + effectRowCount * LANE.titles + titleRowCount * LANE.titles + soundLanes.reduce((sum, lane) => sum + soundHeight(lane), 0)
  const tracksHeight = lanesHeight + (zoomState.fit ? 6 : LANE.foot)

  const trimOverlay = (event: ReactPointerEvent, clip: Clip, side: 'in' | 'out') => {
    const info = mediaFor(clip)
    const begin = { in: clip.in, out: clip.out, at: clip.start ?? 0 }
    const limit = info?.kind === 'image' ? 600 : info?.duration ?? clip.out
    dragStart(event, dx => {
      const delta = dx * clip.speed
      if (side === 'in') {
        const next = clamp(begin.in + delta, 0, begin.out - 0.2)
        updateClip(clip.id, { in: next, start: Math.max(0, begin.at + (next - begin.in) / clip.speed) }, `trim:${clip.id}`)
      } else updateClip(clip.id, { out: clamp(begin.out + delta, begin.in + 0.2, limit) }, `trim:${clip.id}`)
    }, `trim:${clip.id}`)
  }

  /** Where a drop at timeline time `t` lands among the clips. */
  const insertIndex = (t: number) => placed.filter(item => (item.start + item.end) / 2 < t).length

  const trackTime = (event: ReactDragEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return Math.max(0, (event.clientX - rect.left) / zoom)
  }

  const acceptsDrop = (event: ReactDragEvent) => {
    const types = [...event.dataTransfer.types]
    return types.includes(MEDIA_MIME) || types.includes(CLIP_MIME) || types.includes('Files')
  }

  const onTrackDragOver = (track: LaneId) => (event: ReactDragEvent<HTMLElement>) => {
    if (!acceptsDrop(event)) return
    event.preventDefault()
    event.stopPropagation()
    event.dataTransfer.dropEffect = [...event.dataTransfer.types].includes(CLIP_MIME) ? 'move' : 'copy'
    const t = trackTime(event)
    const x = track === 'video' ? (() => { const index = insertIndex(t); return (index < placed.length ? placed[index].start : total) * zoom })() : snap(t) * zoom
    setDropMarker({ track, x })
    setDropping(false)
  }

  const onTrackDrop = (track: LaneId) => (event: ReactDragEvent<HTMLElement>) => {
    if (!acceptsDrop(event)) return
    event.preventDefault()
    event.stopPropagation()
    setDropMarker(null)
    setDropping(false)
    const t = trackTime(event)
    const mediaId = event.dataTransfer.getData(MEDIA_MIME)
    if (mediaId) {
      const item = mediaRef.current.find(entry => entry.id === mediaId)
      const overlayTrack = track === 'v2' ? 2 : track === 'v3' ? 3 : undefined
      if (item) placeMedia(item, item.kind === 'audio' ? { at: snap(t), lane: track === 'voice' || track === 'music' || track === 'sfx' ? track : undefined } : overlayTrack ? { track: overlayTrack, at: snap(t) } : { index: insertIndex(t) })
      return
    }
    if (dragIndex.current != null && track === 'video') {
      const from = dragIndex.current
      dragIndex.current = null
      let to = insertIndex(t)
      if (to > from) to -= 1
      moveClip(from, to)
      return
    }
    if (event.dataTransfer.files.length) void importFiles([...event.dataTransfer.files], track === 'v2' || track === 'v3' ? { at: t, track: track === 'v2' ? 2 : 3 } : track === 'voice' || track === 'music' || track === 'sfx' ? { at: t, index: insertIndex(t), lane: track } : { index: insertIndex(t), at: t })
  }

  /* ── hands on the picture: select, move, resize, turn ─────────────── */

  /** Pages where things on the picture can be taken hold of; elsewhere a tap plays. */
  const touchable = (page === 'edit' || page === 'cut') && exporting == null && !picking
  const measure = useRef<CanvasRenderingContext2D | null>(null)
  const stageBox = (title: Title) => {
    const shown = followTitle(title, time, format.width / format.height)
    if (!shown) return null
    measure.current ??= document.createElement('canvas').getContext('2d')
    return measure.current ? titleBounds(measure.current, shown, format.width, format.height) : null
  }
  const stageItems: StageItem[] = []
  if (touchable) {
    for (const title of project.titles) {
      // Not while it is still invisible, on its way in or out.
      if ((titleFrame(title, time)?.opacity ?? 0) < 0.05) continue
      const box = stageBox(title)
      if (box) stageItems.unshift({ kind: 'title', id: title.id, name: title.text.split('\n')[0], caption: Boolean(title.caption), ...box })
    }
    const under = overlays.filter(item => time >= item.start && time < item.end).sort((x, y) => (x.clip.track ?? 2) - (y.clip.track ?? 2)).reverse()
    const main = mainAt(time)
    for (const item of main ? [...under, main] : under) {
      const info = mediaFor(item.clip)
      if (!info?.width || !info.height) continue
      const aspect = format.width / format.height
      stageItems.push({ kind: 'clip', id: item.clip.id, name: info.name, main: item === main, ...clipBox(movedLayer(item, time, info, aspect).transform, item.clip.fit, info.width / info.height, aspect) })
    }
  }
  /** While a finger is on the picture the side panel keeps still, so nothing slides away under it. */
  const [handling, setHandling] = useState(false)
  /** Takes hold of something on the picture. What it returns moves it, counted from here. */
  const grabStage = (item: StageItem) => {
    const key = `stage:${item.id}`
    const now = projectRef.current
    history.current.key = ''
    history.current.held = true
    history.current.live = { project: now, future: history.current.future }
    if (item.kind === 'title') {
      const from = now.titles.find(title => title.id === item.id)
      const box = from && stageBox(from), shown = from && followTitle(from, time, format.width / format.height)
      if (!from || !box || !shown) return () => item
      const origin = { ...TITLE_DEFAULTS, ...from }
      // It may have been drawn a little inside the safe margin: start from where it is seen.
      const x = origin.x + box.x - shown.x, y = origin.y + box.y - shown.y
      // Captions placed together stay together.
      const group = new Set(from.caption ? now.titles.filter(title => title.caption && title.x === from.x && title.y === from.y && title.size === from.size).map(title => title.id) : [from.id])
      return (move: StageMove) => {
        const patch: Partial<Title> = {}
        if (move.dx || move.dy) Object.assign(patch, { x: x + move.dx, y: y + move.dy, free: true })
        if (move.scale !== 1) {
          const size = clamp(origin.size * move.scale, 0.012, 1)
          Object.assign(patch, { x, y, free: true, size, maxWidth: (origin.maxWidth * size) / origin.size })
        }
        if (move.stretch !== 1) Object.assign(patch, { x, y, free: true, maxWidth: clamp(box.width * move.stretch, 0.05, 3) })
        if (move.turn) patch.rotate = (from.rotate ?? 0) + move.turn
        if (move.scale !== 1 && (move.dx || move.dy)) Object.assign(patch, { x: x + move.dx, y: y + move.dy })
        // Back where it began counts too: the last step may have left it elsewhere.
        change(current => ({ ...current, titles: current.titles.map(title => (group.has(title.id) ? { ...title, x: from.x, y: from.y, size: from.size, maxWidth: from.maxWidth, rotate: from.rotate, free: from.free, ...patch } : title)) }), key)
        draw(time)
        const after = projectRef.current.titles.find(title => title.id === item.id)
        return { ...item, ...(after && stageBox(after)) }
      }
    }
    const clip = [...now.clips, ...(now.overlays ?? [])].find(entry => entry.id === item.id)
    if (!clip) return () => item
    const own = { ...IDENTITY_TRANSFORM, ...clip.transform, ...keyframeValues(clip, localTime(clip)) }
    return (move: StageMove) => {
      updateTransform(clip, { x: own.x + move.dx, y: own.y + move.dy, scale: clamp(own.scale * move.scale, 0.03, 12), rotate: own.rotate + move.turn }, key)
      draw(time)
      const after = placedOf(clip.id), info = mediaFor(clip), aspect = format.width / format.height
      return after && info?.width && info.height ? { ...item, ...clipBox(movedLayer(after, time, info, aspect).transform, clip.fit, info.width / info.height, aspect) } : item
    }
  }
  /** Lets go: the rest of the editor catches up with the picture. */
  const releaseStage = () => {
    const memory = history.current, live = memory.live
    memory.key = ''
    memory.held = false
    memory.live = null
    if (!live || live.project === projectRef.current) return
    setProject(projectRef.current)
    setHistoryTick(n => n + 1)
  }
  /** Escape in the middle of a drag: back to how it was, as if it never happened. */
  const cancelStage = () => {
    const memory = history.current, live = memory.live
    if (!live || live.project === projectRef.current) return
    memory.past.pop()
    memory.future = live.future
    projectRef.current = live.project
    placedRef.current = layout(live.project.clips).placed
    overlaysRef.current = placeOverlays(live.project.overlays)
    draw(time)
  }
  const editTitleOnStage = (id: string) => {
    if (playing) stop()
    if (page !== 'edit') goToPage('edit')
    setSelection({ kind: 'title', id })
    setTab('titles'); openLeft(); editWords()
  }
  /** A copy beside the original, at the same moment, so you see it appear. */
  const duplicateOnStage = () => {
    const title = selectedTitle
    if (title && !title.caption) {
      const copy = { ...structuredClone(title), id: newId('title'), x: title.x + 0.04, y: title.y + 0.06, free: true }
      change(current => ({ ...current, titles: [...current.titles, copy] }))
      setSelection({ kind: 'title', id: copy.id })
      return
    }
    const overlay = selection?.kind === 'clip' ? project.overlays?.find(clip => clip.id === selection.id) : undefined
    if (overlay && (overlay.track ?? 2) === 2 && !overlay.keyframes?.length) {
      const move = { ...IDENTITY_TRANSFORM, ...overlay.transform }
      const copy: Clip = { ...structuredClone(overlay), id: newId('clip'), track: 3, transform: { ...move, x: move.x + 0.04, y: move.y + 0.06 } }
      change(current => ({ ...current, overlays: [...(current.overlays ?? []), copy] }))
      setSelection({ kind: 'clip', id: copy.id })
      return
    }
    duplicateSelected()
  }
  /** Moves what is selected on the picture a hair (Alt + arrows). */
  const nudge = (dx: number, dy: number) => {
    const item = stageItems.find(entry => entry.id === selection?.id)
    if (!item) return
    // Presses in quick succession are one undo step.
    const key = history.current.key
    const apply = grabStage(item)
    history.current.key = key
    history.current.held = false
    apply({ dx, dy, scale: 1, turn: 0, stretch: 1 })
    const merged = history.current.key
    releaseStage()
    history.current.key = merged
  }
  nudgeRef.current = nudge

  /** The picture itself: picks a screen colour, or plays and pauses on pages without hands on it. */
  const onPreviewPointerDown = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    if (pickingRef.current && selectedClip) {
      const canvas = event.currentTarget
      const px = Math.round(((event.clientX - rect.left) / rect.width) * canvas.width), py = Math.round(((event.clientY - rect.top) / rect.height) * canvas.height)
      const data = canvas.getContext('2d')?.getImageData(Math.max(0, px - 2), Math.max(0, py - 2), 5, 5).data
      if (data) {
        let r = 0, g = 0, b = 0
        for (let i = 0; i < data.length; i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2] }
        const n = data.length / 4
        const hex = `#${[r, g, b].map(value => Math.round(value / n).toString(16).padStart(2, '0')).join('')}`
        setMix(selectedClip, { key: { on: true, color: hex } })
        setNotice(`Keyed out ${hex.toUpperCase()}. Raise Tolerance if some of it is left, lower it if too much disappears.`)
      }
      setPicking(false)
      return
    }
    if (event.button === 0) { if (playing) stop(); else play() }
  }

  /* ── layout ──────────────────────────────────────────────────────── */

  // Fit shows exactly the visible width (nothing to scroll); zoomed in, a little room past the end.
  const timelineWidth = zoomState.fit ? lane : Math.max(lane, (end + Math.max(2, end * 0.08)) * zoom)
  const step = tickStep(zoom)
  const tabs: Array<{ id: LeftTab; label: string; icon: typeof Layers }> = [
    { id: 'media', label: 'Media', icon: ImagePlus },
    { id: 'music', label: 'Music', icon: MusicNote },
    { id: 'timeline', label: 'In use', icon: ListCheck },
    { id: 'effects', label: 'Effects', icon: Sparkles },
    { id: 'transitions', label: 'Transitions', icon: Transition },
    { id: 'titles', label: 'Titles', icon: Type },
    { id: 'captions', label: 'Captions', icon: ListCheck },
  ]
  // Where each imported file is used: clips on the video track, items on the music track.
  const usage = new Map<string, number>()
  for (const clip of [...project.clips, ...(project.overlays ?? [])]) usage.set(clip.mediaId, (usage.get(clip.mediaId) ?? 0) + 1)
  for (const track of project.audio) usage.set(track.mediaId, (usage.get(track.mediaId) ?? 0) + 1)
  const imported = media.filter(item => !item.sfx)
  const effects = media.filter(item => item.sfx)
  const mediaCounts = {
    all: imported.length,
    video: imported.filter(item => item.kind === 'video').length,
    image: imported.filter(item => item.kind === 'image').length,
    audio: imported.filter(item => item.kind === 'audio').length,
    sfx: effects.length,
    unused: imported.filter(item => !usage.get(item.id)).length,
  }
  const shownMedia = (mediaFilter === 'sfx' ? effects : imported).filter(item => (mediaFilter === 'all' || mediaFilter === 'sfx' || (mediaFilter === 'unused' ? !usage.get(item.id) : item.kind === mediaFilter)) && (!mediaQuery.trim() || item.name.toLowerCase().includes(mediaQuery.trim().toLowerCase())))
  /** Selects where a file is used and moves the playhead there. */
  const locateMedia = (item: MediaItem) => {
    const clip = placed.find(entry => entry.clip.mediaId === item.id) ?? overlays.find(entry => entry.clip.mediaId === item.id)
    if (clip) { setSelection({ kind: 'clip', id: clip.clip.id }); seek(clip.start + 0.01); return }
    const track = project.audio.find(entry => entry.mediaId === item.id)
    if (track) { setSelection({ kind: 'audio', id: track.id }); seek(track.start + 0.01) }
  }
  /** Deletes imported files. If the edit uses them, their clips and music come out of the edit too (one undo step). */
  const removeMedia = (target: MediaItem | MediaItem[]) => {
    const items = (Array.isArray(target) ? target : [target]).filter(item => !item.sfx)
    if (!items.length) return
    const ids = new Set(items.map(item => item.id))
    const used = items.reduce((sum, item) => sum + (usage.get(item.id) ?? 0), 0)
    if (used) {
      change(current => ({
        ...current,
        clips: current.clips.filter(clip => !ids.has(clip.mediaId)),
        overlays: current.overlays?.filter(clip => !ids.has(clip.mediaId)),
        audio: current.audio.filter(track => !ids.has(track.mediaId)),
      }))
      setSelection(null)
    }
    setNotice(`Deleted ${items.length === 1 ? items[0].name : `${items.length} files`}${used ? `, and took ${items.length === 1 ? 'it' : 'them'} out of the edit (${used} ${used === 1 ? 'place' : 'places'})` : ''}.`)
    for (const item of items) {
      URL.revokeObjectURL(item.url)
      if (!listVideoProjects().some(p => p.id !== projectId && p.media.some(m => m.id === item.id))) void forgetMediaFile(item.id)
    }
    mediaRef.current = mediaRef.current.filter(entry => !ids.has(entry.id))
    setMedia(mediaRef.current)
  }
  /** Several files into the edit: footage in order from the playhead, sound one after another from the playhead. */
  const addManyMedia = (items: MediaItem[]) => {
    let at = time
    for (const item of items) if (item.kind === 'audio') { placeMedia(item, { at }); at += item.duration }
    addAtPlayhead(items)
    setNotice(`Added ${items.length} files to the edit.`)
  }
  const jumpTo = (next: Selection, at: number) => { setSelection(next); seek(at + 0.01) }

  const foldersRef = useRef(folders)
  foldersRef.current = folders
  /** Spyda AI for the Media, Color, Mixer, Sound and Export pages. */
  const pageAssistant = (which: 'media' | 'color' | 'mixer' | 'sound' | 'export') => (
    <PageAssistant
      page={which}
      project={project}
      media={media}
      usage={usage}
      folders={folders}
      exportSettings={{ format: format.id, fps, quality }}
      captureStills={captureStills}
      change={update => change(update)}
      current={() => projectRef.current}
      onExportSettings={next => {
        setFormat(formatById(next.format))
        setFps((FRAME_RATES.find(rate => rate === next.fps) ?? 30) as (typeof FRAME_RATES)[number])
        setQuality(next.quality)
      }}
      onMediaChange={(next, nextFolders) => { mediaRef.current = next; setMedia(next); setFolders(nextFolders) }}
      currentMedia={() => ({ media: mediaRef.current, folders: foldersRef.current })}
      onAddToTimeline={addManyMedia}
      onFound={item => setMediaFocus({ id: item.id, at: Date.now() })}
      onClose={() => setAssistOpen(false)}
    />
  )

  const fontOptions = BUNDLED_FAMILIES.map(font => ({ value: font.family, label: font.family, style: { fontFamily: previewFamily(font.family) } }))
  const canUndo = history.current.past.length > 0
  const canRedo = history.current.future.length > 0

  /* ── the studio card: dock and panels ── */
  const onStage = page === 'edit' || page === 'cut' || page === 'color' || page === 'mixer'
  const aiOpen = page === 'cut' ? cutAiOpen : page === 'edit' ? editAiOpen : assistOpen
  const setAiOpen = (open: boolean) => {
    (page === 'cut' ? setCutAiOpen : page === 'edit' ? setEditAiOpen : setAssistOpen)(open)
    if (open) shell.closeSheet()
  }
  const detailsWanted = useRef(false)
  if (!handling) detailsWanted.current = selection != null || detailsAsked
  const showRight = !aiOpen && page !== 'cut' && shell.right && (page !== 'edit' || shell.compact || detailsWanted.current)
  const showLeft = shell.left && !(shell.compact ? aiOpen : shell.narrow && (aiOpen || showRight))
  const closeLeft = () => shell.set('left', false)
  const closeRight = () => { setDetailsAsked(false); shell.set('right', false) }
  const openLeft = () => { if (shell.compact || shell.narrow) setAiOpen(false); shell.set('left', true) }
  const toggleRight = () => { if (showRight) closeRight(); else { setAiOpen(false); setDetailsAsked(true); shell.set('right', true) } }
  const openTab = (id: LeftTab) => { if (showLeft && tab === id) closeLeft(); else { setTab(id); openLeft() } }
  const toggleLeft = () => (showLeft ? closeLeft() : openLeft())
  const aiDock: DockItem = { id: 'ai', label: 'Spyda AI', icon: Sparkles, active: aiOpen, accent: true, hint: `Spyda AI on the ${page} page`, onClick: () => setAiOpen(!aiOpen) }
  const dock: DockItem[] = page === 'edit' ? [
    ...tabs.map(item => ({ id: item.id, label: item.label, icon: item.icon, active: showLeft && tab === item.id, onClick: () => openTab(item.id) })),
    { id: 'details', label: 'Adjust', icon: SlidersHorizontal, active: showRight, badge: selection != null && !showRight, divide: true, hint: 'Trim, move, grade and style what you selected', onClick: toggleRight },
    aiDock,
  ] : page === 'cut' ? [
    { id: 'shots', label: 'Shots', icon: Library, active: showLeft, onClick: toggleLeft },
    { ...aiDock, divide: true },
  ] : page === 'color' ? [
    { id: 'looks', label: 'Looks', icon: Palette, active: showLeft, hint: 'Looks, auto balance and sliders', onClick: toggleLeft },
    { id: 'scopes', label: 'Compare', icon: SlidersHorizontal, active: showRight, divide: true, hint: 'Before and after, and scopes', onClick: toggleRight },
    aiDock,
  ] : [
    { id: 'layers', label: 'Layers', icon: Layers, active: showLeft, onClick: toggleLeft },
    { id: 'mix', label: 'Mix', icon: SlidersHorizontal, active: showRight, divide: true, hint: 'Green screen, mask, blend and animation', onClick: toggleRight },
    aiDock,
  ]

  return (
    <main
      data-fixed={onStage || page === 'media' ? '' : undefined}
      className="spyda-editor mac-ui flex h-[100dvh] flex-col overflow-hidden bg-[#0b0c0e] text-foreground"
      onDragOver={event => { if ([...event.dataTransfer.types].includes('Files')) { event.preventDefault(); setDropping(true) } }}
      onDragLeave={event => { if (event.currentTarget === event.target) setDropping(false) }}
      onDrop={event => { event.preventDefault(); setDropping(false); setDropMarker(null); if (event.dataTransfer.files.length) void importFiles([...event.dataTransfer.files]) }}
    >
      {directorOpen && <AiDirector media={media} width={project.width} height={project.height} readFile={readMedia}
        onClose={() => setDirectorOpen(false)} onSave={async (built, generated) => {
          const original = snapshotRef.current()
          if (!saveVideoProject(original)) throw new Error('Free some browser storage to save your original project first.')
          const used = new Set([...built.clips, ...built.audio].map(item => item.mediaId))
          const files = [...mediaRef.current, ...generated].filter(item => !item.sfx && used.has(item.id))
          const draft = { ...blankVideoProject(original.name + ' · Director'), format: original.format, fps: original.fps,
            quality: original.quality, project: built, folders: original.folders,
            media: files.map(({ url: _url, ...rest }) => rest),
            cover: files.find(item => item.id === built.clips[0]?.mediaId)?.thumbnail ?? null }
          try {
            for (const item of files) {
              if (await loadMediaFile(item.id)) continue
              const response = await fetch(item.url)
              if (!response.ok) throw new Error('Could not load ' + item.name)
              await storeMediaFile(item.id, await response.blob())
            }
            if (!saveVideoProject(draft)) throw new Error('Free some browser storage and try saving again.')
          } catch (error) {
            await Promise.all(generated.map(item => forgetMediaFile(item.id)))
            throw error
          }
          onOpenProject(draft.id)
        }} />}
      {sellOpen ? <SellDesignDialog kind="video" defaultName={`${format.name.split(' · ')[0]} video`} makePreview={makeVideoCover} makePackage={makeVideoPackage} onClose={() => setSellOpen(false)} /> : null}
      {/* Outside the pages and panels, so Import works from all of them. */}
      <input ref={fileRef} type="file" multiple accept="video/*,image/*,audio/*" className="hidden" onChange={event => { void importFiles([...(event.target.files ?? [])]); event.target.value = '' }} />
      {/* Top bar */}
      <header className="mac-menubar flex h-11 shrink-0 items-center gap-1.5 border-b sm:gap-2 border-white/[0.06] bg-[#111214] px-2">
        <WindowControls onClose={() => navigate('/workspace')} onFit={() => setZoomState(current => ({ ...current, fit: true }))} fitLabel="Fit the whole edit in the timeline" />
        <button type="button" onClick={() => navigate('/video')} aria-label="Your video projects" title="Your video projects" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md hover:bg-white/[0.08]">
          <img src="/assets/spyda-logo.png" alt="" className="h-5 w-5 object-contain" />
        </button>
        <div className="flex min-w-0 items-center gap-2">
          <Clapperboard className="hidden h-4 w-4 shrink-0 text-primary sm:block" />
          <input
            value={projectName}
            onChange={event => setProjectName(event.target.value)}
            onBlur={() => { if (!projectName.trim()) setProjectName('Untitled video') }}
            onKeyDown={event => { event.stopPropagation(); if (event.key === 'Enter') (event.target as HTMLInputElement).blur() }}
            aria-label="Project name"
            title="Click to rename this project"
            className="w-[104px] min-w-0 rounded-md bg-transparent sm:w-[170px] px-1.5 py-1 text-[13px] font-semibold outline-none hover:bg-white/[0.05] focus:bg-white/[0.07] focus:ring-1 focus:ring-primary/50"
          />
          <span className={`hidden shrink-0 text-[10px] xl:inline ${saveState === 'failed' ? 'text-amber-300' : 'text-muted-foreground'}`} title={saveState === 'failed' ? 'This device has no room left to save the project' : 'Saved on this device'}>
            {saveState === 'saving' ? 'Saving…' : saveState === 'failed' ? 'Not saved' : 'Saved'}
          </span>
        </div>
        <div role="tablist" aria-label="Editor" className="ml-3 hidden shrink-0 items-center gap-0.5 rounded-lg bg-black/30 p-0.5 md:flex">
          <button type="button" role="tab" aria-selected="false" onClick={() => { let back = '/canvas'; try { back = window.sessionStorage.getItem('spyda.lastCanvas') || back } catch { /* storage off */ } navigate(back) }} title="Switch to Canvas mode" className="inline-flex h-6 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium text-muted-foreground hover:text-foreground">
            <Palette className="h-3 w-3" /> Design
          </button>
          <button type="button" role="tab" aria-selected="true" className="inline-flex h-6 items-center gap-1.5 rounded-md bg-white/[0.1] px-2.5 text-[11px] font-semibold">
            <Clapperboard className="h-3 w-3 text-primary" /> Video
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 sm:ml-2">
          <button type="button" onClick={undo} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.08] disabled:opacity-30"><Undo2 className="h-4 w-4" /></button>
          <button type="button" onClick={redo} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo" className="flex h-8 w-8 items-center justify-center rounded-md hover:bg-white/[0.08] disabled:opacity-30"><Redo2 className="h-4 w-4" /></button>
        </div>
        <SpydaSelect
          ariaLabel="Video size"
          value={format.id as string}
          onChange={value => setFormat(formatById(value))}
          options={formatOptions.map(item => ({ value: item.id, label: item.name }))}
          menuWidth={200}
          className="ml-1 hidden h-7 rounded-md bg-white/[0.06] px-2.5 text-[11px] hover:bg-white/[0.1] sm:inline-flex"
        />
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button type="button" aria-label="AI Director" title="AI Director" disabled={!loaded || exporting != null} onClick={() => { stop(); setDirectorOpen(true) }}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-primary/10 px-2 text-xs font-medium text-primary hover:bg-primary/20 disabled:opacity-40">
            <Clapperboard className="h-4 w-4" /><span className="hidden lg:inline">AI Director</span>
          </button>
          <SpydaSelect ariaLabel="Frame rate" value={fps} onChange={setFps} options={FRAME_RATES.map(rate => ({ value: rate, label: `${rate} fps` }))} className="hidden h-8 rounded-md bg-white/[0.06] px-2.5 text-[11px] hover:bg-white/[0.1] xl:inline-flex" />
          <SpydaSelect ariaLabel="Export quality" value={quality} onChange={setQuality} options={QUALITIES.map(item => ({ value: item.value, label: `${item.label} quality` }))} menuWidth={170} className="hidden h-8 rounded-md bg-white/[0.06] px-2.5 text-[11px] hover:bg-white/[0.1] xl:inline-flex" />
          {(() => {
            const open = aiOpen
            const toggle = () => setAiOpen(!open)
            return (
              <button type="button" onClick={toggle} aria-pressed={open} title={`Spyda AI on the ${page} page`} aria-label="Spyda AI"
                className={`spyda-glass spyda-ai-toggle ${onStage ? 'hidden lg:inline-flex' : 'inline-flex'} h-8 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold transition-colors sm:px-3 ${open ?'bg-primary/[0.14] text-primary':'text-foreground hover:bg-primary/[0.06]'}`}>
                <Sparkles className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Spyda AI</span>
              </button>
            )
          })()}
          <button type="button" onClick={() => setSellOpen(true)} disabled={!placed.length} title="Sell this project, editable, on the marketplace" aria-label="Sell" className="spyda-glass inline-flex h-8 items-center gap-1.5 rounded-md bg-primary/[0.08] px-2.5 sm:px-3 text-[11px] font-semibold text-primary hover:bg-primary/[0.15] disabled:opacity-40">
            <Store className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Sell</span>
          </button>
          <button type="button" onClick={() => navigate('/video')} aria-label="Done" title="Save and see all your projects" className="spyda-glass hidden h-8 lg:inline-flex items-center gap-1.5 rounded-md px-2.5 text-[11px] font-semibold hover:bg-white/[0.08] sm:px-3">
            <LogOut className="h-3.5 w-3.5" /> <span className="hidden sm:inline">Done</span>
          </button>
          <button type="button" onClick={() => goToPage('export')} disabled={exporting != null} title="Open the Export page" aria-label="Export video" className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md bg-primary px-2.5 sm:px-3 text-[11px] font-semibold text-primary-foreground disabled:opacity-50">
            {exporting != null ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            {exporting != null ? <><span className="hidden sm:inline">Exporting </span>{Math.round(exporting * 100)}%</> : <>Export<span className="hidden sm:inline"> video</span></>}
          </button>
        </div>
      </header>

      {/* The voice recorder sits outside the pages, so it shows from any page (a dialog inside a hidden page opens unseen and blocks everything). */}
      {recordingVoice != null ? (
        <VoiceStudio
          at={recordingVoice}
          onClose={() => setRecordingVoice(null)}
          onAdd={async (file, at) => { await importFiles([file], { at, lane: 'voice' }); setNotice(`Added ${file.name.replace(/\.wav$/, '')} to the Voice track.`) }}
          onPlayVideo={play}
          onStopVideo={stop}
          onSeekVideo={seek}
          videoSource={outputRef.current}
          videoTime={time}
          hasVideo={project.clips.length + (project.overlays?.length ?? 0) > 0}
        />
      ) : null}
      <div className={`min-h-0 min-w-0 flex-1 ${page === 'media' || page === 'photo' || page === 'sound' || page === 'export' ? 'flex' : 'hidden'}`}>
      <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      {page === 'media' ? (
        <MediaPage
          media={media}
          focus={mediaFocus}
          usage={usage}
          folders={folders}
          onFoldersChange={setFolders}
          importing={importing}
          onImport={() => fileRef.current?.click()}
          onAdd={item => (item.kind === 'audio' ? placeMedia(item, { at: time }) : addAtPlayhead([item]))}
          onLocate={item => { goToPage('edit'); locateMedia(item) }}
          onRemove={removeMedia}
          onAddMany={addManyMedia}
          onRemoveMany={removeMedia}
          onUpdate={updateMedia}
          projects={projects}
          projectId={projectId}
          onOpenProject={id => { saveVideoProject(snapshotRef.current()); onOpenProject(id) }}
          onNewProject={() => { saveVideoProject(snapshotRef.current()); onNewProject() }}
          onDeleteProject={id => { void deleteVideoProject(id).then(() => setProjects(listVideoProjects())) }}
        />
      ) : null}
      {page === 'photo' ? (
        <PhotoPage
          aiOpen={assistOpen}
          onAiClose={() => setAssistOpen(false)}
          photos={media.filter(item => item.kind === 'image' && !item.sfx)}
          onImport={() => fileRef.current?.click()}
          onSave={async (file, to) => {
            const item = await addMediaFile(file)
            if (to === 'end') placeMedia(item, { index: projectRef.current.clips.length })
            if (to === 'top') placeOnTop(item)
          }}
        />
      ) : null}
      {page === 'sound' ? (
        <SoundPage
          media={media}
          audio={project.audio}
          videoClipsWithSound={[...project.clips, ...(project.overlays ?? [])].filter(clip => mediaFor(clip)?.kind === 'video' && !clip.muted).length}
          sound={withSound(project.sound)}
          onSound={(next, key) => change(current => ({ ...current, sound: next }), key)}
          duck={project.duck ?? { on: false, amount: 0.6 }}
          onDuck={next => change(current => ({ ...current, duck: next }), 'duck')}
          time={time}
          end={end}
          playing={playing}
          onPlay={play}
          onStop={stop}
          onSeek={seek}
          levels={levels}
          onAdd={(item, lane) => placeMedia(item, { at: time, lane })}
          onUpdate={(id, patch, key) => updateAudio(id, patch, key)}
          onRemove={id => { musicElements.current.get(id)?.pause(); change(current => ({ ...current, audio: current.audio.filter(item => item.id !== id) })) }}
          onImport={() => fileRef.current?.click()}
          onSong={addSong}
          onRecord={() => { stop(); setRecordingVoice(timeRef.current) }}
        />
      ) : null}
      {page === 'export' ? (
        <ExportPage
          projectName={projectName}
          format={format.id}
          onFormat={id => setFormat(formatById(id))}
          fps={fps}
          onFps={setFps}
          quality={quality}
          qualities={QUALITIES}
          onQuality={value => setQuality((QUALITIES.find(item => item.value === value) ?? QUALITIES[1]).value)}
          end={end}
          clipCount={placed.length}
          cover={cover}
          exporting={exporting}
          onExport={request => { void exportVideo(request) }}
          history={exportsDone}
          credits={musicCredits(project.audio, media)}
        />
      ) : null}
      </div>
      {assistOpen && (page === 'media' || page === 'sound' || page === 'export') ? (
        <aside aria-label="Spyda AI" className={SPYDA_AI_ASIDE}>{pageAssistant(page)}</aside>
      ) : null}
      </div>
      <div className={`studio-card ${onStage ? '' : 'studio-off'}`} data-page={page} style={{ ['--stage-ratio' as string]: format.width / format.height }}>
      <div className="mac-workspace flex min-h-0 flex-1">
        {onStage ? <StudioDock items={dock} label="Tools" /> : null}
        {page === 'mixer' && showLeft ? (
          <aside className="studio-panel mac-sidebar flex w-[250px] shrink-0 flex-col">
            <PanelHead title="Layers at the playhead" onClose={closeLeft} />
            <div className="studio-panel-body flex flex-col px-3">
            <p className="mb-3 text-[10px] leading-4 text-muted-foreground">Top of the list is in front. Pick a layer on V2 or V3 to key out a green screen, mask it or blend it with what is under it.</p>
            <ul className="space-y-1">
              {project.titles.filter(title => time >= title.start && time < title.start + title.duration).map(title => (
                <li key={title.id}>
                  <button type="button" onClick={() => { setSelection({ kind: 'title', id: title.id }); goToPage('edit') }} className="spyda-glass flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left" title="Titles are edited on the Edit page">
                    <span className="flex h-8 w-12 shrink-0 items-center justify-center rounded bg-white/[0.05] text-[13px] font-bold">T</span>
                    <span className="min-w-0"><span className="block truncate text-[11px] font-medium">{title.text.split('\n')[0] || 'Title'}</span><span className="block text-[9px] text-muted-foreground">Title · edit on the Edit page</span></span>
                  </button>
                </li>
              ))}
              {layersHere.map(item => {
                const info = mediaFor(item.clip)
                const active = selection?.kind === 'clip' && selection.id === item.clip.id
                const mix = withMix(item.clip.mix)
                const onMain = !item.clip.track
                return (
                  <li key={item.clip.id}>
                    <button type="button" onClick={() => setSelection({ kind: 'clip', id: item.clip.id })} className={`spyda-glass flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left ${active ?'bg-primary/10':''}`}>
                      {info?.thumbnail ? <img src={info.thumbnail} alt="" className="h-8 w-12 shrink-0 rounded bg-black object-cover" /> : <span className="h-8 w-12 shrink-0 rounded bg-white/[0.05]" />}
                      <span className="min-w-0">
                        <span className="block truncate text-[11px] font-medium">{info?.name ?? 'Clip'}</span>
                        <span className="block text-[9px] text-muted-foreground">{onMain ? 'V1 · main track' : `V${item.clip.track}`}{mix.key.on ? ' · green screen' : ''}{mix.mask.shape !== 'none' ? ' · mask' : ''}{mix.blend !== 'normal' ? ` · ${BLEND_MODES.find(mode => mode.id === mix.blend)?.name}` : ''}</span>
                      </span>
                    </button>
                  </li>
                )
              })}
              {!layersHere.length ? <li className="rounded-lg bg-white/[0.02] px-2 py-3 text-[10px] text-muted-foreground">Nothing at the playhead. Move it over a clip, or add one on top below.</li> : null}
            </ul>
            <p className="mb-1.5 mt-4 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Add on top, at the playhead</p>
            <div className="grid grid-cols-3 gap-1.5">
              {media.filter(item => !item.sfx && item.kind !== 'audio').map(item => (
                <button key={item.id} type="button" onClick={() => placeOnTop(item)} title={`Put ${item.name} on top at the playhead`} className="spyda-glass overflow-hidden rounded-md">
                  {item.thumbnail ? <img src={item.thumbnail} alt="" className="aspect-video w-full bg-black object-cover" /> : <span className="block aspect-video bg-white/[0.05]" />}
                  <span className="block truncate px-1 py-0.5 text-[8px]">{item.name}</span>
                </button>
              ))}
            </div>
            {!media.some(item => !item.sfx && item.kind !== 'audio') ? <button type="button" onClick={() => fileRef.current?.click()} className="mt-1 w-full rounded-lg border border-dashed border-white/[0.14] px-3 py-4 text-[10px] text-muted-foreground hover:border-primary/50">Import a green-screen clip or a graphic</button> : null}
            </div>
          </aside>
        ) : null}
        {page === 'color' && showLeft ? (() => {
          const clip = selectedClip && selection?.kind === 'clip' ? selectedClip : null
          const info = clip ? mediaFor(clip) : null
          return (
            <aside className="studio-panel mac-sidebar flex w-[250px] shrink-0 flex-col">
              <PanelHead title="Looks" onClose={closeLeft} />
              <div className="studio-panel-body flex flex-col">
              {clip ? (
                <>
                  <div className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-3">
                    {info?.thumbnail ? <img src={info.thumbnail} alt="" className="h-9 w-14 rounded bg-black object-contain" /> : null}
                    <div className="min-w-0">
                      <p className="truncate text-[12px] font-semibold">{info?.name ?? 'Clip'}</p>
                      <p className="text-[10px] text-muted-foreground">{isGraded(clip) ? 'Graded' : 'Not graded yet'}{clip.track ? ` · V${clip.track}` : ''}</p>
                    </div>
                  </div>
                  <Section title="Quick">
                    <button type="button" onClick={() => autoBalanceClip(clip)} className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground"><Wand2 className="h-4 w-4" /> Auto balance</button>
                    <div className="grid grid-cols-2 gap-1">
                      <button type="button" onClick={() => { setLookClipboard({ grade: { ...clip.grade }, color: structuredClone(withColor(clip.color)) }); setNotice('Look copied. Select another clip and paste it.') }} className="h-8 rounded-md bg-white/[0.05] text-[10px] font-semibold hover:bg-white/[0.1]">Copy look</button>
                      <button type="button" disabled={!lookClipboard} onClick={() => lookClipboard && updateClip(clip.id, { grade: { ...lookClipboard.grade }, color: structuredClone(lookClipboard.color) })} className="h-8 rounded-md bg-white/[0.05] text-[10px] font-semibold hover:bg-white/[0.1] disabled:opacity-35">Paste look</button>
                      <button type="button" disabled={allClips.length < 2} onClick={() => { applyLookToAll({ grade: { ...clip.grade }, color: withColor(clip.color) }); setNotice(`This look is now on all ${allClips.length} clips.`) }} className="col-span-2 h-8 rounded-md bg-white/[0.05] text-[10px] font-semibold hover:bg-white/[0.1] disabled:opacity-35">Use this look on every clip</button>
                      <button type="button" onClick={() => updateClip(clip.id, { grade: { ...NEUTRAL_GRADE }, color: structuredClone(NEUTRAL_COLOR) })} className="col-span-2 h-8 rounded-md bg-white/[0.03] text-[10px] text-muted-foreground hover:bg-white/[0.08] hover:text-foreground">Reset all colour on this clip</button>
                    </div>
                  </Section>
                  <Section title="Looks">
                    <div className="grid grid-cols-2 gap-1">
                      {GRADE_PRESETS.map(preset => <button key={preset.name} type="button" onClick={() => updateClip(clip.id, { grade: { ...NEUTRAL_GRADE, ...preset.grade } })} className="h-8 rounded-md bg-white/[0.05] px-1 text-[10px] font-medium hover:bg-white/[0.1]">{preset.name}</button>)}
                    </div>
                  </Section>
                  <Section title="Adjust" action={<button type="button" onClick={() => updateClip(clip.id, { grade: { ...NEUTRAL_GRADE } })} className="text-[10px] text-muted-foreground hover:text-foreground">Reset</button>}>
                    {GRADE_CONTROLS.map(control => (
                      <Slider key={control.key} label={control.label} value={clip.grade[control.key]} min={control.min} max={control.max} step={control.step} onChange={value => updateClip(clip.id, current => ({ grade: { ...current.grade, [control.key]: value } }), `grade:${clip.id}:${control.key}`)} format={value => (control.key === 'hue' ? `${Math.round(value)}°` : `${Math.round(value * 100)}`)} />
                    ))}
                    <p className="text-[9px] text-muted-foreground">Double-click a slider to reset it.</p>
                  </Section>
                </>
              ) : (
                <p className="p-4 text-[12px] leading-5 text-muted-foreground">Add a clip on the Cut or Edit page, then grade it here.</p>
              )}
              </div>
            </aside>
          )
        })() : null}
        {page === 'cut' && showLeft ? (
          <aside className="studio-panel mac-sidebar flex w-[250px] shrink-0 flex-col">
            <PanelHead title="Shots" onClose={closeLeft} />
            <div className="studio-panel-body flex flex-col px-3">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-[11px] text-muted-foreground">Your videos</p>
              <button type="button" onClick={() => fileRef.current?.click()} className="inline-flex h-7 items-center gap-1 rounded-md bg-white/[0.06] px-2 text-[10px] font-semibold hover:bg-white/[0.1]"><Upload className="h-3 w-3" /> Import</button>
            </div>
            <p className="mb-3 text-[10px] leading-4 text-muted-foreground">Build the rough cut fast: pick a shot and say where it goes. Fine-tune on the Edit page.</p>
            <div className="space-y-2">
              {media.filter(item => !item.sfx && item.kind === 'video').map(item => (
                <div key={item.id} className="overflow-hidden rounded-xl border border-white/[0.08] bg-black/30">
                  <div className="flex items-center gap-2 p-1.5">
                    {item.thumbnail ? <img src={item.thumbnail} alt="" className="h-12 w-20 shrink-0 rounded-md bg-black object-contain" /> : <span className="flex h-12 w-20 shrink-0 items-center justify-center rounded-md bg-white/[0.04] text-[16px]">♪</span>}
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] font-semibold">{item.name}</span>
                      <span className="block font-mono text-[9px] text-muted-foreground">{item.kind === 'image' ? 'Picture' : formatTime(item.duration)}{usage.get(item.id) ? ` · in use ${usage.get(item.id)}×` : ''}</span>
                    </span>
                  </div>
                  {item.kind === 'audio' ? (
                    <div className="grid grid-cols-2 gap-px border-t border-white/[0.06] bg-white/[0.06]">
                      <button type="button" onClick={() => placeMedia(item, { at: time, lane: 'music' })} className="h-8 bg-[#141518] text-[10px] font-semibold hover:bg-white/[0.06]">♪ Music here</button>
                      <button type="button" onClick={() => placeMedia(item, { at: time, lane: 'voice' })} className="h-8 bg-[#141518] text-[10px] font-semibold hover:bg-white/[0.06]">🎙 Voice here</button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 gap-px border-t border-white/[0.06] bg-white/[0.06]">
                      <button type="button" onClick={() => placeMedia(item)} title="Add it after the last clip" className="h-8 bg-[#141518] text-[10px] font-semibold hover:bg-white/[0.06]">Add to end</button>
                      <button type="button" onClick={() => insertAtPlayhead(item)} title="Cut at the playhead and put it in between" className="h-8 bg-[#141518] text-[10px] font-semibold hover:bg-white/[0.06]">Insert here</button>
                      <button type="button" onClick={() => placeOnTop(item)} title="On the track above, from the playhead (picture-in-picture)" className="h-8 bg-[#141518] text-[10px] font-semibold hover:bg-white/[0.06]">On top</button>
                    </div>
                  )}
                </div>
              ))}
              {!media.some(item => !item.sfx && item.kind === 'video') ? <button type="button" onClick={() => fileRef.current?.click()} className="w-full rounded-xl border border-dashed border-white/[0.14] px-4 py-8 text-[11px] text-muted-foreground hover:border-primary/50">Import video to start cutting. Pictures are on the Photo page, sound on the Sound page.</button> : null}
            </div>
            <div className="mt-4 rounded-lg bg-white/[0.03] p-2.5 text-[10px] leading-5 text-muted-foreground">
              <p><b className="text-foreground">[</b> / <b className="text-foreground">]</b> trim the clip to start / end at the playhead</p>
              <p><b className="text-foreground">↑</b> / <b className="text-foreground">↓</b> previous / next cut · <b className="text-foreground">S</b> split · <b className="text-foreground">M</b> marker</p>
            </div>
            </div>
          </aside>
        ) : null}
        {/* Left: media, effects, transitions, titles */}
        <aside className={`studio-panel mac-sidebar w-[250px] shrink-0 flex-col ${page === 'edit' && showLeft ? 'flex' : 'hidden'}`}>
          <PanelHead title={tabs.find(item => item.id === tab)?.label ?? 'Media'} onClose={closeLeft} />
          <div className="studio-panel-body px-3">
            {tab === 'media' ? (
              <div className="space-y-3">
                <button type="button" onClick={() => fileRef.current?.click()} className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/[0.15] bg-white/[0.02] px-3 py-5 text-center hover:border-primary/50">
                  {importing ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <Upload className="h-5 w-5 text-primary" />}
                  <span className="text-[12px] font-semibold">Import media</span>
                  <span className="text-[10px] text-muted-foreground">Video, images or music. Or drop files anywhere.</span>
                </button>
                {media.length ? (
                  <>
                    <input type="search" value={mediaQuery} onChange={event => setMediaQuery(event.target.value)} onKeyDown={event => event.stopPropagation()} placeholder="Search your media…" aria-label="Search your media" className="h-8 w-full rounded-md bg-white/[0.05] px-2.5 text-[11px] outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-primary/60" />
                    <div className="flex flex-wrap gap-1">
                      {([['all', 'All'], ['video', 'Videos'], ['image', 'Pictures'], ['audio', 'Music'], ['sfx', 'Sound effects'], ['unused', 'Not used']] as const).map(([id, label]) => (
                        <button key={id} type="button" onClick={() => setMediaFilter(id)} aria-pressed={mediaFilter === id} className={`h-6 rounded-md px-2 text-[10px] font-medium ${mediaFilter === id ? 'bg-primary/15 text-primary' : 'bg-white/[0.04] text-muted-foreground hover:text-foreground'}`}>
                          {label} <span className="opacity-60">{mediaCounts[id]}</span>
                        </button>
                      ))}
                    </div>
                  </>
                ) : null}
                <div className="grid grid-cols-2 gap-2">
                  {shownMedia.map(item => {
                    const used = usage.get(item.id) ?? 0
                    return (
                      <div key={item.id} className={`group relative overflow-hidden rounded-lg border bg-black/30 ${used ? 'border-primary/30' : 'border-white/[0.08]'} hover:border-primary/60`}>
                        <button
                          type="button"
                          draggable
                          onDragStart={event => { event.dataTransfer.setData(MEDIA_MIME, item.id); event.dataTransfer.effectAllowed = 'copy' }}
                          onDragEnd={() => setDropMarker(null)}
                          onClick={() => (item.kind === 'audio' ? placeMedia(item, { at: time }) : addAtPlayhead([item]))}
                          title={item.sfx ? `Drag onto the SFX track, or click to add ${item.name} at the playhead` : `Drag onto the timeline, or click to add ${item.name} at the playhead`}
                          className="block w-full cursor-grab text-left active:cursor-grabbing"
                        >
                          <span className="relative block aspect-video bg-[#16171a]">
                            {item.thumbnail ? <img src={item.thumbnail} alt="" draggable={false} className="h-full w-full object-contain" /> : item.sfx ? <SoundWave seed={item.name} /> : <span className="flex h-full items-center justify-center text-[10px] text-muted-foreground">♪ Music</span>}
                            <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1 font-mono text-[9px]">{item.kind === 'image' ? 'Picture' : formatTime(item.duration)}</span>
                            {used || !item.sfx ? <span className={`absolute left-1 top-1 rounded px-1 text-[8px] font-semibold ${used ? 'bg-primary text-primary-foreground' : 'bg-black/70 text-muted-foreground'}`}>{used ? `In use · ${used}` : 'Not used'}</span> : null}
                            <span className="absolute inset-0 hidden items-center justify-center bg-black/40 group-hover:flex"><Plus className="h-5 w-5" /></span>
                          </span>
                          <span className="block truncate px-1.5 pt-1 text-[10px]">{item.name}</span>
                          <span className="block px-1.5 pb-1 text-[9px] capitalize text-muted-foreground">{item.sfx ? 'Sound effect' : item.kind === 'audio' ? 'Music' : item.kind === 'image' ? 'Picture' : 'Video'}{item.width ? ` · ${item.width}×${item.height}` : ''}</span>
                        </button>
                        {item.sfx ? (
                          <button type="button" onClick={() => previewSound(item)} title={previewing === item.id ? 'Stop' : `Listen to ${item.name}`} aria-label={previewing === item.id ? `Stop ${item.name}` : `Listen to ${item.name}`} className={`absolute bottom-1 left-1 z-10 flex h-6 w-6 items-center justify-center rounded-full ${previewing === item.id ? 'bg-primary text-primary-foreground' : 'bg-black/75 text-foreground hover:bg-primary hover:text-primary-foreground'}`}>
                            {previewing === item.id ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3 translate-x-[1px]" />}
                          </button>
                        ) : null}
                        <div className="absolute right-1 top-1 z-10 flex items-center gap-0.5 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100">
                          {used ? <button type="button" onClick={() => locateMedia(item)} title="Show where it is used" aria-label={`Show where ${item.name} is used`} className="h-6 rounded-full bg-black/75 px-2 text-[9px] font-semibold text-primary hover:bg-black">Show</button> : null}
                          {!item.sfx ? <DeleteMediaButton name={item.name} used={used} onDelete={() => removeMedia(item)} /> : null}
                        </div>
                      </div>
                    )
                  })}
                </div>
                {media.length && !shownMedia.length ? <p className="text-[10px] text-muted-foreground">Nothing here. Try another filter or search.</p> : null}
                <p className="text-[10px] leading-4 text-muted-foreground">{media.length ? 'Drag a file onto the video, music or SFX track to place it, or click it to add it. Green files are in your edit. Press S to split the selected clip or music at the playhead.' : 'Imported files stay on this device.'}</p>
              </div>
            ) : tab === 'music' ? (
              <MusicLibrary onAdd={addSong} onListen={stop} />
            ) : tab === 'captions' ? (
              <CaptionStudio project={project} time={time} name={projectName} selected={selectedTitle?.id} change={change}
                select={line => {
                  stop()
                  setSelection(line ? { kind: 'title', id: line.id } : null)
                  if (line) seek(line.start + Math.min(line.duration / 2, 0.15))
                }}
                aiOpen={editAiOpen} generate={() => setEditAiOpen(true)} />
            ) : tab === 'timeline' ? (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-1.5 text-center">
                  {[[formatTime(end), 'Length'], [String(project.clips.length), 'Clips'], [String(project.titles.length + project.audio.length), 'Titles & music']].map(([value, label]) => (
                    <div key={label} className="rounded-lg bg-white/[0.03] px-1 py-2"><p className="font-mono text-[12px] font-semibold">{value}</p><p className="text-[9px] text-muted-foreground">{label}</p></div>
                  ))}
                </div>
                {[
                  {
                    title: 'Video track',
                    empty: 'No clips yet. Add media from the Media tab.',
                    rows: placed.map(item => {
                      const info = mediaFor(item.clip)
                      const tags = [item.clip.speed !== 1 ? `${item.clip.speed}×` : '', item.clip.effect !== 'none' ? EFFECTS.find(effect => effect.id === item.clip.effect)?.name ?? '' : '', item.index < placed.length - 1 && item.clip.transition.type !== 'cut' ? `→ ${TRANSITIONS.find(transition => transition.id === item.clip.transition.type)?.name}` : ''].filter(Boolean)
                      return { key: item.clip.id, selected: selection?.kind === 'clip' && selection.id === item.clip.id, art: { kind: 'picture', src: pictureAt(info, item.clip.in + (item.clip.out - item.clip.in) / 2) } as Art, label: `${item.index + 1}. ${info?.name ?? 'Clip'}`, detail: `${formatTime(item.start)} – ${formatTime(item.end)}${tags.length ? ` · ${tags.join(' · ')}` : ''}`, onClick: () => jumpTo({ kind: 'clip', id: item.clip.id }, item.start), onRemove: () => { setSelection({ kind: 'clip', id: item.clip.id }); change(current => ({ ...current, clips: current.clips.filter(clip => clip.id !== item.clip.id) })) } }
                    }),
                  },
                  {
                    title: 'On top (V2, V3)',
                    empty: 'Nothing on top yet. Drag a clip or picture onto V2 for picture-in-picture.',
                    rows: [...overlays].sort((a, b) => a.start - b.start).map(item => {
                      const info = mediaFor(item.clip)
                      return { key: item.clip.id, selected: selection?.kind === 'clip' && selection.id === item.clip.id, art: { kind: 'picture', src: pictureAt(info, item.clip.in + (item.clip.out - item.clip.in) / 2) } as Art, label: `V${item.clip.track ?? 2} · ${info?.name ?? 'Clip'}`, detail: `${formatTime(item.start)} – ${formatTime(item.end)}${item.clip.keyframes?.length ? ` · ${item.clip.keyframes.length} keyframes` : ''}`, onClick: () => jumpTo({ kind: 'clip', id: item.clip.id }, item.start), onRemove: () => change(current => ({ ...current, overlays: (current.overlays ?? []).filter(clip => clip.id !== item.clip.id) })) }
                    }),
                  },
                  {
                    title: 'Effects',
                    empty: 'No effects placed yet. Drag one from the Effects tab onto the timeline.',
                    rows: [...(project.effects ?? [])].sort((a, b) => a.start - b.start).map(item => ({ key: item.id, selected: selection?.kind === 'effect' && selection.id === item.id, art: { kind: 'effect', effect: item.effect, over: pictureUnder(item.start + item.duration / 2) } as Art, label: EFFECTS.find(effect => effect.id === item.effect)?.name ?? 'Effect', detail: `${formatTime(item.start)} – ${formatTime(item.start + item.duration)} · ${Math.round(item.amount * 100)}%`, onClick: () => jumpTo({ kind: 'effect', id: item.id }, item.start), onRemove: () => change(current => ({ ...current, effects: (current.effects ?? []).filter(effect => effect.id !== item.id) })) })),
                  },
                  {
                    title: 'Titles',
                    empty: 'No titles yet. Add one from the Titles tab.',
                    rows: [...project.titles].sort((a, b) => a.start - b.start).map(title => ({ key: title.id, selected: selection?.kind === 'title' && selection.id === title.id, art: { kind: 'title', title, over: pictureUnder(title.start + title.duration / 2) } as Art, label: title.text.split('\n')[0] || 'Title', detail: `${formatTime(title.start)} – ${formatTime(title.start + title.duration)} · ${title.animation}`, onClick: () => jumpTo({ kind: 'title', id: title.id }, title.start), onRemove: () => change(current => ({ ...current, titles: current.titles.filter(item => item.id !== title.id) })) })),
                  },
                  {
                    title: 'Music',
                    empty: 'No music yet. Drag a song onto the music track.',
                    rows: [...project.audio].sort((a, b) => a.start - b.start).map(track => ({ key: track.id, selected: selection?.kind === 'audio' && selection.id === track.id, art: { kind: 'sound', media: media.find(item => item.id === track.mediaId), from: track.in, to: track.out, tint: track.lane === 'voice' ? '105,245,138' : track.lane === 'sfx' ? '255,125,156' : '201,162,255' } as Art, label: `${media.find(item => item.id === track.mediaId)?.name ?? 'Music'}`, detail: `${formatTime(track.start)} – ${formatTime(track.start + track.out - track.in)} · ${Math.round(track.volume * 100)}%`, onClick: () => jumpTo({ kind: 'audio', id: track.id }, track.start), onRemove: () => { musicElements.current.get(track.id)?.pause(); change(current => ({ ...current, audio: current.audio.filter(item => item.id !== track.id) })) } })),
                  },
                ].map(section => (
                  <section key={section.title}>
                    <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{section.title} <span className="ml-1 rounded bg-white/[0.06] px-1 font-mono text-[9px] normal-case tracking-normal">{section.rows.length}</span></h3>
                    {section.rows.length ? (
                      <ul className="space-y-1">
                        {section.rows.map((row, index) => (
                          <li key={row.key} className={`group flex items-center gap-2 rounded-lg border px-1.5 py-1 ${row.selected ? 'border-primary/50 bg-primary/10' : 'border-white/[0.06] hover:border-white/20'}`}>
                            <button type="button" onClick={row.onClick} className="flex min-w-0 flex-1 items-center gap-2 text-left" title="Select it and jump to it">
                              <CardArt art={row.art} index={index} />
                              <span className="min-w-0">
                                <span className="block truncate text-[11px] font-medium">{row.label}</span>
                                <span className="block truncate font-mono text-[9px] text-muted-foreground">{row.detail}</span>
                              </span>
                            </button>
                            <button type="button" onClick={row.onRemove} aria-label={`Remove ${row.label}`} title="Remove from the edit" className="hidden rounded p-1 text-muted-foreground hover:bg-red-500/20 hover:text-foreground group-hover:block"><Trash2 className="h-3 w-3" /></button>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="rounded-md bg-white/[0.02] px-2 py-2 text-[10px] text-muted-foreground">{section.empty}</p>}
                  </section>
                ))}
                <section>
                  <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Markers <span className="ml-1 rounded bg-white/[0.06] px-1 font-mono text-[9px] normal-case tracking-normal">{project.markers?.length ?? 0}</span></h3>
                  {project.markers?.length ? (
                    <ul className="space-y-1">
                      {project.markers.map(marker => (
                        <li key={marker.id} className="group flex items-center gap-1.5 rounded-lg border border-white/[0.06] px-1.5 py-1">
                          <button type="button" onClick={() => updateMarker(marker.id, { color: MARKER_COLORS[(MARKER_COLORS.indexOf(marker.color as (typeof MARKER_COLORS)[number]) + 1) % MARKER_COLORS.length] })} title="Change colour" aria-label="Change marker colour" className="h-4 w-4 shrink-0 rounded-sm" style={{ background: marker.color }} />
                          <input value={marker.label} onChange={event => updateMarker(marker.id, { label: event.target.value })} onKeyDown={event => event.stopPropagation()} aria-label="Marker name" className="min-w-0 flex-1 rounded bg-transparent px-1 text-[11px] outline-none focus:bg-white/[0.06]" />
                          <button type="button" onClick={() => seek(marker.t)} className="font-mono text-[9px] text-muted-foreground hover:text-foreground" title="Go to the marker">{formatTime(marker.t)}</button>
                          <button type="button" onClick={() => removeMarker(marker.id)} aria-label={`Remove ${marker.label}`} className="hidden rounded p-0.5 text-muted-foreground hover:text-red-300 group-hover:block"><Trash2 className="h-3 w-3" /></button>
                        </li>
                      ))}
                    </ul>
                  ) : <p className="rounded-md bg-white/[0.02] px-2 py-2 text-[10px] text-muted-foreground">No markers yet. Press M to mark the playhead.</p>}
                </section>
              </div>
            ) : tab === 'effects' ? (
              <div>
                {selectedEffect ? (
                  <div className="mb-3 space-y-2 rounded-xl bg-white/[0.05] p-2.5">
                    <div className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[12px] font-semibold">{EFFECTS.find(effect => effect.id === selectedEffect.effect)?.name}</span>
                      <span className="font-mono text-[10px] text-muted-foreground">{formatTime(selectedEffect.start)} – {formatTime(selectedEffect.start + selectedEffect.duration)}</span>
                    </div>
                    <Slider label="Intensity" value={selectedEffect.amount} min={0} max={1} step={0.01} reset={0.8} onChange={amount => updateEffect(selectedEffect.id, { amount })} format={value => `${Math.round(value * 100)}%`} />
                    {wholeVideoButton(selectedEffect)}
                    <p className="text-[10px] text-muted-foreground">Tap another effect to swap it.</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button type="button" onClick={removeSelected} className="h-8 rounded-md bg-white/[0.06] text-[11px] font-semibold hover:bg-red-500/20">Remove</button>
                      <button type="button" onClick={() => setSelection(null)} className="h-8 rounded-md bg-primary text-[11px] font-semibold text-primary-foreground">Done</button>
                    </div>
                  </div>
                ) : <p className="mb-2 text-[10px] leading-4 text-muted-foreground">{!target ? 'Add a clip first.' : shell.compact ? 'Hold an effect, then drag it to its place on the timeline. Or tap to add it at the playhead.' : 'Drag an effect onto the timeline, right where it should start. Or click to add it at the playhead.'}</p>}
                <PreviewPanel groups={EFFECT_GROUPS} active={selectedEffect?.effect ?? (target?.effect === 'none' ? '' : target?.effect ?? '')} thumbnail={target ? mediaFor(target)?.thumbnail : null} disabled={!target} onPick={pickEffect} onDrag={dragEffect} />
              </div>
            ) : tab === 'transitions' ? (
              <div>
                <p className="mb-2 text-[10px] text-muted-foreground">{target ? 'Sets how the selected clip hands over to the next. Click a ◆ on the timeline to pick a cut.' : 'Add two clips first.'}</p>
                {target && allClipsButton(target, 'transition', true) ? <div className="mb-3">{allClipsButton(target, 'transition', true)}</div> : null}
                <PreviewPanel groups={TRANSITION_GROUPS} active={target?.transition.type ?? ''} disabled={!target} onPick={pickTransition} />
              </div>
            ) : (
              <div className="space-y-1.5">
                {selectedTitle && !selectedTitle.caption ? (() => {
                  const title = { ...TITLE_DEFAULTS, ...selectedTitle }
                  const look = titleLook(title.look)
                  const second = title.accent ?? look?.patch.accent ?? '#FFFFFF'
                  return (
                    <div className="space-y-2.5 rounded-xl bg-white/[0.05] p-2.5">
                      <textarea ref={titleWords} value={title.text} onChange={event => updateTitle(title.id, { text: event.target.value })} onKeyDown={event => event.stopPropagation()} rows={2} placeholder="Type your text" aria-label="Text" className="w-full resize-none rounded-lg bg-white/[0.07] px-2.5 py-2 text-[16px] font-semibold outline-none focus:ring-1 focus:ring-primary/60 lg:text-[13px]" />
                      <ColourRow label={look ? 'Main colour' : 'Colour'} value={title.color} onChange={color => updateTitle(title.id, { color })} />
                      {look ? <ColourRow label="Second colour" value={second} onChange={accent => updateTitle(title.id, { accent })} /> : null}
                      <SpydaSelect ariaLabel="Font" onOpen={loadFontPreviews} value={title.font} onChange={font => updateTitle(title.id, { font })} options={fontOptions} menuWidth={220} className="flex h-8 w-full rounded-md bg-white/[0.06] px-2 text-[11px] hover:bg-white/[0.1]" />
                      <Slider label="Size" value={title.size} min={0.02} max={0.25} step={0.005} reset={0.085} onChange={size => updateTitle(title.id, { size })} format={value => `${Math.round(value * 100)}%`} />
                      {allTitlesRow(title)}
                      <p className="text-[10px] text-muted-foreground">Tap a style below to change this text.</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button type="button" onClick={removeSelected} className="h-8 rounded-md bg-white/[0.06] text-[11px] font-semibold hover:bg-red-500/20">Remove</button>
                        <button type="button" onClick={() => addTitle()} className="h-8 rounded-md bg-white/[0.06] text-[11px] font-semibold hover:bg-white/[0.1]">New text</button>
                        <button type="button" onClick={() => setSelection(null)} className="h-8 rounded-md bg-primary text-[11px] font-semibold text-primary-foreground">Done</button>
                      </div>
                    </div>
                  )
                })() : (
                  <>
                    <button type="button" onClick={() => addTitle()} className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-md bg-primary text-[12px] font-semibold text-primary-foreground"><Plus className="h-3.5 w-3.5" /> Add title at playhead</button>
                    <p className="pt-1 text-[10px] leading-4 text-muted-foreground">Pick a style, then change its words and colours here. Double-click text in the picture to edit it.</p>
                  </>
                )}
                <div className="pt-1.5"><PreviewPanel groups={TITLE_GROUPS} active={titleLook(selectedTitle?.look)?.name ?? ''} onPick={pickTitle} onDrag={dragTitle} /></div>
              </div>
            )}
          </div>
        </aside>

        {/* Centre: preview and transport */}
        <section className="studio-stage mac-window flex min-w-0 flex-1 flex-col">
          <div ref={previewRef} className="studio-screen">
            <canvas ref={ambientRef} aria-hidden="true" width={64} height={36} className="studio-ambient" />
            {/* Zoom into the frame (Ctrl + scroll, or the controls) to check a detail up close. */}
            <ZoomViewport className="flex-1" aspect={format.width / format.height} padding={shell.compact ? 8 : 10} spacePan={false}>
              {stageWidth => (
                <>
                  <canvas ref={outputRef} className={`block h-full w-full rounded-[14px] bg-black shadow-[0_18px_50px_rgba(0,0,0,0.55)] ${picking ? 'cursor-crosshair touch-none' : 'cursor-pointer'}`} onPointerDown={onPreviewPointerDown} />
                  {touchable && stageItems.length ? (
                    <StageHandles
                      items={stageItems}
                      selected={selection?.kind === 'title' || selection?.kind === 'clip' ? selection.id : null}
                      width={stageWidth}
                      aspect={format.width / format.height}
                      playing={playing}
                      onPause={stop}
                      onHold={setHandling}
                      onSelect={item => setSelection(item && { kind: item.kind, id: item.id })}
                      onGrab={grabStage}
                      onRelease={releaseStage}
                      onCancel={cancelStage}
                      onEdit={item => editTitleOnStage(item.id)}
                      onDuplicate={duplicateOnStage}
                      onDelete={removeSelected}
                      onReset={(() => {
                        const clip = selection?.kind === 'clip' ? selectedClip : null, move = clip?.transform
                        return clip && move && !clip.keyframes?.length && (move.x || move.y || move.rotate || move.scale !== 1) ? () => updateTransform(clip, { x: 0, y: 0, scale: 1, rotate: 0 }) : undefined
                      })()}
                    />
                  ) : null}
                </>
              )}
            </ZoomViewport>
            {!project.clips.length ? (
              <button type="button" onClick={() => fileRef.current?.click()} className="absolute inset-0 m-auto flex h-40 w-72 flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/[0.18] bg-black/40 text-center backdrop-blur">
                <Upload className="h-6 w-6 text-primary" />
                <span className="text-[13px] font-semibold">Import your first clip</span>
                <span className="px-6 text-[10px] text-muted-foreground">MP4, WebM or MOV, plus images and music. Drop them anywhere.</span>
              </button>
            ) : null}
            {dropping ? <div className="pointer-events-none absolute inset-3 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-black/60 text-[14px] font-semibold">Drop to import</div> : null}
            {notice ? (
              <div role="status" className="absolute inset-x-4 top-3 mx-auto flex max-w-xl items-center gap-2 rounded-lg border border-white/[0.1] bg-[#17181b] px-3 py-1.5 text-[11px] text-muted-foreground shadow-lg">
                <Sparkles className="h-3 w-3 text-primary" /><span className="flex-1">{notice}</span>
                <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"><X className="h-3 w-3" /></button>
              </div>
            ) : null}

          </div>
          <div className="video-transport">
            {/* Editing: icon and label on one line; labels show when there is room. */}
            <div className="transport-tools">
              <button type="button" onClick={split} disabled={!placed.length && !project.audio.length} title="Split the selected clip or music at the playhead (S)" aria-label="Split at playhead" className={toolButton}><ScissorsGlyph /><span className="transport-label">Split</span></button>
              {page === 'cut' ? (
                <>
                  <button type="button" onClick={() => trimToPlayhead('start')} disabled={!placed.length} title="Trim the clip to start at the playhead ([)" aria-label="Trim start to the playhead" className={toolButton}>⇤<span className="transport-label">Trim start</span></button>
                  <button type="button" onClick={() => trimToPlayhead('end')} disabled={!placed.length} title="Trim the clip to end at the playhead (])" aria-label="Trim end to the playhead" className={toolButton}>⇥<span className="transport-label">Trim end</span></button>
                </>
              ) : null}
              <button type="button" onClick={removeSelected} disabled={!selection} title="Delete what is selected (Del)" aria-label="Delete the selection" className={toolButton}><Trash2 className="h-3.5 w-3.5 shrink-0" /><span className="transport-label">Delete</span></button>
              <ElementsButton onPicture={addElementPicture} label="Elements and Browser" className={toolButton}><Shapes className="h-3.5 w-3.5 shrink-0" /><span className="transport-label">Elements</span></ElementsButton>
              <button type="button" onClick={() => addTitle()} title="Add a title at the playhead" aria-label="Add a title" className={toolButton}><Type className="h-3.5 w-3.5 shrink-0" /><span className="transport-label">Title</span></button>
              <button type="button" onClick={() => fileRef.current?.click()} title="Import media" aria-label="Import media" className={toolButton}><Plus className="h-3.5 w-3.5 shrink-0" /><span className="transport-label">Media</span></button>
              <button type="button" onClick={() => { stop(); setRecordingVoice(timeRef.current) }} title="Generate or record a voice-over at the playhead" aria-label="Voice studio" className={toolButton}><Mic className="h-3.5 w-3.5 shrink-0" /><span className="transport-label">Voice</span></button>
              <button type="button" onClick={addMarker} title="Add a marker at the playhead (M)" aria-label="Add a marker" className={toolButton}><span className="inline-block h-3 w-2.5 bg-current" style={{ clipPath: 'polygon(0 0, 100% 0, 100% 70%, 50% 100%, 0 70%)' }} /><span className="transport-label">Marker</span></button>
              <button type="button" onClick={saveFrame} disabled={!placed.length} title="Save this frame as a PNG" aria-label="Save this frame as a PNG" className={`${toolButton} transport-extra`}><ImagePlus className="h-3.5 w-3.5 shrink-0" /><span className="transport-label">Save frame</span></button>
            </div>
            {/* Playback: step buttons either side of a round play button, then the time. */}
            <div className="transport-play">
              <button type="button" onClick={() => seek(0)} aria-label="Go to start" title="Go to start (Home)" className={`${transportButton} transport-extra`}><TransportGlyph name="start" /></button>
              <button type="button" onClick={() => seek(time - 1 / 30)} aria-label="Back one frame" title="Back one frame (←)" className={`${transportButton} max-sm:hidden`}><TransportGlyph name="back" /></button>
              <button type="button" onClick={() => (playing ? stop() : play())} disabled={!placed.length} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (Space)' : 'Play (Space)'} className="mx-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-[0_0_14px_rgba(157,250,176,0.3)] transition-transform active:scale-95 disabled:opacity-40 disabled:shadow-none">
                {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}
              </button>
              <button type="button" onClick={() => seek(time + 1 / 30)} aria-label="Forward one frame" title="Forward one frame (→)" className={`${transportButton} max-sm:hidden`}><TransportGlyph name="forward" /></button>
              <button type="button" onClick={() => seek(end)} aria-label="Go to end" title="Go to end (End)" className={`${transportButton} transport-extra`}><TransportGlyph name="end" /></button>
              <span className="ml-1 shrink-0 font-mono text-[11px] tabular-nums leading-none"><span ref={clockText} className="text-foreground">{formatTime(time)}</span><span className="text-muted-foreground"> / {formatTime(end)}</span></span>
            </div>
            <div className="transport-view">
              {previewMode === 'proxy' && <span className="mr-1 text-[10px] text-muted-foreground" title="Temporary copies on this device. Export always uses the originals.">{proxies.status}</span>}
              <SpydaSelect ariaLabel="Preview quality" value={previewMode}
                onChange={mode => { stop(); setPreviewMode(mode) }}
                options={[{ value: 'auto', label: 'Preview · Auto' }, { value: 'full', label: 'Preview · Full' }, { value: 'proxy', label: 'Preview · Proxy' }]}
                menuWidth={165} className="mr-1 inline-flex h-7 shrink-0 rounded-md bg-white/[0.06] px-2 text-[11px] hover:bg-white/10" />
              {page !== 'color' ? (
                <>
                  <button type="button" onClick={() => zoomBy(1 / 1.4)} aria-label="Zoom timeline out" title="Zoom out (−)" className="h-7 w-7 shrink-0 rounded-md text-[13px] hover:bg-white/[0.08] hover:text-foreground">−</button>
                  <input type="range" min={Math.log(MIN_ZOOM)} max={Math.log(MAX_ZOOM)} step={0.01} value={Math.log(zoom)} onChange={event => setZoomState({ fit: false, value: Math.exp(Number(event.target.value)) })} className="transport-extra w-16 shrink-0 accent-[#9dfab0] xl:w-20" aria-label="Timeline zoom" title="Shift or Ctrl + mouse wheel also zooms" />
                  <button type="button" onClick={() => zoomBy(1.4)} aria-label="Zoom timeline in" title="Zoom in (+)" className="h-7 w-7 shrink-0 rounded-md text-[13px] hover:bg-white/[0.08] hover:text-foreground">+</button>
                  <button type="button" onClick={() => setZoomState(current => ({ ...current, fit: true }))} title="Fit the whole edit (\)" className={`h-7 shrink-0 rounded-md px-2 text-[10px] font-semibold ${zoomState.fit ? 'bg-primary/15 text-primary' : 'hover:bg-white/[0.08] hover:text-foreground'}`}>Fit</button>
                </>
              ) : null}
              {typeof document !== 'undefined' && document.fullscreenEnabled ? <button type="button" onClick={() => { void previewRef.current?.requestFullscreen?.() }} title="Full-screen preview" aria-label="Full-screen preview" className={transportButton}><Maximize2 className="h-3.5 w-3.5" /></button> : null}
            </div>
          </div>
        </section>

        {/* Right: inspector */}
        {assistOpen && (page === 'color' || page === 'mixer') ? (
          <aside aria-label="Spyda AI" className={SPYDA_AI_ASIDE}>{pageAssistant(page)}</aside>
        ) : null}
        {page === 'mixer' && showRight ? (() => {
          const clip = selectedClip && selection?.kind === 'clip' ? selectedClip : null
          const isOverlay = Boolean(clip && project.overlays?.some(item => item.id === clip.id))
          const mix = withMix(clip?.mix)
          const move = { ...IDENTITY_TRANSFORM, ...clip?.transform }
          const shown = clip ? { ...move, opacity: clip.opacity ?? 1, ...(keyframeValues(clip, localTime(clip)) ?? {}) } : null
          return (
            <aside className="studio-panel mac-sidebar flex w-[272px] shrink-0 flex-col">
              <PanelHead title="Mix" onClose={closeRight} />
              <div className="studio-panel-body flex flex-col">
              {!clip ? <p className="p-4 text-[12px] leading-5 text-muted-foreground">Pick a layer in the Layers panel or on the timeline.</p> : !isOverlay ? (
                <div className="space-y-3 p-4">
                  <p className="text-[12px] font-semibold">{mediaFor(clip)?.name ?? 'Clip'} is on the main track</p>
                  <p className="text-[11px] leading-5 text-muted-foreground">Green screen, masks and blend modes mix a layer with what is under it, so they work on V2 and V3. Move this clip up, then put the background on the main track.</p>
                  <button type="button" onClick={() => moveToOverlay(clip)} className="inline-flex h-9 w-full items-center justify-center rounded-lg bg-primary text-[12px] font-semibold text-primary-foreground">Move it up to V2</button>
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-3">
                    {mediaFor(clip)?.thumbnail ? <img src={mediaFor(clip)!.thumbnail!} alt="" className="h-9 w-14 rounded bg-black object-contain" /> : null}
                    <div className="min-w-0"><p className="truncate text-[12px] font-semibold">{mediaFor(clip)?.name ?? 'Clip'}</p><p className="text-[10px] text-muted-foreground">On V{clip.track ?? 2}</p></div>
                  </div>
                  <Section title="Green screen" action={mix.key.on ? <button type="button" onClick={() => setMix(clip, { key: { on: false } })} className="text-[10px] text-muted-foreground hover:text-foreground">Turn off</button> : null}>
                    <div className="grid grid-cols-3 gap-1">
                      <button type="button" onClick={() => setMix(clip, { key: { on: true, color: '#00b140' } })} className={`h-8 rounded-md text-[10px] font-semibold ${mix.key.on && mix.key.color === '#00b140' ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>Green</button>
                      <button type="button" onClick={() => setMix(clip, { key: { on: true, color: '#0047bb' } })} className={`h-8 rounded-md text-[10px] font-semibold ${mix.key.on && mix.key.color === '#0047bb' ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>Blue</button>
                      <button type="button" onClick={() => setPicking(value => !value)} aria-pressed={picking} title="Then click the screen colour in the preview" className={`h-8 rounded-md text-[10px] font-semibold ${picking ? 'bg-[#ffe066] text-black' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>{picking ? 'Click preview…' : 'Pick colour'}</button>
                    </div>
                    {mix.key.on ? (
                      <>
                        <label className="flex items-center gap-2 text-[10px] text-muted-foreground"><span className="w-[72px] shrink-0">Key colour</span><ColorInput label="Key colour" value={mix.key.color} onChange={color => setMix(clip, { key: { color } }, `mix:${clip.id}:keycolor`)} /></label>
                        <Slider label="Tolerance" value={mix.key.tolerance} min={0} max={0.5} step={0.005} reset={DEFAULT_KEY.tolerance} onChange={tolerance => setMix(clip, { key: { tolerance } }, `mix:${clip.id}:tolerance`)} format={value => `${Math.round(value * 200)}`} />
                        <Slider label="Softness" value={mix.key.softness} min={0} max={0.4} step={0.005} reset={DEFAULT_KEY.softness} onChange={softness => setMix(clip, { key: { softness } }, `mix:${clip.id}:softness`)} format={value => `${Math.round(value * 250)}`} />
                        <Slider label="Remove spill" value={mix.key.spill} min={0} max={1} step={0.01} reset={DEFAULT_KEY.spill} onChange={spill => setMix(clip, { key: { spill } }, `mix:${clip.id}:spill`)} format={value => `${Math.round(value * 100)}%`} />
                      </>
                    ) : <p className="text-[9px] leading-4 text-muted-foreground">Filmed in front of a green or blue screen? Pick its colour and it disappears, showing the track below.</p>}
                  </Section>
                  <Section title="Mask">
                    <div className="grid grid-cols-3 gap-1">
                      {([['none', 'None'], ['rect', 'Rectangle'], ['ellipse', 'Circle']] as const).map(([shape, label]) => (
                        <button key={shape} type="button" onClick={() => setMix(clip, { mask: { shape } })} className={`h-8 rounded-md text-[10px] font-semibold ${mix.mask.shape === shape ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>{label}</button>
                      ))}
                    </div>
                    {mix.mask.shape !== 'none' ? (
                      <>
                        <Slider label="Centre X" value={mix.mask.x} min={0} max={1} step={0.005} reset={0.5} onChange={x => setMix(clip, { mask: { x } }, `mix:${clip.id}:mx`)} format={value => `${Math.round(value * 100)}`} />
                        <Slider label="Centre Y" value={mix.mask.y} min={0} max={1} step={0.005} reset={0.5} onChange={y => setMix(clip, { mask: { y } }, `mix:${clip.id}:my`)} format={value => `${Math.round(value * 100)}`} />
                        <Slider label="Width" value={mix.mask.width} min={0.02} max={1.5} step={0.005} reset={0.6} onChange={width => setMix(clip, { mask: { width } }, `mix:${clip.id}:mw`)} format={value => `${Math.round(value * 100)}%`} />
                        <Slider label="Height" value={mix.mask.height} min={0.02} max={1.5} step={0.005} reset={0.6} onChange={height => setMix(clip, { mask: { height } }, `mix:${clip.id}:mh`)} format={value => `${Math.round(value * 100)}%`} />
                        <Slider label="Soft edge" value={mix.mask.feather} min={0} max={0.8} step={0.01} reset={DEFAULT_MASK.feather} onChange={feather => setMix(clip, { mask: { feather } }, `mix:${clip.id}:mf`)} format={value => `${Math.round(value * 100)}`} />
                        <label className="flex items-center gap-2 text-[10px] text-muted-foreground"><input type="checkbox" checked={mix.mask.invert} onChange={event => setMix(clip, { mask: { invert: event.target.checked } })} className="accent-[#9dfab0]" /> Show outside the shape instead</label>
                      </>
                    ) : <p className="text-[9px] leading-4 text-muted-foreground">Show the clip only inside a rectangle or a circle: a round face-cam, a spotlight, a split screen.</p>}
                  </Section>
                  <Section title="Blend">
                    <div className="grid grid-cols-2 gap-1">
                      {BLEND_MODES.map(mode => (
                        <button key={mode.id} type="button" onClick={() => setMix(clip, { blend: mode.id })} className={`h-8 rounded-md text-[10px] font-semibold ${mix.blend === mode.id ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>{mode.name}</button>
                      ))}
                    </div>
                    <p className="text-[9px] leading-4 text-muted-foreground">Screen and Add make black disappear (light leaks, sparks, smoke). Multiply makes white disappear (paper textures, ink).</p>
                  </Section>
                  <Section title="Picture-in-picture" action={clip.style ? <button type="button" onClick={() => updateClip(clip.id, { style: undefined })} className="text-[10px] text-muted-foreground hover:text-foreground">Reset</button> : null}>
                    {reachOf(clip, 'frame').count > 1 ? <ApplyAllRow key={clip.id} title="Apply to all on top" parts={[{ label: 'Place', hint: `Same size and place on ${reachOf(clip, 'framing').words}`, onApply: () => clipToAll(clip, 'framing') }, { label: 'Frame', hint: `Same corners, border and shadow on ${reachOf(clip, 'frame').words}`, onApply: () => clipToAll(clip, 'frame') }]} /> : null}
                    <div className="grid grid-cols-4 gap-1">
                      {([['Top left', 0.3, -0.27, -0.27], ['Top right', 0.3, 0.27, -0.27], ['Bottom left', 0.3, -0.27, 0.27], ['Bottom right', 0.3, 0.27, 0.27], ['Centre', 0.6, 0, 0], ['Full frame', 1, 0, 0], ['Left half', 0.5, -0.25, 0], ['Right half', 0.5, 0.25, 0]] as const).map(([label, scale, x, y]) => (
                        <button key={label} type="button" onClick={() => updateTransform(clip, { scale, x, y })} className="h-8 rounded-md bg-white/[0.05] px-0.5 text-[9px] font-semibold leading-3 hover:bg-white/[0.1]">{label}</button>
                      ))}
                    </div>
                    <Slider label="Round corners" value={withStyle(clip.style).radius} min={0} max={0.5} step={0.005} reset={0} onChange={radius => updateClip(clip.id, current => ({ style: { ...withStyle(current.style), radius } }), `style:${clip.id}:radius`)} format={value => `${Math.round(value * 200)}`} />
                    <Slider label="Border" value={withStyle(clip.style).border} min={0} max={0.08} step={0.001} reset={0} onChange={border => updateClip(clip.id, current => ({ style: { ...withStyle(current.style), border } }), `style:${clip.id}:border`)} format={value => `${Math.round(value * 1000)}`} />
                    {withStyle(clip.style).border > 0 ? <label className="flex items-center gap-2 text-[10px] text-muted-foreground"><span className="w-[72px] shrink-0">Border colour</span><ColorInput label="Border colour" value={withStyle(clip.style).borderColor} onChange={borderColor => updateClip(clip.id, current => ({ style: { ...withStyle(current.style), borderColor } }), `style:${clip.id}:bordercolor`)} /></label> : null}
                    <Slider label="Shadow" value={withStyle(clip.style).shadow} min={0} max={1} step={0.01} reset={0} onChange={shadow => updateClip(clip.id, current => ({ style: { ...withStyle(current.style), shadow } }), `style:${clip.id}:shadow`)} format={value => `${Math.round(value * 100)}%`} />
                    {withStyle(clip.style).shadow > 0 ? <Slider label="Shadow blur" value={withStyle(clip.style).shadowSoftness} min={0.005} max={0.3} step={0.005} reset={DEFAULT_STYLE.shadowSoftness} onChange={shadowSoftness => updateClip(clip.id, current => ({ style: { ...withStyle(current.style), shadowSoftness } }), `style:${clip.id}:shadowsoft`)} format={value => `${Math.round(value * 100)}`} /> : null}
                  </Section>
                  <Section title="Animate in and out" action={allClipsButton(clip, 'moves')}>
                    {(['enter', 'exit'] as const).map(side => {
                      const move = clip[side]
                      return (
                        <div key={side} className="space-y-1">
                          <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                            <span className="w-[72px] shrink-0">{side === 'enter' ? 'Comes in' : 'Goes out'}</span>
                            <SpydaSelect ariaLabel={side === 'enter' ? 'Entrance' : 'Exit'} value={move?.type ?? 'none'} onChange={(type: ClipMoveType) => updateClip(clip.id, { [side]: type === 'none' ? undefined : { type, duration: move?.duration ?? 0.6 } })} options={CLIP_MOVES.map(item => ({ value: item.id as ClipMoveType, label: side === 'exit' ? item.name.replace('from', 'to') : item.name }))} className="flex h-7 flex-1 rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                          </div>
                          {move ? <Slider label="Takes" value={move.duration} min={0.1} max={Math.max(0.2, Math.min(4, clipLength(clip) / 2))} step={0.05} reset={0.6} onChange={duration => updateClip(clip.id, { [side]: { ...move, duration } }, `move:${clip.id}:${side}`)} format={value => `${value.toFixed(1)}s`} /> : null}
                        </div>
                      )
                    })}
                  </Section>
                  <Section title="Look" action={allClipsButton(clip, 'effect')}>
                    <SpydaSelect ariaLabel="Effect" value={clip.effect} onChange={(effect: EffectId) => updateClip(clip.id, { effect })} options={EFFECTS.map(effect => ({ value: effect.id as EffectId, label: effect.name }))} className="flex h-7 w-full rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                    {clip.effect !== 'none' ? <Slider label="Intensity" value={clip.amount} min={0} max={1} step={0.01} reset={0.7} onChange={amount => updateClip(clip.id, { amount }, `clip:${clip.id}:amount`)} format={value => `${Math.round(value * 100)}%`} /> : null}
                    <p className="text-[9px] leading-4 text-muted-foreground">Glow, glitch, VHS, neon edges, film grain and more, on this layer only. Colour it on the Color page.</p>
                  </Section>
                  {shown ? (
                    <Section title="Position and animation">
                      <Slider label="Opacity" value={shown.opacity} min={0} max={1} step={0.01} reset={1} onChange={opacity => updateOpacity(clip, opacity)} format={value => `${Math.round(value * 100)}%`} />
                      <Slider label="Scale" value={shown.scale} min={0.05} max={4} step={0.01} reset={1} onChange={scale => updateTransform(clip, { scale })} format={value => `${Math.round(value * 100)}%`} />
                      <Slider label="Position X" value={shown.x} min={-1} max={1} step={0.005} onChange={x => updateTransform(clip, { x })} format={value => `${Math.round(value * 100)}`} />
                      <Slider label="Position Y" value={shown.y} min={-1} max={1} step={0.005} onChange={y => updateTransform(clip, { y })} format={value => `${Math.round(value * 100)}`} />
                      <Slider label="Rotate" value={shown.rotate} min={-180} max={180} step={1} onChange={rotate => updateTransform(clip, { rotate })} format={value => `${Math.round(value)}°`} />
                      <button type="button" onClick={() => addKeyframe(clip)} className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-white/[0.06] text-[11px] font-semibold hover:bg-white/[0.1]"><span className="inline-block h-2.5 w-2.5 rotate-45 rounded-[1px] border border-current" /> Add keyframe here</button>
                      <p className="text-[9px] leading-4 text-muted-foreground">{clip.keyframes?.length ? `${clip.keyframes.length} keyframes: changes here are keyed at the playhead.` : 'Drag the layer in the preview to place it.'}</p>
                    </Section>
                  ) : null}
                </>
              )}
              </div>
            </aside>
          )
        })() : null}
        {page === 'color' && showRight ? (
          <aside className="studio-panel mac-sidebar flex w-[272px] shrink-0 flex-col">
            <PanelHead title="Compare" onClose={closeRight} />
            <div className="studio-panel-body flex flex-col gap-4 px-3">
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Before and after</p>
              <div role="radiogroup" aria-label="Compare" className="grid grid-cols-3 gap-1">
                {([['off', 'After'], ['split', 'Wipe'], ['before', 'Before']] as const).map(([id, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={compareMode === id} onClick={() => setCompareMode(id)} className={`h-8 rounded-md text-[11px] font-semibold ${compareMode === id ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] text-muted-foreground hover:text-foreground'}`}>{label}</button>
                ))}
              </div>
              {compareMode === 'split' ? <div className="mt-2"><Slider label="Wipe at" value={wipe} min={0.05} max={0.95} step={0.01} reset={0.5} onChange={setWipe} format={value => `${Math.round(value * 100)}%`} /></div> : null}
              <p className="mt-1.5 text-[9px] leading-4 text-muted-foreground">{compareMode === 'split' ? 'Left of the line is the original, right is your grade.' : compareMode === 'before' ? 'Showing the original, with no colour work.' : 'Showing your grade.'}</p>
            </div>
            <div>
              <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Scopes</p>
              <Scopes sample={scopeSample} />
            </div>
            </div>
          </aside>
        ) : null}
        {page === 'cut' && cutAiOpen ? (
          <aside aria-label="Spyda AI" className={SPYDA_AI_ASIDE}>
            <CutAssistant
              project={project}
              media={media}
              selected={(() => {
                if (selection?.kind !== 'clip') return null
                const item = layout(project.clips).placed.find(entry => entry.clip.id === selection.id)
                return item ? { start: item.start, end: item.end, name: mediaFor(item.clip)?.name ?? 'Clip' } : null
              })()}
              captureStills={captureStills}
              onPreview={setCutPreview}
              onSeek={seek}
              onApply={(cuts, summary) => {
                const saved = savedSeconds(cuts, layout(project.clips).total)
                setSelection(null)
                change(current => rippleCut(current, cuts))
                setNotice(`Spyda AI made ${cuts.length} cut${cuts.length === 1 ? '' : 's'} and saved ${formatTime(saved)}. ${summary} Ctrl+Z undoes it.`)
              }}
              onClose={() => setCutAiOpen(false)}
            />
          </aside>
        ) : null}
        {page === 'edit' && editAiOpen ? (
          <aside aria-label="Spyda AI" className={SPYDA_AI_ASIDE}>
            <EditAssistant
              initialRequest={tab === 'captions' ? 'Add captions for all the speech.' : undefined}
              project={project}
              media={media}
              captureStills={captureStills}
              onSeek={seek}
              onApply={(plan, use, parts) => {
                setSelection(null)
                change(current => applyEditPlan(current, plan, use))
                if (use.captions) { setTab('captions'); setEditAiOpen(false); shell.set('left', true) }
                setNotice(`Spyda AI added ${parts}. Ctrl+Z undoes it.`)
              }}
              onClose={() => setEditAiOpen(false)}
            />
          </aside>
        ) : null}
        <aside className={`studio-panel mac-sidebar w-[272px] shrink-0 flex-col ${page === 'edit' && showRight ? 'flex' : 'hidden'}`}>
          <PanelHead title="Adjust" onClose={closeRight} />
          <div className="studio-panel-body">
          {selectedClip && selection?.kind === 'clip' ? (() => {
            const clip = selectedClip
            const info = mediaFor(clip)
            const index = project.clips.findIndex(item => item.id === clip.id)
            const isOverlay = index < 0
            const move = { ...IDENTITY_TRANSFORM, ...clip.transform }
            const local = localTime(clip)
            const keyed = keyframeValues(clip, local)
            const shown = keyed ? { ...move, ...keyed } : { ...move, opacity: clip.opacity ?? 1 }
            const frames = [...(clip.keyframes ?? [])].sort((x, y) => x.at - y.at)
            const here = frames.find(frame => Math.abs(frame.at - local) < FRAME / 2 + 0.001)
            const startOf = placedOf(clip.id)?.start ?? 0
            const previousKey = [...frames].reverse().find(frame => frame.at < local - 0.01)
            const nextKey = frames.find(frame => frame.at > local + 0.01)
            return (
              <>
                <div className="flex items-center gap-2 border-b border-white/[0.06] px-3 py-3">
                  {info?.thumbnail ? <img src={info.thumbnail} alt="" className="h-9 w-14 rounded bg-black object-contain" /> : null}
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-semibold">{info?.name ?? 'Clip'}</p>
                    <p className="text-[10px] text-muted-foreground">{isOverlay ? `On V${clip.track ?? 2} · starts at ${formatTime(clip.start ?? 0)} · ${formatTime(clipLength(clip))}` : `${formatTime(clipLength(clip))} on the timeline · clip ${index + 1} of ${project.clips.length}`}</p>
                  </div>
                </div>
                <Section title="Clip">
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="text-[10px] text-muted-foreground">Start at
                      <input type="number" step={0.1} min={0} value={Math.round(clip.in * 10) / 10} onChange={event => updateClip(clip.id, { in: Math.min(clip.out - 0.2, Math.max(0, Number(event.target.value))) })} className="mt-0.5 h-7 w-full rounded-md bg-white/[0.05] px-2 text-[11px] text-foreground outline-none" />
                    </label>
                    <label className="text-[10px] text-muted-foreground">End at
                      <input type="number" step={0.1} min={0} value={Math.round(clip.out * 10) / 10} onChange={event => updateClip(clip.id, { out: Math.max(clip.in + 0.2, Math.min(info?.kind === 'image' ? 600 : info?.duration ?? clip.out, Number(event.target.value))) })} className="mt-0.5 h-7 w-full rounded-md bg-white/[0.05] px-2 text-[11px] text-foreground outline-none" />
                    </label>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                    <span className="w-[72px] shrink-0">Speed</span>
                    <div className="flex flex-1 flex-wrap gap-1">
                      {SPEEDS.map(speed => <button key={speed} type="button" onClick={() => updateClip(clip.id, { speed })} className={`h-6 rounded px-1.5 text-[10px] ${clip.speed === speed ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>{speed}×</button>)}
                    </div>
                  </div>
                  {info?.kind === 'video' ? (
                    <>
                      <VolumeSlider label="Volume" value={clip.volume} reset={1} onChange={volume => updateClip(clip.id, { volume }, `clip:${clip.id}:volume`)} />
                      <label className="flex items-center gap-2 text-[10px] text-muted-foreground"><input type="checkbox" checked={clip.muted} onChange={event => updateClip(clip.id, { muted: event.target.checked })} className="accent-[#9dfab0]" /> Mute this clip</label>
                    </>
                  ) : null}
                  <Slider label="Fade in" value={clip.fadeIn ?? 0} min={0} max={Math.min(5, clipLength(clip) / 2)} step={0.05} onChange={fadeIn => updateClip(clip.id, { fadeIn })} format={value => `${value.toFixed(1)}s`} />
                  <Slider label="Fade out" value={clip.fadeOut ?? 0} min={0} max={Math.min(5, clipLength(clip) / 2)} step={0.05} onChange={fadeOut => updateClip(clip.id, { fadeOut })} format={value => `${value.toFixed(1)}s`} />
                  {allClipsRow(clip, [['Speed', 'speed'], ['Sound', 'sound'], ['Fades', 'fades']])}
                </Section>
                {info?.kind === 'video' && (
                  <Section title="AI background removal">
                    <VideoCutout key={JSON.stringify([clip.id, info.url, clip.in, clip.out])}
                      clip={clip} url={info.url} overlay={isOverlay} stop={stop}
                      matte={clip.cutout ? mattes.current.get(clip.cutout.id) : undefined}
                      update={cutout => updateClip(clip.id, { cutout }, cutout ? 'cutout:' + clip.id : '')}
                      apply={async (blob, active) => {
                        const id = newId('matte')
                        const matte = openMatte(await blob.arrayBuffer())
                        if (!active()) return
                        await storeMediaFile(id, blob)
                        if (!active()) { await forgetMediaFile(id); return }
                        mattes.current.set(id, matte)
                        updateClip(clip.id, { cutout: { mode: isOverlay ? 'transparent' : 'colour',
                          colour: '#182033', edge: 0, feather: 0.45, ...clip.cutout, id } }, '')
                        const item = placedOf(clip.id)
                        if (item) { stop(); seek(item.start + Math.min(0.25, item.length / 2)) }
                      }} />
                  </Section>
                )}
                {info?.kind === 'video' && (
                  <Section title="Stabilisation & tracking">
                    <MotionTools key={JSON.stringify([clip.id, info.url, clip.in, clip.out, clip.speed])}
                      clip={clip} url={info.url} stop={stop}
                      onSteady={stabilisation => updateClip(clip.id, { stabilisation }, stabilisation && clip.stabilisation ? 'strength:' + clip.id : '')}
                      onTrack={(path, text, lost) => {
                        const item = placedOf(clip.id)
                        if (!item) return
                        stop()
                        const duration = lost ? Math.min(item.length, path.length / 24 / clip.speed) : item.length
                        addTitle({ start: item.start, duration, text, x: 0.5, y: 0.42, size: 0.046, animation: 'fade', background: true, tracking: { clipId: clip.id, path } })
                        seek(item.start + Math.min(0.5, duration / 2))
                        if (lost) setNotice('Tracking stopped after ' + duration.toFixed(2) + 's when the detail was lost. The label ends there.')
                      }} />
                  </Section>
                )}
                <Section title="Framing & transform" action={<button type="button" onClick={() => updateClip(clip.id, { transform: { ...IDENTITY_TRANSFORM }, motion: 'none' })} className="text-[10px] text-muted-foreground hover:text-foreground">Reset</button>}>
                  {allClipsButton(clip, 'framing') ? <div className="flex justify-end">{allClipsButton(clip, 'framing')}</div> : null}
                  <div className="flex gap-1">
                    {FITS.map(fit => <button key={fit.id} type="button" onClick={() => updateClip(clip.id, { fit: fit.id })} className={`h-7 flex-1 rounded text-[10px] ${clip.fit === fit.id ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>{fit.name}</button>)}
                  </div>
                  <Slider label="Scale" value={shown.scale} min={0.05} max={4} step={0.01} reset={1} onChange={scale => updateTransform(clip, { scale })} format={value => `${Math.round(value * 100)}%`} />
                  <Slider label="Position X" value={shown.x} min={-1} max={1} step={0.005} onChange={x => updateTransform(clip, { x })} format={value => `${Math.round(value * 100)}`} />
                  <Slider label="Position Y" value={shown.y} min={-1} max={1} step={0.005} onChange={y => updateTransform(clip, { y })} format={value => `${Math.round(value * 100)}`} />
                  <Slider label="Rotate" value={shown.rotate} min={-180} max={180} step={1} onChange={rotate => updateTransform(clip, { rotate })} format={value => `${Math.round(value)}°`} />
                  <div className="flex gap-1">
                    <Toggle label="Flip horizontally" active={move.flipX} onClick={() => updateTransform(clip, { flipX: !move.flipX })}>⇋ Flip H</Toggle>
                    <Toggle label="Flip vertically" active={move.flipY} onClick={() => updateTransform(clip, { flipY: !move.flipY })}>⇵ Flip V</Toggle>
                    <Toggle label="Rotate 90 degrees" active={false} onClick={() => updateTransform(clip, { rotate: ((move.rotate + 90 + 180) % 360) - 180 })}>↻ 90°</Toggle>
                  </div>
                  <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
                    <span className="w-[72px] shrink-0">Motion</span>
                    <SpydaSelect ariaLabel="Clip motion" value={clip.motion ?? 'none'} onChange={(motion: ClipMotion) => updateClip(clip.id, { motion })} options={CLIP_MOTIONS.map(item => ({ value: item.id, label: item.name }))} className="flex h-7 flex-1 rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                  </div>
                  <Slider label="Opacity" value={shown.opacity} min={0} max={1} step={0.01} reset={1} onChange={opacity => updateOpacity(clip, opacity)} format={value => `${Math.round(value * 100)}%`} />
                  <p className="text-[9px] leading-3 text-muted-foreground">Tip: with the clip selected, drag it in the preview to move it.</p>
                </Section>
                <Section title="Animate (keyframes)" action={frames.length ? <button type="button" onClick={() => updateClip(clip.id, { keyframes: [], transform: { ...move, scale: shown.scale, x: shown.x, y: shown.y, rotate: shown.rotate }, opacity: shown.opacity })} className="text-[10px] text-muted-foreground hover:text-foreground">Clear</button> : null}>
                  <div className="flex items-center gap-1">
                    <button type="button" onClick={() => previousKey && seek(startOf + previousKey.at)} disabled={!previousKey} title="Previous keyframe" aria-label="Previous keyframe" className="h-8 w-8 rounded-md bg-white/[0.05] text-[12px] hover:bg-white/[0.1] disabled:opacity-30">‹</button>
                    <button type="button" onClick={() => (here ? removeKeyframe(clip, here.id) : addKeyframe(clip))} disabled={time < startOf - 0.01 || time > startOf + clipLength(clip) + 0.01} className={`inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-md text-[11px] font-semibold disabled:opacity-40 ${here ? 'bg-[#ffe066]/15 text-[#ffe066] ring-1 ring-inset ring-[#ffe066]/40' : 'bg-white/[0.06] hover:bg-white/[0.1]'}`}>
                      <span className="inline-block h-2.5 w-2.5 rotate-45 rounded-[1px] border border-current" style={{ background: here ? 'currentColor' : 'transparent' }} />
                      {here ? 'Remove keyframe here' : 'Add keyframe here'}
                    </button>
                    <button type="button" onClick={() => nextKey && seek(startOf + nextKey.at)} disabled={!nextKey} title="Next keyframe" aria-label="Next keyframe" className="h-8 w-8 rounded-md bg-white/[0.05] text-[12px] hover:bg-white/[0.1] disabled:opacity-30">›</button>
                  </div>
                  <p className="text-[9px] leading-4 text-muted-foreground">{frames.length
                    ? `${frames.length} ${frames.length === 1 ? 'keyframe' : 'keyframes'}. Move the playhead and change Scale, Position, Rotate or Opacity: Spyda keys it there and moves smoothly between keyframes.`
                    : 'To animate: put the playhead where the move starts, add a keyframe, then move the playhead and change the size, position, rotation or opacity.'}</p>
                </Section>
                <Section title="Colour" action={<button type="button" onClick={() => updateClip(clip.id, { grade: { ...NEUTRAL_GRADE } })} className="text-[10px] text-muted-foreground hover:text-foreground">Reset</button>}>
                  <div className="mb-1.5 grid grid-cols-4 gap-1">
                    {GRADE_PRESETS.map(preset => <button key={preset.name} type="button" onClick={() => updateClip(clip.id, { grade: { ...NEUTRAL_GRADE, ...preset.grade } })} className="h-7 rounded bg-white/[0.05] px-1 text-[9px] font-medium hover:bg-white/[0.1]">{preset.name}</button>)}
                  </div>
                  {GRADE_CONTROLS.map(control => (
                    <Slider key={control.key} label={control.label} value={clip.grade[control.key]} min={control.min} max={control.max} step={control.step} onChange={value => updateClip(clip.id, current => ({ grade: { ...current.grade, [control.key]: value } }), `grade:${clip.id}:${control.key}`)} />
                  ))}
                  {allClipsButton(clip, 'colour', true)}
                  <p className="text-[9px] text-muted-foreground">Double-click a slider to reset it.</p>
                </Section>
                <Section title="Effect" action={allClipsButton(clip, 'effect')}>
                  <SpydaSelect ariaLabel="Effect" value={clip.effect} onChange={(effect: EffectId) => updateClip(clip.id, { effect })} options={EFFECTS.map(effect => ({ value: effect.id as EffectId, label: effect.name }))} className="flex h-7 w-full rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                  {clip.effect !== 'none' ? <Slider label="Intensity" value={clip.amount} min={0} max={1} step={0.01} reset={0.7} onChange={amount => updateClip(clip.id, { amount })} format={value => `${Math.round(value * 100)}%`} /> : null}
                </Section>
                {!isOverlay && index < project.clips.length - 1 ? (
                  <Section title="Transition to next" action={allClipsButton(clip, 'transition')}>
                    <SpydaSelect ariaLabel="Transition" value={clip.transition.type} onChange={(type: TransitionId) => updateClip(clip.id, current => ({ transition: { type, duration: type === 'cut' ? 0 : current.transition.duration || 0.6 } }))} options={TRANSITIONS.map(transition => ({ value: transition.id as TransitionId, label: transition.name }))} className="flex h-7 w-full rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                    {clip.transition.type !== 'cut' ? <Slider label="Duration" value={clip.transition.duration} min={0.1} max={2.5} step={0.05} reset={0.6} onChange={duration => updateClip(clip.id, current => ({ transition: { ...current.transition, duration } }), `transition:${clip.id}`)} format={value => `${value.toFixed(2)}s`} /> : null}
                  </Section>
                ) : null}
                {isOverlay ? (
                  <Section title="Arrange">
                    <div className="grid grid-cols-4 gap-1">
                      <button type="button" onClick={() => updateClip(clip.id, { track: 3 })} disabled={(clip.track ?? 2) === 3} title="Move up to V3 (in front)" className="h-8 rounded bg-white/[0.05] text-[10px] font-semibold hover:bg-white/[0.1] disabled:opacity-30">↑ V3</button>
                      <button type="button" onClick={() => updateClip(clip.id, { track: 2 })} disabled={(clip.track ?? 2) === 2} title="Move down to V2" className="h-8 rounded bg-white/[0.05] text-[10px] font-semibold hover:bg-white/[0.1] disabled:opacity-30">↓ V2</button>
                      <button type="button" onClick={duplicateSelected} title="Duplicate (Ctrl+D)" aria-label="Duplicate clip" className="flex h-8 items-center justify-center rounded bg-white/[0.05] hover:bg-white/[0.1]"><Copy className="h-3.5 w-3.5" /></button>
                      <button type="button" onClick={removeSelected} title="Delete (Del)" aria-label="Delete clip" className="flex h-8 items-center justify-center rounded bg-white/[0.05] hover:bg-red-500/20"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                    <Slider label="Starts at" value={clip.start ?? 0} min={0} max={Math.max(1, end)} step={0.05} onChange={start => updateClip(clip.id, { start }, `clip:${clip.id}:start`)} format={formatTime} />
                  </Section>
                ) : (
                <Section title="Arrange">
                  <div className="grid grid-cols-4 gap-1">
                    <button type="button" onClick={() => moveClip(index, index - 1)} disabled={index === 0} title="Move earlier" className="h-8 rounded bg-white/[0.05] text-[11px] hover:bg-white/[0.1] disabled:opacity-30">◀</button>
                    <button type="button" onClick={() => moveClip(index, index + 1)} disabled={index === project.clips.length - 1} title="Move later" className="h-8 rounded bg-white/[0.05] text-[11px] hover:bg-white/[0.1] disabled:opacity-30">▶</button>
                    <button type="button" onClick={duplicateSelected} title="Duplicate (Ctrl+D)" aria-label="Duplicate clip" className="flex h-8 items-center justify-center rounded bg-white/[0.05] hover:bg-white/[0.1]"><Copy className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={removeSelected} title="Delete (Del)" aria-label="Delete clip" className="flex h-8 items-center justify-center rounded bg-white/[0.05] hover:bg-red-500/20"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </Section>
                )}
              </>
            )
          })() : selectedClip && selection?.kind === 'transition' ? (
            <Section title="Transition" action={allClipsButton(selectedClip, 'transition')}>
              <p className="text-[11px] text-muted-foreground">Between clip {project.clips.findIndex(clip => clip.id === selectedClip.id) + 1} and the next.</p>
              {selectedClip.transition.type !== 'cut' ? <Slider label="Duration" value={selectedClip.transition.duration} min={0.1} max={2.5} step={0.05} reset={0.6} onChange={duration => updateClip(selectedClip.id, current => ({ transition: { ...current.transition, duration } }), `transition:${selectedClip.id}`)} format={value => `${value.toFixed(2)}s`} /> : null}
              <PreviewPanel groups={TRANSITION_GROUPS} active={selectedClip.transition.type} onPick={pickTransition} />
            </Section>
          ) : selectedEffect ? (
            <Section title="Effect">
              <SpydaSelect ariaLabel="Effect" value={selectedEffect.effect} onChange={(effect: EffectId) => updateEffect(selectedEffect.id, { effect })} options={EFFECTS.slice(1).map(effect => ({ value: effect.id as EffectId, label: effect.name }))} className="flex h-7 w-full rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
              <Slider label="Intensity" value={selectedEffect.amount} min={0} max={1} step={0.01} reset={0.8} onChange={amount => updateEffect(selectedEffect.id, { amount })} format={value => `${Math.round(value * 100)}%`} />
              <Slider label="Starts at" value={selectedEffect.start} min={0} max={Math.max(EFFECT_MIN, end - EFFECT_MIN)} step={0.05} onChange={start => { updateEffect(selectedEffect.id, fitEffect({ start, duration: selectedEffect.duration }, end)); seek(start) }} format={formatTime} />
              <Slider label="Lasts" value={selectedEffect.duration} min={EFFECT_MIN} max={Math.max(EFFECT_MIN, end - selectedEffect.start)} step={0.05} reset={EFFECT_LENGTH} onChange={duration => updateEffect(selectedEffect.id, fitEffect({ start: selectedEffect.start, duration }, end))} format={value => `${value.toFixed(1)}s`} />
              {wholeVideoButton(selectedEffect)}
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <button type="button" onClick={duplicateSelected} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/[0.05] text-[11px] hover:bg-white/[0.1]"><Copy className="h-3.5 w-3.5" /> Duplicate</button>
                <button type="button" onClick={removeSelected} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/[0.05] text-[11px] hover:bg-red-500/20"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
              </div>
            </Section>
          ) : selectedTitle ? (() => {
            const title = { ...TITLE_DEFAULTS, ...selectedTitle }
            const set = (patch: Partial<Title>) => updateTitle(title.id, patch)
            return (
              <>
                <Section title="Title">
                  {title.tracking && <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-primary">Motion tracked · Drag to offset</span>
                    <button type="button" className="rounded bg-white/10 px-2 py-1" onClick={() => {
                      const shown = followTitle(title, time, format.width / format.height)
                      set({ tracking: undefined, x: shown?.x ?? title.x, y: shown?.y ?? title.y })
                    }}>Detach</button>
                  </div>}
                  <textarea value={title.text} onChange={event => set({ text: event.target.value })} rows={3} className="w-full resize-y rounded-md bg-white/[0.05] px-2 py-1.5 text-[12px] outline-none focus:ring-1 focus:ring-primary/60" aria-label="Title text" />
                  {!title.caption ? (
                    <SpydaSelect ariaLabel="Text style" value={title.look ?? 'none'} options={[{ value: 'none', label: 'Plain text' }, ...TITLE_LOOKS.map(look => ({ value: look.id as string, label: look.name }))]}
                      onChange={(id: string) => {
                        const look = titleLook(id)
                        // The style brings its own font and colours; the words, size and place stay.
                        set(look ? { look: look.id, font: look.patch.font, weight: look.patch.weight, color: look.patch.color, accent: look.patch.accent, italic: 'italic' in look.patch, background: false } : { look: undefined, accent: undefined })
                      }} className="flex h-7 w-full rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                  ) : null}
                  <div className="grid grid-cols-[1fr_96px] gap-1.5">
                    <SpydaSelect ariaLabel="Font" onOpen={loadFontPreviews} value={title.font} onChange={font => set({ font })} options={fontOptions} menuWidth={220} className="flex h-7 rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                    <SpydaSelect ariaLabel="Font weight" value={title.weight} onChange={weight => set({ weight })} options={[300, 400, 500, 600, 700, 800].map(weight => ({ value: weight, label: ({ 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Extra bold' } as Record<number, string>)[weight], style: { fontWeight: weight } }))} className="flex h-7 rounded-md bg-white/[0.05] px-2 text-[11px] hover:bg-white/[0.08]" />
                  </div>
                  <div className="flex gap-1">
                    <Toggle label="Bold" active={title.weight >= 600} onClick={() => set({ weight: title.weight >= 600 ? 400 : 700 })}><b>B</b></Toggle>
                    <Toggle label="Italic" active={title.italic} onClick={() => set({ italic: !title.italic })}><i className="font-serif">I</i></Toggle>
                    <Toggle label="Uppercase" active={title.uppercase} onClick={() => set({ uppercase: !title.uppercase })}>AA</Toggle>
                    {(['left', 'center', 'right'] as const).map(align => (
                      <Toggle key={align} label={`Align ${align}`} active={title.align === align} onClick={() => set({ align })}>
                        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
                          {align === 'left' ? <path d="M2 4h12M2 8h8M2 12h10" /> : align === 'center' ? <path d="M2 4h12M4 8h8M3 12h10" /> : <path d="M2 4h12M6 8h8M4 12h10" />}
                        </svg>
                      </Toggle>
                    ))}
                  </div>
                  <label className="flex items-center gap-2 text-[10px] text-muted-foreground"><span className="w-[72px]">Colour</span><ColorInput label="Title colour" value={title.color} onChange={color => set({ color })} /></label>
                  {titleLook(title.look) ? <label className="flex items-center gap-2 text-[10px] text-muted-foreground"><span className="w-[72px]">Second colour</span><ColorInput label="Second colour" value={title.accent ?? titleLook(title.look)!.patch.accent ?? null} onChange={accent => set({ accent })} /></label> : null}
                  <Slider label="Size" value={title.size} min={0.02} max={0.25} step={0.005} reset={0.085} onChange={size => set({ size })} format={value => `${Math.round(value * 100)}%`} />
                  {allTitlesRow(title)}
                </Section>
                <Section title="Spacing">
                  <Slider label="Line spacing" value={title.lineHeight} min={0.7} max={3} step={0.05} reset={1.2} onChange={lineHeight => set({ lineHeight })} format={value => `${value.toFixed(2)}×`} />
                  <Slider label="Paragraph" value={title.paragraphSpacing} min={0} max={2} step={0.05} reset={0} onChange={paragraphSpacing => set({ paragraphSpacing })} format={value => `${value.toFixed(2)}×`} />
                  <Slider label="Letters" value={title.letterSpacing} min={-0.1} max={0.5} step={0.005} reset={0} onChange={letterSpacing => set({ letterSpacing })} format={value => `${Math.round(value * 100)}`} />
                  <Slider label="Wrap width" value={title.maxWidth} min={0.2} max={1} step={0.01} reset={0.86} onChange={maxWidth => set({ maxWidth })} format={value => `${Math.round(value * 100)}%`} />
                  <p className="text-[9px] leading-3 text-muted-foreground">Paragraph spacing adds room after each line break (Enter).</p>
                </Section>
                <Section title="Style & position">
                  {!title.look ? <Slider label="Outline" value={title.outlineWidth} min={0} max={0.15} step={0.005} reset={0} onChange={outlineWidth => set({ outlineWidth })} format={value => `${Math.round(value * 100)}`} /> : null}
                  {title.outlineWidth > 0 && !title.look ? <label className="flex items-center gap-2 text-[10px] text-muted-foreground"><span className="w-[72px]">Outline colour</span><ColorInput label="Outline colour" value={title.outlineColor} onChange={outlineColor => set({ outlineColor })} /></label> : null}
                  <div className="flex gap-1">
                    {!title.look ? <Toggle label="Drop shadow" active={title.shadow} onClick={() => set({ shadow: !title.shadow })}>Shadow</Toggle> : null}
                    <Toggle label="Background pill" active={title.background} onClick={() => set({ background: !title.background })}>Background</Toggle>
                    {title.background ? <ColorInput label="Background colour" value={title.backgroundColor} onChange={backgroundColor => set({ backgroundColor })} className="flex-1" /> : null}
                  </div>
                  <Slider label="Across" value={title.x} min={0} max={1} step={0.005} reset={0.5} onChange={x => set({ x })} format={value => `${Math.round(value * 100)}%`} />
                  <Slider label="Down" value={title.y} min={0} max={1} step={0.005} reset={0.5} onChange={y => set({ y })} format={value => `${Math.round(value * 100)}%`} />
                  <Slider label="Turn" value={title.rotate ?? 0} min={-180} max={180} step={1} reset={0} onChange={rotate => set({ rotate })} format={value => `${Math.round(value)}°`} />
                  <p className="text-[9px] leading-3 text-muted-foreground">Or drag, resize and turn it right on the picture.</p>
                </Section>
                <Section title="Timing & animation">
                  {!title.look ? <div className="grid grid-cols-3 gap-1">
                    {TITLE_ANIMATIONS.map(animation => <button key={animation} type="button" onClick={() => set({ animation })} className={`h-7 rounded text-[10px] capitalize ${title.animation === animation ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] hover:bg-white/[0.1]'}`}>{animation}</button>)}
                  </div> : null}
                  <Slider label="Starts at" value={title.start} min={0} max={Math.max(1, end)} step={0.05} onChange={start => set({ start })} format={formatTime} />
                  <Slider label="Lasts" value={title.duration} min={0.5} max={30} step={0.1} reset={3} onChange={duration => set({ duration })} format={value => `${value.toFixed(1)}s`} />
                  <div className="grid grid-cols-2 gap-1.5 pt-1">
                    <button type="button" onClick={duplicateSelected} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/[0.05] text-[11px] hover:bg-white/[0.1]"><Copy className="h-3.5 w-3.5" /> Duplicate</button>
                    <button type="button" onClick={removeSelected} className="inline-flex h-8 items-center justify-center gap-1.5 rounded-md bg-white/[0.05] text-[11px] hover:bg-red-500/20"><Trash2 className="h-3.5 w-3.5" /> Delete</button>
                  </div>
                </Section>
              </>
            )
          })() : selectedAudio ? (() => {
            const info = media.find(item => item.id === selectedAudio.mediaId)
            const length = selectedAudio.out - selectedAudio.in
            return (
              <Section title={(selectedAudio.lane ?? 'music') === 'voice' ? 'Voice' : (selectedAudio.lane ?? 'music') === 'sfx' ? 'Sound effect' : 'Music'}>
                <p className="truncate text-[12px] font-semibold">{info?.name}</p>
                <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Audio track">
                  {([['voice', 'Voice'], ['music', 'Music'], ['sfx', 'SFX']] as const).map(([lane, label]) => (
                    <button key={lane} type="button" role="radio" aria-checked={(selectedAudio.lane ?? 'music') === lane} onClick={() => updateAudio(selectedAudio.id, { lane })} className={`h-7 rounded-md text-[10px] font-semibold ${(selectedAudio.lane ?? 'music') === lane ? 'bg-primary text-primary-foreground' : 'bg-white/[0.05] text-muted-foreground hover:text-foreground'}`}>{label}</button>
                  ))}
                </div>
                <VolumeSlider label="Volume" value={selectedAudio.volume} reset={0.8} onChange={volume => updateAudio(selectedAudio.id, { volume }, `audio:${selectedAudio.id}:volume`)} />
                <Slider label="Starts at" value={selectedAudio.start} min={0} max={Math.max(1, end)} step={0.05} onChange={start => updateAudio(selectedAudio.id, { start })} format={formatTime} />
                <Slider label="Trim start" value={selectedAudio.in} min={0} max={Math.max(0, selectedAudio.out - 0.3)} step={0.05} onChange={value => updateAudio(selectedAudio.id, { in: value })} format={formatTime} />
                <Slider label="Trim end" value={selectedAudio.out} min={selectedAudio.in + 0.3} max={info?.duration ?? selectedAudio.out} step={0.05} reset={info?.duration ?? selectedAudio.out} onChange={value => updateAudio(selectedAudio.id, { out: value })} format={formatTime} />
                <Slider label="Fade in" value={selectedAudio.fadeIn} min={0} max={Math.min(10, length / 2)} step={0.1} onChange={fadeIn => updateAudio(selectedAudio.id, { fadeIn })} format={value => `${value.toFixed(1)}s`} />
                <Slider label="Fade out" value={selectedAudio.fadeOut} min={0} max={Math.min(10, length / 2)} step={0.1} onChange={fadeOut => updateAudio(selectedAudio.id, { fadeOut })} format={value => `${value.toFixed(1)}s`} />
                {allSoundsRow(selectedAudio)}
                <button type="button" onClick={() => end > 0 && updateAudio(selectedAudio.id, { start: 0, out: Math.min(info?.duration ?? selectedAudio.out, selectedAudio.in + total), fadeOut: Math.max(selectedAudio.fadeOut, 1.5) })} disabled={!total} className="h-7 w-full rounded-md bg-white/[0.05] text-[10px] font-semibold hover:bg-white/[0.1] disabled:opacity-40">Fit to the video, with a fade out</button>
                {info && !info.sfx ? (
                  <NoiseRemover
                    url={info.url}
                    name={info.name}
                    from={selectedAudio.in}
                    to={selectedAudio.out}
                    onApply={async file => {
                      const item = await addMediaFile(file)
                      updateAudio(selectedAudio.id, { mediaId: item.id })
                      setNotice(`Removed the background noise from ${info.name.replace(/\.[a-z0-9]+$/i, '')}. Ctrl+Z puts the original back.`)
                    }}
                  />
                ) : null}
                <div className="mt-2 rounded-lg border border-white/[0.07] bg-white/[0.02] p-2">
                  <label className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                    Lower music while someone speaks
                    <input type="checkbox" checked={Boolean(project.duck?.on)} onChange={event => change(current => ({ ...current, duck: { on: event.target.checked, amount: current.duck?.amount ?? 0.6 } }))} className="accent-[#9dfab0]" />
                  </label>
                  {project.duck?.on ? <Slider label="Lower by" value={project.duck.amount} min={0.1} max={0.95} step={0.05} reset={0.6} onChange={amount => change(current => ({ ...current, duck: { on: true, amount } }), 'duck')} format={value => `${Math.round(value * 100)}%`} /> : null}
                  <p className="mt-1 text-[9px] leading-3 text-muted-foreground">Applies to the Music track whenever something plays on the Voice track.</p>
                </div>
                <button type="button" onClick={removeSelected} className="mt-1 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-md bg-white/[0.05] text-[11px] hover:bg-red-500/20"><Trash2 className="h-3.5 w-3.5" /> Remove music</button>
              </Section>
            )
          })() : (
            <div className="space-y-3 p-4 text-[11px] leading-5 text-muted-foreground">
              <p className="flex items-center gap-2 text-[12px] font-semibold text-foreground"><Wand2 className="h-4 w-4 text-primary" /> Edit like a pro</p>
              <p>Select a clip to trim it, frame and move it, change its speed and sound, grade its colour and give it an effect. Click a ◆ between clips to choose the transition.</p>
              <ul className="space-y-1 text-[10px]">
                <li><b className="text-foreground">Space</b> play · <b className="text-foreground">S</b> split · <b className="text-foreground">Del</b> delete · <b className="text-foreground">M</b> marker</li>
                <li><b className="text-foreground">[</b> <b className="text-foreground">]</b> trim to the playhead · <b className="text-foreground">↑</b> <b className="text-foreground">↓</b> previous / next cut</li>
                <li><b className="text-foreground">Ctrl+Z</b> undo · <b className="text-foreground">Ctrl+Shift+Z</b> redo · <b className="text-foreground">Ctrl+D</b> duplicate</li>
                <li><b className="text-foreground">← →</b> one frame · <b className="text-foreground">Shift</b> one second</li>
                <li><b className="text-foreground">Shift/Ctrl + wheel</b> zoom the timeline · <b className="text-foreground">\</b> fit</li>
                <li>Tap anything on the picture to move, resize or turn it · <b className="text-foreground">Alt + arrows</b> nudge it</li>
                <li>Drag media onto a track · drag a clip&apos;s edges to trim · drag clips to reorder</li>
              </ul>
            </div>
          )}
          </div>
        </aside>
      </div>

      {/* Timeline */}
      {onStage ? (
        <div role="separator" aria-orientation="horizontal" aria-label="Resize the timeline" title="Drag to give the viewer or the timeline more room (double-click to reset)"
          onPointerDown={dragBottom} onDoubleClick={() => setBottomShare(0.32)}
          className="group relative z-10 hidden h-2.5 shrink-0 cursor-row-resize items-center justify-center lg:flex">
          <span className="h-1 w-10 rounded-full bg-white/15 transition-colors group-hover:bg-primary/70 group-active:bg-primary" />
        </div>
      ) : null}
      <div className={`studio-bottom mac-timeline shrink-0 flex-col overflow-hidden ${page === 'color' ? 'hidden' : 'flex'}`} style={{ height: bottomHeight(tracksHeight + 4) }}>
        <div className="flex min-h-0 flex-1">
          <div className="shrink-0 overflow-hidden" style={{ width: TRACK_HEAD, marginTop: LANE.ruler, marginBottom: zoomState.fit ? 0 : LANE.foot }}>
          <div ref={headsRef} className="text-white/35 [&>span]:flex [&>span]:items-center [&>span]:justify-center">
            {overlayLanes.map(track => <span key={track} className="text-[10px] font-semibold" style={{ height: LANE.overlay }} title={`Video track ${track}: drawn on top of the tracks below it`}>V{track}</span>)}
            <span style={{ height: LANE.video }} title="Main video track (V1)"><Clapperboard className="h-4 w-4" /></span>
            {effectRowCount ? <span style={{ height: effectRowCount * LANE.titles }} title="Effects"><Sparkles className="h-3.5 w-3.5" /></span> : null}
            {showTitles ? <span style={{ height: titleRowCount * LANE.titles }} title="Titles"><Type className="h-3.5 w-3.5" /></span> : null}
            {soundLanes.map(lane => <span key={lane} style={{ height: soundHeight(lane) }} title={lane === 'voice' ? 'Voice' : lane === 'music' ? 'Music' : 'Sound effects'}>{lane === 'voice' ? <Mic className="h-3.5 w-3.5" /> : lane === 'music' ? <MusicNote className="h-3.5 w-3.5" /> : <Zap className="h-3.5 w-3.5" />}</span>)}
          </div>
          </div>
          <div className="relative flex min-w-0 flex-1 flex-col">
          <div ref={scrollerRef} id="spyda-timeline" className="timeline-scroller relative min-h-0 min-w-0 flex-1 overflow-auto overscroll-contain">
            <div style={{ width: timelineWidth + GUTTER * 2, paddingLeft: GUTTER, paddingRight: GUTTER }}>
            <div data-tracks className="relative" style={{ width: timelineWidth, height: lanesHeight }}>
              {dropAt ? (
                <div aria-hidden="true" className="pointer-events-none absolute z-40 flex items-center rounded-[10px] bg-primary px-2 font-mono text-[10px] font-semibold text-primary-foreground shadow-[0_6px_20px_rgba(0,0,0,0.45)]"
                  style={{ left: dropAt.start * zoom, width: Math.max(52, dropAt.length * zoom), height: LANE.titles - 4, top: LANE.ruler + LANE.overlay * overlayLanes.length + LANE.video + (dropAt.kind === 'title' ? effectRowCount * LANE.titles : 0) + 2 }}>
                  {formatTime(dropAt.start)}
                </div>
              ) : null}
              {/* Spyda AI's proposed cuts, while you review them. */}
              {page === 'cut' && cutPreview?.length ? cutPreview.map(cut => (
                <div key={`${cut.start}-${cut.end}`} aria-hidden="true" className="pointer-events-none absolute bottom-0 top-0 z-20 border-x border-red-400/70 bg-[repeating-linear-gradient(135deg,rgba(248,113,113,0.28)_0_6px,rgba(248,113,113,0.12)_6px_12px)]" style={{ left: cut.start * zoom, width: Math.max(2, (cut.end - cut.start) * zoom) }} />
              )) : null}
              {/* Ruler: click or drag to move the playhead. It reaches over the space at both ends, so the line is never out of reach. */}
              <div
                className="timeline-ruler sticky top-0 z-20 cursor-pointer touch-none overflow-hidden"
                style={{ height: LANE.ruler, marginLeft: -GUTTER, marginRight: -GUTTER }}
                onPointerDown={event => {
                  const at = (event.clientX - event.currentTarget.getBoundingClientRect().left - GUTTER) / zoom
                  // On or beside the head: pick it up without a jump.
                  const near = Math.abs(at - timeRef.current) * zoom <= (event.pointerType === 'mouse' ? 8 : 24)
                  if (near) scrub(event)
                  else scrub(event, clamp(at, 0, Math.max(end, rulerEnd)))
                }}
              >
              <div className="absolute inset-y-0" style={{ left: GUTTER, right: GUTTER }}>
                {(project.markers ?? []).map(marker => (
                  <button
                    key={marker.id}
                    type="button"
                    onPointerDown={event => scrub(event, marker.t)}
                    onContextMenu={event => { event.preventDefault(); removeMarker(marker.id) }}
                    title={`${marker.label} · ${formatTime(marker.t)} (right-click to remove)`}
                    aria-label={`Go to ${marker.label}`}
                    className="absolute top-0 z-10 h-full -translate-x-1/2 px-1"
                    style={{ left: marker.t * zoom }}
                  >
                    <span className="block h-3 w-2.5 rounded-b-sm" style={{ background: marker.color, clipPath: 'polygon(0 0, 100% 0, 100% 70%, 50% 100%, 0 70%)' }} />
                  </button>
                ))}
                {Array.from({ length: Math.floor(timelineWidth / zoom / step) + 1 }, (_, index) => {
                  const second = index * step
                  return (
                    <span key={index} className="absolute top-1 pl-1.5 font-mono text-[9px] leading-[14px] text-white/40 before:absolute before:left-0 before:top-1/2 before:h-1 before:w-px before:-translate-y-1/2 before:bg-white/25" style={{ left: second * zoom }}>
                      {step < 1 ? formatTime(second) : formatTime(second).replace(/\.0$/, '')}
                    </span>
                  )
                })}
              </div>
              </div>

              {/* Overlay tracks: drawn on top of the main track, highest first. */}
              {overlayLanes.map(track => {
                const lane = track === 2 ? 'v2' as const : 'v3' as const
                const items = overlays.filter(item => (item.clip.track ?? 2) === track)
                return (
                  <div
                    key={track}
                    className={`relative rounded-[10px] ${items.length ? '' : 'bg-white/[0.03] ring-1 ring-inset ring-white/[0.06]'}`}
                    style={{ height: LANE.overlay }}
                    onPointerDown={event => { if (event.target === event.currentTarget) setSelection(null) }}
                    onDragOver={onTrackDragOver(lane)}
                    onDragLeave={event => { if (event.currentTarget === event.target) setDropMarker(null) }}
                    onDrop={onTrackDrop(lane)}
                  >
                    {!items.length ? <p className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[10px] text-muted-foreground">Drop here to put it on top (picture-in-picture, logos, B-roll)</p> : null}
                    {items.map(item => {
                      const info = mediaFor(item.clip)
                      const selected = selection?.kind === 'clip' && selection.id === item.clip.id
                      return (
                        <div
                          key={item.clip.id}
                          onPointerDown={event => {
                            setSelection({ kind: 'clip', id: item.clip.id })
                            const start = item.start
                            dragStart(event, dx => updateClip(item.clip.id, { start: snap(Math.max(0, start + dx), item.clip.id) }, `drag:${item.clip.id}`), `drag:${item.clip.id}`, () => showOnPicture(item.start, item.length))
                          }}
                          className={`group timeline-tile absolute top-[2px] cursor-grab active:cursor-grabbing ${selected ? 'is-selected touch-none' : ''}`}
                          style={{ height: LANE.overlay - 4, left: item.start * zoom, width: Math.max(8, item.length * zoom), backgroundImage: info?.thumbnail ? `url(${info.thumbnail})` : undefined, backgroundSize: 'auto 100%', backgroundRepeat: 'repeat-x', backgroundColor: '#1a1530' }}
                          title={`${info?.name ?? 'Clip'} on V${track}: drag to move, drag the edges to trim`}
                        >
                          <Filmstrip media={info} from={item.clip.in} to={item.clip.out} speed={item.clip.speed} zoom={zoom} height={LANE.overlay - 4} />
                          <span className="timeline-name">{info?.name}</span>
                          <KeyframeMarks clip={item.clip} zoom={zoom} />
                          <span onPointerDown={event => trimOverlay(event, item.clip, 'in')} className="timeline-grip left-0" title="Drag to trim the start" />
                          <span onPointerDown={event => trimOverlay(event, item.clip, 'out')} className="timeline-grip right-0" title="Drag to trim the end" />
                        </div>
                      )
                    })}
                    {dropMarker?.track === lane ? <span className="pointer-events-none absolute inset-y-1 z-20 w-0.5 -translate-x-1/2 rounded bg-[#c9a2ff] shadow-[0_0_10px_#c9a2ff]" style={{ left: dropMarker.x }} /> : null}
                  </div>
                )
              })}

              {/* Video track */}
              <div
                className={`relative rounded-[12px] ${placed.length ? '' : 'bg-white/[0.03] ring-1 ring-inset ring-white/[0.06]'}`}
                style={{ height: LANE.video }}
                onPointerDown={event => { if (event.target === event.currentTarget) setSelection(null) }}
                onDragOver={onTrackDragOver('video')}
                onDragLeave={event => { if (event.currentTarget === event.target) setDropMarker(null) }}
                onDrop={onTrackDrop('video')}
              >
                {!placed.length ? <p className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[10px] text-muted-foreground">Drag video or pictures here, or tap + to import</p> : null}
                {placed.map(item => {
                  const info = mediaFor(item.clip)
                  const selected = selection?.kind === 'clip' && selection.id === item.clip.id
                  const tileWidth = info?.width && info.height ? Math.max(24, (LANE.video - 4) * info.width / info.height) : 100
                  // A transition overlaps two clips; their tiles meet in the middle of it, with a small gap.
                  const lead = (item.transitionIn / 2) * zoom, tail = (item.transitionOut / 2) * zoom
                  const badge = [item.clip.speed !== 1 ? `${item.clip.speed}×` : '', item.clip.effect !== 'none' ? EFFECTS.find(effect => effect.id === item.clip.effect)?.name ?? '' : ''].filter(Boolean).join(' · ')
                  return (
                    <div
                      key={item.clip.id}
                      draggable
                      onDragStart={event => {
                        if (trimming.current) { event.preventDefault(); return }
                        dragIndex.current = item.index
                        event.dataTransfer.setData(CLIP_MIME, item.clip.id)
                        event.dataTransfer.effectAllowed = 'move'
                      }}
                      onDragEnd={() => { dragIndex.current = null; setDropMarker(null) }}
                      onClick={() => setSelection({ kind: 'clip', id: item.clip.id })}
                      title={`${info?.name ?? 'Clip'} · ${formatTime(item.length)}`}
                      className={`group timeline-tile absolute top-[2px] cursor-pointer ${selected ? 'is-selected' : ''}`}
                      style={{ height: LANE.video - 4, left: item.start * zoom + lead + 1.5, width: Math.max(8, item.length * zoom - lead - tail - 3), backgroundImage: info?.thumbnail ? `url(${info.thumbnail})` : undefined, backgroundSize: `${tileWidth}px 100%`, backgroundRepeat: 'repeat-x', backgroundColor: '#1f2a26' }}
                    >
                      <Filmstrip media={info} from={item.clip.in} to={item.clip.out} speed={item.clip.speed} zoom={zoom} height={LANE.video - 4} offset={lead + 1.5} />
                      <span className="timeline-name">{info?.name}</span>
                      {badge ? <span className="pointer-events-none absolute left-1.5 top-1.5 max-w-[calc(100%-12px)] truncate rounded-full bg-black/60 px-1.5 text-[9px] leading-4">{badge}</span> : null}
                      {item.clip.fadeIn ? <span className="pointer-events-none absolute left-0 top-0 h-full bg-gradient-to-r from-black/60 to-transparent" style={{ width: item.clip.fadeIn * zoom }} /> : null}
                      {item.clip.fadeOut ? <span className="pointer-events-none absolute right-0 top-0 h-full bg-gradient-to-l from-black/60 to-transparent" style={{ width: item.clip.fadeOut * zoom }} /> : null}
                      <span className="pointer-events-none absolute inset-y-0" style={{ left: -lead - 1.5 }}><KeyframeMarks clip={item.clip} zoom={zoom} /></span>
                      <span onPointerDown={event => trimClip(event, item.clip, 'in')} className="timeline-grip left-0" title="Drag to trim the start" />
                      <span onPointerDown={event => trimClip(event, item.clip, 'out')} className="timeline-grip right-0" title="Drag to trim the end" />
                    </div>
                  )
                })}
                {/* Transition handles between clips */}
                {placed.slice(0, -1).map(item => (
                  <button
                    key={`t-${item.clip.id}`}
                    type="button"
                    onClick={() => setSelection({ kind: 'transition', id: item.clip.id })}
                    title={`${TRANSITIONS.find(transition => transition.id === item.clip.transition.type)?.name}${item.clip.transition.type !== 'cut' ? ` · ${item.transitionOut.toFixed(2)}s` : ''}`}
                    className={`timeline-join ${selection?.kind === 'transition' && selection.id === item.clip.id ? 'is-selected' : item.clip.transition.type === 'cut' ? '' : 'has-transition'}`}
                    style={{ top: LANE.video / 2 - 12, left: (item.end - item.transitionOut / 2) * zoom }}
                  >
                    <span aria-hidden="true" /><span className="sr-only">Transition</span>
                  </button>
                ))}
                {dropMarker?.track === 'video' ? <span className="pointer-events-none absolute inset-y-1 z-20 w-0.5 -translate-x-1/2 rounded bg-primary shadow-[0_0_10px_#9dfab0]" style={{ left: dropMarker.x }} /> : null}
              </div>

              {/* Effects placed on the timeline */}
              {effectRowCount ? <div className="relative" style={{ height: effectRowCount * LANE.titles }} onPointerDown={event => { if (event.target === event.currentTarget) setSelection(null) }}>
                {(project.effects ?? []).map(item => {
                  const selected = selection?.kind === 'effect' && selection.id === item.id
                  const name = EFFECTS.find(effect => effect.id === item.effect)?.name ?? 'Effect'
                  const { start, duration } = item
                  const place = (next: { start: number; duration: number }, look: number) => { updateEffect(item.id, next, `place:${item.id}`); seek(look) }
                  return (
                    <div
                      key={item.id}
                      onPointerDown={event => {
                        setSelection({ kind: 'effect', id: item.id })
                        dragStart(event, dx => {
                          // Either edge can catch on a cut.
                          const free = start + dx, head = snap(free, item.id, false), tail = snap(free + duration, item.id, false) - duration
                          const at = clamp(head !== free ? head : tail, 0, Math.max(0, end - duration))
                          place({ start: at, duration }, at)
                        }, `place:${item.id}`)
                      }}
                      title={`${name}: drag to move, drag an end to change how long it lasts`}
                      className={`timeline-chip absolute px-2.5 text-[10px] font-semibold [--chip:255,196,107] ${selected ? 'is-selected touch-none' : ''}`}
                      style={{ height: LANE.titles - 4, top: (effectLanes.rows.get(item.id) ?? 0) * LANE.titles + 2, left: start * zoom, width: Math.max(16, duration * zoom) }}
                    >
                      <span onPointerDown={event => { setSelection({ kind: 'effect', id: item.id }); dragStart(event, dx => { const at = clamp(snap(start + dx, item.id, false), 0, start + duration - EFFECT_MIN); place({ start: at, duration: start + duration - at }, at) }, `place:${item.id}`) }} className="timeline-grip left-0" />
                      <span className="truncate">{name}</span>
                      <span onPointerDown={event => { setSelection({ kind: 'effect', id: item.id }); dragStart(event, dx => { const to = clamp(snap(start + duration + dx, item.id, false), start + EFFECT_MIN, Math.max(end, start + EFFECT_MIN)); place({ start, duration: to - start }, to - 0.04) }, `place:${item.id}`) }} className="timeline-grip right-0" />
                    </div>
                  )
                })}
              </div> : null}

              {/* Titles */}
              {showTitles ? <div className="relative" style={{ height: titleRowCount * LANE.titles }} onPointerDown={event => { if (event.target === event.currentTarget) setSelection(null) }}>
                {project.titles.map(title => {
                  const selected = selection?.kind === 'title' && selection.id === title.id
                  return (
                    <div
                      key={title.id}
                      onPointerDown={event => {
                        setSelection({ kind: 'title', id: title.id })
                        const start = title.start
                        dragStart(event, dx => updateTitle(title.id, { start: snap(Math.max(0, start + dx), title.id) }, `drag:${title.id}`), `drag:${title.id}`, () => showOnPicture(title.start, title.duration))
                      }}
                      title={`${title.text.split('\n')[0]}: drag to move, drag the end to change its length`}
                      className={`timeline-chip absolute px-2.5 text-[10px] font-semibold [--chip:124,199,255] ${selected ? 'is-selected touch-none' : ''}`}
                      style={{ height: LANE.titles - 4, top: (titleLanes.rows.get(title.id) ?? 0) * LANE.titles + 2, left: title.start * zoom, width: Math.max(16, title.duration * zoom) }}
                    >
                      <span className="truncate">{title.text.split('\n')[0]}</span>
                      <span onPointerDown={event => { const duration = title.duration; dragStart(event, dx => updateTitle(title.id, { duration: Math.max(0.5, snap(title.start + duration + dx, title.id) - title.start) }, `len:${title.id}`), `len:${title.id}`) }} className="timeline-grip right-0" />
                    </div>
                  )
                })}
              </div> : null}

              {soundLanes.map(lane => {
                const items = project.audio.filter(track => (track.lane ?? 'music') === lane)
                const tint = lane === 'music' ? '201,162,255' : lane === 'voice' ? '105,245,138' : '255,125,156'
                const height = soundHeight(lane) - 4
                return (
                  <div
                    key={lane}
                    className={`relative rounded-[10px] ${items.length ? '' : 'bg-white/[0.03] ring-1 ring-inset ring-white/[0.06]'}`}
                    style={{ height: soundHeight(lane) }}
                    onPointerDown={event => { if (event.target === event.currentTarget) setSelection(null) }}
                    onDragOver={onTrackDragOver(lane)}
                    onDragLeave={event => { if (event.currentTarget === event.target) setDropMarker(null) }}
                    onDrop={onTrackDrop(lane)}
                  >
                    {!items.length ? <p className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-[10px] text-muted-foreground">{lane === 'music' ? 'Drop music here' : lane === 'voice' ? 'Drop a voice-over here: music gets quieter under it' : 'Drop sound effects here'}</p> : null}
                    {items.map(track => {
                      const info = media.find(item => item.id === track.mediaId)
                      const selected = selection?.kind === 'audio' && selection.id === track.id
                      const width = Math.max(lane === 'sfx' ? 26 : 16, (track.out - track.in) * zoom)
                      return (
                        <div
                          key={track.id}
                          onPointerDown={event => {
                            setSelection({ kind: 'audio', id: track.id })
                            const start = track.start
                            dragStart(event, dx => updateAudio(track.id, { start: snap(Math.max(0, start + dx), track.id) }, `drag:${track.id}`), `drag:${track.id}`)
                          }}
                          className={`group timeline-chip absolute top-[2px] text-[10px] font-medium ${lane === 'sfx' ? 'justify-center gap-1 px-1.5' : ''} ${selected ? 'is-selected touch-none' : ''}`}
                          style={{ left: track.start * zoom, width, height, ['--chip' as string]: tint }}
                          title={`${info?.name ?? 'Audio'} · select it and press S to split at the playhead`}
                        >
                          {lane === 'sfx' ? <><PulseGlyph />{width > 84 ? <span className="truncate">{info?.name}</span> : null}</> : <><Waveform media={info} from={track.in} to={track.out} width={width - 2} height={height - 2} color={`rgba(${tint},0.85)`} /><span className="timeline-name">{info?.name}</span></>}
                          <span onPointerDown={event => trimAudio(event, track, 'in')} className="timeline-grip left-0" title="Drag to trim the start" />
                          <span onPointerDown={event => trimAudio(event, track, 'out')} className="timeline-grip right-0" title="Drag to trim the end" />
                        </div>
                      )
                    })}
                    {dropMarker?.track === lane ? <span className="pointer-events-none absolute inset-y-1 z-20 w-0.5 -translate-x-1/2 rounded shadow-[0_0_10px_currentColor]" style={{ left: dropMarker.x, background: `rgb(${tint})`, color: `rgb(${tint})` }} /> : null}
                  </div>
                )
              })}

              {/* Playhead */}
              <div ref={playheadRef} className={`timeline-playhead ${carrying || dropAt || dropMarker ? 'is-passive' : ''}`} style={{ height: lanesHeight, transform: `translateX(${time * zoom}px)` }}>
                <span />
                <div onPointerDown={grabPlayhead} title="Drag to move through your video" className="timeline-playhead-grab" style={{ top: `calc(${LANE.ruler}px + var(--down, 0px))` }} />
              </div>
            </div>
            </div>
          </div>
          <TrackScroll scroller={scrollerRef} top={LANE.ruler} bottom={zoomState.fit ? 2 : LANE.foot} content={lanesHeight} />
          {zoomState.fit ? null : <TimelineScrubber scroller={scrollerRef} view={viewWidth} content={timelineWidth + GUTTER * 2} lane={timelineWidth} zoom={zoom} time={time} placed={placed} music={project.audio} />}
          </div>
        </div>
      </div>
      {page === 'color' ? (() => {
        const clip = selectedClip && selection?.kind === 'clip' ? selectedClip : null
        const color = withColor(clip?.color)
        return (
          <div className="studio-bottom mac-timeline flex shrink-0 flex-col overflow-y-auto" style={{ height: bottomHeight(248) }}>
            <div className="flex h-[52px] shrink-0 items-center gap-1.5 overflow-x-auto px-3" role="listbox" aria-label="Clips to grade">
              {allClips.map((item, index) => {
                const thumb = mediaFor(item.clip)?.thumbnail
                const active = clip?.id === item.clip.id
                return (
                  <button
                    key={item.clip.id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => { setSelection({ kind: 'clip', id: item.clip.id }); seek(Math.min(item.end - 0.05, item.start + item.length / 2)) }}
                    title={`${mediaFor(item.clip)?.name ?? 'Clip'} · ${formatTime(item.start)}`}
                    className={`relative shrink-0 overflow-hidden rounded-[10px] border-2 ${active ? 'border-primary' : 'border-transparent hover:border-white/25'}`}
                  >
                    {thumb ? <img src={thumb} alt="" className="h-[44px] w-[78px] bg-black object-cover" /> : <span className="block h-[44px] w-[78px] bg-white/[0.05]" />}
                    <span className="absolute left-1 top-0.5 font-mono text-[8px] text-white/80 drop-shadow">{item.clip.track ? `V${item.clip.track}` : String(index + 1).padStart(2, '0')}</span>
                    {isGraded(item.clip) ? <span className="absolute bottom-0.5 right-1 h-1.5 w-1.5 rounded-full bg-primary" title="Graded" /> : null}
                  </button>
                )
              })}
              {!allClips.length ? <p className="text-[11px] text-muted-foreground">No clips yet.</p> : null}
            </div>
            {clip ? (
              <div className="studio-wheels flex shrink-0 items-start gap-6 overflow-x-auto px-4 pb-3 pt-1.5">
                <ColorWheel label="Shadows" hint="The dark parts of the picture" value={color.lift} onChange={(lift, key) => setColor(clip, { lift }, `${key}:${clip.id}`)} onReset={() => setColor(clip, { lift: { ...NEUTRAL_WHEEL } })} />
                <ColorWheel label="Midtones" hint="Skin, sky and most of the picture" value={color.gamma} onChange={(gamma, key) => setColor(clip, { gamma }, `${key}:${clip.id}`)} onReset={() => setColor(clip, { gamma: { ...NEUTRAL_WHEEL } })} />
                <ColorWheel label="Highlights" hint="The bright parts of the picture" value={color.gain} onChange={(gain, key) => setColor(clip, { gain }, `${key}:${clip.id}`)} onReset={() => setColor(clip, { gain: { ...NEUTRAL_WHEEL } })} />
                <span className="mx-1 h-[150px] w-px shrink-0 self-center bg-white/[0.06]" />
                <CurvesEditor curves={color.curves} onChange={(curves, key) => setColor(clip, { curves }, `${key}:${clip.id}`)} />
              </div>
            ) : <p className="p-4 text-[12px] text-muted-foreground">Pick a clip above to grade it.</p>}
          </div>
        )
      })() : null}
      </div>
      <PageBar page={page} onChange={goToPage} />
    </main>
  )
}

/**
 * `/video` shows your video projects; `/video?project=<id>` edits one of them, and
 * the editor starts afresh whenever you switch. `?new=<size>` starts a project that
 * size, `?still=` adds a design to the last project and `?open=` unpacks a bought one.
 */
export default function VideoEditor() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const asked = params.get('project')
  const adding = params.has('open') || params.has('still')
  const size = params.get('new')
  /** The project a link brings something to, settled once per link. */
  const [target, setTarget] = useState<string | null>(null)
  useEffect(() => {
    if (adding) {
      const current = currentVideoProjectId()
      if (!params.has('open') && current && readVideoProject(current)) { setTarget(current); return }
      const fresh = blankVideoProject(params.has('open') ? 'Marketplace project' : 'Untitled video')
      saveVideoProject(fresh)
      setCurrentVideoProject(fresh.id)
      setTarget(fresh.id)
    } else if (size) {
      navigate(videoPath(startVideoProject(FORMATS.find(item => item.id === size))), { replace: true })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adding, size])
  const projectId = adding ? target : asked && readVideoProject(asked) ? asked : null
  useEffect(() => { if (projectId) setCurrentVideoProject(projectId) }, [projectId])
  const open = (id: string) => navigate(videoPath(id))
  if (projectId) return <VideoStudio key={projectId} projectId={projectId} onOpenProject={open} onNewProject={() => open(startVideoProject())} />
  if (adding || size) return null
  return <VideoHome onOpen={open} onNew={() => open(startVideoProject())} />
}
