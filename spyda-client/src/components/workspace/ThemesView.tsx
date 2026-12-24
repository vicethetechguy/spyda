import { useEffect, useState } from 'react'
import { Check, Loader2 } from '../ui/icons'
import { THEMES, buyTheme, loadThemeFonts, tryTheme, useThemes, wearTheme, type Theme } from '../../lib/themes/themes'
import { spydaConfirm } from '../SpydaDialog'
import { isFreePeriod } from '../../lib/free-period'

/**
 * A small Spyda in the theme's own colours. The same classes as the app, inside
 * a [data-theme] box, so the picture can never promise something else.
 */
function ThemePicture({ theme, wide }: { theme: Theme; wide?: boolean }) {
  return (
    <div data-theme={theme.id} aria-hidden="true" className={`relative h-44 select-none overflow-hidden bg-background text-foreground ${wide ? 'sm:h-auto sm:min-h-72 sm:flex-[1.6]' : ''}`}>
      <div className="theme-art absolute inset-0" />
      <div className="absolute inset-0 flex gap-2.5 p-3">
        <div className="flex w-9 flex-col items-center gap-1.5 rounded-2xl bg-[linear-gradient(180deg,#0f7a59_0%,#0b5a42_32%,#08291f_70%,#050c0a_100%)] py-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]">
          <span className="h-5 w-5 rounded-full bg-white" />
          {[0, 1, 2, 3].map(dot => <span key={dot} className="h-1.5 w-1.5 rounded-full bg-white/40" />)}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2.5">
          <div className="glass flex h-8 shrink-0 items-center justify-between rounded-xl border px-3">
            <span className="h-1.5 w-14 rounded-full bg-white/25" />
            <span className="h-4 w-4 rounded-full bg-primary" />
          </div>
          <div className="flex flex-1 flex-col justify-between rounded-xl border border-white/[0.08] bg-surface/80 p-3">
            <div>
              <p className="font-heading text-[17px] font-semibold leading-tight">Make it yours</p>
              <p className="mt-1 text-[10px] text-muted-foreground">Your next design starts here.</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="theme-button rounded-lg bg-primary px-3 py-1.5 text-[10px] font-semibold text-primary-foreground">New design</span>
              <span className="rounded-lg bg-primary/10 px-3 py-1.5 text-[10px] font-semibold text-primary">Templates</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** The theme shop: one free look and six to buy once, from the simplest to the richest. */
export default function ThemesView({ onOpenWallet }: { onOpenWallet: () => void }) {
  const { chosen, trying, owned, balance, shop } = useThemes()
  const gift = isFreePeriod()
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ id: string; text: string; wallet?: boolean } | null>(null)

  useEffect(() => loadThemeFonts(THEMES.map(theme => theme.id)), [])

  const run = async (theme: Theme, work: () => Promise<void>) => {
    setBusy(theme.id)
    setProblem(null)
    try { await work() } catch (error) {
      const text = error instanceof Error ? error.message : 'Something went wrong. Please try again.'
      setProblem({ id: theme.id, text, wallet: /does not have enough/.test(text) })
    } finally { setBusy(null) }
  }

  const buy = async (theme: Theme) => {
    if (balance !== null && balance < theme.price) {
      setProblem({ id: theme.id, text: `You need ${(theme.price - balance).toLocaleString()} more credits for ${theme.name}.`, wallet: true })
      return
    }
    const yes = await spydaConfirm({
      title: `Buy ${theme.name} for ${theme.price.toLocaleString()} credits?`,
      message: 'You pay once. It is yours for good, on every device you sign in to.',
      confirmLabel: 'Buy theme',
    })
    if (yes) await run(theme, () => buyTheme(theme.id))
  }

  return (
    <div className="mx-auto w-full max-w-6xl p-4 sm:p-8">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-white/[0.06] pb-6">
        <div>
          <h2 className="font-heading text-3xl font-bold text-foreground">Themes</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-muted-foreground">Change how all of Spyda looks. {gift ? 'Merry Christmas: use any theme free until January 1. Buy one to keep it after that, on every device.' : 'Try any theme free, then pay once to keep it on every device.'} Your designs keep their own colours.</p>
        </div>
        {balance !== null ? <p className="text-sm text-muted-foreground">Your wallet: <b className="font-semibold text-foreground">{balance.toLocaleString()} credits</b></p> : null}
      </header>
      {shop === 'off' ? <p className="mt-5 rounded-xl border border-white/[0.08] bg-surface px-4 py-3 text-sm text-muted-foreground">Themes go on sale soon. You can already try them all.</p> : null}
      {shop === 'offline' ? <p role="alert" className="mt-5 rounded-xl border border-white/[0.08] bg-surface px-4 py-3 text-sm text-muted-foreground">We could not check which themes you own. Check your connection and open this page again.</p> : null}

      <ul className="mt-6 grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {THEMES.map(theme => {
          const mine = owned.has(theme.id), on = chosen === theme.id, tried = trying === theme.id
          // The top theme takes a full row of its own.
          const wide = theme === THEMES[THEMES.length - 1]
          return (
            <li key={theme.id} className={`flex flex-col overflow-hidden rounded-2xl border bg-surface transition-colors ${wide ? 'sm:col-span-2 sm:flex-row xl:col-span-3' : ''} ${on || tried ? '!border-primary/60' : 'border-white/[0.08]'}`}>
              <ThemePicture theme={theme} wide={wide} />
              <div className="flex flex-1 flex-col p-5">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="text-base font-semibold text-foreground">{theme.name}</h3>
                  <span className="shrink-0 text-sm font-semibold text-primary">{mine ? (theme.price ? 'Yours' : 'Free') : `${theme.price.toLocaleString()} credits`}</span>
                </div>
                <p className="mt-1 text-sm leading-6 text-muted-foreground">{theme.line}</p>
                <ul className="mb-5 mt-3 space-y-1.5 text-[13px] leading-5 text-foreground/85">
                  {theme.perks.map(perk => <li key={perk} className="flex gap-2"><Check aria-hidden className="mt-0.5 h-4 w-4 shrink-0 text-primary" />{perk}</li>)}
                </ul>
                {problem?.id === theme.id ? (
                  <p role="alert" className="mb-3 text-[13px] leading-5 text-amber-200">{problem.text}{problem.wallet ? <> <button type="button" onClick={onOpenWallet} className="font-semibold text-foreground underline underline-offset-2">Top up your wallet</button></> : null}</p>
                ) : null}
                <div className="mt-auto flex gap-2">
                  {on ? (
                    <span className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary/10 text-sm font-semibold text-primary"><Check aria-hidden className="h-4 w-4" /> In use</span>
                  ) : mine ? (
                    <button type="button" disabled={busy !== null} onClick={() => void run(theme, () => wearTheme(theme.id))} className="inline-flex h-11 flex-1 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60">Use this theme</button>
                  ) : (
                    <>
                      {gift ? <button type="button" disabled={busy !== null} onClick={() => void run(theme, () => wearTheme(theme.id))} className="spyda-glass inline-flex h-11 flex-1 items-center justify-center rounded-xl px-4 text-sm font-semibold">Use it free</button>
                        : <button type="button" aria-pressed={tried} onClick={() => tryTheme(tried ? null : theme.id)} className="spyda-glass inline-flex h-11 flex-1 items-center justify-center rounded-xl px-4 text-sm font-semibold">{tried ? 'Stop trying' : 'Try it'}</button>}
                      {shop === 'open' ? (
                        <button type="button" disabled={busy !== null} aria-label={`Buy ${theme.name} for ${theme.price.toLocaleString()} credits`} onClick={() => void buy(theme)} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60">
                          {busy === theme.id ? <Loader2 aria-hidden className="h-4 w-4 animate-spin" /> : null} Buy
                        </button>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
