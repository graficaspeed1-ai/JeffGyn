import { useEffect } from 'react'
import { HashRouter, Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { bindUI } from './components/ui.jsx'
import { ACCENTS } from './lib/format.js'
import { setLang, useLang } from './lib/i18n.js'
import { setNav } from './lib/nav.js'
import { useWakeLock } from './lib/wakelock.js'
import { startFlow } from './sheets.jsx'
import Icon from './components/Icon.jsx'
import TabBar from './components/TabBar.jsx'
import ErrorBoundary from './components/ErrorBoundary.jsx'
import Modals from './components/Modals.jsx'
import Toast from './components/Toast.jsx'
import { SkeletonScreen } from './components/Skeleton.jsx'
import RestTimer from './components/RestTimer.jsx'
import Login from './views/Login.jsx'
import Home from './views/Home.jsx'
import Plan from './views/Plan.jsx'
import RoutineEdit from './views/RoutineEdit.jsx'
import Workout from './views/Workout.jsx'
import Stats from './views/Stats.jsx'
import History from './views/History.jsx'
import Library from './views/Library.jsx'
import Settings from './views/Settings.jsx'
import Admin from './views/Admin.jsx'
import AdminStudentPlan from './views/AdminStudentPlan.jsx'
import WorkoutInbox from './components/WorkoutInbox.jsx'
import MinhaConta from './views/MinhaConta.jsx'
import VideoAnalysis from './views/VideoAnalysis.jsx'
import { syncLabel } from './lib/sync.js'
import { isLocalUser } from './lib/api.js'

bindUI(useUI)   // lets the shared controls open sheets without importing the store at module scope

function applyPrefs(theme, accent) {
  const de = document.documentElement
  de.dataset.theme = theme === 'light' ? 'light' : 'dark'
  de.dataset.accent = ACCENTS[accent] ? accent : 'sky'
  const meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.content = de.dataset.theme === 'light' ? '#f2f2f7' : '#000000'
}

// Indicador discreto da sincronização otimista: só aparece com envio
// pendente/falho. No erro, tocar tenta de novo na hora.
function SyncBadge() {
  const syncStatus = useStore(s => s.syncStatus)
  const user = useStore(s => s.user)
  const pushState = useStore(s => s.pushState)
  if (!user || isLocalUser(user) || syncStatus === 'idle') return null
  return (
    <button id="syncbadge" className={syncStatus === 'error' ? 'error' : ''}
      onClick={() => syncStatus === 'error' && pushState()} aria-live="polite">
      {syncStatus !== 'error' && <span className="btn-spin" aria-hidden="true" />}
      <span>{syncLabel(syncStatus)}</span>
    </button>
  )
}

function Shell() {
  const navigate = useNavigate()
  const loc = useLocation()
  const { S, user, ready } = useStore()
  const isGuest = false
  const langV = useLang()   // re-renders the whole shell when the language (pack) changes
  useEffect(() => { setNav(navigate) }, [navigate])
  useEffect(() => { applyPrefs(S.theme, S.accent) }, [S.theme, S.accent])
  useEffect(() => { setLang(S.lang || 'en') }, [S.lang])
  useEffect(() => { document.documentElement.lang = S.lang || 'en' }, [langV, S.lang])
  // every tab/route change starts at the top of the page
  useEffect(() => { window.scrollTo(0, 0) }, [loc.pathname])
  // bound to the workout, not to the route — checking Stats mid-session keeps the screen on
  useWakeLock(!!S.active && S.keepAwake !== false)

  const authed = !!user
  if (!ready && !authed) return <SkeletonScreen />

  return (
    <>
      {/* keyed on the route: a view that throws is contained, and switching tabs
          re-mounts the boundary, so the tab bar is always a way out */}
      <div id="app" className="vfade" key={loc.pathname}>
        <ErrorBoundary>
          {authed && <WorkoutInbox />}
          {!authed ? <Login /> : (
            <Routes>
              <Route path="/home" element={<Home />} />
              <Route path="/plan" element={<Plan />} />
              <Route path="/plan/r/:id" element={<RoutineEdit />} />
              <Route path="/workout" element={<Workout />} />
              <Route path="/stats" element={<Stats />} />
              <Route path="/analisar" element={<VideoAnalysis />} />
              <Route path="/history" element={<History />} />
              <Route path="/library" element={<Library />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/minha-conta" element={<MinhaConta />} />
              <Route path="/admin" element={user?.admin ? <Admin /> : <Navigate to="/home" replace />} />
              <Route path="/admin/aluno/:id" element={user?.admin ? <AdminStudentPlan /> : <Navigate to="/home" replace />} />
              <Route path="*" element={<Navigate to="/home" replace />} />
            </Routes>
          )}
        </ErrorBoundary>
      </div>
      {authed && <><SyncBadge /><TabBar onStart={startFlow} /><RestTimer /></>}
      {/* Sheets fora de boundary derrubavam o app inteiro (tela branca) se o
          conteúdo lançasse no render; contido aqui, sobra a tela de recarregar. */}
      <ErrorBoundary><Modals /></ErrorBoundary>
      <Toast />
    </>
  )
}

export default function App() {
  const boot = useStore(s => s.boot)
  useEffect(() => { boot() }, [boot])
  return <HashRouter><Shell /></HashRouter>
}
