// Backend + WebAuthn helpers (ported from the vanilla app).
import { MOBILE } from './mobile.js'

export const IS_APPLE = /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent)
export const IS_ANDROID = /Android/.test(navigator.userAgent)
export const BIO = IS_APPLE ? 'Face ID / Touch ID' : IS_ANDROID ? 'fingerprint or face unlock' : 'your fingerprint, face or PIN'
export const VAULT = IS_APPLE ? 'iCloud Keychain' : IS_ANDROID ? 'Google Password Manager' : 'your password manager'
export const webauthnOK = () => !!(window.PublicKeyCredential && navigator.credentials)

// Servidor publicado (Render): um único serviço entrega o frontend e a API na
// mesma origem, então na web o caminho relativo ('') já aponta para ele. No
// APK (Capacitor, origem https://localhost) caminho relativo NÃO existe —
// era isso que fazia o login receber o HTML do app, virar {} e quebrar em
// result.user.name. Por isso o build mobile aponta para o endereço online.
// VITE_API_BASE (build) sempre tem prioridade, para trocar de servidor sem
// mexer no código.
export const ONLINE_API_BASE = 'https://jeffgyn.onrender.com'
const API_BASE = (import.meta.env.VITE_API_BASE || (MOBILE ? ONLINE_API_BASE : '')).replace(/\/$/, '')
export const API_ORIGIN = API_BASE || window.location.origin

// No APK a sessão vai como token Bearer (cookie de terceiros pode ser
// bloqueado pelo WebView); na web, mesma origem, continua só o cookie.
const TOKEN_KEY = 'jeffgyn_session_token'
const sessionToken = () => { try { return API_BASE ? localStorage.getItem(TOKEN_KEY) : null } catch { return null } }
export const clearSessionToken = () => { try { localStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ } }
const saveSessionToken = token => {
  if (!API_BASE || !token) return
  try { localStorage.setItem(TOKEN_KEY, token) } catch { /* ignore */ }
}

export const isServerUnavailable = e => !!e && e.code === 'SERVER_UNAVAILABLE'
const serverUnavailable = () => {
  const e = new Error('Servidor indisponível no momento. Verifique sua internet e tente de novo — ou use uma conta local neste aparelho.')
  e.code = 'SERVER_UNAVAILABLE'
  return e
}

export async function api(path, opts = {}) {
  const url = path.startsWith('http') ? path : (API_BASE + path)
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) }
  const token = sessionToken()
  if (token && !headers.Authorization) headers.Authorization = 'Bearer ' + token
  let r
  try {
    r = await fetch(url, { credentials: 'include', ...opts, headers })
  } catch {
    throw serverUnavailable()
  }
  // Resposta que não é JSON (ex.: HTML de um servidor sem a API, página de
  // erro do proxy) nunca pode virar {} silencioso: é servidor indisponível.
  const text = await r.text().catch(() => '')
  let data = null
  try { data = text ? JSON.parse(text) : null } catch { data = null }
  if (!data || typeof data !== 'object') throw serverUnavailable()
  if (!r.ok) {
    if (r.status === 401) clearSessionToken()
    const e = new Error(data.error || ('HTTP ' + r.status))
    e.status = r.status
    throw e
  }
  if (data.token) saveSessionToken(data.token)
  return data
}

// Garante um usuário válido vindo do servidor; sem isso, nada de .name.
export function requireUser(result) {
  const user = result && result.user
  if (!user || typeof user !== 'object' || !user.id || !user.name) throw serverUnavailable()
  return user
}

/* ---------- conta local (sem servidor, só neste aparelho) ---------- */
const LOCAL_KEY = 'jeffgyn_local_accounts_v1'
export const isLocalUser = user => !!user && user.local === true
const readLocalAccounts = () => {
  try {
    const list = JSON.parse(localStorage.getItem(LOCAL_KEY) || '[]')
    return Array.isArray(list) ? list : []
  } catch { return [] }
}
const writeLocalAccounts = list => localStorage.setItem(LOCAL_KEY, JSON.stringify(list))
const normalizeEmail = email => String(email || '').trim().toLowerCase()

async function hashPassword(password, salt) {
  const input = salt + ':' + password
  if (window.crypto && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input))
    return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
  }
  let h1 = 0x811c9dc5, h2 = 0x01000193
  for (let round = 0; round < 1000; round++) {
    for (let i = 0; i < input.length; i++) {
      h1 = Math.imul(h1 ^ input.charCodeAt(i), 0x01000193) >>> 0
      h2 = Math.imul(h2 + input.charCodeAt(i) + round, 0x85ebca6b) >>> 0
    }
  }
  return h1.toString(16) + h2.toString(16)
}

const publicLocalUser = account => ({ id: account.id, name: account.name, email: account.email, local: true })

export async function registerLocalAccount({ name, email, password }) {
  const cleanName = String(name || '').trim().slice(0, 40)
  const cleanEmail = normalizeEmail(email)
  if (cleanName.length < 2) throw new Error('Informe seu nome (pelo menos 2 caracteres).')
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) throw new Error('Informe um e-mail válido.')
  if (String(password || '').length < 8) throw new Error('A senha precisa ter pelo menos 8 caracteres.')
  const accounts = readLocalAccounts()
  if (accounts.some(a => a.email === cleanEmail)) {
    throw new Error('Já existe uma conta local com este e-mail neste aparelho. Toque em Entrar.')
  }
  const salt = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('')
  const account = {
    id: 'local-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    name: cleanName,
    email: cleanEmail,
    salt,
    passwordHash: await hashPassword(String(password), salt),
    created: new Date().toISOString()
  }
  accounts.push(account)
  writeLocalAccounts(accounts)
  return publicLocalUser(account)
}

export async function loginLocalAccount({ email, password }) {
  const cleanEmail = normalizeEmail(email)
  const account = readLocalAccounts().find(a => a.email === cleanEmail)
  if (!account) {
    throw new Error('Conta local não encontrada neste aparelho. Toque em Criar conta para cadastrar, ou tente o login online quando o servidor voltar.')
  }
  const hash = await hashPassword(String(password || ''), account.salt)
  if (hash !== account.passwordHash) throw new Error('E-mail ou senha incorretos para a conta local deste aparelho.')
  return publicLocalUser(account)
}

export const hasLocalAccount = email => readLocalAccounts().some(a => a.email === normalizeEmail(email))

const bufToB64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const b64uToBuf = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)).buffer

function toCreationOptions(o) {
  o.challenge = b64uToBuf(o.challenge)
  o.user.id = b64uToBuf(o.user.id)
  ;(o.excludeCredentials || []).forEach(c => { c.id = b64uToBuf(c.id) })
  return o
}
function toRequestOptions(o) {
  o.challenge = b64uToBuf(o.challenge)
  ;(o.allowCredentials || []).forEach(c => { c.id = b64uToBuf(c.id) })
  return o
}
function credToJSON(cred) {
  const r = cred.response
  const out = {
    id: cred.id, rawId: bufToB64u(cred.rawId), type: cred.type,
    clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
    authenticatorAttachment: cred.authenticatorAttachment || null,
    response: { clientDataJSON: bufToB64u(r.clientDataJSON) }
  }
  if (r.attestationObject) {
    out.response.attestationObject = bufToB64u(r.attestationObject)
    out.response.transports = r.getTransports ? r.getTransports() : ['internal']
  }
  if (r.authenticatorData) {
    out.response.authenticatorData = bufToB64u(r.authenticatorData)
    out.response.signature = bufToB64u(r.signature)
    out.response.userHandle = r.userHandle ? bufToB64u(r.userHandle) : null
  }
  return out
}
export async function passkeyRegister(name, code) {
  const { cid, options } = await api('/api/register/options', { method: 'POST', body: JSON.stringify({ name, code: code || '' }) })
  const cred = await navigator.credentials.create({ publicKey: toCreationOptions(options) })
  const res = await api('/api/register/verify', { method: 'POST', body: JSON.stringify({ cid, credential: credToJSON(cred) }) })
  return requireUser(res)
}
export async function passkeyLogin() {
  const { cid, options } = await api('/api/login/options', { method: 'POST', body: '{}' })
  const cred = await navigator.credentials.get({ publicKey: toRequestOptions(options) })
  const res = await api('/api/login/verify', { method: 'POST', body: JSON.stringify({ cid, credential: credToJSON(cred) }) })
  return requireUser(res)
}
