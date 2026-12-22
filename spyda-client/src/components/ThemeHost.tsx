import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/AuthContext'
import { loadThemes, themeById, themePath, tryTheme, useThemes } from '../lib/themes/themes'

/** Keeps the theme in step with the page and the account, and says so while one is only being tried. */
export default function ThemeHost() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { user, loading } = useAuth()
  const { trying, shown } = useThemes()
  const userId = user?.id ?? null

  useEffect(() => themePath(pathname), [pathname])
  useEffect(() => { if (!loading) void loadThemes(userId) }, [loading, userId])

  if (!trying || shown !== trying) return null
  const theme = themeById(trying)
  return (
    <div role="status" className="fixed inset-x-0 bottom-[max(1rem,env(safe-area-inset-bottom))] z-[90] mx-auto flex w-fit max-w-[calc(100vw-2rem)] items-center gap-2 rounded-2xl border border-white/[0.12] bg-[#15161a] p-2 pl-4 text-sm text-foreground shadow-[0_18px_50px_rgba(0,0,0,0.55)]">
      <span className="min-w-0 truncate">Trying <b className="font-semibold">{theme.name}</b></span>
      <button type="button" onClick={() => tryTheme(null)} className="h-9 shrink-0 rounded-xl px-3 font-semibold text-muted-foreground transition-colors hover:text-foreground">Stop</button>
      <button type="button" onClick={() => navigate('/workspace?view=themes')} className="h-9 shrink-0 rounded-xl bg-primary px-3.5 font-semibold text-primary-foreground">Get it for {theme.price.toLocaleString()}</button>
    </div>
  )
}
