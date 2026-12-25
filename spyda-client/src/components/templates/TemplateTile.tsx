import type { ReactNode } from 'react'
import TemplateArt from './TemplateArt'

/** A template: a soft coloured tile with the design lifted off two tinted sheets. */

export const TONES = {
  violet: ['#e9dcff', '#cbaaff', '#8f45ff'],
  yellow: ['#fff0c9', '#ffdf8a', '#f3b41f'],
  pink: ['#ffe2e3', '#ffa6ac', '#ff4f63'],
  cyan: ['#d6f6fa', '#93dfe7', '#14b1c4'],
  blue: ['#dce1ff', '#a9b6ff', '#4a5dff'],
  mint: ['#dcf8e4', '#9beab4', '#17a673'],
  orange: ['#ffe6d5', '#ffbd93', '#ff7a2f'],
  magenta: ['#f7dcff', '#e4a6ff', '#c02fd6'],
} as const
export type Tone = keyof typeof TONES
const ORDER = Object.keys(TONES) as Tone[]

const FORMAT_TONES: Record<string, Tone> = {
  'ig-post': 'mint', 'biz-card': 'yellow', a4: 'blue', story: 'cyan', logo: 'violet', poster: 'magenta', presentation: 'orange', invite: 'pink', video: 'pink', 'yt-thumb': 'violet',
  collage: 'yellow', resume: 'orange', square: 'cyan', menu: 'pink', 'wide-video': 'mint', 'fb-post': 'blue', certificate: 'violet', motion: 'orange', pin: 'pink', brochure: 'yellow',
  tiktok: 'violet', ebook: 'cyan', invoice: 'mint', 'web-banner': 'yellow', bio: 'blue', 'phone-wallpaper': 'yellow', 'x-post': 'magenta', 'desktop-wallpaper': 'violet', 'email-header': 'orange',
  'fb-cover': 'cyan', a5: 'yellow', letter: 'violet', leaderboard: 'blue', 'square-ad': 'magenta',
}
/** The same name always gets the same colour. */
export const toneFor = (text: string): Tone => ORDER[[...text].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7) % ORDER.length]

const SHEET = 'absolute inset-0 rounded-[7px] transition-transform duration-300 ease-out motion-reduce:transition-none'

/** The two sheets behind a design. They open a little further when pointed at. */
export function Sheets({ tone }: { tone: Tone }) {
  return (
    <>
      <span aria-hidden="true" className={`${SHEET} -rotate-[5deg] group-hover:-rotate-[8deg]`} style={{ background: TONES[tone][1] }} />
      <span aria-hidden="true" className={`${SHEET} rotate-[5deg] group-hover:rotate-[8deg]`} style={{ background: TONES[tone][2] }} />
    </>
  )
}

/** A whole picture of any shape on a coloured tile. `children` must size itself with max-h-full / max-w-full or cq units. */
export function TemplateStack({ tone, className = '', children }: { tone: Tone; className?: string; children: ReactNode }) {
  return (
    <span className={`relative block w-full overflow-hidden rounded-2xl ${className}`} style={{ background: TONES[tone][0] }}>
      <span className="absolute inset-x-[15%] inset-y-[11%] flex items-center justify-center [container-type:size]">
        <span className="relative isolate block">
          <Sheets tone={tone} />
          <span className="relative block overflow-hidden rounded-[7px] shadow-[0_6px_16px_rgba(20,16,40,0.22)]">{children}</span>
        </span>
      </span>
    </span>
  )
}

export default function TemplateTile({ id, name, detail, width, height, onClick, className = '' }: {
  id: string; name: string; detail?: string; width: number; height: number; onClick: () => void; className?: string
}) {
  const tone = FORMAT_TONES[id] ?? toneFor(id)
  // Very long shapes keep enough height to be read; tall ones run off the bottom edge.
  const ratio = Math.min(2.5, Math.max(0.6, width / height))
  const wide = ratio > 1.15
  return (
    <button type="button" onClick={onClick} className={`group block min-w-0 select-none text-center outline-none ${className}`}>
      <span className="relative block aspect-[4/3] w-full overflow-hidden rounded-2xl transition-transform duration-200 group-active:scale-[0.97] group-focus-visible:ring-2 group-focus-visible:ring-primary group-focus-visible:ring-offset-2 group-focus-visible:ring-offset-background motion-reduce:transform-none" style={{ background: TONES[tone][0] }}>
        <span className="absolute left-1/2 isolate block" style={{ width: wide ? '78%' : ratio > 0.9 ? '62%' : '56%', aspectRatio: ratio, top: wide ? '50%' : '17%', transform: `translate(-50%, ${wide ? '-50%' : '0'})` }}>
          <Sheets tone={tone} />
          <span className="absolute inset-0 overflow-hidden rounded-[7px] shadow-[0_6px_16px_rgba(20,16,40,0.22)]"><TemplateArt id={id} /></span>
        </span>
      </span>
      <span className="mt-2.5 block truncate text-[13px] font-medium text-foreground">{name}</span>
      {detail ? <span className="block truncate text-[11px] text-muted-foreground">{detail}</span> : null}
    </button>
  )
}
