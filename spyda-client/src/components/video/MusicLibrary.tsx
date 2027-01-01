import { useEffect, useMemo, useRef, useState } from 'react'
import { SONG_GROUPS, findSongs, loadSongs, songUrl, type Song } from '../../lib/video/songs'
import { Check, ExternalLink, Loader2, Pause, Play, Plus, Search, Star, X } from '../ui/icons'

const STARS = 'spyda.favouriteSongs'
const PAGE = 40
const readStars = (): string[] => { try { const value = JSON.parse(localStorage.getItem(STARS) ?? '[]'); return Array.isArray(value) ? value : [] } catch { return [] } }
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`
/** Every song keeps its own colours. */
const hueOf = (text: string) => { let hash = 7; for (const char of text) hash = (hash * 31 + char.charCodeAt(0)) % 3600; return hash % 360 }

/** Free songs to put under a video: listen, search by mood, add with one tap. */
export default function MusicLibrary({ onAdd, onListen }: {
  /** Fetches the song and puts it on the music track. */
  onAdd: (song: Song, progress: (share: number) => void) => Promise<void>
  /** A song starts playing here, so the edit should pause. */
  onListen: () => void
}) {
  const [songs, setSongs] = useState<Song[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [group, setGroup] = useState('all')
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const [stars, setStars] = useState(readStars)
  const [current, setCurrent] = useState<string | null>(null)
  const [waiting, setWaiting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [busy, setBusy] = useState<string | null>(null)
  const [loading, setLoading] = useState(0)
  const [added, setAdded] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const player = useRef<HTMLAudioElement | null>(null)
  const more = useRef<HTMLDivElement | null>(null)

  const load = () => { setFailed(false); loadSongs().then(setSongs).catch(() => setFailed(true)) }
  useEffect(load, [])
  useEffect(() => () => { player.current?.pause(); player.current = null }, [])
  useEffect(() => setShown(PAGE), [group, query])
  useEffect(() => {
    if (!added) return
    const timer = window.setTimeout(() => setAdded(null), 1800)
    return () => window.clearTimeout(timer)
  }, [added])

  const found = useMemo(() => {
    if (!songs) return []
    const list = findSongs(songs, group, query)
    return group === 'stars' ? list.filter(song => stars.includes(song.file)) : list
  }, [songs, group, query, stars])
  useEffect(() => {
    if (!more.current || shown >= found.length) return
    const watcher = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setShown(count => count + PAGE) }, { rootMargin: '300px' })
    watcher.observe(more.current)
    return () => watcher.disconnect()
  }, [shown, found.length])

  const quiet = () => { player.current?.pause(); player.current = null; setCurrent(null); setWaiting(false); setProgress(0) }
  const listen = (song: Song) => {
    const same = current === song.file
    quiet()
    if (same) return
    onListen()
    setProblem(null)
    const audio = new Audio(songUrl(song))
    player.current = audio
    const mine = (run: () => void) => () => { if (player.current === audio) run() }
    audio.onplaying = mine(() => setWaiting(false))
    audio.onwaiting = mine(() => setWaiting(true))
    audio.ontimeupdate = mine(() => setProgress(audio.currentTime / (audio.duration || song.seconds)))
    audio.onended = mine(quiet)
    audio.onerror = mine(() => { quiet(); setProblem(`“${song.title}” could not be played. Check your connection and try again.`) })
    setCurrent(song.file)
    setWaiting(true)
    void audio.play().catch(() => undefined)
  }
  const add = async (song: Song) => {
    if (busy) return
    quiet()
    setProblem(null)
    setBusy(song.file)
    setLoading(0)
    try { await onAdd(song, share => setLoading(Math.floor(share * 100))); setAdded(song.file) } catch { setProblem(`“${song.title}” could not be added. Check your connection and try again.`) } finally { setBusy(null) }
  }
  const star = (song: Song) => setStars(list => {
    const next = list.includes(song.file) ? list.filter(file => file !== song.file) : [song.file, ...list]
    try { localStorage.setItem(STARS, JSON.stringify(next)) } catch { /* a convenience */ }
    return next
  })
  const search = query.trim()

  return (
    <div className="space-y-2.5">
      <label className="flex h-10 items-center gap-2 rounded-xl bg-white/[0.06] px-3 focus-within:bg-white/[0.09] lg:h-9">
        <Search className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => event.stopPropagation()} placeholder="Happy, piano, epic…" aria-label="Search songs" className="min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground lg:text-[12px]" />
        {query ? <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="p-1 text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button> : null}
      </label>
      <div className="flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="group" aria-label="Kind of music">
        {[{ id: 'all', name: 'All' }, { id: 'stars', name: 'Starred' }, ...SONG_GROUPS].map(item => (
          <button key={item.id} type="button" aria-pressed={group === item.id} onClick={() => setGroup(item.id)} className="h-8 shrink-0 touch-manipulation rounded-full bg-white/[0.06] px-3 text-[11px] font-semibold text-muted-foreground hover:text-foreground aria-pressed:bg-primary aria-pressed:text-primary-foreground lg:h-7">{item.name}</button>
        ))}
      </div>
      {problem ? <p role="alert" className="rounded-lg bg-red-500/15 px-3 py-2 text-[11px] text-red-200">{problem}</p> : null}
      {failed ? <button type="button" onClick={load} className="h-10 w-full rounded-xl bg-white/[0.06] text-[12px] font-semibold">The songs did not load. Try again</button>
        : !songs ? <p className="flex items-center justify-center gap-2 py-8 text-[11px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading songs</p>
        : <p className="text-[10px] text-muted-foreground">{found.length.toLocaleString()} {found.length === 1 ? 'song' : 'songs'}, free to use with a credit</p>}
      <ul className="space-y-1">
        {found.slice(0, shown).map(song => {
          const on = current === song.file, starred = stars.includes(song.file), hue = hueOf(song.title)
          return (
            <li key={song.file} className={`relative flex items-center gap-2.5 overflow-hidden rounded-xl p-1.5 ${on ? 'bg-primary/[0.13]' : 'bg-white/[0.035] hover:bg-white/[0.07]'}`}>
              <button type="button" onClick={() => listen(song)} aria-label={on ? `Stop ${song.title}` : `Listen to ${song.title}`} className={`song-art group relative h-11 w-11 shrink-0 touch-manipulation overflow-hidden rounded-lg ${on ? 'is-on' : ''}`} style={{ background: `linear-gradient(135deg, hsl(${hue} 70% 46%), hsl(${(hue + 55) % 360} 72% 26%))` }}>
                <span aria-hidden="true" className="absolute inset-x-1.5 bottom-1 flex h-5 items-end gap-[2px]">{[0, 1, 2, 3, 4].map(bar => <i key={bar} style={{ animationDelay: `${-((hue + bar * 47) % 97) / 40}s`, animationDuration: `${(on ? 0.55 : 1.7) + bar * 0.13}s` }} />)}</span>
                <span className="absolute inset-0 flex items-center justify-center text-white">{on && waiting ? <Loader2 className="h-4 w-4 animate-spin" /> : on ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-[1px]" />}</span>
              </button>
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 text-[12px] font-semibold leading-[15px]" title={song.title}>{song.title}</span>
                <span className="block truncate text-[10px] text-muted-foreground"><span className="font-mono">{clock(song.seconds)}</span> · {[song.genre, ...song.moods].filter(Boolean).slice(0, 3).join(', ') || 'Song'}</span>
              </span>
              <button type="button" aria-pressed={starred} onClick={() => star(song)} aria-label={starred ? `Remove the star from ${song.title}` : `Star ${song.title}`} className="flex h-9 w-7 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground aria-pressed:text-primary"><Star className="h-3.5 w-3.5" fill={starred ? 'currentColor' : 'none'} /></button>
              <button type="button" disabled={Boolean(busy)} onClick={() => void add(song)} aria-label={busy === song.file ? `Adding ${song.title}, ${loading}%` : `Add ${song.title} to the video`} title="Add to the video" className={`flex h-9 w-9 shrink-0 touch-manipulation items-center justify-center rounded-lg transition-transform active:scale-95 ${added === song.file ? 'bg-primary text-primary-foreground' : 'bg-primary/[0.14] text-primary hover:bg-primary/25'} ${busy && busy !== song.file ? 'opacity-40' : ''}`}>
                {busy === song.file ? (loading ? <span className="font-mono text-[10px] font-semibold tabular-nums">{loading}%</span> : <Loader2 className="h-4 w-4 animate-spin" />) : added === song.file ? <Check className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              </button>
              {on ? <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] origin-left bg-primary" style={{ transform: `scaleX(${progress})` }} /> : null}
            </li>
          )
        })}
      </ul>
      {songs && !found.length ? <p className="py-6 text-center text-[11px] text-muted-foreground">{group === 'stars' && !search ? 'Tap the star on a song to keep it here.' : 'No song matches. Try another word.'}</p> : null}
      <div ref={more} />
      <div className="space-y-1.5 rounded-xl bg-white/[0.035] p-3 text-[10px] leading-4 text-muted-foreground">
        <p>Music by <a href="https://incompetech.com" target="_blank" rel="noreferrer" className="font-semibold text-foreground hover:text-primary">Kevin MacLeod</a>, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer" className="hover:text-primary">CC BY 4.0</a>. The credit to paste is on the Export page.</p>
        <a href={search ? `https://pixabay.com/music/search/${encodeURIComponent(search)}/` : 'https://pixabay.com/music/'} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 font-semibold text-primary"><ExternalLink className="h-3 w-3" /> More on Pixabay</a>
        <p>Download a song there, then import it here.</p>
      </div>
    </div>
  )
}
