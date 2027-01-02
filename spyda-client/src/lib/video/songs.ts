/**
 * Spyda's music library: Kevin MacLeod's catalogue (incompetech.com), shared
 * under Creative Commons Attribution 4.0. Anyone may use and share the songs,
 * also commercially, as long as the credit goes along; `songCredit` is his
 * own wording. The list ships with the app; a song is only fetched when played
 * or added, through /music-files (see vercel.json), so it can be mixed and exported.
 */
export type Song = { title: string; file: string; seconds: number; genre: string; moods: string[]; instruments: string }
type Row = [title: string, file: string, seconds: number, genre: string, moods: string[], instruments: string]

let loaded: Promise<Song[]> | null = null
export function loadSongs(): Promise<Song[]> {
  loaded ??= import('../../data/songs.json').then(data => (data.default as unknown as Row[]).map(([title, file, seconds, genre, moods, instruments]) => ({ title, file, seconds, genre, moods, instruments })))
  loaded.catch(() => { loaded = null })
  return loaded
}

export const songUrl = (song: Pick<Song, 'file'>) => `/music-files/${encodeURIComponent(song.file)}`
export const songCredit = (title: string) => `"${title}" Kevin MacLeod (incompetech.com)\nLicensed under Creative Commons: By Attribution 4.0\nhttps://creativecommons.org/licenses/by/4.0/`

/** Fetches a song, telling how much has arrived (0 to 1). */
export async function fetchSong(song: Song, progress: (share: number) => void): Promise<File> {
  // Asked for as a range, the song comes uncompressed and with its size, which the percentage needs.
  const response = await fetch(songUrl(song), { headers: { Range: 'bytes=0-' } })
  if (!response.ok || !response.body || /text\/html/.test(response.headers.get('content-type') ?? '')) throw new Error('The song did not arrive.')
  const size = Number(response.headers.get('content-length')) || 0
  const parts: BlobPart[] = []
  let got = 0
  for (const reader = response.body.getReader(); ;) {
    const { done, value } = await reader.read()
    if (done) break
    parts.push(value as Uint8Array<ArrayBuffer>)
    got += value.length
    if (size) progress(Math.min(1, got / size))
  }
  return new File(parts, `${song.title}.mp3`, { type: 'audio/mpeg' })
}

const mood = (...names: string[]) => (song: Song) => names.some(name => song.moods.includes(name))
const genre = (...names: string[]) => (song: Song) => names.includes(song.genre)
export const SONG_GROUPS: Array<{ id: string; name: string; test: (song: Song) => boolean }> = [
  { id: 'happy', name: 'Happy', test: mood('Bright', 'Uplifting') },
  { id: 'calm', name: 'Calm', test: mood('Calming', 'Relaxed') },
  { id: 'groovy', name: 'Groovy', test: mood('Grooving') },
  { id: 'funny', name: 'Funny', test: mood('Humorous') },
  { id: 'epic', name: 'Epic', test: mood('Epic') },
  { id: 'action', name: 'Action', test: mood('Action', 'Aggressive') },
  { id: 'suspense', name: 'Suspense', test: mood('Suspenseful', 'Mysterious') },
  { id: 'sad', name: 'Sad', test: mood('Somber') },
  { id: 'dreamy', name: 'Dreamy', test: mood('Mystical') },
  { id: 'scary', name: 'Scary', test: song => mood('Eerie', 'Unnerving')(song) || song.genre === 'Horror' },
  { id: 'electronic', name: 'Electronic', test: genre('Electronic', 'Disco') },
  { id: 'jazz', name: 'Jazz', test: genre('Jazz') },
  { id: 'funk', name: 'Funk & pop', test: genre('Funk', 'Pop') },
  { id: 'rock', name: 'Rock', test: genre('Rock') },
  { id: 'classical', name: 'Classical', test: genre('Classical') },
  { id: 'latin', name: 'Latin', test: genre('Latin') },
  { id: 'world', name: 'World', test: genre('World', 'Reggae') },
  { id: 'holiday', name: 'Holiday', test: genre('Holiday') },
  { id: 'short', name: 'Under 1 min', test: song => song.seconds < 60 },
]

/** Songs in a group whose title, mood, genre or instruments have every word typed. */
export function findSongs(songs: Song[], group: string, query: string) {
  const test = SONG_GROUPS.find(item => item.id === group)?.test
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  return songs.filter(song => {
    if (test && !test(song)) return false
    if (!words.length) return true
    const text = `${song.title} ${song.genre} ${song.moods.join(' ')} ${song.instruments} ${SONG_GROUPS.filter(item => item.test(song)).map(item => item.name).join(' ')}`.toLowerCase()
    return words.every(word => text.includes(word))
  })
}

/** Where a new song goes: under the whole video when there is no music yet, else at the playhead; cut to the video's end with a soft ending. */
export function songPlacement(duration: number, end: number, time: number, hasMusic: boolean) {
  const start = hasMusic ? Math.max(0, time) : 0
  const room = end - start
  const out = room > 1 ? Math.min(duration, room) : duration
  return { start, out, fadeOut: out < duration - 0.05 ? Math.min(1.5, out / 3) : 0 }
}

/** The credits of the songs in the edit, each once, ready to paste under the video. */
export function musicCredits(audio: Array<{ mediaId: string }>, media: Array<{ id: string; credit?: string }>) {
  const used = new Set(audio.map(item => item.mediaId))
  return [...new Set(media.filter(item => item.credit && used.has(item.id)).map(item => item.credit!))]
}
