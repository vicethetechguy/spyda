import { SpydaDialogHost } from './components/SpydaDialog'
import TooltipLayer from './components/ui/TooltipLayer'
import { DownloadProvider } from './components/DownloadProvider'
import { FeedbackHost } from './components/feedback/FeedbackHost'
import InstallCard from './components/InstallCard'
import UpdateReady from './components/UpdateReady'
import { NewerElsewhere, OpenLatest } from './components/SyncStatus'
import { Suspense, lazy, useEffect, useRef, useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation, useParams } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/AuthContext'
import Landing from './pages/Landing'
import SpydaSplash from './components/SpydaSplash'
import WorkspaceErrorBoundary from './components/WorkspaceErrorBoundary'
import { supabase } from './lib/supabase'
import { devPreviewEnabled } from './lib/dev-preview'
import { BETA_JOIN_PATH, betaJoinPending } from './lib/beta'
import { pages, trackPage } from './lib/route-preload'
import { MotionRoot } from './components/ui/MotionKit'
import ThemeHost from './components/ThemeHost'
import RouteMotion from './components/RouteMotion'

// Only the landing page is on the critical path. The workspace, admin and auth
// screens (and Paystack, which the workspace pulls in) download when visited,
// and the layer editor brings Konva and the cut-out tooling only when opened.
const CHUNK_RELOAD_KEY = 'spyda.chunkReloadAt'

/**
 * A tab opened before a deploy asks for chunk hashes that no longer exist. One
 * reload picks up the new build; the timestamp stops a genuinely broken chunk
 * from reloading forever.
 */
function lazyRoute<T extends React.ComponentType>(load: () => Promise<{ default: T }>) {
  return lazy(() => trackPage(load).catch(error => {
    try {
      const last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0)
      if (Date.now() - last > 30_000) {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
        window.location.reload()
        return new Promise<never>(() => undefined)
      }
    } catch {
      // storage unavailable: fall through to the error
    }
    throw error
  }))
}

const Workspace = lazyRoute(pages.workspace)
const Auth = lazyRoute(pages.auth)
const Beta = lazyRoute(pages.beta)
const Admin = lazyRoute(pages.admin)
const Notifications = lazyRoute(pages.notifications)
const Editor = lazyRoute(pages.editor)
const Shared = lazyRoute(pages.shared)
const NewCanvas = lazyRoute(pages.newCanvas)
const CanvasHome = lazyRoute(pages.canvas)
const MotionPipeline = lazyRoute(pages.motion)

/** One editor per design: opening another design from the canvas mounts a fresh editor. */
function KeyedEditor() {
  const { projectId } = useParams<{ projectId: string }>()
  return <Editor key={projectId} />
}
const VideoEditor = lazyRoute(pages.video)
const Studio = lazyRoute(pages.studio)
const Drive = lazyRoute(pages.drive)
const DocsEditor = lazyRoute(pages.docs)
const SheetsEditor = lazyRoute(pages.sheets)

/** Each Doc or Sheet mounts its own editor. */
function KeyedDocs() {
  const { docId } = useParams<{ docId: string }>()
  return <DocsEditor key={docId} />
}
function KeyedSheets() {
  const { sheetId } = useParams<{ sheetId: string }>()
  return <SheetsEditor key={sheetId} />
}

const SPLASH_SEEN_KEY = 'spyda.splashSeen'

/** The brand splash plays once per browser session, not on every reload. */
function shouldShowSplash() {
  try {
    if (window.sessionStorage.getItem(SPLASH_SEEN_KEY)) return false
    window.sessionStorage.setItem(SPLASH_SEEN_KEY, '1')
    return true
  } catch {
    return true
  }
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { session, loading } = useAuth()
  const [securityState, setSecurityState] = useState<'checking' | 'allowed' | 'mfa-required'>('checking')
  // The account that last passed the check. Coming back to the tab renews the
  // session; the page stays up while that same account is checked again.
  const cleared = useRef<string | null>(null)
  const allowLocalPreview = devPreviewEnabled()

  useEffect(() => {
    let active = true
    if (!session) {
      cleared.current = null
      setSecurityState(allowLocalPreview ? 'allowed' : 'checking')
      return () => { active = false }
    }

    const account = session.user.id
    if (cleared.current !== account) setSecurityState('checking')
    supabase.auth.mfa.getAuthenticatorAssuranceLevel().then(({ data }) => {
      if (!active) return
      const needsCode = data?.nextLevel === 'aal2' && data?.currentLevel !== 'aal2'
      cleared.current = needsCode ? null : account
      setSecurityState(needsCode ? 'mfa-required' : 'allowed')
    }).catch(() => {
      if (!active) return
      cleared.current = account
      setSecurityState('allowed')
    })
    return () => { active = false }
  }, [allowLocalPreview, session])

  if (loading) {
    return <SpydaSplash message="Checking your workspace access" />
  }

  if (!session && !allowLocalPreview) {
    return <Navigate to="/auth" replace />
  }

  if (session && securityState === 'mfa-required') {
    return <Navigate to="/auth" replace />
  }

  if (securityState === 'checking') {
    return <SpydaSplash message="Checking account security" />
  }

  return <>{children}</>
}

/** A confirmation email may open the home page; someone who was joining the beta carries on there. */
function BetaReturn() {
  const { session } = useAuth()
  const { pathname } = useLocation()
  return session && pathname === '/' && betaJoinPending() ? <Navigate to={BETA_JOIN_PATH} replace /> : null
}

function App() {
  const [showSplash, setShowSplash] = useState(shouldShowSplash)
  const [splashLeaving, setSplashLeaving] = useState(false)

  useEffect(() => {
    if (!showSplash) return
    // Fade for the last 260ms instead of cutting to the app.
    const leaveTimer = window.setTimeout(() => setSplashLeaving(true), 1500)
    const splashTimer = window.setTimeout(() => setShowSplash(false), 1760)
    return () => {
      window.clearTimeout(leaveTimer)
      window.clearTimeout(splashTimer)
    }
  }, [showSplash])

  if (showSplash) {
    return <SpydaSplash leaving={splashLeaving} />
  }

  return (
    <MotionRoot>
    <AuthProvider>
      <BrowserRouter>
        <RouteMotion />
        <ThemeHost />
        <BetaReturn />
        <DownloadProvider>
        <TooltipLayer />
        <SpydaDialogHost />
        <FeedbackHost />
        <InstallCard />
        <UpdateReady />
        <NewerElsewhere />
        {/* The only boundary: with one per page, every move would flash the loading screen
            instead of keeping the current page up (see RouteMotion). */}
        <Suspense fallback={<SpydaSplash message="Loading" />}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/beta" element={<Beta />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="/workspace" element={
            <ProtectedRoute>
              <WorkspaceErrorBoundary>
                <Workspace />
              </WorkspaceErrorBoundary>
            </ProtectedRoute>
          } />
          <Route path="/notifications" element={
            <ProtectedRoute>
              <Notifications />
            </ProtectedRoute>
          } />
          <Route path="/motion/animator" element={<ProtectedRoute><MotionPipeline key="animator" /></ProtectedRoute>} />
          <Route path="/motion" element={
            <ProtectedRoute>
              <MotionPipeline />
            </ProtectedRoute>
          } />
          <Route path="/canvas" element={
            <ProtectedRoute>
              <CanvasHome />
            </ProtectedRoute>
          } />
          <Route path="/editor/new" element={
            <ProtectedRoute>
              <NewCanvas />
            </ProtectedRoute>
          } />
          <Route path="/editor/:projectId" element={
            <ProtectedRoute>
              <WorkspaceErrorBoundary>
                <KeyedEditor />
              </WorkspaceErrorBoundary>
            </ProtectedRoute>
          } />
          {['/studio', '/studio/:docId'].map(path => (
            <Route key={path} path={path} element={
              <ProtectedRoute>
                <WorkspaceErrorBoundary>
                  <Studio />
                </WorkspaceErrorBoundary>
              </ProtectedRoute>
            } />
          ))}
          <Route path="/shared" element={<ProtectedRoute><Shared /></ProtectedRoute>} />
          <Route path="/latest" element={<ProtectedRoute><OpenLatest /></ProtectedRoute>} />
          <Route path="/video" element={
            <ProtectedRoute>
              <WorkspaceErrorBoundary>
                <VideoEditor />
              </WorkspaceErrorBoundary>
            </ProtectedRoute>
          } />
          {['/drive', '/drive/folder/:folderId'].map(path => (
            <Route key={path} path={path} element={
              <ProtectedRoute>
                <WorkspaceErrorBoundary>
                  <Drive />
                </WorkspaceErrorBoundary>
              </ProtectedRoute>
            } />
          ))}
          <Route path="/docs/:docId" element={
            <ProtectedRoute>
              <WorkspaceErrorBoundary>
                <KeyedDocs />
              </WorkspaceErrorBoundary>
            </ProtectedRoute>
          } />
          <Route path="/sheets/:sheetId" element={
            <ProtectedRoute>
              <WorkspaceErrorBoundary>
                <KeyedSheets />
              </WorkspaceErrorBoundary>
            </ProtectedRoute>
          } />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
        </DownloadProvider>
      </BrowserRouter>
    </AuthProvider>
    </MotionRoot>
  )
}

export default App
