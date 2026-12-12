import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AtSign, BookOpen, Check, Clapperboard, Copy, Globe2, Image as ImageIcon, Info, Loader2, MessageSquareText, Motion, Palette,
  Pen, Plus, ShieldCheck, Sparkles, Target, Trash2, Type, Upload, Users, X,
} from '../ui/icons'
import SpydaSelect from '../ui/SpydaSelect'
import { spydaConfirm } from '../SpydaDialog'
import { BrandLogo, useBrands } from './BrandMentionMenu'
import {
  COLOUR_ROLES, FONT_ROLES, LOGO_ROLES, PERSONALITY_IDEAS, brandBrief, brandChecklist, brandScore, createBrand, deleteBrand,
  newAssetId, readImagery, renameBrand, saveAssets, saveDetails, saveImagery, slugify, uniqueHandle,
  type Brand, type BrandAssetItem, type BrandDetails, type BrandImage,
} from '../../lib/brands'
import { startPipelineFromChat } from '../../lib/motion-pipeline'

/**
 * Brand assets: one kit per brand, with everything an AI needs to design in
 * that brand's voice and look. "@brand/<handle>" in any Spyda AI prompt uses it.
 */

const SECTIONS = [
  { id: 'identity', label: 'Identity', icon: Sparkles },
  { id: 'story', label: 'Story', icon: BookOpen },
  { id: 'audience', label: 'Audience', icon: Users },
  { id: 'voice', label: 'Voice', icon: MessageSquareText },
  { id: 'messaging', label: 'Messaging', icon: Target },
  { id: 'logos', label: 'Logos', icon: ShieldCheck },
  { id: 'colours', label: 'Colours', icon: Palette },
  { id: 'type', label: 'Typography', icon: Type },
  { id: 'imagery', label: 'Imagery', icon: ImageIcon },
  { id: 'motion', label: 'Motion', icon: Motion },
  { id: 'guidelines', label: 'Guidelines', icon: Check },
  { id: 'contacts', label: 'Contacts', icon: Globe2 },
] as const

const field = 'w-full rounded-xl border border-white/[0.09] bg-black/25 px-3.5 text-[13.5px] outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-primary/50'

function shrink(file: File, max = 1400): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const image = new window.Image()
    image.onload = () => {
      const scale = Math.min(1, max / Math.max(image.width, image.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL(/png|svg/.test(file.type) ? 'image/png' : 'image/webp', 0.88))
    }
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error(`${file.name} could not be read as an image.`)) }
    image.src = url
  })
}

/* ── small pieces ────────────────────────────────────────────────── */

function Section({ id, icon: Icon, title, copy, children }: { id: string; icon: typeof Sparkles; title: string; copy: string; children: ReactNode }) {
  return (
    <section id={`brand-${id}`} className="scroll-mt-28 rounded-[26px] border border-white/[0.08] bg-[linear-gradient(180deg,rgba(255,255,255,0.035),rgba(255,255,255,0.01))] p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)] sm:p-6">
      <div className="mb-5 flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-primary/[0.1] text-primary ring-1 ring-primary/20"><Icon className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0">
          <h2 className="font-heading text-[18px] font-semibold leading-tight">{title}</h2>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">{copy}</p>
        </div>
      </div>
      {children}
    </section>
  )
}

function Field({ label, value, onChange, placeholder, rows, hint }: { label: string; value: string; onChange: (value: string) => void; placeholder?: string; rows?: number; hint?: string }) {
  return (
    <label className="block min-w-0">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{label}</span>
      {rows
        ? <textarea value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} rows={rows} className={`${field} resize-y py-2.5 leading-relaxed`} />
        : <input value={value} onChange={event => onChange(event.target.value)} placeholder={placeholder} className={`${field} h-11`} />}
      {hint ? <span className="mt-1 block text-[11px] text-muted-foreground/80">{hint}</span> : null}
    </label>
  )
}

function Chips({ label, items, onChange, placeholder, ideas, tone = 'default' }: { label: string; items: string[]; onChange: (items: string[]) => void; placeholder: string; ideas?: string[]; tone?: 'default' | 'good' | 'bad' }) {
  const [text, setText] = useState('')
  const add = (value: string) => {
    const clean = value.trim().slice(0, 80)
    if (clean && !items.some(item => item.toLowerCase() === clean.toLowerCase())) onChange([...items, clean].slice(0, 16))
    setText('')
  }
  const chip = tone === 'good' ? 'bg-primary/[0.1] text-primary ring-primary/25' : tone === 'bad' ? 'bg-red-400/[0.08] text-red-200 ring-red-300/20' : 'bg-white/[0.06] text-foreground ring-white/10'
  return (
    <div className="min-w-0">
      <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">{label}</span>
      <div className={`${field} flex min-h-11 flex-wrap items-center gap-1.5 px-2 py-1.5`}>
        {items.map(item => (
          <span key={item} className={`inline-flex items-center gap-1 rounded-full py-1 pl-2.5 pr-1 text-[12px] font-medium ring-1 ${chip}`}>
            {item}
            <button type="button" aria-label={`Remove ${item}`} onClick={() => onChange(items.filter(entry => entry !== item))} className="grid h-4 w-4 place-items-center rounded-full opacity-70 hover:bg-white/10 hover:opacity-100"><X className="h-2.5 w-2.5" /></button>
          </span>
        ))}
        <input value={text} onChange={event => setText(event.target.value)} placeholder={items.length ? '' : placeholder}
          onKeyDown={event => { if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); add(text) } else if (event.key === 'Backspace' && !text && items.length) onChange(items.slice(0, -1)) }}
          onBlur={() => text.trim() && add(text)}
          className="h-7 min-w-[120px] flex-1 bg-transparent px-1 text-[13px] outline-none placeholder:text-muted-foreground/50" />
      </div>
      {ideas ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {ideas.filter(idea => !items.includes(idea)).slice(0, 10).map(idea => (
            <button key={idea} type="button" onClick={() => add(idea)} className="rounded-full border border-dashed border-white/15 px-2.5 py-0.5 text-[11.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary">+ {idea}</button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function Lines({ label, items, onChange, placeholder, tone }: { label: string; items: string[]; onChange: (items: string[]) => void; placeholder: string; tone?: 'good' | 'bad' }) {
  const [text, setText] = useState('')
  const add = () => { const clean = text.trim().slice(0, 160); if (clean) onChange([...items, clean].slice(0, 12)); setText('') }
  return (
    <div className="min-w-0">
      <span className={`mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.12em] ${tone === 'good' ? 'text-primary' : tone === 'bad' ? 'text-red-300' : 'text-muted-foreground'}`}>{label}</span>
      {items.length ? (
        <ul className="mb-2 space-y-1.5">
          {items.map((item, index) => (
            <li key={`${item}-${index}`} className="group flex items-start gap-2.5 rounded-xl bg-white/[0.03] px-3 py-2 ring-1 ring-white/[0.06]">
              <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full ${tone === 'bad' ? 'bg-red-400/15 text-red-300' : 'bg-primary/15 text-primary'}`}>{tone === 'bad' ? <X className="h-2.5 w-2.5" /> : <Check className="h-2.5 w-2.5" />}</span>
              <span className="min-w-0 flex-1 text-[13px] leading-snug">{item}</span>
              <button type="button" aria-label="Remove" onClick={() => onChange(items.filter((_, i) => i !== index))} className="text-muted-foreground opacity-60 hover:text-red-300 group-hover:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <input value={text} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); add() } }} placeholder={placeholder} className={`${field} h-10 min-w-0 flex-1`} />
        <button type="button" onClick={add} disabled={!text.trim()} className="h-10 shrink-0 rounded-xl bg-white/[0.06] px-3.5 text-[12.5px] font-semibold transition-colors hover:bg-white/[0.1] disabled:opacity-40">Add</button>
      </div>
    </div>
  )
}

function ScoreRing({ score, size = 64 }: { score: number; size?: number }) {
  const r = size / 2 - 5
  const length = 2 * Math.PI * r
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="5" />
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#9dfab0" strokeWidth="5" strokeLinecap="round" strokeDasharray={length} strokeDashoffset={length * (1 - score / 100)} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <span className="absolute font-heading text-[14px] font-semibold">{score}%</span>
    </span>
  )
}

/* ── the page ────────────────────────────────────────────────────── */

export default function BrandStudio({ onUseInChat }: { onUseInChat: (text: string) => void }) {
  const navigate = useNavigate()
  const brands = useBrands()
  const [activeId, setActiveId] = useState(() => localStorage.getItem('spyda.activeBrand') || '')
  const brand = brands.find(item => item.id === activeId) ?? brands[brands.length - 1] ?? brands[0]
  const [details, setDetails] = useState<BrandDetails>(brand.details)
  const [imagery, setImagery] = useState<BrandImage[]>([])
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [copied, setCopied] = useState(false)
  const [section, setSection] = useState<string>('identity')
  const saveTimer = useRef<number | undefined>(undefined)
  const [colour, setColour] = useState('#22C55E')
  const [colourRole, setColourRole] = useState<string>('Primary')
  const [font, setFont] = useState('')
  const [fontRole, setFontRole] = useState<string>('Headings')
  const [contactKind, setContactKind] = useState('Phone')
  const [contact, setContact] = useState('')
  const [social, setSocial] = useState({ platform: 'Instagram', handle: '' })

  useEffect(() => { localStorage.setItem('spyda.activeBrand', brand.id) }, [brand.id])
  useEffect(() => { setDetails(brand.details); setError('') }, [brand.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { let active = true; void readImagery(brand.id).then(list => { if (active) setImagery(list) }); return () => { active = false } }, [brand.id])

  const edit = useCallback((change: Partial<BrandDetails>) => {
    setDetails(current => {
      const next = { ...current, ...change }
      window.clearTimeout(saveTimer.current)
      saveTimer.current = window.setTimeout(() => saveDetails(brand.id, next), 300)
      return next
    })
  }, [brand.id])
  useEffect(() => () => window.clearTimeout(saveTimer.current), [])

  const live: Brand = { ...brand, details }
  const logos = brand.assets.filter(asset => asset.kind === 'image')
  const colours = brand.assets.filter(asset => asset.kind === 'color')
  const fonts = brand.assets.filter(asset => asset.kind === 'font')
  const contacts = brand.assets.filter(asset => asset.kind === 'contact')
  const score = brandScore(live, imagery.length)
  const checklist = brandChecklist(live, imagery.length)
  const brief = useMemo(() => brandBrief(live, 2400), [live]) // eslint-disable-line react-hooks/exhaustive-deps
  const mention = `@brand/${details.handle}`
  const handleTaken = uniqueHandle(details.handle, brand.id) !== details.handle
  const [c1, c2] = [colours[0]?.value || '#0f7a59', colours[1]?.value || colours[0]?.value || '#08291f']

  const addAsset = (asset: Omit<BrandAssetItem, 'id' | 'createdAt'>, role?: string) => {
    const item = { ...asset, id: newAssetId(), createdAt: new Date().toISOString() }
    saveAssets(brand.id, [...brand.assets, item])
    if (role) edit({ roles: { ...details.roles, [item.id]: role } })
  }
  const removeAsset = (id: string) => {
    saveAssets(brand.id, brand.assets.filter(asset => asset.id !== id))
    const roles = { ...details.roles }; delete roles[id]; edit({ roles })
  }
  const setRole = (id: string, role: string) => edit({ roles: { ...details.roles, [id]: role } })

  const upload = async (files: FileList | null, kind: 'logo' | 'imagery') => {
    if (!files?.length) return
    setBusy(kind); setError('')
    try {
      if (kind === 'logo') {
        const added: BrandAssetItem[] = []
        const roles = { ...details.roles }
        for (const file of [...files].slice(0, 6)) {
          const item = { id: newAssetId(), kind: 'image' as const, name: file.name.replace(/\.[^.]+$/, ''), value: await shrink(file, 900), createdAt: new Date().toISOString() }
          added.push(item)
          roles[item.id] = logos.length + added.length === 1 ? 'Primary logo' : 'Other'
        }
        saveAssets(brand.id, [...brand.assets, ...added])
        edit({ roles })
      } else {
        const added: BrandImage[] = []
        for (const file of [...files].slice(0, 12)) added.push({ id: newAssetId(), name: file.name.replace(/\.[^.]+$/, ''), image: await shrink(file), createdAt: Date.now() })
        const next = [...imagery, ...added].slice(0, 40)
        await saveImagery(brand.id, next)
        setImagery(next)
      }
    } catch (caught) {
      setError(caught instanceof Error && /quota/i.test(caught.message) ? 'This browser is out of room for more logos. Remove one or use smaller files.' : caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy('')
    }
  }

  const create = () => {
    try {
      const made = createBrand(newName)
      setActiveId(made.id); setNewName(''); setCreating(false); setError('')
    } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)) }
  }
  const remove = async () => {
    const sure = await spydaConfirm({ title: `Delete ${brand.name}?`, message: 'Its logos, colours, fonts, imagery and guidelines are removed from this browser.', confirmLabel: 'Delete brand', danger: true })
    if (!sure) return
    await deleteBrand(brand.id)
    setActiveId('')
  }
  const copy = async () => {
    try { await navigator.clipboard.writeText(mention); setCopied(true); window.setTimeout(() => setCopied(false), 1400) } catch { setError('Copy did not work in this browser.') }
  }
  const startMotion = async () => {
    setBusy('motion')
    try {
      const id = await startPipelineFromChat({ text: `@motion design ${mention} `, images: logos.slice(0, 3).map(asset => ({ dataUrl: asset.value, name: `${asset.name}.png` })) })
      navigate(`/motion?open=${encodeURIComponent(id)}`)
    } catch (caught) { setError(caught instanceof Error ? caught.message : String(caught)); setBusy('') }
  }
  const jump = (id: string) => { setSection(id); document.getElementById(`brand-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pb-16 pt-5 sm:px-6 lg:pt-7">
      {/* Brands */}
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-primary">Brand assets</p>
          <h1 className="mt-1 font-heading text-[26px] font-semibold leading-tight sm:text-[32px]">Your brands</h1>
          <p className="mt-1 max-w-xl text-[13.5px] text-muted-foreground">Everything Spyda AI needs to design as your brand. Type <span className="font-semibold text-foreground">@brand/</span> in Spyda AI, Motion studio, the video editor or the design editor to use one.</p>
        </div>
      </div>

      <div className="mt-5 flex gap-2.5 overflow-x-auto pb-2 [scrollbar-width:thin]">
        {brands.map(item => {
          const active = item.id === brand.id
          return (
            <button key={item.id} type="button" onClick={() => setActiveId(item.id)} aria-pressed={active}
              className={`flex w-[220px] shrink-0 items-center gap-3 rounded-2xl border p-2.5 text-left transition-all ${active ? 'border-primary/40 bg-primary/[0.08] shadow-[0_10px_30px_rgba(157,250,176,0.08)]' : 'border-white/[0.08] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.04]'}`}>
              <BrandLogo brand={item} size={42} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-semibold">{item.name}</span>
                <span className="block truncate text-[11px] text-muted-foreground">@brand/{item.details.handle}</span>
              </span>
            </button>
          )
        })}
        {creating ? (
          <form onSubmit={event => { event.preventDefault(); create() }} className="flex w-[280px] shrink-0 items-center gap-1.5 rounded-2xl border border-primary/30 bg-primary/[0.05] p-2">
            <input autoFocus value={newName} onChange={event => setNewName(event.target.value)} placeholder="Brand name" aria-label="New brand name" className="h-9 min-w-0 flex-1 rounded-xl bg-black/30 px-3 text-[13px] outline-none" />
            <button disabled={!newName.trim()} className="h-9 rounded-xl bg-primary px-3 text-[12.5px] font-semibold text-primary-foreground disabled:opacity-40">Create</button>
            <button type="button" aria-label="Cancel" onClick={() => setCreating(false)} className="grid h-9 w-8 place-items-center text-muted-foreground"><X className="h-4 w-4" /></button>
          </form>
        ) : (
          <button type="button" onClick={() => setCreating(true)} className="flex w-[160px] shrink-0 items-center justify-center gap-2 rounded-2xl border border-dashed border-white/15 text-[13px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary">
            <Plus className="h-4 w-4" /> New brand
          </button>
        )}
      </div>

      {error ? <p role="alert" className="mt-3 rounded-2xl border border-amber-300/25 bg-amber-300/[0.07] px-4 py-2.5 text-[13px] text-amber-100">{error}</p> : null}

      {/* Hero */}
      <div className="relative mt-5 overflow-hidden rounded-[30px] border border-white/[0.1] p-5 sm:p-7" style={{ background: `radial-gradient(120% 140% at 0% 0%, ${c1}55 0%, transparent 55%), radial-gradient(120% 140% at 100% 100%, ${c2}40 0%, transparent 55%), linear-gradient(135deg, #0b100e, #060807)` }}>
        <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-50 [background-image:radial-gradient(1px_1px_at_12%_20%,rgba(255,255,255,0.6),transparent),radial-gradient(1px_1px_at_78%_35%,rgba(255,255,255,0.4),transparent),radial-gradient(1px_1px_at_45%_80%,rgba(255,255,255,0.3),transparent)]" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center">
          <span className="grid h-24 w-24 shrink-0 place-items-center overflow-hidden rounded-[26px] bg-white/[0.08] ring-1 ring-white/20 backdrop-blur sm:h-28 sm:w-28">
            {logos[0] ? <img src={logos.find(asset => /primary/i.test(details.roles[asset.id] || ''))?.value ?? logos[0].value} alt={`${brand.name} logo`} className="h-full w-full object-contain p-3" /> : <span className="font-heading text-[40px] font-bold" style={{ color: c1 }}>{brand.name.slice(0, 1).toUpperCase()}</span>}
          </span>
          <div className="min-w-0 flex-1">
            <input value={brand.name} onChange={event => renameBrand(brand.id, event.target.value)} disabled={brand.id === 'default'} aria-label="Brand name"
              className="w-full min-w-0 bg-transparent font-heading text-[28px] font-semibold leading-tight outline-none sm:text-[36px]" />
            <input value={details.tagline} onChange={event => edit({ tagline: event.target.value.slice(0, 140) })} placeholder="Add a tagline" aria-label="Tagline"
              className="mt-1 w-full min-w-0 bg-transparent text-[15px] text-white/75 outline-none placeholder:text-white/35" />
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => void copy()} title="Copy the mention" className="inline-flex h-8 items-center gap-1.5 rounded-full bg-black/35 px-3 font-mono text-[12px] font-semibold text-primary ring-1 ring-primary/30 backdrop-blur hover:bg-black/50">
                <AtSign className="h-3.5 w-3.5" />brand/{details.handle} {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5 opacity-70" />}
              </button>
              {colours.slice(0, 6).map(asset => <span key={asset.id} title={`${details.roles[asset.id] || asset.name} ${asset.value}`} className="h-6 w-6 rounded-full ring-2 ring-white/20" style={{ background: asset.value }} />)}
              {fonts[0] ? <span className="rounded-full bg-black/30 px-2.5 py-1 text-[11.5px] text-white/80 ring-1 ring-white/10" style={{ fontFamily: fonts[0].value }}>{fonts[0].value}</span> : null}
            </div>
          </div>
          <div className="flex items-center gap-4 md:flex-col md:items-end">
            <div className="flex items-center gap-3">
              <ScoreRing score={score} />
              <span className="text-[12px] leading-tight text-white/70">Brand<br />understood</span>
            </div>
          </div>
        </div>
        <div className="relative mt-5 flex flex-wrap gap-2 border-t border-white/10 pt-4">
          <button type="button" onClick={() => onUseInChat(`${mention} `)} className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground shadow-[0_10px_30px_rgba(157,250,176,0.25)] transition-transform hover:-translate-y-0.5"><Sparkles className="h-4 w-4" /> Design with Spyda AI</button>
          <button type="button" onClick={() => void startMotion()} disabled={busy === 'motion'} className="inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.1] px-4 text-[13px] font-semibold ring-1 ring-white/15 hover:bg-white/[0.16] disabled:opacity-50">{busy === 'motion' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Motion className="h-4 w-4" />} Start a motion design</button>
          <button type="button" onClick={() => navigate('/video')} className="inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.1] px-4 text-[13px] font-semibold ring-1 ring-white/15 hover:bg-white/[0.16]"><Clapperboard className="h-4 w-4" /> Video editor</button>
          <button type="button" onClick={() => navigate('/canvas')} className="inline-flex h-10 items-center gap-2 rounded-full bg-white/[0.1] px-4 text-[13px] font-semibold ring-1 ring-white/15 hover:bg-white/[0.16]"><Pen className="h-4 w-4" /> Design editor</button>
          <button type="button" onClick={() => void remove()} aria-label={`Delete ${brand.name}`} title="Delete brand" className="ml-auto grid h-10 w-10 place-items-center rounded-full text-white/60 hover:bg-red-500/15 hover:text-red-200"><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>

      {/* Section tabs */}
      <nav aria-label="Brand sections" className="sticky top-0 z-20 -mx-4 mt-5 flex gap-1.5 overflow-x-auto bg-background/85 px-4 py-2.5 backdrop-blur-xl [scrollbar-width:none] sm:-mx-6 sm:px-6">
        {SECTIONS.map(item => {
          const done = checklist.find(entry => entry.id === item.id || (item.id === 'type' && entry.id === 'type'))?.done
          return (
            <button key={item.id} type="button" onClick={() => jump(item.id)}
              className={`inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors ${section === item.id ? 'bg-white text-[#0b1210]' : 'bg-white/[0.04] text-muted-foreground hover:text-foreground'}`}>
              <item.icon className="h-3.5 w-3.5" /> {item.label}{done ? <span className="h-1.5 w-1.5 rounded-full bg-primary" /> : null}
            </button>
          )
        })}
      </nav>

      <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <Section id="identity" icon={Sparkles} title="Identity" copy="Who the brand is, in a few lines.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Mention handle" value={details.handle} onChange={value => edit({ handle: slugify(value) })} hint={handleTaken ? 'Another brand already uses this handle.' : `Use it as @brand/${details.handle}`} />
              <Field label="Industry" value={details.industry} onChange={industry => edit({ industry })} placeholder="e.g. Specialty coffee" />
              <div className="sm:col-span-2"><Field label="What the brand does" value={details.description} onChange={description => edit({ description })} rows={3} placeholder="One or two sentences anyone would understand." /></div>
              <Field label="Website" value={details.website} onChange={website => edit({ website })} placeholder="brand.com" />
              <Field label="Where" value={details.location} onChange={location => edit({ location })} placeholder="City, country or online" />
            </div>
          </Section>

          <Section id="story" icon={BookOpen} title="Story and values" copy="Why it exists and what it stands for.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Mission" value={details.mission} onChange={mission => edit({ mission })} rows={3} placeholder="What the brand sets out to do, every day." />
              <Field label="Vision" value={details.vision} onChange={vision => edit({ vision })} rows={3} placeholder="The future it is working towards." />
              <div className="sm:col-span-2"><Field label="Brand story" value={details.story} onChange={story => edit({ story })} rows={4} placeholder="How it started, what makes it different." /></div>
              <div className="sm:col-span-2"><Chips label="Values" items={details.values} onChange={values => edit({ values })} placeholder="Type a value and press Enter" ideas={['Quality', 'Community', 'Honesty', 'Sustainability', 'Craft', 'Speed']} /></div>
            </div>
          </Section>

          <Section id="audience" icon={Users} title="Audience" copy="Who it speaks to, and what they need.">
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Who they are" value={details.audience} onChange={audience => edit({ audience })} rows={3} placeholder="e.g. Gen-Z students and young professionals in Lagos who love café culture." />
              <Field label="What they want and worry about" value={details.audienceNeeds} onChange={audienceNeeds => edit({ audienceNeeds })} rows={3} placeholder="Their goals, pains and what wins them over." />
              <div className="sm:col-span-2"><Field label="Competitors and inspiration" value={details.competitors} onChange={competitors => edit({ competitors })} rows={2} placeholder="Brands you compete with or admire, and how you differ." /></div>
            </div>
          </Section>

          <Section id="voice" icon={MessageSquareText} title="Personality and voice" copy="How the brand sounds when it speaks.">
            <div className="grid gap-4">
              <Chips label="Personality" items={details.personality} onChange={personality => edit({ personality })} placeholder="e.g. Bold" ideas={PERSONALITY_IDEAS} />
              <Field label="Tone of voice" value={details.voice} onChange={voice => edit({ voice })} rows={3} placeholder="e.g. Confident and witty, short sentences, speaks like a friend who knows coffee." />
              <div className="grid gap-4 sm:grid-cols-2">
                <Chips label="Words we use" items={details.wordsUse} onChange={wordsUse => edit({ wordsUse })} placeholder="e.g. crafted" tone="good" />
                <Chips label="Words we never use" items={details.wordsAvoid} onChange={wordsAvoid => edit({ wordsAvoid })} placeholder="e.g. cheap" tone="bad" />
              </div>
            </div>
          </Section>

          <Section id="messaging" icon={Target} title="Messaging" copy="What every design should get across.">
            <div className="grid gap-4">
              <Lines label="Key messages and slogans" items={details.messages} onChange={messages => edit({ messages })} placeholder="e.g. Cold brew that wakes the city up" />
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Call to action" value={details.cta} onChange={cta => edit({ cta })} placeholder="e.g. Order on the Brewlab app" />
                <Field label="Products and offer" value={details.offer} onChange={offer => edit({ offer })} placeholder="What you sell, prices, current promos." />
              </div>
            </div>
          </Section>

          <Section id="logos" icon={ShieldCheck} title="Logos" copy="Every version of the logo, each with its job.">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {logos.map(asset => (
                <div key={asset.id} className="group overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121614]">
                  <div className="relative grid aspect-[4/3] place-items-center bg-[repeating-conic-gradient(rgba(255,255,255,0.04)_0%_25%,transparent_0%_50%)] [background-size:18px_18px]">
                    <img src={asset.value} alt={asset.name} className="h-full w-full object-contain p-4" />
                    <button type="button" onClick={() => removeAsset(asset.id)} aria-label={`Delete ${asset.name}`} className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white/70 opacity-100 hover:text-red-300 lg:opacity-0 lg:group-hover:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="p-2">
                    <SpydaSelect ariaLabel={`${asset.name} role`} value={details.roles[asset.id] || 'Other'} onChange={role => setRole(asset.id, role)} options={LOGO_ROLES.map(role => ({ value: role, label: role }))} menuWidth={180}
                      className="h-8 w-full rounded-lg bg-white/[0.05] px-2.5 text-[12px] font-medium hover:bg-white/[0.08]" />
                  </div>
                </div>
              ))}
              <label className={`grid aspect-[4/3] cursor-pointer place-items-center rounded-2xl border border-dashed border-white/15 text-center transition-colors hover:border-primary/40 hover:bg-primary/[0.03] ${busy === 'logo' ? 'pointer-events-none opacity-60' : ''}`}>
                <span className="flex flex-col items-center gap-1.5 text-[12.5px] font-semibold text-muted-foreground">
                  {busy === 'logo' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5 text-primary" />}
                  Upload logos
                  <span className="text-[11px] font-normal">PNG or SVG, transparent is best</span>
                </span>
                <input type="file" accept="image/*" multiple className="sr-only" onChange={event => { void upload(event.target.files, 'logo'); event.target.value = '' }} />
              </label>
            </div>
          </Section>

          <Section id="colours" icon={Palette} title="Colours" copy="The palette, and what each colour is for.">
            {colours.length ? (
              <div className="mb-4 grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 sm:grid-cols-3">
                {colours.map(asset => (
                  <div key={asset.id} className="group overflow-hidden rounded-2xl border border-white/[0.08] bg-[#121614]">
                    <div className="relative h-24" style={{ background: asset.value }}>
                      <button type="button" onClick={() => removeAsset(asset.id)} aria-label={`Delete ${asset.value}`} className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-black/50 text-white/80 opacity-100 hover:text-red-300 lg:opacity-0 lg:group-hover:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
                    </div>
                    <div className="flex items-center gap-2 p-2">
                      <button type="button" onClick={() => void navigator.clipboard?.writeText(asset.value)} title="Copy HEX" className="font-mono text-[12px] font-semibold hover:text-primary">{asset.value}</button>
                      <SpydaSelect ariaLabel={`${asset.value} role`} value={details.roles[asset.id] || 'Accent'} onChange={role => setRole(asset.id, role)} options={COLOUR_ROLES.map(role => ({ value: role, label: role }))} menuWidth={150}
                        className="ml-auto h-7 min-w-0 rounded-lg bg-white/[0.05] px-2 text-[11.5px] font-medium hover:bg-white/[0.08]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <label className={`${field} flex h-11 w-[170px] items-center gap-2 px-2`}>
                <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-full ring-1 ring-white/20" style={{ background: colour }}>
                  <input type="color" aria-label="Pick a colour" value={colour} onChange={event => setColour(event.target.value.toUpperCase())} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
                </span>
                <input value={colour} onChange={event => setColour(event.target.value.toUpperCase())} aria-label="HEX colour" className="min-w-0 flex-1 bg-transparent font-mono text-[13px] outline-none" />
              </label>
              <SpydaSelect ariaLabel="Colour role" value={colourRole} onChange={setColourRole} options={COLOUR_ROLES.map(role => ({ value: role, label: role }))} menuWidth={160}
                className="h-11 w-[140px] rounded-xl border border-white/[0.09] bg-black/25 px-3 text-[13px] hover:bg-white/[0.04]" />
              <button type="button" onClick={() => { if (!/^#[0-9A-F]{6}$/i.test(colour)) return setError('Enter a six-digit HEX colour, like #22C55E.'); setError(''); addAsset({ kind: 'color', name: colourRole, value: colour.toUpperCase() }, colourRole) }}
                className="h-11 rounded-xl bg-primary px-4 text-[13px] font-semibold text-primary-foreground">Add colour</button>
            </div>
          </Section>

          <Section id="type" icon={Type} title="Typography" copy="The typefaces and where each one goes.">
            {fonts.length ? (
              <div className="mb-4 grid gap-3 sm:grid-cols-2">
                {fonts.map(asset => (
                  <div key={asset.id} className="group rounded-2xl border border-white/[0.08] bg-[#121614] p-4">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[40px] leading-none" style={{ fontFamily: asset.value }}>Aa</span>
                      <button type="button" onClick={() => removeAsset(asset.id)} aria-label={`Delete ${asset.value}`} className="text-muted-foreground opacity-100 hover:text-red-300 lg:opacity-0 lg:group-hover:opacity-100"><Trash2 className="h-4 w-4" /></button>
                    </div>
                    <p className="mt-3 truncate text-[14px] font-semibold" style={{ fontFamily: asset.value }}>{asset.value}</p>
                    <p className="mt-0.5 truncate text-[12px] text-muted-foreground" style={{ fontFamily: asset.value }}>{details.tagline || 'The quick brown fox jumps over the lazy dog'}</p>
                    <SpydaSelect ariaLabel={`${asset.value} role`} value={details.roles[asset.id] || 'Body'} onChange={role => setRole(asset.id, role)} options={FONT_ROLES.map(role => ({ value: role, label: role }))} menuWidth={150}
                      className="mt-3 h-8 w-[130px] rounded-lg bg-white/[0.05] px-2.5 text-[12px] font-medium hover:bg-white/[0.08]" />
                  </div>
                ))}
              </div>
            ) : null}
            <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); if (!font.trim()) return; addAsset({ kind: 'font', name: font.trim(), value: font.trim() }, fontRole); setFont('') }}>
              <input value={font} onChange={event => setFont(event.target.value)} placeholder="Font name, e.g. Space Grotesk" aria-label="Font name" className={`${field} h-11 min-w-[200px] flex-1`} />
              <SpydaSelect ariaLabel="Font role" value={fontRole} onChange={setFontRole} options={FONT_ROLES.map(role => ({ value: role, label: role }))} menuWidth={150}
                className="h-11 w-[130px] rounded-xl border border-white/[0.09] bg-black/25 px-3 text-[13px] hover:bg-white/[0.04]" />
              <button disabled={!font.trim()} className="h-11 rounded-xl bg-primary px-4 text-[13px] font-semibold text-primary-foreground disabled:opacity-40">Add font</button>
            </form>
          </Section>

          <Section id="imagery" icon={ImageIcon} title="Imagery" copy="Product shots, past designs and photos that show the look.">
            <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4">
              {imagery.map(item => (
                <div key={item.id} className="group relative aspect-square overflow-hidden rounded-2xl bg-white/[0.03] ring-1 ring-white/[0.06]">
                  <img src={item.image} alt={item.name} className="h-full w-full object-cover" />
                  <button type="button" aria-label={`Delete ${item.name}`} onClick={() => { const next = imagery.filter(entry => entry.id !== item.id); setImagery(next); void saveImagery(brand.id, next) }}
                    className="absolute right-1.5 top-1.5 grid h-7 w-7 place-items-center rounded-full bg-black/60 text-white/80 opacity-100 hover:text-red-300 lg:opacity-0 lg:group-hover:opacity-100"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              <label className={`grid aspect-square cursor-pointer place-items-center rounded-2xl border border-dashed border-white/15 text-center text-[12px] font-semibold text-muted-foreground transition-colors hover:border-primary/40 hover:text-primary ${busy === 'imagery' ? 'pointer-events-none opacity-60' : ''}`}>
                <span className="flex flex-col items-center gap-1">{busy === 'imagery' ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}Add images</span>
                <input type="file" accept="image/*" multiple className="sr-only" onChange={event => { void upload(event.target.files, 'imagery'); event.target.value = '' }} />
              </label>
            </div>
            <div className="mt-4"><Field label="Imagery style" value={details.imagery} onChange={imagery => edit({ imagery })} rows={2} placeholder="e.g. Warm, natural light; close-ups of product; real people, no stock photos." /></div>
          </Section>

          <Section id="motion" icon={Motion} title="Motion" copy="How the brand moves in video and animation.">
            <Field label="Motion style" value={details.motion} onChange={motion => edit({ motion })} rows={3} placeholder="e.g. Snappy, springy entrances; bold kinetic type; quick cuts on the beat; no slow fades." />
          </Section>

          <Section id="guidelines" icon={Check} title="Guidelines" copy="The rules every design must follow.">
            <div className="grid gap-5 sm:grid-cols-2">
              <Lines label="Do" items={details.dos} onChange={dos => edit({ dos })} placeholder="e.g. Keep the logo on a dark background" tone="good" />
              <Lines label="Don't" items={details.donts} onChange={donts => edit({ donts })} placeholder="e.g. Stretch or recolour the logo" tone="bad" />
            </div>
          </Section>

          <Section id="contacts" icon={Globe2} title="Contacts and socials" copy="What goes at the bottom of a flyer or the end of a video.">
            {contacts.length || details.socials.length ? (
              <ul className="mb-4 grid gap-2 sm:grid-cols-2">
                {contacts.map(asset => (
                  <li key={asset.id} className="flex items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2 ring-1 ring-white/[0.06]">
                    <span className="min-w-0 flex-1"><span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{asset.name}</span><span className="block truncate text-[13px]">{asset.value}</span></span>
                    <button type="button" aria-label="Remove" onClick={() => removeAsset(asset.id)} className="text-muted-foreground hover:text-red-300"><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
                {details.socials.map((item, index) => (
                  <li key={`${item.platform}-${index}`} className="flex items-center gap-2 rounded-xl bg-white/[0.03] px-3 py-2 ring-1 ring-white/[0.06]">
                    <span className="min-w-0 flex-1"><span className="block text-[10px] uppercase tracking-wide text-muted-foreground">{item.platform}</span><span className="block truncate text-[13px]">{item.handle}</span></span>
                    <button type="button" aria-label="Remove" onClick={() => edit({ socials: details.socials.filter((_, i) => i !== index) })} className="text-muted-foreground hover:text-red-300"><Trash2 className="h-3.5 w-3.5" /></button>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="grid gap-3">
              <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); if (!contact.trim()) return; addAsset({ kind: 'contact', name: contactKind, value: contact.trim() }); setContact('') }}>
                <SpydaSelect ariaLabel="Contact type" value={contactKind} onChange={setContactKind} options={['Phone', 'Email', 'WhatsApp', 'Address', 'Website'].map(value => ({ value, label: value }))} menuWidth={150}
                  className="h-11 w-[130px] rounded-xl border border-white/[0.09] bg-black/25 px-3 text-[13px] hover:bg-white/[0.04]" />
                <input value={contact} onChange={event => setContact(event.target.value)} placeholder={contactKind} aria-label="Contact" className={`${field} h-11 min-w-[180px] flex-1`} />
                <button disabled={!contact.trim()} className="h-11 rounded-xl bg-white/[0.08] px-4 text-[13px] font-semibold disabled:opacity-40">Add</button>
              </form>
              <form className="flex flex-wrap gap-2" onSubmit={event => { event.preventDefault(); if (!social.handle.trim()) return; edit({ socials: [...details.socials, { platform: social.platform, handle: social.handle.trim() }].slice(0, 10) }); setSocial({ ...social, handle: '' }) }}>
                <SpydaSelect ariaLabel="Social platform" value={social.platform} onChange={platform => setSocial({ ...social, platform })} options={['Instagram', 'TikTok', 'X', 'Facebook', 'LinkedIn', 'YouTube', 'Snapchat'].map(value => ({ value, label: value }))} menuWidth={150}
                  className="h-11 w-[130px] rounded-xl border border-white/[0.09] bg-black/25 px-3 text-[13px] hover:bg-white/[0.04]" />
                <input value={social.handle} onChange={event => setSocial({ ...social, handle: event.target.value })} placeholder="@handle" aria-label="Social handle" className={`${field} h-11 min-w-[180px] flex-1`} />
                <button disabled={!social.handle.trim()} className="h-11 rounded-xl bg-white/[0.08] px-4 text-[13px] font-semibold disabled:opacity-40">Add</button>
              </form>
            </div>
          </Section>
        </div>

        {/* What the AI reads */}
        <aside className="min-w-0 space-y-4 lg:sticky lg:top-16 lg:h-fit">
          <div className="rounded-[26px] border border-white/[0.08] bg-[#0b0f0d]/90 p-5">
            <div className="flex items-center gap-3">
              <ScoreRing score={score} size={54} />
              <div>
                <p className="font-heading text-[15px] font-semibold">{score === 100 ? 'Fully understood' : score >= 60 ? 'Nearly there' : 'Tell Spyda more'}</p>
                <p className="text-[12px] text-muted-foreground">The more you add, the closer every design gets.</p>
              </div>
            </div>
            <ul className="mt-4 space-y-1.5">
              {checklist.map(item => (
                <li key={item.id}>
                  <button type="button" onClick={() => jump(SECTIONS.some(entry => entry.id === item.id) ? item.id : item.id === 'type' ? 'type' : 'identity')} className="flex w-full items-center gap-2.5 rounded-lg px-1.5 py-1 text-left text-[12.5px] hover:bg-white/[0.04]">
                    <span className={`grid h-4 w-4 shrink-0 place-items-center rounded-full ${item.done ? 'bg-primary text-primary-foreground' : 'ring-1 ring-white/20'}`}>{item.done ? <Check className="h-2.5 w-2.5" strokeWidth={3} /> : null}</span>
                    <span className={item.done ? 'text-foreground' : 'text-muted-foreground'}>{item.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-[26px] border border-white/[0.08] bg-[#0b0f0d]/90 p-5">
            <p className="flex items-center gap-2 text-[13px] font-semibold"><Info className="h-4 w-4 text-primary" /> What Spyda AI reads</p>
            <p className="mt-1 text-[12px] text-muted-foreground">Sent with any prompt that says <span className="font-mono text-primary">{mention}</span>.</p>
            <pre className="mt-3 max-h-[320px] overflow-auto whitespace-pre-wrap rounded-2xl bg-black/40 p-3 font-mono text-[11px] leading-relaxed text-white/75 ring-1 ring-white/[0.06]">{brief}</pre>
          </div>
          <p className="px-2 text-[11px] text-muted-foreground">Brands are saved in this browser.</p>
        </aside>
      </div>
    </div>
  )
}
