import { Clapperboard, Download, Image as ImageIcon, Library, MusicNote, Palette, Scissors, Sparkles, type LucideIcon } from '../ui/icons'
import { SlidingPill } from '../ui/MotionKit'
import type { StudioPage } from '../../lib/video/studio-pages'

/**
 * The studio's pages, one job each, left to right in the order a video is
 * made: organise media, make stills, cut, edit, colour, add effects, export.
 * Pages that are still being built show as "Soon" and say what they will do.
 */

const PAGES: Array<{ id: StudioPage; label: string; icon: LucideIcon; key: string; soon?: string; hint: string }> = [
  { id: 'media', label: 'Media', icon: Library, key: '1', hint: 'Bring in and organise your files' },
  { id: 'photo', label: 'Photo', icon: ImageIcon, key: '2', hint: 'Edit your photos: adjust, filters, crop, text, elements, background' },
  { id: 'cut', label: 'Cut', icon: Scissors, key: '3', hint: 'Rough cut, fast: add to end, insert, on top, trim to the playhead' },
  { id: 'edit', label: 'Edit', icon: Clapperboard, key: '4', hint: 'The timeline: clips, titles, music and effects' },
  { id: 'color', label: 'Color', icon: Palette, key: '5', hint: 'Make it look right: wheels, curves, scopes, before and after' },
  { id: 'mixer', label: 'Mixer', icon: Sparkles, key: '6', hint: 'Mix layers: green screen, masks, blend modes, animation' },
  { id: 'sound', label: 'Sound', icon: MusicNote, key: '7', hint: 'All your audio: tracks, a mixer with faders and meters, voice clean-up' },
  { id: 'export', label: 'Export', icon: Download, key: '8', hint: 'Presets for every platform, then download' },
]

export default function PageBar({ page, onChange }: { page: StudioPage; onChange: (page: StudioPage) => void }) {
  return (
    <nav aria-label="Studio pages" className="mac-pagebar flex h-12 shrink-0 items-center overflow-x-auto border-t border-white/[0.06] bg-[#111214] px-2 sm:px-3">
      <div role="tablist" aria-label="Pages" className="mx-auto flex shrink-0 items-center gap-0.5 sm:gap-1 rounded-full bg-white/[0.04] p-1 ring-1 ring-inset ring-white/[0.07]">
        {PAGES.map(item => {
          const active = page === item.id
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={Boolean(item.soon)}
              onClick={() => onChange(item.id)}
              title={item.soon ? `${item.label}, coming soon: ${item.soon}` : `${item.label}: ${item.hint} (Shift+${item.key})`}
              className={`relative isolate inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-semibold sm:px-3.5 transition-colors ${active ? 'text-foreground' : item.soon ? 'cursor-default text-muted-foreground/45' : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground'}`}
            >
              {active ? <SlidingPill id="video-page" className="rounded-full bg-white/[0.14] shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_1px_3px_rgba(0,0,0,0.35)]" /> : null}
              <item.icon className={`h-3.5 w-3.5 ${active ? 'text-primary' : ''}`} />
              <span className={active ? '' : 'hidden sm:inline'}>{item.label}</span>
              {item.soon ? <span className="rounded-full bg-white/[0.06] px-1.5 py-px text-[8px] font-medium uppercase tracking-wider">Soon</span> : null}
            </button>
          )
        })}
      </div>
    </nav>
  )
}

