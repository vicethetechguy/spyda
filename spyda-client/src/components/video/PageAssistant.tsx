import SpydaAiChat, { type AssistResult } from './SpydaAiPanel'
import {
  ASSIST_CREDITS, FORMAT_LABEL, QUALITY_LABEL, applyColorPlan, applyMediaPlan, applyMixerPlan, applySoundPlan, colorChanges, colorContext, colorStillTimes,
  exportChanges, exportContext, mediaChanges, mediaContext, mediaFrames, mixerChanges, mixerContext, mixerStillTimes, requestAssist, soundChanges, soundContext,
  type ExportPlan,
} from '../../lib/video/assist'
import { layout, type MediaItem, type VideoProject } from '../../lib/video/timeline'

/**
 * Spyda AI on the Color, Sound, Export, Media and Mixer pages (Photo has its
 * own, inside the Photo page, because the photo's edit lives there). Each
 * page tells Claude what it has, gets back a plan in its own settings, shows
 * the changes and applies them on Apply; Undo puts back exactly what the
 * plan changed.
 */

export type AssistantPage = 'color' | 'sound' | 'export' | 'media' | 'mixer'
type History = Array<{ role: 'user' | 'assistant'; text: string }>

const wallet = (billing?: { walletBalance: number }) => {
  if (billing) window.dispatchEvent(new CustomEvent('spyda:wallet', { detail: { balance: billing.walletBalance } }))
}

export default function PageAssistant(props: {
  page: AssistantPage
  project: VideoProject
  media: MediaItem[]
  usage: Map<string, number>
  folders: string[]
  exportSettings: { format: ExportPlan['format']; fps: number; quality: ExportPlan['quality'] }
  captureStills: (times: number[]) => Promise<Array<{ t: number; image: string }>>
  change: (update: (current: VideoProject) => VideoProject) => void
  /** The project as it is now (for undo, which may run after other edits). */
  current: () => VideoProject
  onExportSettings: (settings: { format: ExportPlan['format']; fps: number; quality: ExportPlan['quality'] }) => void
  onMediaChange: (media: MediaItem[], folders: string[]) => void
  currentMedia: () => { media: MediaItem[]; folders: string[] }
  onAddToTimeline: (items: MediaItem[]) => void
  onFound: (item: MediaItem) => void
  onClose: () => void
}) {
  const { page, project, media, onClose } = props
  const clips = project.clips.length
  const overlays = project.overlays?.length ?? 0

  const stills = async (times: Array<{ t: number; label: string }>) => {
    const shots = await props.captureStills(times.map(item => item.t))
    return shots.map((shot, index) => ({ label: `${times[index]?.label ?? 'Still'}:`, image: shot.image }))
  }

  /* ── per page ─────────────────────────────────────────────────── */

  const color = {
    subtitle: 'Grades your clips from a description',
    intro: 'What look do you want?',
    placeholder: 'Describe the look, e.g. “warm cinematic, soft contrast”',
    blocked: clips ? null : 'Put a clip on the timeline first. Spyda AI grades the clips on the main track.',
    steps: ['Looking at your shots', 'Claude Opus 5.5 is grading', 'Writing the changes'],
    suggestions: [
      { label: 'Warm cinematic look', request: 'Give the whole edit a warm cinematic look: gentle contrast, slightly lower saturation, teal shadows and warm highlights.' },
      { label: 'Fix exposure and white balance', request: 'Correct the exposure and white balance of every clip so they look natural and consistent. No creative look.' },
      { label: 'Match all the shots', request: 'Make every clip match: grade each one so the colour, brightness and contrast look the same across the edit.' },
      { label: 'Moody black and white', request: 'Make it a moody black and white: strong contrast, deep shadows and a soft vignette.' },
    ],
    run: async (request: string, history: History, step: (index: number) => void): Promise<AssistResult> => {
      const frames = await stills(colorStillTimes(project))
      step(1)
      const { plan, billing } = await requestAssist({ page: 'color', request, history, frames, context: colorContext(project, media), limits: { clips } })
      wallet(billing)
      step(2)
      const ids = project.clips.map(clip => clip.id)
      return {
        summary: plan.summary,
        changes: colorChanges(plan, clips),
        applyLabel: 'Apply the grade',
        apply: () => {
          const before = new Map(props.current().clips.map(clip => [clip.id, { grade: clip.grade, color: clip.color }]))
          props.change(current => {
            // Clip numbers are the clips as they were when asked; follow them by id.
            const order = current.clips.map(clip => ids.indexOf(clip.id))
            const remapped = { ...plan, looks: plan.looks.map(look => ({ ...look, clips: look.clips.map(index => order.indexOf(index)).filter(index => index >= 0) })) }
            return applyColorPlan(current, remapped)
          })
          return () => props.change(current => ({ ...current, clips: current.clips.map(clip => (before.has(clip.id) ? { ...clip, ...before.get(clip.id)! } : clip)) }))
        },
      }
    },
  }

  const sound = {
    subtitle: 'Mixes voice, music and effects for you',
    intro: 'How should it sound?',
    placeholder: 'e.g. “clean my voice, music under speech”',
    blocked: clips || project.audio.length ? null : 'Add a clip with sound, music or a voice-over first.',
    steps: ['Listening to your tracks', 'Claude Opus 5.5 is mixing', 'Writing the changes'],
    suggestions: [
      { label: 'Clean voice, music under speech', request: 'Make the speech clear: clean up the voice, keep it at full level, and put the music underneath it with ducking so it dips while someone talks.' },
      { label: 'Balance every track', request: 'Balance all the tracks into a clean, even mix with the limiter on.' },
      { label: 'Louder, punchier music', request: 'Make the music louder and punchier, but keep any speech easy to understand.' },
      { label: 'Mute the clip sound', request: 'Mute the original sound of the video clips; keep the music, voice-overs and effects.' },
    ],
    run: async (request: string, history: History, step: (index: number) => void): Promise<AssistResult> => {
      step(1)
      const { plan, billing } = await requestAssist({ page: 'sound', request, history, frames: [], context: soundContext(project, media) })
      wallet(billing)
      step(2)
      return {
        summary: plan.summary,
        changes: soundChanges(plan, project),
        applyLabel: 'Apply the mix',
        apply: () => {
          const before = props.current()
          props.change(current => applySoundPlan(current, plan))
          return () => props.change(current => ({ ...current, sound: before.sound, duck: before.duck }))
        },
      }
    },
  }

  const exportPage = {
    subtitle: 'Picks the best settings for where you post',
    intro: 'Where will you post it?',
    placeholder: 'e.g. “best settings for TikTok”',
    blocked: null,
    steps: ['Reading your edit', 'Claude Opus 5.5 is choosing', 'Writing the changes'],
    suggestions: [
      { label: 'Best for TikTok and Reels', request: 'Pick the best export settings for TikTok, Instagram Reels and YouTube Shorts.' },
      { label: 'Best for YouTube', request: 'Pick the best export settings for a YouTube video.' },
      { label: 'Instagram feed post', request: 'Pick the best export settings for an Instagram or Facebook feed post.' },
      { label: 'Smallest file that still looks good', request: 'Pick settings for the smallest file that still looks good, for sending in a chat.' },
    ],
    run: async (request: string, history: History, step: (index: number) => void): Promise<AssistResult> => {
      step(1)
      const settings = props.exportSettings
      const { plan, billing } = await requestAssist({ page: 'export', request, history, frames: [], context: exportContext({ ...settings, length: layout(project.clips).total, clips }) })
      wallet(billing)
      step(2)
      const changes = exportChanges(plan, settings)
      return {
        summary: plan.summary,
        changes: changes.length ? changes : [`Keep ${FORMAT_LABEL[plan.format]}, ${plan.fps} fps, ${QUALITY_LABEL[plan.quality].toLowerCase()}`],
        applyLabel: changes.length ? 'Use these settings' : undefined,
        apply: changes.length ? () => {
          const before = props.exportSettings
          props.onExportSettings({ format: plan.format, fps: plan.fps, quality: plan.quality })
          return () => props.onExportSettings(before)
        } : undefined,
      }
    },
  }

  const mediaPage = {
    subtitle: 'Finds, sorts and stars your files',
    intro: 'What should Spyda AI do with your media?',
    placeholder: 'e.g. “find my B-roll”, “sort into folders”',
    blocked: media.some(item => !item.sfx) ? null : 'Import some files first. Spyda AI works with the media in this project.',
    steps: ['Looking through your files', 'Claude Opus 5.5 is sorting', 'Writing the changes'],
    suggestions: [
      { label: 'Find my B-roll', request: 'Find the B-roll: the clips and pictures that are not someone talking to camera. List them in found.' },
      { label: 'Sort into folders', request: 'Sort every file into a few sensible folders (for example Talking, B-roll, Photos, Music).' },
      { label: 'Star the best shots', request: 'Star the strongest shots: the clips and photos most worth using.' },
      { label: 'What have I not used yet?', request: 'Which files have I not used in the edit yet? List them in found.' },
    ],
    run: async (request: string, history: History, step: (index: number) => void): Promise<AssistResult> => {
      step(1)
      const own = media.filter(item => !item.sfx)
      const { plan, billing } = await requestAssist({ page: 'media', request, history, frames: mediaFrames(own), context: mediaContext(own, props.usage, props.folders), limits: { mediaIds: own.map(item => item.id) } })
      wallet(billing)
      step(2)
      const changes = mediaChanges(plan, own)
      const found = plan.found.map(id => own.find(item => item.id === id)).filter(Boolean) as MediaItem[]
      return {
        summary: plan.summary,
        changes,
        found: found.map(item => ({ id: item.id, name: item.name, thumbnail: item.thumbnail })),
        applyLabel: 'Apply',
        apply: changes.length ? () => {
          const { media: was, folders: wasFolders } = props.currentMedia()
          const next = applyMediaPlan(was, wasFolders, plan)
          props.onMediaChange(next.media, next.folders)
          if (plan.add_to_timeline.length) props.onAddToTimeline(plan.add_to_timeline.map(id => was.find(item => item.id === id)).filter(Boolean) as MediaItem[])
          if (!plan.folders.length && !plan.favourites.length) return
          const before = new Map(was.map(item => [item.id, { folder: item.folder, favourite: item.favourite }]))
          return () => {
            const now = props.currentMedia()
            props.onMediaChange(now.media.map(item => (before.has(item.id) ? { ...item, ...before.get(item.id)! } : item)), wasFolders)
          }
        } : undefined,
      }
    },
  }

  const mixer = {
    subtitle: 'Green screen, blends and picture-in-picture',
    intro: 'How should the layers sit?',
    placeholder: 'e.g. “green-screen this clip”',
    blocked: overlays ? null : 'Put a clip on a track above the main one (V2 or V3) first. The Mixer works on those layers.',
    steps: ['Looking at your layers', 'Claude Opus 5.5 is mixing the layers', 'Writing the changes'],
    suggestions: [
      { label: 'Green-screen the overlay', request: 'Remove the green screen behind the overlay clip so only the person shows over the main video.' },
      { label: 'Picture-in-picture, bottom right', request: 'Make the overlay a small picture-in-picture in the bottom-right corner with rounded corners and a soft shadow; let it pop in and fade out.' },
      { label: 'Blend as a light overlay', request: 'Blend the overlay softly over the video (screen blend, lower opacity), like a light-leak or texture.' },
      { label: 'Smooth entrances', request: 'Give every overlay a smooth entrance and exit.' },
    ],
    run: async (request: string, history: History, step: (index: number) => void): Promise<AssistResult> => {
      const frames = await stills(mixerStillTimes(project))
      step(1)
      const { plan, billing } = await requestAssist({ page: 'mixer', request, history, frames, context: mixerContext(project, media), limits: { overlays } })
      wallet(billing)
      step(2)
      return {
        summary: plan.summary,
        changes: mixerChanges(plan, project, media),
        applyLabel: 'Apply to the layers',
        apply: () => {
          const before = new Map((props.current().overlays ?? []).map(clip => [clip.id, { opacity: clip.opacity, mix: clip.mix, style: clip.style, enter: clip.enter, exit: clip.exit, transform: clip.transform }]))
          props.change(current => applyMixerPlan(current, plan))
          return () => props.change(current => ({ ...current, overlays: (current.overlays ?? []).map(clip => (before.has(clip.id) ? { ...clip, ...before.get(clip.id)! } : clip)) }))
        },
      }
    },
  }

  const config = { color, sound, export: exportPage, media: mediaPage, mixer }[page]
  return (
    <SpydaAiChat
      key={page}
      page={page === 'export' ? 'Export' : page[0].toUpperCase() + page.slice(1)}
      subtitle={config.subtitle}
      intro={config.intro}
      placeholder={config.placeholder}
      suggestions={config.suggestions}
      steps={config.steps}
      blocked={config.blocked}
      credits={ASSIST_CREDITS}
      run={config.run}
      onFound={id => { const item = media.find(entry => entry.id === id); if (item) props.onFound(item) }}
      onClose={onClose}
    />
  )
}
