import { makeTitle, type Title } from './timeline'
import type { Word } from './cut-ai'

export type Cue = { start: number; end: number; text: string; translation?: string; speaker?: string; wordStarts?: number[] }
export type CaptionMode = 'plain' | 'highlight' | 'reveal'
const tokens = (text: string) => text.match(/\S+/gu) ?? []
const normal = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const ms = (time: number) => Math.round(time * 1000)

export function timedCues(cues: Cue[], words: Word[]): Cue[] {
  // Fractions survive moves and retiming. Match words in order, ignoring punctuation and skipped fillers.
  let first = 0
  return cues.map(cue => {
    while (first < words.length && words[first].end <= cue.start) first++
    let pos = first
    const wordStarts: number[] = []
    for (const token of tokens(cue.text)) {
      while (pos < words.length && words[pos].start < cue.end && normal(words[pos].word) !== normal(token)) pos++
      if (pos >= words.length || words[pos].start >= cue.end) return cue
      wordStarts.push(Math.max(0, (words[pos++].start - cue.start) / (cue.end - cue.start)))
    }
    return { ...cue, wordStarts }
  })
}

export function activeWord(title: Title, time: number) {
  const count = tokens(title.text).length
  const local = (time - title.start) / title.duration
  if (!count || local < 0 || local >= 1) return -1
  if (title.wordStarts?.length === count) {
    let i = 0
    while (i + 1 < count && title.wordStarts[i + 1] <= local + 1e-7) i++
    return i
  }
  return Math.floor(local * count)
}

export function makeCaption(cue: Cue, width: number, height: number): Title {
  const tall = height > width
  return {
    ...makeTitle(cue.start, width, height), text: cue.text, duration: cue.end - cue.start, caption: true,
    size: tall ? 0.034 : 0.055, y: tall ? 0.72 : 0.82, background: true, backgroundColor: '#000000',
    animation: 'fade', shadow: false, maxWidth: 0.86, speaker: cue.speaker, translation: cue.translation,
    wordStarts: cue.wordStarts, captionMode: 'highlight', accent: '#9dfab0',
  }
}

function timestamp(value: string) {
  const match = /^(?:(\d+):)?([0-5]\d):([0-5]\d)[.,](\d{3})$/.exec(value)
  if (!match) throw new Error('Invalid subtitle time. Use HH:MM:SS,mmm or MM:SS.mmm.')
  return Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]) + Number(match[4]) / 1000
}

export function parseSubtitles(raw: string): Cue[] {
  const blocks = raw.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim().split(/\n[ \t]*\n+/)
  const cues: Cue[] = []
  for (const block of blocks) {
    const lines = block.split('\n')
    if (/^(WEBVTT|STYLE|REGION|NOTE)(\s|$)/.test(lines[0])) continue
    if (!lines[0].includes('-->')) lines.shift()
    const times = lines.shift()?.trim().split(/\s+-->\s+/)
    if (times?.length !== 2 || lines.some(line => line.includes('-->'))) throw new Error('Check the subtitle file for missing times or blank lines.')
    const start = timestamp(times[0]), end = timestamp(times[1].split(/\s/)[0])
    const text = lines.join('\n').replace(/<\/?(?:b|i|u|v|c)(?:[ .][^>]*)?>/gi, '').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&').trim()
    if (!text || end <= start || !Number.isFinite(end)) throw new Error('Each caption needs words and a positive duration.')
    cues.push({ start, end, text })
  }
  if (!cues.length) throw new Error('No captions found in this file.')
  cues.sort((a,b) => a.start - b.start)
  if (cues.some((cue,i) => i && ms(cue.start) < ms(cues[i-1].end))) throw new Error('This file contains overlapping captions. Separate them before importing.')
  return cues
}

export function subtitleTime(value: number, format: 'srt' | 'vtt' = 'vtt') {
  const n = ms(value)
  return [Math.floor(n/3600000), Math.floor(n/60000)%60, Math.floor(n/1000)%60].map(x => String(x).padStart(2,'0')).join(':')
    + (format === 'srt' ? ',' : '.') + String(n%1000).padStart(3,'0')
}

export function subtitles(titles: Title[], format: 'srt' | 'vtt') {
  const cues = titles.filter(t => t.caption).sort((a,b) => a.start-b.start)
  return (format === 'vtt' ? 'WEBVTT\n\n' : '') + cues.map((t,i) => {
    const text = ((t.speaker?.trim() ? t.speaker.trim() + ': ' : '') + t.text.trim() + (t.translation?.trim() ? '\n' + t.translation.trim() : ''))
      .replace(/\n\s*\n/g,'\n').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    return (i+1) + '\n' + subtitleTime(t.start, format) + ' --> ' + subtitleTime(t.start + t.duration, format) + '\n' + text
  }).join('\n\n') + '\n'
}
