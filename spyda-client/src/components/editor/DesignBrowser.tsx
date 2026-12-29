import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { ClipboardPaste, Loader2, Search } from '../ui/icons'
import { addToGallery, listGallery, type GalleryPhoto } from '../../lib/gallery'
import {
  DESIGN_SITES, copiedMark, droppedIn, isDesignLink, linkIn, lookAtLink, openSite, readClipboard, readOnReturn, searchFreePictures, siteAddress, takePicture, takeSharedLink,
  type DesignSite, type Dropped, type FoundPicture,
} from '../../lib/grab'

/**
 * The Browser tab beside Elements: open Pinterest, Dribbble, Behance and other
 * design sites, then bring a picture back by sharing, pasting or dragging it.
 * Free-to-use pictures can be searched without leaving Spyda.
 */

const GROUPS: { id: DesignSite['kind']; label: string }[] = [
  { id: 'design', label: 'Design' }, { id: 'motion', label: 'Motion and video' }, { id: 'free', label: 'Free photos and art' },
]

/** What was last brought in, so coming back again does not add it twice. */
let lastCopied = ''

export default function DesignBrowser({ onPicture }: { onPicture: (file: File) => void | Promise<void> }) {
  const [words, setWords] = useState('')
  const [found, setFound] = useState<{ title: string; pictures: FoundPicture[]; more?: string } | null>(null)
  const [busy, setBusy] = useState('')
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null)
  const [over, setOver] = useState(false)
  /** Back from a site, but the browser wants a tap before it shows what was copied. */
  const [offer, setOffer] = useState(false)
  const visited = useRef(false)
  const [recent, setRecent] = useState<(GalleryPhoto & { url: string })[]>([])
  const urls = useRef<string[]>([])
  const touch = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches

  const loadRecent = useCallback(async () => {
    const photos = (await listGallery()).slice(0, 8)
    urls.current.forEach(url => URL.revokeObjectURL(url))
    const shown = photos.map(photo => ({ ...photo, url: URL.createObjectURL(photo.thumb) }))
    urls.current = shown.map(photo => photo.url)
    setRecent(shown)
  }, [])

  const run = async (label: string, work: () => Promise<void>) => {
    setBusy(label); setNote(null)
    try { await work() } catch (error) { setNote({ bad: true, text: error instanceof Error ? error.message : 'That did not work. Try again.' }) } finally { setBusy('') }
  }

  const add = async (files: File[], credit?: string) => {
    for (const file of files) await onPicture(file)
    await addToGallery(files)
    await loadRecent()
    setNote({ text: `${files.length > 1 ? `${files.length} pictures` : 'Picture'} added.${credit ? ` Credit: ${credit}.` : ''}` })
  }
  const openLink = async (link: string) => {
    const { site, pictures } = await lookAtLink(link)
    if (!pictures.length) throw new Error(`${site} did not show any pictures at that link. Copy the picture itself, then press Paste.`)
    if (pictures.length === 1) { await add([await takePicture(pictures[0])]); return }
    setFound({ title: `Pictures on ${site}`, pictures })
  }
  const bring = (dropped: Dropped) => run('Bringing it in', async () => {
    setOffer(false)
    lastCopied = copiedMark(dropped) || lastCopied
    if (dropped.files.length) await add(dropped.files)
    else if (dropped.link) await openLink(dropped.link)
    else throw new Error('There is no picture or link there yet. Copy one first.')
  })
  const search = (offset = 0) => run('Searching', async () => {
    const text = offset ? found?.more ?? words : words.trim()
    const pictures = await searchFreePictures(text, offset)
    if (!pictures.length && !offset) throw new Error(`No free pictures for “${text}”. Try the sites below with the same words.`)
    setFound(current => ({ title: `Free pictures for “${text}”`, pictures: offset ? [...(current?.pictures ?? []), ...pictures] : pictures, more: pictures.length ? text : undefined }))
  })
  const visit = (site: DesignSite) => {
    visited.current = true
    // Remember what is already copied (where the browser allows it unasked), so only something new comes in.
    const before = navigator.permissions?.query({ name: 'clipboard-read' as PermissionName })
      .then(permission => (permission.state === 'granted' ? readClipboard() : null)).catch(() => null)
    void before?.then(dropped => { if (dropped) lastCopied = copiedMark(dropped) || lastCopied })
    openSite(siteAddress(site, linkIn(words) ? '' : words))
  }
  const paste = () => run('Pasting', async () => {
    let dropped: Dropped
    try { dropped = await readClipboard() } catch { throw new Error(touch ? 'Spyda needs your OK to paste. Allow it when your phone asks, or paste the link in the search box.' : 'Press Ctrl+V (or Cmd+V) to paste here.') }
    await latest.current(dropped)
  })
  const submit = (event: FormEvent) => {
    event.preventDefault()
    // The panel can sit inside another form (Spyda AI's message box).
    event.stopPropagation()
    if (busy || !words.trim()) return
    const link = linkIn(words)
    if (link) void run('Opening the link', () => openLink(link))
    else void search()
  }

  // Keep the newest handler for the window's paste event, which is added once.
  const latest = useRef(bring)
  latest.current = bring
  useEffect(() => {
    void loadRecent()
    const shared = takeSharedLink()
    if (shared) void latest.current({ files: [], link: shared })
    const onPaste = (event: ClipboardEvent) => {
      if (!event.clipboardData) return
      const dropped = droppedIn(event.clipboardData)
      const typing = (event.target as HTMLElement | null)?.closest?.('input, textarea, [contenteditable="true"]')
      if (!dropped.files.length && (typing || !dropped.link)) return
      event.preventDefault()
      event.stopImmediatePropagation()
      void latest.current(dropped)
    }
    // Back from a site opened here: what was copied there comes straight in.
    let reading = false
    const onReturn = async () => {
      if (!visited.current || reading || document.visibilityState !== 'visible') return
      reading = true
      try {
        const dropped = await readOnReturn()
        const mark = copiedMark(dropped)
        if (!mark || mark === lastCopied) return
        if (dropped.files.length || (dropped.link && isDesignLink(dropped.link))) await latest.current(dropped)
        else setOffer(true)
      } catch { setOffer(true) } finally { reading = false }
    }
    window.addEventListener('focus', onReturn)
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('paste', onPaste, true)
    return () => { window.removeEventListener('focus', onReturn); document.removeEventListener('visibilitychange', onReturn); window.removeEventListener('paste', onPaste, true); urls.current.forEach(url => URL.revokeObjectURL(url)); urls.current = [] }
  }, [loadRecent])

  const heading = 'mb-2 text-[12px] font-semibold text-foreground/90'
  return (
    <div onDragOver={event => { event.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)}
      onDrop={event => { event.preventDefault(); event.stopPropagation(); setOver(false); void bring(droppedIn(event.dataTransfer)) }}
      className={`flex min-h-0 flex-1 flex-col transition-colors ${over ? 'bg-primary/10' : ''}`}>
      <form onSubmit={submit} className="flex shrink-0 gap-2 p-3">
        <label className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input value={words} onChange={event => setWords(event.target.value)} placeholder="Search, or paste a link" aria-label="Search for designs, or paste a link" enterKeyHint="search" autoCapitalize="none"
            className="h-11 w-full rounded-full bg-white/[0.07] pl-10 pr-3 text-[16px] outline-none placeholder:text-muted-foreground focus:bg-white/[0.1] lg:h-10 lg:text-[13px]" />
        </label>
        <button type="button" disabled={Boolean(busy)} onClick={() => void paste()} className="inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-transform active:scale-[0.97] disabled:opacity-60 lg:h-10"><ClipboardPaste className="h-4 w-4" /> Paste</button>
      </form>

      <div key={found?.title ?? 'sites'} className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain px-3 pb-[max(1rem,env(safe-area-inset-bottom))] [scrollbar-color:rgba(255,255,255,0.22)_transparent] [scrollbar-width:thin]">
        {offer && !busy ? <button type="button" onClick={() => void paste()} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-primary/20 text-[14px] font-semibold text-primary transition-transform active:scale-[0.98]"><ClipboardPaste className="h-5 w-5" /> Bring in what you copied</button> : null}
        {busy ? <p role="status" className="flex items-center gap-2 text-[12.5px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> {busy}…</p>
          : note ? <p role="status" className={`rounded-xl px-3 py-2.5 text-[12.5px] leading-relaxed ${note.bad ? 'bg-amber-400/10 text-amber-100' : 'bg-primary/10 text-foreground'}`}>{note.text}</p> : null}

        {found ? (
          <section>
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 className="min-w-0 truncate text-[12px] font-semibold">{found.title}</h3>
              <button type="button" onClick={() => setFound(null)} className="h-8 shrink-0 px-1 text-[12px] text-primary">Back to sites</button>
            </div>
            {found.more !== undefined ? (
              <div className="-mx-3 mb-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {DESIGN_SITES.filter(site => site.search).map(site => (
                  <button key={site.name} type="button" onClick={() => visit(site)} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full bg-white/[0.07] pl-1.5 pr-3 text-[12px] font-medium transition-transform active:scale-[0.96]">
                    <img src={`/assets/sites/${site.logo}`} alt="" draggable={false} className="h-6 w-6 rounded-[7px]" />{site.name}
                  </button>
                ))}
              </div>
            ) : null}
            <div className="columns-2 gap-2 sm:columns-3 lg:columns-2">
              {found.pictures.map(picture => (
                <button key={picture.url} type="button" disabled={Boolean(busy)} aria-label={`Add ${picture.name}`} title={picture.credit || picture.name} onClick={() => void run('Bringing it in', async () => add([await takePicture(picture)], picture.credit))}
                  className="mb-2 block w-full overflow-hidden rounded-xl bg-white/[0.06] transition-transform active:scale-[0.97] disabled:opacity-60">
                  <img src={picture.thumb ?? picture.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="min-h-16 w-full" onError={event => { event.currentTarget.parentElement!.style.display = 'none' }} />
                </button>
              ))}
            </div>
            {found.more ? <button type="button" disabled={Boolean(busy)} onClick={() => void search(Math.ceil(found.pictures.length / 24) * 24)} className="mt-1 h-10 w-full rounded-full bg-white/[0.07] text-[12.5px] font-medium disabled:opacity-60">Show more</button> : null}
          </section>
        ) : (
          <>
            {recent.length ? (
              <section>
                <h3 className={heading}>Your pictures</h3>
                <div className="-mx-3 flex gap-2 overflow-x-auto px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                  {recent.map(photo => (
                    <button key={photo.id} type="button" aria-label={`Add ${photo.name}`} onClick={() => void run('Adding', async () => { await onPicture(new File([photo.file], photo.name, { type: photo.file.type })); setNote({ text: 'Picture added.' }) })} className="h-[72px] w-[72px] shrink-0 overflow-hidden rounded-xl bg-white/[0.06] transition-transform active:scale-[0.96]">
                      <img src={photo.url} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
            {GROUPS.map(group => (
              <section key={group.id}>
                <h3 className={heading}>{group.label}</h3>
                <div className="grid grid-cols-4 gap-x-2 gap-y-3.5">
                  {DESIGN_SITES.filter(site => site.kind === group.id).map(site => (
                    <button key={site.name} type="button" onClick={() => visit(site)} className="group min-w-0 text-center">
                      <img src={`/assets/sites/${site.logo}`} alt="" width={52} height={52} draggable={false} className="mx-auto h-[52px] w-[52px] rounded-[15px] bg-white/[0.06] transition-transform group-active:scale-[0.94]" />
                      <span className="mt-1.5 block truncate text-[11px] text-foreground/85">{site.name}</span>
                    </button>
                  ))}
                </div>
              </section>
            ))}
            <p className="rounded-xl bg-white/[0.05] px-3 py-2.5 text-[12px] leading-relaxed text-muted-foreground">
              {touch
                ? 'See something you like? Copy the picture or its link there, then come back: it lands here by itself. If your phone asks to paste, allow it. You can also share it to Spyda.'
                : 'See something you like? Copy the picture or its link, then come back: it lands here by itself. You can also drag it here.'} Videos come in as their cover picture. Use other people’s work with their permission, or as inspiration.
            </p>
          </>
        )}
      </div>
    </div>
  )
}
