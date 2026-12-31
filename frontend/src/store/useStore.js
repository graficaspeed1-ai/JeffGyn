import { create } from 'zustand'
import { api, isLocalUser, clearSessionToken } from '../lib/api.js'
import { localTZ } from '../lib/format.js'
import { registerCustom } from '../lib/exercises.js'
import { DEMO, DEMO_SEEDED } from '../lib/demo.js'
import { MOBILE, nativeLoad, nativeSave, syncReminder } from '../lib/mobile.js'
import { retryDelayMs } from '../lib/sync.js'

const KEY = 'gym_state_v1'
export const DEF = {
  unit: 'kg', restSec: 90, sound: true, keepAwake: true, lang: 'pt',
  theme: 'light', accent: 'sky', body: 'male', targetW: null,
  bodyweight: [], profile: { age: null, heightCm: null, weightKg: null }, routines: [], week: {}, dayPlan: {},
  exWeights: {}, workouts: [], active: null, customEx: [], gifSize: 'full',
  // effort: which per-set effort scale is logged — 'none' | 'rir' | 'rpe'. null, not 'none', so
  // that a profile which never chose (loaded state is overlaid on DEF, on every path: local,
  // server pull, backup import) still falls back to the `showRir` boolean this replaced and
  // keeps the column it had. See effortOf.
  reminder: { on: false, time: '08:00', tz: null }, effort: null,
  // macroGoal: meta diária salva na Calculadora de macros (Stats) —
  // { objetivo, pesoKg, kcal, proteina, carboidrato, gordura, fibra, ts } ou null.
  macroGoal: null,
  // videoAnalyses: resumos salvos do Analisar vídeo (sem o vídeo, que nunca
  // sai do aparelho) — [{ id, d, ts, exercicio, totalReps, notaMedia, reps… }]
  videoAnalyses: [],
  // readiness: registro opcional do dia no Painel (Estatísticas) —
  // [{ d, sono (horas|null), prontidao (1–5|null), ts }], um por dia.
  readiness: [],
  // somatotipoQuiz: resultado salvo do quiz de tipo de corpo (Estatísticas) —
  // { respostas, resultado, ts } ou null. Refazer sobrescreve.
  somatotipoQuiz: null
}
const clone = o => JSON.parse(JSON.stringify(o))

const OWNER_KEY = 'gym_state_owner'
export function sanitizeState(raw) {
  const base = clone(DEF)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const S = Object.assign(base, raw)
  for (const k of ['bodyweight', 'routines', 'workouts', 'customEx', 'videoAnalyses', 'readiness']) if (!Array.isArray(S[k])) S[k] = []
  for (const k of ['week', 'dayPlan', 'exWeights', 'profile', 'reminder']) if (!S[k] || typeof S[k] !== 'object' || Array.isArray(S[k])) S[k] = clone(DEF[k])
  if (!S.somatotipoQuiz || typeof S.somatotipoQuiz !== 'object' || Array.isArray(S.somatotipoQuiz)
    || !S.somatotipoQuiz.respostas || typeof S.somatotipoQuiz.respostas !== 'object') S.somatotipoQuiz = null
  return S
}
function loadState() {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return sanitizeState(JSON.parse(raw))
  } catch (e) { /* ignore */ }
  return clone(DEF)
}

const hasData = st => !!((st.workouts || []).length || (st.routines || []).length || (st.bodyweight || []).length)

export const useStore = create((set, get) => {
  let pushTm = null
  let saveTm = null
  let retryTm = null
  let retryAttempt = 0
  let pushing = false
  let pushQueued = false

  // Mobile build: mirror the state into a file in the app's data directory (survives WebView
  // storage eviction) and keep the native reminder schedule in step with the weekly plan.
  const nativePersist = () => {
    clearTimeout(saveTm)
    saveTm = setTimeout(() => { saveTm = null; nativeSave(get().S); syncReminder(get().S) }, 800)
  }

  const persist = (S, push = true) => {
    S._ts = Date.now()
    registerCustom(S.customEx)
    try { localStorage.setItem(KEY, JSON.stringify(S)) } catch (e) { /* quota/private mode: keep running in memory */ }
    set({ S })
    if (MOBILE) nativePersist()
    if (push && get().user && !isLocalUser(get().user)) {
      // Interface otimista: já está salvo no aparelho e na tela; o indicador
      // mostra "sincronizando" e o servidor confirma depois.
      if (get().syncStatus !== 'syncing') set({ syncStatus: 'pending' })
      clearTimeout(pushTm)
      pushTm = setTimeout(() => get().pushState(), 1500)
    }
  }

  // A setting changed right before switching away/closing the tab must not get lost mid-debounce
  // (e.g. setting the reminder time then immediately backgrounding to test it). On mobile the
  // same applies to the file mirror — backgrounding is often the last thing before the OS
  // kills the app.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'hidden') return
    if (MOBILE && saveTm) {
      clearTimeout(saveTm)
      saveTm = null
      nativeSave(get().S)
    }
    if (pushTm) {
      clearTimeout(pushTm)
      pushTm = null
      get().pushState()
    }
  })

  // Voltou a internet: tenta sincronizar o que ficou pendente, sem esperar
  // a próxima alteração nem o próximo login.
  window.addEventListener('online', () => {
    if (localStorage.getItem('gym_dirty') === '1') get().pushState()
  })

  // Everything a sign-out leaves behind on this device, whichever way it was triggered.
  const clearLocalSession = () => { clearSessionToken()
    get().setUser(null)
    localStorage.removeItem('gym_guest')
    localStorage.removeItem('gym_dirty')
    localStorage.removeItem(KEY)
    localStorage.removeItem(OWNER_KEY)
    persist(clone(DEF), false)
  }

  return {
    S: (() => { const s = loadState(); registerCustom(s.customEx); return s })(),
    user: (() => { try { return JSON.parse(localStorage.getItem('gym_user')) || null } catch { return null } })(),
    ready: false,
    syncStatus: 'idle', // idle | pending | syncing | error
    lastSyncAt: null,

    // Mutate a draft of S via producer fn, then persist + schedule sync.
    update(mut, push = true) {
      const S = clone(get().S)
      mut(S)
      persist(S, push)
    },
    replaceState(S, push = false) { persist(clone(S), push) },

    isGuest: () => localStorage.getItem('gym_guest') === '1',
    setGuest(v) { localStorage.removeItem('gym_guest'); set({}) },

    setUser(u) {
      if (u) {
        // State on this device belongs to whoever last owned it. A different
        // account signing in must never inherit (or push over its own server
        // data) the previous person's workouts.
        const owner = localStorage.getItem(OWNER_KEY)
        if (owner && owner !== u.id) {
          localStorage.removeItem('gym_dirty')
          persist(clone(DEF), false)
        }
        localStorage.setItem(OWNER_KEY, u.id)
        localStorage.setItem('gym_user', JSON.stringify(u)); localStorage.removeItem('gym_guest')
      } else localStorage.removeItem('gym_user')
      set({ user: u })
    },

    async pushState() {
      if (!get().user || isLocalUser(get().user)) return
      clearTimeout(pushTm)
      if (pushing) { pushQueued = true; return }
      pushing = true
      set({ syncStatus: 'syncing' })
      try {
        await api('/api/data', { method: 'PUT', body: JSON.stringify({ state: get().S }) })
        localStorage.removeItem('gym_dirty')
        retryAttempt = 0
        clearTimeout(retryTm); retryTm = null
        set({ syncStatus: 'idle', lastSyncAt: Date.now() })
      } catch (e) {
        if (e.status === 409) {
          localStorage.removeItem('gym_dirty')
          set({ syncStatus: 'idle' })
          await get().pullState()
        } else {
          // Não desfaz nada na tela: o dado continua salvo no aparelho,
          // o indicador avisa e a nova tentativa é automática (5s→60s).
          localStorage.setItem('gym_dirty', '1')
          set({ syncStatus: 'error' })
          clearTimeout(retryTm)
          retryTm = setTimeout(() => get().pushState(), retryDelayMs(retryAttempt++))
        }
      } finally {
        pushing = false
        if (pushQueued) { pushQueued = false; get().pushState() }
      }
    },
    async pullState() { if (isLocalUser(get().user)) return
      try {
        const { state } = await api('/api/data')
        const S = get().S
        const dirty = localStorage.getItem('gym_dirty') === '1'
        if (state && (!hasData(S) || ((state._ts || 0) >= (S._ts || 0) && !dirty))) {
          const active = S.active
          const next = sanitizeState(state)
          if (active) next.active = active
          persist(next, false)
        } else if (hasData(S)) { await get().pushState() }
      } catch (e) { /* offline — keep local */ }
    },

    async signOut() {
      // Local account: signing out only ends the local session so the person can sign in
      // online (e.g. as admin). The plan/workouts on this device are KEPT — clearing the
      // owner lets the next account adopt and sync them instead of wiping the import.
      if (isLocalUser(get().user)) {
        clearSessionToken()
        localStorage.removeItem(OWNER_KEY)
        localStorage.removeItem('gym_guest')
        get().setUser(null)
        return
      }
      try { await get().pushState(); await api('/api/logout', { method: 'POST', body: '{}' }) } catch (e) { /* */ }
      clearLocalSession()
    },

    // "Sign out everywhere": the server bumps this profile's session version, which kills every
    // session it has on any device — this browser included, so the app has to end up exactly
    // where a normal signOut leaves it. Unlike signOut the request is NOT swallowed: if it fails
    // the sessions elsewhere are all still valid, and wiping this device's copy of the data
    // would sign the user out of the one place the bump didn't reach. Caller reports the error.
    async signOutAll() {
      await get().pushState()   // never throws — stores gym_dirty and moves on when offline
      await api('/api/logout/all', { method: 'POST', body: '{}' })
      clearLocalSession()
    },

    // Demo build only: drop the seeded example profile back in (Settings → "Reset demo data").
    // Dynamic import so the generator never ships in a self-hosted bundle.
    async resetDemo() {
      const { buildDemoState } = await import('../lib/demoSeed.js')
      localStorage.removeItem('gym_dirty')
      persist(sanitizeState(buildDemoState()), false)
    },

    // Boot: ask the server who we are, then pull.
    async boot() {
      // Mobile build: no backend either — restore from the file mirror (the durable copy;
      // localStorage may have been evicted since the last run) and go straight in.
      if (MOBILE) {
        const saved = await nativeLoad()
        const S = get().S
        if (saved && (!hasData(S) || (saved._ts || 0) >= (S._ts || 0))) {
          persist(sanitizeState(saved), false)
        } else if (hasData(S)) {
          nativeSave(S)   // first run after an update from a file-less version: seed the mirror
        }
        get().setGuest(false); if (get().user && !isLocalUser(get().user)) { (async () => { try { const me = await api('/api/me'); if (me.user && me.user.name) { get().setUser(me.user); await get().pullState() } } catch (e) { if (e.status === 401 && e.code === 'session_invalid') get().setUser(null) } })() }
        syncReminder(get().S)
        set({ ready: true })
        return
      }
      // Demo build (GitHub Pages): no backend at all — seed once, stay in guest mode.
      if (DEMO) {
        if (!localStorage.getItem(DEMO_SEEDED)) {
          localStorage.setItem(DEMO_SEEDED, '1')
          await get().resetDemo()
        }
        get().setGuest(false)
        set({ ready: true })
        return
      }
      try {
        const me = await api('/api/me')
        if (me.user && me.user.name) { get().setUser(me.user) } else { get().setUser(null) }
        await get().pullState()
        // Re-stamp the reminder's timezone on every load — keeps it correct if you're travelling,
        // without needing to revisit Settings.
        const tz = localTZ()
        if (get().S.reminder?.on && get().S.reminder.tz !== tz) {
          get().update(s => { s.reminder = { ...s.reminder, tz } })
        }
      } catch (e) {
        if (e.status === 401 && e.code === 'session_invalid') get().setUser(null)
      }
      set({ ready: true })
    }
  }
})

export { hasData }
