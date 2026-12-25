import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Clock, Download, ExternalLink, Loader2 } from '../ui/icons'
import { fetchBlob, useDownload } from '../DownloadProvider'
import { GROUPS, betaInviteLink, submitBetaPost, type BetaMe } from '../../lib/beta'
import { FLYER_URL, canShareFlyer, flyerFile, flyerPng, postLinkProblem, postText, xPostUrl } from '../../lib/beta-post'
import { fetchMyReferral } from '../../lib/referral'

const main = 'inline-flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 font-heading text-[13px] font-semibold text-primary-foreground transition-transform active:scale-[0.98] disabled:opacity-45'

/** The last part of joining: share one post on X, send its link, wait to be accepted. */
export default function BetaPost({ me, credits, preview = false, onChange, onEdit }: { me: BetaMe; credits: number; preview?: boolean; onChange: (me: BetaMe) => void; onEdit?: () => void }) {
  const download = useDownload()
  const [flyer, setFlyer] = useState<Blob | null>(null)
  const [png, setPng] = useState<Blob | null>(null)
  const [invite, setInvite] = useState(`${window.location.origin}/beta`)
  const [opened, setOpened] = useState<'pasted' | 'plain' | 'shared' | null>(null)
  const [link, setLink] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState('')
  const text = useMemo(() => postText(me.track, invite), [invite, me.track])
  const phone = canShareFlyer(flyer)
  const sharing = me.status === 'posting' || me.status === 'declined'

  // Ready before the tap: browsers only allow sharing and copying right after one.
  useEffect(() => {
    if (!sharing) return
    let active = true
    void fetch(FLYER_URL).then(response => response.ok ? response.blob() : Promise.reject(new Error('flyer'))).then(async blob => {
      if (!active) return
      setFlyer(blob)
      const copy = await flyerPng(blob)
      if (active) setPng(copy)
    }).catch(() => undefined)
    if (!preview) void fetchMyReferral().then(result => { if (active && result?.code) setInvite(betaInviteLink(result.code)) }).catch(() => undefined)
    return () => { active = false }
  }, [preview, sharing])

  const openX = async () => {
    let copied = false
    if (png) {
      try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]); copied = true } catch { /* the link still shows the flyer */ }
    }
    window.open(xPostUrl(text), '_blank', 'noopener')
    setOpened(copied ? 'pasted' : 'plain')
  }
  const share = async () => {
    if (!flyer) return
    try {
      await navigator.share({ files: [flyerFile(flyer)], text })
      setOpened('shared')
    } catch (caught) {
      if (!(caught instanceof DOMException && caught.name === 'AbortError')) await openX()
    }
  }

  const send = async () => {
    const problem = postLinkProblem(link, me.handle)
    if (problem) { setError(problem); return }
    setSending(true)
    setError('')
    try {
      onChange(preview ? { ...me, status: 'review', post_url: link.trim() } : await submitBetaPost(link.trim()))
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Your link did not send. Try again.')
    } finally {
      setSending(false)
    }
  }

  if (me.status === 'review') {
    return (
      <div className="text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary/15 text-primary"><Clock className="h-6 w-6" /></span>
        <h2 id="join-title" className="mt-4 font-heading text-[21px] font-semibold">We're checking your post</h2>
        <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-muted-foreground">
          We look at its views and likes to see that @{me.handle} is an active account. Keep the post up and public. Once you're accepted, {credits.toLocaleString()} credits go into your wallet and your WhatsApp group opens here.
        </p>
        {me.post_url ? <a href={me.post_url} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-semibold text-primary hover:underline">See my post <ExternalLink className="h-3.5 w-3.5" /></a> : null}
      </div>
    )
  }

  if (!sharing) {
    const group = GROUPS[me.track]
    return (
      <div className="text-center">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-primary/15 text-primary"><Check className="h-6 w-6" /></span>
        <h2 id="join-title" className="mt-4 font-heading text-[21px] font-semibold">You're in the beta</h2>
        <p className="mt-1.5 text-[13px] text-muted-foreground">Join {group.name} on WhatsApp to start testing.</p>
        <a href={group.url} target="_blank" rel="noreferrer" className={`${main} mt-5`}>Open the WhatsApp group <ExternalLink className="h-4 w-4" /></a>
      </div>
    )
  }

  return (
    <div className="text-left">
      <h2 id="join-title" className="font-heading text-[21px] font-semibold">{me.status === 'declined' ? 'Share again to be accepted' : 'Last step: share one post on X'}</h2>
      {me.status === 'declined' ? (
        <p className="mt-2 rounded-2xl bg-[#ffd36e]/[0.12] px-4 py-3 text-[13px] leading-snug text-[#ffe2a0]">We couldn't accept your last post. {me.note || 'It needed more views and likes to show that your X account is active.'}</p>
      ) : null}
      <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
        <span className="font-semibold text-foreground">Your post's views and likes decide if you're accepted.</span> They show us that @{me.handle} is a real, active account, so post it once and let people see it.
      </p>

      <div className="mt-4 overflow-hidden rounded-2xl bg-black/35 sm:flex">
        <img src={FLYER_URL} alt="Spyda beta flyer: open beta, testing in progress" className="mx-auto max-h-52 w-auto object-contain sm:max-h-none sm:w-[150px] sm:self-start" />
        <p className="min-w-0 flex-1 whitespace-pre-line p-4 text-[12.5px] leading-snug text-foreground/85 [overflow-wrap:anywhere]">{text}</p>
      </div>

      <button type="button" onClick={() => void (phone ? share() : openX())} className={`${main} mt-4`}>{phone ? 'Share the flyer to X' : 'Open X with my post'} <ArrowRight className="h-4 w-4" /></button>
      <p aria-live="polite" className={`mt-2 text-center text-[12px] ${opened === 'pasted' ? 'font-semibold text-primary' : 'text-muted-foreground'}`}>
        {opened === 'pasted' ? 'The flyer is copied. Paste it into your post on X, then press Post.'
          : opened ? 'Posted? Paste the link to your post below.'
            : phone ? 'Pick X in the list. The flyer and the text go with it.'
              : 'We copy the flyer for you. Paste it into your post on X.'}
      </p>
      <div className="mt-1 flex flex-wrap justify-center gap-x-5 text-[12px] text-muted-foreground">
        <button type="button" onClick={() => void download({ name: 'spyda-beta.jpg', kind: 'file', gratis: true, preview: FLYER_URL, produce: () => fetchBlob(FLYER_URL) })} className="inline-flex min-h-9 items-center gap-1.5 hover:text-foreground"><Download className="h-3.5 w-3.5" /> Download the flyer</button>
        {phone ? <a href={xPostUrl(text)} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 hover:text-foreground">X isn't in the list <ExternalLink className="h-3.5 w-3.5" /></a> : null}
      </div>

      <form onSubmit={event => { event.preventDefault(); void send() }} className="mt-4">
        <label className="block text-[12px] font-medium text-foreground/85">Link to your post
          <input value={link} onChange={event => { setLink(event.target.value); setError('') }} inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-invalid={Boolean(error)}
            placeholder={`x.com/${me.handle}/status/…`} className="mt-1.5 h-12 w-full rounded-2xl bg-black/35 px-4 text-[16px] font-normal outline-none focus:bg-black/50" />
        </label>
        {error ? <p role="alert" className="mt-2 text-[12.5px] leading-snug text-red-300">{error}</p> : <p className="mt-2 text-[12px] text-muted-foreground">On your post, tap Share, then Copy link.</p>}
        <button type="submit" disabled={sending || !link.trim()} className="spyda-glass mt-3 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full text-[13px] font-semibold disabled:opacity-45">{sending ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Send for approval</button>
      </form>
      {onEdit ? <button type="button" onClick={onEdit} className="mx-auto mt-3 block min-h-9 text-[12px] text-muted-foreground hover:text-foreground">Change my X handle or track</button> : null}
    </div>
  )
}
