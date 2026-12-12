import { useEffect, useMemo, useState } from 'react'
import { Palette } from '../ui/icons'
import { BRANDS_EVENT, completeBrandMention, hasBrandMention, listBrands, mentionedBrands, partialBrandMention, type Brand } from '../../lib/brands'

function useBrands() {
  const [brands, setBrands] = useState<Brand[]>(() => listBrands())
  useEffect(() => {
    const refresh = () => setBrands(listBrands())
    window.addEventListener(BRANDS_EVENT, refresh)
    window.addEventListener('storage', refresh)
    return () => { window.removeEventListener(BRANDS_EVENT, refresh); window.removeEventListener('storage', refresh) }
  }, [])
  return brands
}

function Logo({ brand, size = 32 }: { brand: Brand; size?: number }) {
  const logo = brand.assets.find(asset => asset.kind === 'image' && /primary|icon/i.test(brand.details.roles[asset.id] || '')) ?? brand.assets.find(asset => asset.kind === 'image')
  const colour = brand.assets.find(asset => asset.kind === 'color')?.value
  return (
    <span className="grid shrink-0 place-items-center overflow-hidden rounded-xl ring-1 ring-white/10" style={{ width: size, height: size, background: colour ? `${colour}26` : 'rgba(255,255,255,0.05)' }}>
      {logo ? <img src={logo.value} alt="" className="h-full w-full object-contain p-1" /> : <span className="text-[12px] font-bold" style={{ color: colour || undefined }}>{brand.name.slice(0, 1).toUpperCase()}</span>}
    </span>
  )
}

/**
 * Under a prompt box: while "@b…" or "@brand/…" is being typed, lists the
 * person's brands to pick from; once a brand is mentioned, says it will be used.
 */
export default function BrandMentionMenu({ draft, setDraft, onPicked, className = '' }: {
  draft: string
  setDraft: (text: string) => void
  onPicked?: () => void
  className?: string
}) {
  const brands = useBrands()
  const partial = partialBrandMention(draft)
  const matches = useMemo(() => {
    if (!partial) return []
    const query = partial.query.toLowerCase()
    return brands.filter(brand => !query || brand.details.handle.includes(query) || brand.name.toLowerCase().includes(query)).slice(0, 5)
  }, [brands, partial])
  const used = useMemo(() => (hasBrandMention(draft) ? mentionedBrands(draft, brands) : []), [brands, draft])

  if (partial) {
    return (
      <div role="listbox" aria-label="Brand kits" className={`mx-1 mb-1 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#111513]/95 p-1 shadow-[0_18px_40px_rgba(0,0,0,0.45)] ${className}`}>
        <p className="px-2.5 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Use a brand kit</p>
        {matches.length ? matches.map(brand => (
          <button key={brand.id} type="button" role="option" aria-selected="false"
            onMouseDown={event => event.preventDefault()}
            onClick={() => { setDraft(completeBrandMention(draft, brand.details.handle)); onPicked?.() }}
            className="flex w-full items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-left transition-colors hover:bg-white/[0.06]">
            <Logo brand={brand} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13px] font-semibold">{brand.name}</span>
              <span className="block truncate text-[11px] text-muted-foreground">@brand/{brand.details.handle}{brand.details.tagline ? ` · ${brand.details.tagline}` : ''}</span>
            </span>
          </button>
        )) : (
          <p className="px-2.5 pb-2 text-[12px] text-muted-foreground">No brand matches. Create one under Brand assets in the sidebar.</p>
        )}
      </div>
    )
  }

  if (!used.length) return null
  return (
    <p className={`mx-1 mb-1 flex items-center gap-2 rounded-2xl bg-white/[0.04] px-3 py-1.5 text-[12px] text-muted-foreground ${className}`}>
      <Palette className="h-3.5 w-3.5 shrink-0 text-primary" />
      <span className="min-w-0 truncate">Spyda AI will follow {used.map(brand => brand.name).join(' and ')}: logo, colours, fonts, voice and guidelines.</span>
    </p>
  )
}

export { Logo as BrandLogo, useBrands }
