import { describe, expect, it } from 'vitest'
import { activeWord, makeCaption, parseSubtitles, subtitles, timedCues } from './captions'
import { soundKey, speechClips } from './cut-ai'
import { makeClip, makeTitle, titleFrame, type VideoProject } from './timeline'

describe('caption timing', () => {
  it('uses actual speech timing even when fillers are omitted and lines are retimed', () => {
    const [cue] = timedCues([{ text: 'Hello, Ben!', start: 3, end: 5 }], [
      { word: 'hello', start: 3, end: 3.2 }, { word: 'um', start: 3.25, end: 3.5 }, { word: 'Ben', start: 4.5, end: 5 },
    ])
    expect(cue.wordStarts).toEqual([0, 0.75])
    const t = { ...makeCaption(cue, 1080, 1920), start: 5, duration: 4 }
    expect(activeWord(t, 7.99)).toBe(0)
    expect(activeWord(t, 8)).toBe(1)
    expect(activeWord(t, 9)).toBe(-1)
    expect(titleFrame(t, 5)?.opacity).toBe(1)
    expect(titleFrame(t, 9)?.opacity).toBe(0)
  })

  it('estimates words when transcript alignment is unavailable', () => {
    const [cue] = timedCues([{ text: 'Ready set go', start: 0, end: 3 }], [])
    expect(activeWord(makeCaption(cue, 1920, 1080), 2.1)).toBe(2)
  })

  it('keeps the narration offset and excludes sound effects and music', () => {
    const audio = { id: 'a', mediaId: 'narration', start: 3, in: 1, out: 7, volume: 0.8, fadeIn: 0, fadeOut: 0 }
    const project: VideoProject = { width: 1920, height: 1080, titles: [],
      clips: [makeClip({ id: 'vid', name: 'video', kind: 'video', url: '', width: 1280, height: 720, duration: 5, thumbnail: null })],
      audio: [{ ...audio, lane: 'voice' }, { ...audio, lane: 'sfx' }, { ...audio, lane: 'music' }] }
    expect(speechClips(project, 'voice')).toMatchObject({ total: 9, placed: [{ start: 3, clip: { in: 1, out: 7 } }] })
    expect(speechClips(project, 'both').placed).toHaveLength(2)
    expect(speechClips(project, 'video').total).toBe(5)
    expect(soundKey(project, 'voice')).not.toBe(soundKey(project, 'video'))
    expect(soundKey(project, 'voice')).not.toBe(soundKey({ ...project, audio: [] }, 'voice'))
  })
})

describe('subtitle files', () => {
  it.each(['srt','vtt'] as const)('round-trips multiline %s cues with Unicode text and hour offsets', format => {
    const cue = { start: 3611.125, end: 3613.9, text: 'Ndewo & hello!\nHow are you?' }
    const title = makeCaption(cue, 1920, 1080)
    const file = subtitles([makeTitle(0, 1920, 1080), title], format)
    expect(parseSubtitles('\uFEFF' + file.replace(/\n/g, '\r\n'))).toEqual([cue])
  })
  it('exports names and translations and accepts WebVTT settings', () => {
    const [cue] = parseSubtitles('WEBVTT\n\nline-1\n00:00.000 --> 00:01.200 align:center\nHello')
    const caption = makeCaption({ ...cue, speaker: 'Ada', translation: 'Bonjour' }, 1920, 1080)
    expect(subtitles([caption], 'srt')).toContain('Ada: Hello\nBonjour')
  })
  it.each(['', '1\n00:00.000 --> 00:00.000\nHi', 'WEBVTT\n\n00:00.000 --> 00:03.000\nA\n\n00:02.000 --> 00:04.000\nB'])('rejects invalid or overlapping lines', text => {
    expect(() => parseSubtitles(text)).toThrow()
  })
})
