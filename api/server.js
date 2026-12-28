/* opengym-api — passkey (WebAuthn) auth + per-user state storage for openGym
   No framework, JSON-file storage, signed session cookies.               */
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  generateRegistrationOptions, verifyRegistrationResponse,
  generateAuthenticationOptions, verifyAuthenticationResponse
} from '@simplewebauthn/server';
import webpush from 'web-push';

const PORT = +(process.env.PORT || 3000);
const DATA = process.env.DATA_DIR || '/data';
// Render provides the public hostname automatically. Use it as the WebAuthn
// relying-party ID and HTTPS origin unless explicitly overridden.
const PUBLIC_HOST = process.env.RENDER_EXTERNAL_HOSTNAME || 'localhost';
const RP_ID = process.env.RP_ID || PUBLIC_HOST;
const ORIGIN = process.env.ORIGIN || (PUBLIC_HOST === 'localhost' ? 'http://localhost:8080' : 'https://' + PUBLIC_HOST);
const RP_NAME = process.env.RP_NAME || 'Meu JeffGyn';
// Admin dashboard (issue): admins are matched by uid or by owner e-mail (ADMIN_EMAILS);
// INVITE_ONLY gates new signups behind a code the admin generates; it defaults
// ON when an owner is configured (see below), off for a fresh self-host. ADMIN_EMAILS survives ephemeral-disk redeploys:
// the owner re-registers/logs in with that e-mail and is admin again, even if another
// account was created first after the wipe.
const ADMIN_UIDS = (process.env.ADMIN_UIDS || '').split(',').map(s => s.trim()).filter(Boolean);
const ADMIN_EMAILS = (process.env.ADMIN_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
// Invite-only is ON by default whenever an owner is configured (ADMIN_EMAILS/
// ADMIN_UIDS): a public instance must not let strangers create accounts (and
// burn the owner's AI key). Explicit INVITE_ONLY=0/false/no/off opens signup
// again (self-host). Owner e-mails are exempt at registration so the owner can
// always re-register after a wipe, before any admin exists to issue invites.
const INVITE_ONLY = process.env.INVITE_ONLY === undefined
  ? (ADMIN_EMAILS.length > 0 || ADMIN_UIDS.length > 0)
  : !/^(0|false|no|off)$/i.test(process.env.INVITE_ONLY);
// 90 days keeps someone who trains a few times a week permanently signed in without a stolen
// cookie staying good for a year. Overridable because a family instance and one on the open
// internet don't want the same number. Only affects cookies minted from now on — the expiry is
// baked into each cookie when it's issued, so lowering this never cuts an existing session short.
const SESSION_DAYS = Math.max(1, +(process.env.SESSION_DAYS || 90) || 90);
const MAX_BODY = 5 * 1024 * 1024;
// Secure cookies require HTTPS; over plain http://localhost the flag would drop the cookie
const SECURE = /^https:/i.test(ORIGIN) ? ' Secure;' : ''; const SAME_SITE = 'Lax'; const CORS_ORIGINS = new Set(['https://localhost', 'capacitor://localhost', ORIGIN, ...(process.env.CORS_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)]); function corsHeaders(req) { const origin = req.headers.origin || ''; if (!CORS_ORIGINS.has(origin)) return {}; return { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-JeffGyn-Client', 'Vary': 'Origin' }; }

fs.mkdirSync(DATA, { recursive: true });

/* ---------- secret + db ---------- */
// SESSION_SECRET (env) keeps sessions valid across redeploys on ephemeral
// disks. Set it once in the host (Render: generateValue / sync:false) and
// never change it casually: changing it signs everyone out and makes saved
// AI keys undecryptable. Fallback: a file in DATA_DIR (fine for self-host
// with a persistent disk; on ephemeral disk it rotates every redeploy).
const secretFile = path.join(DATA, 'secret');
if (!process.env.SESSION_SECRET && !fs.existsSync(secretFile)) fs.writeFileSync(secretFile, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
const SECRET = (process.env.SESSION_SECRET || fs.readFileSync(secretFile, 'utf8')).trim();
if (SECRET.length < 32) console.error('WARNING: SESSION_SECRET is short (<32 chars); use a long random value.');

/* ---------- external persistence (optional, Supabase/Postgres) ----------
   Without env vars the app keeps working exactly as before (JSON files in
   DATA_DIR). With SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY set on the
   SERVER ONLY (never in the frontend/APK), db + per-user states + VAPID
   keys are mirrored to a `jeffgyn_kv` table (see api/supabase-jeffgyn.sql)
   and restored on boot, so ephemeral-disk redeploys stop erasing accounts.
   Local files remain a cache/backup; remote writes are queued and retried. */
const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const REMOTE = !!(SUPABASE_URL && SUPABASE_KEY);
const remoteQueue = new Map(); // key -> value (latest wins)
let remoteTimer = null, remoteFlushing = false;
// Honest persistence status for /api/health: what is still queued, when the
// last remote write was CONFIRMED, and the last failure (status only, never
// secrets or response bodies).
const remoteStatus = { lastOkAt: null, lastError: null, lastErrorAt: null };
let remoteWaiters = [];
function notifyRemoteWaiters() {
  if (remoteQueue.size || remoteFlushing) return;
  const waiters = remoteWaiters; remoteWaiters = [];
  for (const resolve of waiters) resolve(true);
}
async function remoteFetch(pathname, opts = {}) {
  const r = await fetch(SUPABASE_URL + '/rest/v1/' + pathname, {
    ...opts,
    headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, 'Content-Type': 'application/json', ...(opts.headers || {}) },
    signal: AbortSignal.timeout(15000)
  });
  if (!r.ok) throw new Error('supabase ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 200));
  return r;
}
function queueRemote(key, value) {
  if (!REMOTE) return;
  remoteQueue.set(key, value);
  clearTimeout(remoteTimer);
  remoteTimer = setTimeout(flushRemote, 800);
  remoteTimer.unref?.();
}
async function flushRemote() {
  if (!REMOTE || remoteFlushing) return;
  remoteFlushing = true;
  try {
    // Drain loop: items queued WHILE a batch is in flight are picked up by
    // the next iteration instead of depending on a timer that already fired
    // (the old code returned early when busy and nobody rescheduled, leaving
    // data only on the ephemeral disk until some unrelated later save).
    while (remoteQueue.size) {
      const batch = [...remoteQueue.entries()]; remoteQueue.clear();
      try {
        await remoteFetch('jeffgyn_kv?on_conflict=key', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify(batch.map(([key, value]) => ({ key, value, updated_at: new Date().toISOString() })))
        });
        remoteStatus.lastOkAt = new Date().toISOString();
        remoteStatus.lastError = null; remoteStatus.lastErrorAt = null;
      } catch (e) {
        console.error('remote persistence failed, will retry:', e.message);
        remoteStatus.lastError = String(e.message || e).match(/^supabase \d+/)?.[0] || 'remote write failed';
        remoteStatus.lastErrorAt = new Date().toISOString();
        for (const [k, v] of batch) if (!remoteQueue.has(k)) remoteQueue.set(k, v);
        clearTimeout(remoteTimer); remoteTimer = setTimeout(flushRemote, 15000); remoteTimer.unref?.();
        break;
      }
    }
  } finally { remoteFlushing = false; notifyRemoteWaiters(); }
}
// Wait until everything queued so far is confirmed remotely (used at signup,
// so a 201 never claims success before the account actually persisted).
// Returns true when confirmed/local-only, false on timeout — caller then
// answers with persistence:'pending' instead of pretending it is final.
async function waitRemoteConfirmed(timeoutMs = 10000) {
  if (!REMOTE) return true;
  clearTimeout(remoteTimer);
  flushRemote();
  if (!remoteQueue.size && !remoteFlushing) return !remoteStatus.lastError;
  return Promise.race([
    new Promise(resolve => remoteWaiters.push(resolve)),
    new Promise(resolve => { const t = setTimeout(() => resolve(false), timeoutMs); t.unref?.(); })
  ]).then(() => !remoteQueue.size && !remoteFlushing && !remoteStatus.lastError);
}

const dbFile = path.join(DATA, 'db.json');
let db = { users: [], creds: [], subs: [], invites: [] };
try { db = JSON.parse(fs.readFileSync(dbFile, 'utf8')); }
catch (e) {
  if (fs.existsSync(dbFile)) {
    const backup = dbFile + '.corrupt-' + Date.now();
    try { fs.copyFileSync(dbFile, backup); } catch {}
    console.error('db.json unreadable, preserved copy at', backup, e.message);
  }
}
if (!db || typeof db !== 'object' || Array.isArray(db)) db = { users: [], creds: [], subs: [], invites: [] };
db.users = Array.isArray(db.users) ? db.users : [];
db.creds = Array.isArray(db.creds) ? db.creds : [];
db.subs = db.subs || [];
db.invites = db.invites || [];
db.workoutDeliveries = Array.isArray(db.workoutDeliveries) ? db.workoutDeliveries : [];
db.settings = db.settings || {}; db.settings.aiKeys = db.settings.aiKeys || {}; db.settings.aiModels = db.settings.aiModels || {};
db.billing = (db.billing && typeof db.billing === 'object' && !Array.isArray(db.billing)) ? db.billing : {};
db.anamnesis = (db.anamnesis && typeof db.anamnesis === 'object' && !Array.isArray(db.anamnesis)) ? db.anamnesis : {};
const isAdmin = user => !!user && (user.admin === true || ADMIN_UIDS.includes(user.id)
  || (!!user.email && ADMIN_EMAILS.includes(String(user.email).trim().toLowerCase())));
const SETTINGS_KEY = crypto.createHash('sha256').update(SECRET).digest();
function encryptSetting(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', SETTINGS_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.');
}
function decryptSetting(value) {
  if (!value) return '';
  try {
    const [iv, tag, data] = value.split('.');
    const decipher = crypto.createDecipheriv('aes-256-gcm', SETTINGS_KEY, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch { return ''; }
}
function saveDb() { atomicWrite(dbFile, JSON.stringify(db, null, 2)); queueRemote('db', db); }
function writeState(uid, S) { atomicWrite(stateFile(uid), JSON.stringify(S)); queueRemote('state:' + uid, S); }
function atomicWrite(file, content) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w', 0o600);
  try { fs.writeSync(fd, content); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch {}
}
const stateFile = uid => path.join(DATA, 'state-' + uid.replace(/[^a-zA-Z0-9_-]/g, '') + '.json');
function readState(uid) {
  try { return JSON.parse(fs.readFileSync(stateFile(uid), 'utf8')); } catch { return null; }
}

/* ---------- admin plan editing (routines + weekly schedule of any student) ---------- */
// Whitelist + clamp everything an admin sends for a student's plan, so a malformed
// payload can never corrupt the student's synced state. Only routines/week/dayPlan
// are editable this way; workouts, bodyweight, profile etc. are preserved as-is.
const clampNum = (v, lo, hi, fallback) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : fallback;
};
const cleanStr = (v, max) => String(v ?? '').trim().slice(0, max);
// Plan limits are generous (owner library alone has 94 routines, names up to
// 67 chars) and NEVER truncate silently: anything above a limit refuses the
// whole save with a clear error, so routines/names/notes can't vanish or be
// cut without the admin seeing it. sanitizePlan returns { error } then.
const PLAN_LIMITS = { routines: 300, exercisesPerRoutine: 100, customExAdd: 300, name: 200, notes: 5000, id: 100 };
function sanitizePlanEntry(e, fail) {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return fail('Exercício inválido no plano.');
  const rawId = String(e.id ?? '').trim();
  if (!rawId) return fail('Exercício sem identificação no plano.');
  if (rawId.length > PLAN_LIMITS.id) return fail('Identificação de exercício longa demais.');
  const id = rawId;
  const out = { id, sets: Math.round(clampNum(e.sets, 1, 20, 3)) };
  if (e.mode === 'time' || e.mode === 'reps') out.mode = e.mode;
  if (e.reps !== undefined) out.reps = Math.round(clampNum(e.reps, 1, 200, 10));
  if (e.repsMin !== undefined) out.repsMin = Math.round(clampNum(e.repsMin, 1, 200, out.reps || 10));
  if (e.repsMax !== undefined) out.repsMax = Math.round(clampNum(e.repsMax, 1, 200, out.reps || 10));
  if (e.weight !== undefined) out.weight = clampNum(e.weight, 0, 1000, 0);
  if (e.rest !== undefined) out.rest = Math.round(clampNum(e.rest, 0, 3600, 90));
  if (e.sec !== undefined) out.sec = Math.round(clampNum(e.sec, 1, 7200, 45));
  if (e.min !== undefined) out.min = clampNum(e.min, 1, 600, 20);
  if (e.speed !== undefined) out.speed = clampNum(e.speed, 0, 60, 8);
  if (e.inc !== undefined) out.inc = clampNum(e.inc, 0, 100, 0);
  if (e.bodyweight === true) out.bodyweight = true;
  if (e.side === true) out.side = true;
  for (const [field, max] of [['sg', 64], ['prog', 64], ['note', 1000]]) {
    const v = String(e[field] ?? '').trim();
    if (v.length > max) return fail('Campo ' + field + ' longo demais no plano.');
    if (v) out[field] = v;
  }
  return out;
}
function sanitizePlan(plan) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return null;
  if (!Array.isArray(plan.routines)) return null;
  let error = null;
  const fail = msg => { if (!error) error = msg; return null; };
  if (plan.routines.length > PLAN_LIMITS.routines)
    return { error: 'Plano com ' + plan.routines.length + ' rotinas: o limite é ' + PLAN_LIMITS.routines + '. Nada foi salvo.' };
  const seen = new Set();
  const routines = [];
  for (const r of plan.routines) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) { fail('Rotina inválida no plano. Nada foi salvo.'); break; }
    const id = String(r.id ?? '').trim();
    if (!id) { fail('Rotina sem identificação no plano. Nada foi salvo.'); break; }
    if (id.length > PLAN_LIMITS.id) { fail('Identificação de rotina longa demais. Nada foi salvo.'); break; }
    if (seen.has(id)) { fail('Rotina duplicada no plano (' + id + '). Nada foi salvo.'); break; }
    seen.add(id);
    const name = String(r.name ?? '').trim();
    if (name.length > PLAN_LIMITS.name) { fail('Nome de rotina com mais de ' + PLAN_LIMITS.name + ' caracteres. Nada foi salvo.'); break; }
    const emoji = String(r.emoji ?? '').trim();
    if (emoji.length > 64) { fail('Ícone de rotina inválido. Nada foi salvo.'); break; }
    const notes = String(r.notes ?? '').trim();
    if (notes.length > PLAN_LIMITS.notes) { fail('Notas de rotina com mais de ' + PLAN_LIMITS.notes + ' caracteres. Nada foi salvo.'); break; }
    const prog = String(r.prog ?? '').trim();
    if (prog.length > 64) { fail('Campo prog longo demais no plano. Nada foi salvo.'); break; }
    const rawEx = Array.isArray(r.ex) ? r.ex : [];
    if (rawEx.length > PLAN_LIMITS.exercisesPerRoutine) {
      fail('Rotina "' + (name || id) + '" com ' + rawEx.length + ' exercícios: o limite é ' + PLAN_LIMITS.exercisesPerRoutine + '. Nada foi salvo.'); break;
    }
    const ex = [];
    for (const e of rawEx) { const clean = sanitizePlanEntry(e, fail); if (error) break; ex.push(clean); }
    if (error) break;
    const routine = { id, name: name || 'Treino', emoji: emoji || 'dumbbell', ex };
    if (prog) routine.prog = prog;
    if (notes) routine.notes = notes;
    routines.push(routine);
  }
  if (error) return { error };
  const ids = new Set(routines.map(r => r.id));
  const week = {};
  if (plan.week && typeof plan.week === 'object' && !Array.isArray(plan.week)) {
    for (let d = 0; d <= 6; d++) {
      const v = String(plan.week[d] ?? plan.week[String(d)] ?? '').trim();
      if (v && ids.has(v)) week[d] = v;
    }
  }
  // Custom exercises the admin copied in along with a routine (e.g. from their own
  // plan) — merged into the student's customEx by id, never replacing it.
  const rawCustom = Array.isArray(plan.customExAdd) ? plan.customExAdd : [];
  if (rawCustom.length > PLAN_LIMITS.customExAdd)
    return { error: 'Exercícios personalizados demais no plano: o limite é ' + PLAN_LIMITS.customExAdd + '. Nada foi salvo.' };
  const customExAdd = [];
  for (const x of rawCustom) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return { error: 'Exercício personalizado inválido. Nada foi salvo.' };
    const cid = String(x.id ?? '').trim(), cn = String(x.n ?? '').trim();
    const desc = String(x.desc ?? '').trim();
    if (!cid || !cn) return { error: 'Exercício personalizado sem identificação ou nome. Nada foi salvo.' };
    if (cid.length > PLAN_LIMITS.id || cn.length > PLAN_LIMITS.name || desc.length > PLAN_LIMITS.notes)
      return { error: 'Exercício personalizado com campo longo demais. Nada foi salvo.' };
    customExAdd.push({
      id: cid, n: cn, bp: cleanStr(x.bp, 40) || 'custom',
      desc, tg: cleanStr(x.tg, 40), eq: cleanStr(x.eq, 40) || 'custom', custom: true
    });
  }
  return { routines, week, customExAdd };
}

/* ---------- enviar treino para o aluno (entrega pendente com aceite) ---------- */
// Admin sends a workout/weekly plan; it stays PENDING until the student accepts
// in their own logged-in app. Nothing is applied silently. Accepting merges the
// routines into the student's state (new ids on collision, week overlaid) and
// preserves workouts/bodyweight/profile/settings untouched.
function publicDelivery(d) {
  return {
    id: d.id, name: d.name, fromName: d.fromName, createdAt: d.createdAt,
    routines: (d.plan.routines || []).map(r => ({ id: r.id, name: r.name, emoji: r.emoji, count: (r.ex || []).length })),
    week: d.plan.week || {}
  };
}
function applyDeliveryToState(S, plan) {
  const existing = Array.isArray(S.routines) ? S.routines : [];
  const taken = new Set(existing.map(r => r.id));
  const remap = {};
  const added = [];
  for (const r of plan.routines || []) {
    let id = r.id;
    if (taken.has(id)) id = 'r' + crypto.randomBytes(8).toString('hex');
    taken.add(id); remap[r.id] = id;
    added.push({ ...r, id });
  }
  S.routines = [...existing, ...added];
  const week = (S.week && typeof S.week === 'object' && !Array.isArray(S.week)) ? { ...S.week } : {};
  for (const [d, rid] of Object.entries(plan.week || {})) if (remap[rid]) week[d] = remap[rid];
  S.week = week;
  if ((plan.customExAdd || []).length) {
    const have = new Set((Array.isArray(S.customEx) ? S.customEx : []).map(x => x.id));
    S.customEx = [...(Array.isArray(S.customEx) ? S.customEx : []),
      ...plan.customExAdd.filter(x => !have.has(x.id))];
  }
  delete S.active;
  S._ts = Math.max(Date.now(), (+S._ts || 0) + 1);
  return added.length;
}


/* ---------- mensalidades + anamnese (26/12/2026) ----------
   Guardados no mesmo db (jeffgyn_kv no Supabase + espelho local), sem tocar
   em contas/treinos existentes. Mensalidade: por aluno, valor + dia de
   vencimento + pagamentos por mês (YYYY-MM). Status é calculado: pago,
   pendente ou atrasado (passou do vencimento e não marcou pago). */
const monthKeyOk = m => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m || ''));
const currentMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
function billingStatus(b, month, today = new Date()) {
  if (!b) return null;
  const pay = b.payments?.[month];
  if (pay?.status === 'paid') return 'paid';
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(y, m, 0).getDate();
  const due = new Date(y, m - 1, Math.min(b.dueDay || 10, lastDay), 23, 59, 59);
  return today > due ? 'overdue' : 'pending';
}
function publicBilling(studentId, month = currentMonth()) {
  const b = db.billing[studentId];
  if (!b) return null;
  const history = Object.keys(b.payments || {}).sort().reverse().slice(0, 24)
    .map(mk => ({ month: mk, status: billingStatus(b, mk), amountCents: b.payments[mk]?.amountCents ?? b.amountCents, paidAt: b.payments[mk]?.paidAt || null }));
  return {
    amountCents: b.amountCents, dueDay: b.dueDay, whatsapp: b.whatsapp || '',
    month, status: billingStatus(b, month),
    paidAt: b.payments?.[month]?.paidAt || null, history
  };
}
function sanitizeAnamnesis(body) {
  const days = (Array.isArray(body.days) ? body.days : []).map(x => cleanStr(x, 20)).filter(Boolean).slice(0, 7);
  const num = (v, lo, hi) => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && n >= lo && n <= hi ? n : null; };
  return {
    goal: cleanStr(body.goal, 200),
    injuries: cleanStr(body.injuries, 1000),
    medications: cleanStr(body.medications, 1000),
    conditions: cleanStr(body.conditions, 1000),
    experience: cleanStr(body.experience, 60),
    days,
    weightKg: num(body.weightKg, 25, 350),
    heightCm: num(body.heightCm, 100, 250),
    notes: cleanStr(body.notes, 1000),
    updatedAt: new Date().toISOString()
  };
}

/* ---------- push notifications (Web Push / VAPID) ---------- */
const vapidFile = path.join(DATA, 'vapid.json');
let vapid;
try { vapid = JSON.parse(fs.readFileSync(vapidFile, 'utf8')); }
catch { vapid = webpush.generateVAPIDKeys(); fs.writeFileSync(vapidFile, JSON.stringify(vapid), { mode: 0o600 }); }
const VAPID_SUBJECT = process.env.VAPID_SUBJECT || (SECURE ? ORIGIN : 'mailto:admin@localhost');
webpush.setVapidDetails(VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);

async function sendPush(userId, payload) {
  const subs = db.subs.filter(s => s.userId === userId);
  if (!subs.length) return;
  const body = JSON.stringify(payload);
  let dirty = false;
  await Promise.all(subs.map(async sub => {
    // urgency 'high' is the one lever we have over delivery speed — iOS/Android throttle
    // low-urgency background push more aggressively under battery-saving modes. TTL is left
    // at the library default (long) so a briefly-offline device still gets it once reconnected,
    // rather than risking it being dropped for the sake of shaving off latency that TTL doesn't
    // actually control anyway.
    try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: sub.keys }, body, { urgency: 'high' }); }
    catch (e) {
      console.error('push send failed', userId, e.statusCode, e.body || e.message);
      if (e.statusCode === 404 || e.statusCode === 410) {
        db.subs = db.subs.filter(s => s.endpoint !== sub.endpoint); dirty = true;
      }
    }
  }));
  if (dirty) saveDb();
}

// Rest-timer alerts: client schedules on start/extend, cancels on skip or on-screen completion —
// this only fires when the tab was backgrounded/suspended and never got to cancel it itself.
const restTimers = new Map(); // userId -> Timeout
function scheduleRestTimer(userId, sec) {
  const t = restTimers.get(userId);
  if (t) clearTimeout(t);
  restTimers.set(userId, setTimeout(() => {
    restTimers.delete(userId);
    sendPush(userId, { title: 'Rest over 💪', body: 'Time for your next set.', tag: 'rest-timer' });
  }, sec * 1000));
}
function cancelRestTimer(userId) {
  const t = restTimers.get(userId);
  if (t) { clearTimeout(t); restTimers.delete(userId); }
}

// "Workout planned today" reminder — one per user per day, at their chosen time.
// Duplicated (not imported) from frontend/src/lib/history.js effectiveRoutineId — tiny pure helper, not worth sharing across the two runtimes.
function effectiveRoutineId(S, iso) {
  const ov = S.dayPlan?.[iso];
  if (ov === 'rest') return null;
  if (ov && S.routines?.some(r => r.id === ov)) return ov;
  const wd = new Date(iso + 'T12:00:00').getDay();
  return S.week?.[wd] || null;
}
// Computes "now" in an arbitrary IANA zone (e.g. "Europe/Lisbon") instead of the server's own —
// each user's reminder fires by their own clock, wherever they and their phone actually are.
function userNow(tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz, hour12: false,
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
    }).formatToParts(new Date());
    const g = t => parts.find(p => p.type === t)?.value;
    return { date: `${g('year')}-${g('month')}-${g('day')}`, hhmm: `${String(+g('hour') % 24).padStart(2, '0')}:${g('minute')}` };
  } catch { return null; } // unknown/invalid tz string — skip this user rather than guess
}
setInterval(() => {
  for (const user of db.users) {
    if (!db.subs.some(s => s.userId === user.id)) continue;
    const S = readState(user.id);
    if (!S?.reminder?.on) continue;
    const now = userNow(S.reminder.tz || 'UTC');
    if (!now || S.reminder.time !== now.hhmm) continue;
    if (user.lastReminder === now.date) continue;
    if ((S.workouts || []).some(w => w.d === now.date)) continue;
    const rid = effectiveRoutineId(S, now.date);
    if (!rid) continue; // rest day — nothing planned
    const routine = (S.routines || []).find(r => r.id === rid);
    console.log('reminder firing', user.id, rid);
    user.lastReminder = now.date;
    saveDb();
    sendPush(user.id, {
      title: routine ? `${routine.emoji || '🏋️'} ${routine.name} today` : 'Workout planned today',
      body: "It's on your plan — let's go 💪",
      tag: 'day-reminder'
    });
  }
// Checked every 10s (not 60s) — ticks aren't aligned to the top of the minute, so a 60s
// interval could sit on your target minute for up to 59s before noticing. 10s caps that at ~9s.
}, 10000).unref();

/* ---------- sessions (signed cookie) ---------- */
function sign(payload) {
  const mac = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  return payload + '.' + mac;
}
function verifySig(token) {
  const i = token.lastIndexOf('.');
  if (i < 0) return null;
  const payload = token.slice(0, i), mac = token.slice(i + 1);
  const expect = crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');
  try {
    if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expect))) return null;
  } catch { return null; }
  return payload;
}
// Session payload is `<uid>:<expiry>:<version>`, where the version is the user's `sv` counter.
// Bumping `sv` (POST /api/logout/all) makes every cookie ever handed out for that account stop
// verifying, which is the only revocation there was before short of deleting ./data/secret and
// signing out the whole instance. Cookies minted before `sv` existed have no third field and are
// read as version 0, matching a user who has never bumped — they stay valid until they expire.
const sessionVersion = user => user.sv || 0;
function makeSession(user) {
  const exp = Date.now() + SESSION_DAYS * 86400000;
  return sign(user.id + ':' + exp + ':' + sessionVersion(user));
}
function readSession(req) {
  const cookies = Object.fromEntries((req.headers.cookie || '').split(';').map(c => {
    const i = c.indexOf('='); return i < 0 ? ['', ''] : [c.slice(0, i).trim(), c.slice(i + 1).trim()];
  }));
  const bearer = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || ''); const tok = cookies.gymsid || (bearer ? bearer[1].trim() : '');
  if (!tok) return null;
  const payload = verifySig(tok);
  if (!payload) return null;
  const [uid, exp, ver] = payload.split(':');
  if (!uid || +exp < Date.now()) return null;
  const user = db.users.find(u => u.id === uid) || null;
  if (!user) return null;
  if (user.disabled) return null;           // disabled accounts are locked out everywhere
  // Missing third field = pre-versioning cookie = version 0. Anything non-numeric is a malformed
  // payload (it still had to pass the HMAC, so this is belt-and-braces) and is refused outright.
  const claimed = ver === undefined ? 0 : Number(ver);
  if (!Number.isInteger(claimed) || claimed !== sessionVersion(user)) return null;
  return user;
}
// Guard for /api/admin/* — resolves the caller and 401/403s if they aren't an admin.
function requireAdmin(req, res) {
  const user = readSession(req);
  if (!user) { json(res, 401, { error: 'not signed in', code: 'session_invalid' }); return null; }
  if (!isAdmin(user)) { json(res, 403, { error: 'forbidden' }); return null; }
  return user;
}
function sessionCookie(user) {
  return `gymsid=${makeSession(user)}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly;${SECURE} SameSite=${SAME_SITE}`;
}
const clearCookie = `gymsid=; Path=/; Max-Age=0; HttpOnly;${SECURE} SameSite=${SAME_SITE}`;

/* ---------- challenge store (in-memory, 5 min TTL) ---------- */
const authAttempts = new Map(); // short-lived in-memory brute-force throttling by IP + email
setInterval(() => { const now = Date.now(); for (const [k, v] of authAttempts) if (v.until < now && (v.seen || 0) < now - 3600000) authAttempts.delete(k); }, 60000).unref();
// Generic per-key sliding-window limiter for unauthenticated/abusable routes
// (register, passkey options, AI generation). In-memory: resets on restart.
const rateBuckets = new Map();
function rateLimited(key, limit, windowMs) {
  const now = Date.now();
  const hits = (rateBuckets.get(key) || []).filter(t => t > now - windowMs);
  if (hits.length >= limit) { rateBuckets.set(key, hits); return true; }
  hits.push(now); rateBuckets.set(key, hits);
  return false;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of rateBuckets) { const hits = v.filter(t => t > now - 3600000); if (hits.length) rateBuckets.set(k, hits); else rateBuckets.delete(k); } }, 60000).unref();
const clientIp = req => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || 'unknown').split(',').map(x => x.trim()).filter(Boolean).pop() || 'unknown';
const challenges = new Map(); // cid -> {challenge, name?, uid?, exp}
function putChallenge(data) {
  if (challenges.size > 5000) { const now = Date.now(); for (const [k, v] of challenges) if (v.exp < now) challenges.delete(k); }
  const cid = crypto.randomBytes(16).toString('base64url');
  challenges.set(cid, { ...data, exp: Date.now() + 5 * 60000 });
  return cid;
}
function takeChallenge(cid) {
  const c = challenges.get(cid);
  challenges.delete(cid);
  if (!c || c.exp < Date.now()) return null;
  return c;
}
setInterval(() => { for (const [k, v] of challenges) if (v.exp < Date.now()) challenges.delete(k); }, 60000).unref();

/* ---------- helpers ---------- */
function json(res, code, obj, extraHeaders) {
  // Bearer token in the body is only for the mobile app (X-JeffGyn-Client: app);
  // the web session stays cookie-only (HttpOnly), never readable by page script.
  const headers = { ...(extraHeaders || {}) };
  const includeToken = headers['X-Include-Token'] === '1'; delete headers['X-Include-Token'];
  const setCookie = headers['Set-Cookie']; const tokenMatch = includeToken && obj && obj.user && setCookie ? /gymsid=([^;]+)/.exec(setCookie) : null; const body = JSON.stringify(tokenMatch ? { ...obj, token: tokenMatch[1] } : obj);
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = []; let settled = false;
    const fail = e => { if (!settled) { settled = true; reject(e); } };
    const timer = setTimeout(() => fail(new Error('body timeout')), 30000);
    timer.unref?.();
    req.on('data', d => {
      size += d.length;
      if (size > MAX_BODY) { clearTimeout(timer); fail(new Error('body too large')); req.resume(); return; }
      chunks.push(d);
    });
    req.on('end', () => {
      clearTimeout(timer);
      if (settled) return; settled = true;
      try { const v = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; resolve(v && typeof v === 'object' && !Array.isArray(v) ? v : {}); }
      catch { reject(new Error('bad json')); }
    });
    req.on('error', e => { clearTimeout(timer); fail(e); });
  });
}
const b64uToBuf = s => Buffer.from(s, 'base64url');

/* ---------- live presence (in-memory) ---------- */
// Clients heartbeat /api/activity while a workout is on screen; the admin dashboard reads who's
// live. Purely ephemeral — never persisted. Expires shortly after the last ping.
const presence = new Map();               // uid -> { name, exIdx, exTotal, setsDone, setsTotal, startedAt, updatedAt }
const PRESENCE_TTL = 70000;               // ~3.5× the 20s client heartbeat
function livePresence(uid) {
  const p = presence.get(uid);
  if (!p) return null;
  if (Date.now() - p.updatedAt > PRESENCE_TTL) { presence.delete(uid); return null; }
  return p;
}
setInterval(() => { for (const [k, v] of presence) if (Date.now() - v.updatedAt > PRESENCE_TTL) presence.delete(k); }, 30000).unref();

/* ---------- recovery code (shown once at signup, stored hashed) ---------- */
function issueRecoveryCode(user) {
  const raw = crypto.randomBytes(9).toString('hex').toUpperCase(); // 18 hex chars
  const code = raw.match(/.{1,6}/g).join('-');
  user.recoverySalt = crypto.randomBytes(16).toString('hex');
  user.recoveryHash = crypto.createHash('sha256').update(user.recoverySalt + ':' + code).digest('hex');
  return code;
}
function checkRecoveryCode(user, code) {
  if (!user?.recoveryHash || !user?.recoverySalt) return false;
  const clean = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const grouped = clean.match(/.{1,6}/g)?.join('-') || '';
  const got = Buffer.from(crypto.createHash('sha256').update(user.recoverySalt + ':' + grouped).digest('hex'));
  const want = Buffer.from(user.recoveryHash);
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
async function setPassword(user, password) {
  user.passwordSalt = crypto.randomBytes(16).toString('hex');
  user.passwordHash = await new Promise((resolve, reject) => crypto.scrypt(password, user.passwordSalt, 64, (err, key) => err ? reject(err) : resolve(key.toString('hex'))));
  user.sv = sessionVersion(user) + 1; // sign out every other session
}

/* ---------- routes ---------- */
const routes = {
  // Always 200 (Render health check must not restart-loop the service), but
  // the body tells the truth: queued writes, last confirmed write, last error.
  'GET /api/health': async (req, res) => json(res, 200, {
    ok: true, persistence: REMOTE ? 'supabase' : 'local',
    remote: REMOTE ? {
      pending: remoteQueue.size, flushing: remoteFlushing,
      lastOkAt: remoteStatus.lastOkAt,
      lastError: remoteStatus.lastError, lastErrorAt: remoteStatus.lastErrorAt
    } : null
  }),

  // Public config the login screen needs before anyone is signed in.
  'GET /api/config': async (req, res) => json(res, 200, { invite_only: INVITE_ONLY }),

  'GET /api/me': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    json(res, 200, { user: { id: user.id, name: user.name, admin: isAdmin(user) } });
  },

  // Email + password accounts. Passwords are stored as scrypt hashes, never plaintext.
  'POST /api/auth/register': async (req, res) => {
    if (rateLimited('register:' + clientIp(req), 10, 3600000)) return json(res, 429, { error: 'Muitas tentativas de cadastro. Aguarde e tente novamente.' });
    const body = await readBody(req);
    const name = String(body.name || '').trim().slice(0, 40);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
    const password = String(body.password || '').normalize('NFC');
    const code = String(body.code || '').trim().toUpperCase();
    if (name.length < 2) return json(res, 400, { error: 'Informe seu nome (pelo menos 2 caracteres).' });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res, 400, { error: 'Informe um e-mail válido.' });
    if (password.length < 8 || password.length > 200) return json(res, 400, { error: 'A senha precisa ter entre 8 e 200 caracteres.' });
    if (db.users.some(u => u.email === email)) return json(res, 409, { error: 'Este e-mail já possui cadastro. Entre na sua conta.' });
    // Owner e-mails never need an invite: after a wipe there is no admin yet
    // to generate one, and the owner must always be able to re-register.
    const inviteExempt = ADMIN_EMAILS.includes(email) || (!ADMIN_EMAILS.length && !ADMIN_UIDS.length && db.users.length === 0);
    if (INVITE_ONLY && !inviteExempt && !db.invites.some(i => i.code === code && !i.usedBy && !i.revoked))
      return json(res, 403, { error: 'É necessário um código de convite válido. Peça o código ao seu treinador.' });
    const salt = crypto.randomBytes(16).toString('hex');
    const passwordHash = await new Promise((resolve, reject) => crypto.scrypt(password, salt, 64, (err, key) => err ? reject(err) : resolve(key.toString('hex'))));
    // Re-check after the scrypt await: a concurrent signup may have taken this e-mail meanwhile.
    if (db.users.some(u => u.email === email)) return json(res, 409, { error: 'Este e-mail já possui cadastro. Entre na sua conta.' });
    const user = { id: crypto.randomBytes(12).toString('base64url'), name, email, passwordSalt: salt, passwordHash, created: new Date().toISOString() };
    // First account administers ONLY on a fresh self-host with no owner
    // configured. When ADMIN_EMAILS/ADMIN_UIDS exist, nobody becomes admin
    // by signing up first after a wipe — only the configured owner e-mails.
    if (!ADMIN_EMAILS.length && !ADMIN_UIDS.length && !db.users.some(isAdmin)) user.admin = true;
    const recoveryCode = issueRecoveryCode(user);
    if (INVITE_ONLY && !inviteExempt) {
      const invite = db.invites.find(i => i.code === code && !i.usedBy && !i.revoked);
      if (!invite) return json(res, 403, { error: 'O convite não está mais válido. Solicite outro.' });
      user.invitedBy = invite.code; invite.usedBy = user.id; invite.usedAt = user.created;
    }
    db.users.push(user);
    saveDb();
    // Do not claim definitive success before the remote write is confirmed:
    // wait for it (bounded), and say persistence:'pending' if it timed out —
    // the account exists locally and the queue keeps retrying, but a redeploy
    // before confirmation could still lose it.
    const confirmed = await waitRemoteConfirmed();
    json(res, 201, { user: { id: user.id, name: user.name, admin: isAdmin(user) }, recoveryCode, persistence: !REMOTE ? 'local' : confirmed ? 'confirmed' : 'pending' }, { 'Set-Cookie': sessionCookie(user), 'X-Include-Token': req.headers['x-jeffgyn-client'] === 'app' ? '1' : '0' });
  },

  'POST /api/auth/login': async (req, res) => {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
    const password = String(body.password || '').normalize('NFC');
    const ip = clientIp(req);
    const key = ip + ':' + email;
    const attempt = authAttempts.get(key) || { count: 0, until: 0 };
    if (attempt.until > Date.now()) return json(res, 429, { error: 'Muitas tentativas. Aguarde 15 minutos e tente novamente.' });
    const user = db.users.find(u => u.email === email && u.passwordHash && u.passwordSalt);
    let valid = false;
    if (password.length <= 200) {
      // Always run scrypt (dummy salt/hash for unknown e-mail) so response
      // timing does not reveal whether the account exists.
      const hash = await new Promise((resolve, reject) => crypto.scrypt(password, user ? user.passwordSalt : 'jeffgyn-dummy-salt', 64, (err, value) => err ? reject(err) : resolve(value)));
      const expected = user ? Buffer.from(user.passwordHash, 'hex') : Buffer.alloc(64);
      valid = !!user && expected.length === hash.length && crypto.timingSafeEqual(expected, hash);
    }
    if (!valid || user.disabled) {
      attempt.count += 1; attempt.seen = Date.now();
      if (attempt.count >= 8) { attempt.count = 0; attempt.until = Date.now() + 15 * 60000; }
      authAttempts.set(key, attempt);
      // Distinct codes/messages on purpose (owner request): a wiped/missing
      // account must not look like a wrong password. Rate limiting above
      // still throttles probing; scrypt timing is kept constant either way.
      if (!user) return json(res, 404, { error: 'Não achamos uma conta com este e-mail. Confira o e-mail ou crie sua conta com ele.', code: 'account_not_found' });
      if (user.disabled) return json(res, 403, { error: 'Esta conta está desativada. Fale com o administrador.', code: 'account_disabled' });
      return json(res, 401, { error: 'A conta existe, mas a senha não conferiu. Confira a senha ou use “Esqueci minha senha”.', code: 'wrong_password' });
    }
    authAttempts.delete(key);
    json(res, 200, { user: { id: user.id, name: user.name, admin: isAdmin(user) } }, { 'Set-Cookie': sessionCookie(user), 'X-Include-Token': req.headers['x-jeffgyn-client'] === 'app' ? '1' : '0' });
  },

  // Esqueci minha senha: e-mail + código de recuperação (entregue no
  // cadastro, guardado com hash). Emite código novo e derruba as sessões.
  'POST /api/auth/recover': async (req, res) => {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase().slice(0, 254);
    const next = String(body.newPassword || '').normalize('NFC');
    if (rateLimited('recover:' + clientIp(req) + ':' + email, 8, 3600000)) return json(res, 429, { error: 'Muitas tentativas. Aguarde e tente novamente.' });
    if (next.length < 8 || next.length > 200) return json(res, 400, { error: 'A nova senha precisa ter entre 8 e 200 caracteres.' });
    const user = db.users.find(u => u.email === email && u.passwordHash);
    if (!user) return json(res, 404, { error: 'Não achamos uma conta com este e-mail.', code: 'account_not_found' });
    if (user.disabled) return json(res, 403, { error: 'Esta conta está desativada. Fale com o administrador.', code: 'account_disabled' });
    if (!checkRecoveryCode(user, body.recoveryCode)) return json(res, 401, { error: 'Código de recuperação incorreto. Confira o código guardado no cadastro ou peça ao administrador para redefinir sua senha.', code: 'wrong_recovery_code' });
    await setPassword(user, next);
    const recoveryCode = issueRecoveryCode(user);
    saveDb();
    json(res, 200, { user: { id: user.id, name: user.name, admin: isAdmin(user) }, recoveryCode }, { 'Set-Cookie': sessionCookie(user), 'X-Include-Token': req.headers['x-jeffgyn-client'] === 'app' ? '1' : '0' });
  },

  // Trocar senha estando logado (web ou APK). Exige a senha atual; ao trocar,
  // invalida as outras sessões (sv++) e emite sessão nova para este aparelho.
  'POST /api/auth/change-password': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'Entre na sua conta para trocar a senha.' });
    if (rateLimited('change-password:' + user.id, 10, 3600000)) return json(res, 429, { error: 'Muitas tentativas. Aguarde e tente novamente.' });
    const body = await readBody(req);
    const current = String(body.currentPassword || '').normalize('NFC');
    const next = String(body.newPassword || '').normalize('NFC');
    if (!user.passwordHash || !user.passwordSalt) return json(res, 400, { error: 'Esta conta não usa senha.' });
    if (next.length < 8 || next.length > 200) return json(res, 400, { error: 'A nova senha precisa ter entre 8 e 200 caracteres.' });
    const hash = await new Promise((resolve, reject) => crypto.scrypt(current, user.passwordSalt, 64, (err, value) => err ? reject(err) : resolve(value)));
    const expected = Buffer.from(user.passwordHash, 'hex');
    if (expected.length !== hash.length || !crypto.timingSafeEqual(expected, hash)) {
      return json(res, 401, { error: 'Senha atual incorreta.' });
    }
    const salt = crypto.randomBytes(16).toString('hex');
    user.passwordSalt = salt;
    user.passwordHash = await new Promise((resolve, reject) => crypto.scrypt(next, salt, 64, (err, key) => err ? reject(err) : resolve(key.toString('hex'))));
    user.sv = sessionVersion(user) + 1;
    saveDb();
    json(res, 200, { user: { id: user.id, name: user.name, admin: isAdmin(user) } }, { 'Set-Cookie': sessionCookie(user), 'X-Include-Token': req.headers['x-jeffgyn-client'] === 'app' ? '1' : '0' });
  },

  'POST /api/register/options': async (req, res) => {
    if (rateLimited('register:' + clientIp(req), 10, 3600000)) return json(res, 429, { error: 'too many attempts — try again later' });
    const body = await readBody(req);
    const name = String(body.name || '').trim().slice(0, 40);
    if (!name) return json(res, 400, { error: 'name required' });
    const code = String(body.code || '').trim().toUpperCase();
    if (INVITE_ONLY && !db.invites.some(i => i.code === code && !i.usedBy && !i.revoked))
      return json(res, 403, { error: 'a valid invite code is required' });
    const uid = crypto.randomBytes(12).toString('base64url');
    const options = await generateRegistrationOptions({
      rpName: RP_NAME, rpID: RP_ID,
      userID: Buffer.from(uid), userName: name, userDisplayName: name,
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'preferred' },
      excludeCredentials: []
    });
    const cid = putChallenge({ challenge: options.challenge, name, uid, code });
    json(res, 200, { cid, options });
  },

  'POST /api/register/verify': async (req, res) => {
    const body = await readBody(req);
    const c = takeChallenge(body.cid);
    if (!c || !c.uid) return json(res, 400, { error: 'challenge expired — try again' });
    let verification;
    try {
      verification = await verifyRegistrationResponse({
        response: body.credential,
        expectedChallenge: c.challenge,
        expectedOrigin: ORIGIN,
        expectedRPID: RP_ID,
        requireUserVerification: false
      });
    } catch (e) { console.error('webauthn verification failed', e.message); return json(res, 400, { error: 'verification failed' }); }
    if (!verification.verified) return json(res, 400, { error: 'not verified' });
    const { credential } = verification.registrationInfo;
    if (db.creds.find(x => x.id === credential.id)) return json(res, 409, { error: 'credential already registered' });
    // Re-check the invite at the last moment (it may have been used/revoked since options), then burn it.
    let invite = null;
    if (INVITE_ONLY) {
      invite = db.invites.find(i => i.code === c.code && !i.usedBy && !i.revoked);
      if (!invite) return json(res, 403, { error: 'invite code is no longer valid — ask for a new one' });
    }
    const user = { id: c.uid, name: c.name, created: new Date().toISOString() };
    if (!ADMIN_EMAILS.length && !ADMIN_UIDS.length && !db.users.some(isAdmin)) user.admin = true;   // first account administers only without a configured owner
    if (invite) { user.invitedBy = invite.code; invite.usedBy = user.id; invite.usedAt = user.created; }
    db.users.push(user);
    db.creds.push({
      id: credential.id, userId: user.id,
      publicKey: Buffer.from(credential.publicKey).toString('base64url'),
      counter: credential.counter || 0,
      transports: body.credential?.response?.transports || []
    });
    saveDb();
    const confirmed = await waitRemoteConfirmed();
    json(res, 200, { user: { id: user.id, name: user.name, admin: isAdmin(user) }, persistence: !REMOTE ? 'local' : confirmed ? 'confirmed' : 'pending' }, { 'Set-Cookie': sessionCookie(user), 'X-Include-Token': req.headers['x-jeffgyn-client'] === 'app' ? '1' : '0' });
  },

  'POST /api/login/options': async (req, res) => {
    if (rateLimited('passkey-login:' + clientIp(req), 30, 3600000)) return json(res, 429, { error: 'too many attempts — try again later' });
    const options = await generateAuthenticationOptions({
      rpID: RP_ID, userVerification: 'preferred', allowCredentials: []
    });
    const cid = putChallenge({ challenge: options.challenge });
    json(res, 200, { cid, options });
  },

  'POST /api/login/verify': async (req, res) => {
    const body = await readBody(req);
    const c = takeChallenge(body.cid);
    if (!c) return json(res, 400, { error: 'challenge expired — try again' });
    const cred = db.creds.find(x => x.id === body.credential?.id);
    if (!cred) return json(res, 404, { error: 'unknown passkey — create a profile first' });
    let verification;
    try {
      verification = await verifyAuthenticationResponse({
        response: body.credential,
        expectedChallenge: c.challenge,
        expectedOrigin: ORIGIN,
        expectedRPID: RP_ID,
        requireUserVerification: false,
        credential: {
          id: cred.id,
          publicKey: b64uToBuf(cred.publicKey),
          counter: cred.counter,
          transports: cred.transports
        }
      });
    } catch (e) { console.error('webauthn verification failed', e.message); return json(res, 400, { error: 'verification failed' }); }
    if (!verification.verified) return json(res, 400, { error: 'not verified' });
    cred.counter = verification.authenticationInfo.newCounter;
    saveDb();
    const user = db.users.find(u => u.id === cred.userId);
    if (!user) return json(res, 500, { error: 'user missing' });
    if (user.disabled) return json(res, 403, { error: 'this account has been disabled' });
    json(res, 200, { user: { id: user.id, name: user.name, admin: isAdmin(user) } }, { 'Set-Cookie': sessionCookie(user), 'X-Include-Token': req.headers['x-jeffgyn-client'] === 'app' ? '1' : '0' });
  },

  'POST /api/logout': async (req, res) => json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie }),

  // "Sign out everywhere" — bumps this user's session version, which invalidates every cookie
  // ever issued for the account, on every device, including a copy someone else walked off with.
  // The caller's own cookie is cleared here too, so the browser doing it doesn't sit on a token
  // it no longer accepts. Passkeys are untouched: signing back in works immediately.
  'POST /api/logout/all': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    user.sv = sessionVersion(user) + 1;
    saveDb();
    json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie });
  },

  'GET /api/admin/settings/ai-keys': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const configured = Object.fromEntries(['openai','gemini','anthropic','openrouter'].map(id => [id, !!(db.settings.aiKeys[id] || (id === 'openai' && (db.settings.openaiApiKey || process.env.OPENAI_API_KEY)))]));
    json(res, 200, { configured, activeProvider: db.settings.activeAIProvider || 'openai', models: db.settings.aiModels || {} });
  },

  'PUT /api/admin/settings/ai-keys': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const provider = String(body.provider || '');
    const allowed = ['openai','gemini','anthropic','openrouter'];
    if (!allowed.includes(provider)) return json(res, 400, { error: 'Provedor de IA não suportado.' });
    if (body.apiKey !== undefined) {
      const apiKey = String(body.apiKey || '').trim();
      if (apiKey && (apiKey.length < 12 || apiKey.length > 500)) return json(res, 400, { error: 'A chave informada parece inválida.' });
      if (body.remove || !apiKey) delete db.settings.aiKeys[provider];
      else db.settings.aiKeys[provider] = encryptSetting(apiKey);
    }
    if (body.model !== undefined) {
      const model = String(body.model || '').trim().slice(0, 120);
      if (model) db.settings.aiModels[provider] = model;
    }
    if (body.activate) {
      const hasKey = !!db.settings.aiKeys[provider] || (provider === 'openai' && !!(db.settings.openaiApiKey || process.env.OPENAI_API_KEY));
      if (!hasKey) return json(res, 400, { error: 'Cadastre uma chave para este provedor antes de ativá-lo.' });
      db.settings.activeAIProvider = provider;
    }
    if (body.remove && db.settings.activeAIProvider === provider) db.settings.activeAIProvider = allowed.find(id => db.settings.aiKeys[id] || (id === 'openai' && (db.settings.openaiApiKey || process.env.OPENAI_API_KEY))) || 'openai';
    saveDb();
    const configured = Object.fromEntries(allowed.map(id => [id, !!(db.settings.aiKeys[id] || (id === 'openai' && (db.settings.openaiApiKey || process.env.OPENAI_API_KEY)))]));
    json(res, 200, { ok: true, configured, activeProvider: db.settings.activeAIProvider || 'openai', models: db.settings.aiModels || {} });
  },

  // AI workout generation. The API key stays on the server and is never sent to browsers.
  'POST /api/ai/workout': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'Faça login para gerar treinos.' });
    // The AI key is the owner's: only admin, invited or grandfathered/approved
    // accounts may spend it. With invite-only signup this is defense in depth.
    if (INVITE_ONLY && !isAdmin(user) && !user.invitedBy && user.aiApproved !== true)
      return json(res, 403, { error: 'A geração por IA é liberada pelo treinador para alunos convidados.' });
    const provider = db.settings.activeAIProvider || 'openai';
    const key = decryptSetting(db.settings.aiKeys[provider]) || (provider === 'openai' ? (decryptSetting(db.settings.openaiApiKey) || process.env.OPENAI_API_KEY) : '');
    if (!key) return json(res, 503, { error: 'O administrador precisa cadastrar e ativar uma chave de API em Administração.' });
    if (rateLimited('ai:' + user.id, 10, 3600000)) return json(res, 429, { error: 'Limite de gerações por hora atingido. Tente novamente mais tarde.' });
    const body = await readBody(req);
    const instructions = String(body.instructions || '').trim().slice(0, 5000);
    const days = Array.isArray(body.days) ? body.days.map(x => String(x).slice(0, 20)).slice(0, 7) : [];
    const profile = body.profile && typeof body.profile === 'object' ? {
      age: Number.isFinite(+body.profile.age) && +body.profile.age >= 13 && +body.profile.age <= 100 ? +body.profile.age : null,
      heightCm: Number.isFinite(+body.profile.heightCm) && +body.profile.heightCm >= 100 && +body.profile.heightCm <= 250 ? +body.profile.heightCm : null,
      weightKg: Number.isFinite(+body.profile.weightKg) && +body.profile.weightKg >= 25 && +body.profile.weightKg <= 350 ? +body.profile.weightKg : null
    } : {};
    const catalog = Array.isArray(body.catalog) ? body.catalog.slice(0, 700).map(x => ({
      id: String(x.id || '').slice(0, 100), name: String(x.name || '').slice(0, 100),
      muscle: String(x.muscle || '').slice(0, 60), equipment: String(x.equipment || '').slice(0, 60)
    })) : [];
    if (!instructions) return json(res, 400, { error: 'Descreva o treino que deseja.' });
    if (!catalog.length) return json(res, 400, { error: 'Catálogo de exercícios indisponível.' });
    const prompt = [
      'Crie uma ficha de musculação seguindo as instruções do responsável. Responda SOMENTE JSON válido, sem markdown.',
      'Formato: {"name":"nome curto","notes":"observações","ex":[{"id":"ID_EXATO_DO_CATALOGO","sets":3,"reps":10,"weight":0,"rest":90}]}',
      'Use exclusivamente IDs presentes no catálogo enviado. Não invente IDs. Respeite dias e instruções, mas não prescreva diagnóstico nem prometa resultados.',
      'Use idade, altura e peso como contexto para adaptar volume e intensidade com prudência. Não estime cargas máximas nem recomende restrição calórica.',
      'Se houver informação médica, dor, lesão, gravidez ou condição especial, não tente diagnosticar; sinalize que a ficha precisa ser revisada por profissional habilitado.',
      'Mantenha séries entre 1 e 8, repetições entre 1 e 30, carga entre 0 e 500, descanso entre 15 e 600 segundos. Máximo 25 exercícios.',
      'Perfil: idade=' + (profile.age ?? 'não informado') + ' anos; altura=' + (profile.heightCm ?? 'não informada') + ' cm; peso=' + (profile.weightKg ?? 'não informado') + ' kg.',
      'Dias solicitados: ' + (days.join(', ') || 'não especificados'),
      'Instruções do usuário: ' + instructions,
      'Catálogo disponível: ' + JSON.stringify(catalog)
    ].join('\n\n');
    const model = db.settings.aiModels?.[provider] || ({ openai: 'gpt-4o-mini', gemini: 'gemini-3.8-flash', anthropic: 'claude-3-5-haiku-latest', openrouter: 'openai/gpt-4o-mini' }[provider]);
    let response, output = '';
    if (provider === 'gemini') {
      const norm = m => { let x=decodeURIComponent(String(m||'')).trim(); x=x.replace(/^https?:\/\/[^/]+\/v1beta\/models\//,'').replace(/^models\//,'').replace(/:generateContent$/,''); return /^[a-z0-9.-]+$/i.test(x)&&x!=='gemini-2.0-flash'?x:'gemini-3.8-flash'; };
      const call = m => fetch('https://generativelanguage.googleapis.com/v1beta/models/' + norm(m) + ':generateContent', { method:'POST', headers:{'Content-Type':'application/json','x-goog-api-key':key}, signal:AbortSignal.timeout(60000), body:JSON.stringify({contents:[{role:'user',parts:[{text:prompt}]}],generationConfig:{responseMimeType:'application/json',temperature:0.4}}) });
      response = await call(model);
      if (!response.ok && [400,404,429,500,502,503].includes(response.status)) {
        let candidates=['gemini-3.8-flash-lite','gemini-3.8-flash'];
        try { const lr=await fetch('https://generativelanguage.googleapis.com/v1beta/models',{headers:{'x-goog-api-key':key},signal:AbortSignal.timeout(30000)}); if(lr.ok){const ld=await lr.json(); const found=(ld.models||[]).filter(m=>(m.supportedGenerationMethods||[]).includes('generateContent')).map(m=>norm(m.name)).filter(m=>/flash/i.test(m)&&!/image|audio|tts|live|embedding/i.test(m)); if(found.length)candidates=found;} } catch {}
        for (const cand of [...new Set(candidates)].filter(c=>c!==norm(model))) { response=await call(cand); if(response.ok){db.settings.aiModels.gemini=cand; saveDb(); break;} if([401,403].includes(response.status))break; }
      }
    } else if (provider === 'anthropic') {
      response = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        signal: AbortSignal.timeout(60000), body: JSON.stringify({ model, max_tokens: 3000, temperature: 0.4, messages: [{ role: 'user', content: prompt }] })
      });
    } else {
      const endpoint = provider === 'openrouter' ? 'https://openrouter.ai/api/v1/chat/completions' : 'https://api.openai.com/v1/chat/completions';
      response = await fetch(endpoint, {
        method: 'POST', headers: { 'Authorization': 'Bearer ' + key, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(60000), body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }], temperature: 0.4, response_format: { type: 'json_object' } })
      });
    }
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error('AI workout error', provider, response.status, data.error?.message || data.message || '');
      return json(res, 502, { error: 'Não foi possível gerar o treino. Verifique a chave, o modelo e o saldo do provedor escolhido.' });
    }
    if (provider === 'gemini') output = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    else if (provider === 'anthropic') output = data.content?.filter(p => p.type === 'text').map(p => p.text).join('') || '';
    else output = data.choices?.[0]?.message?.content || '';
    let plan;
    try { plan = JSON.parse(output.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); }
    catch { return json(res, 502, { error: 'A IA retornou um formato inesperado. Tente novamente.' }); }
    const allowed = new Set(catalog.map(x => x.id));
    const ex = (Array.isArray(plan.ex) ? plan.ex : []).slice(0, 25).filter(x => allowed.has(String(x.id))).map(x => ({
      id: String(x.id), sets: Math.max(1, Math.min(8, Math.round(+x.sets || 3))),
      reps: Math.max(1, Math.min(30, Math.round(+x.reps || 10))),
      weight: Math.max(0, Math.min(500, +x.weight || 0)),
      rest: Math.max(15, Math.min(600, Math.round(+x.rest || 90)))
    }));
    if (!ex.length) return json(res, 502, { error: 'A IA não encontrou exercícios válidos no catálogo. Ajuste as instruções e tente novamente.' });
    json(res, 200, { routine: { name: String(plan.name || 'Treino criado por IA').slice(0, 60), notes: String(plan.notes || '').slice(0, 1000), ex } });
  },

  'GET /api/data': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    try {
      const state = JSON.parse(fs.readFileSync(stateFile(user.id), 'utf8'));
      json(res, 200, { state });
    } catch { json(res, 200, { state: null }); }
  },

  'PUT /api/data': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    const body = await readBody(req);
    if (!body.state || typeof body.state !== 'object' || Array.isArray(body.state)) return json(res, 400, { error: 'state required' });
    const existing = readState(user.id);
    if (existing && (+existing._ts || 0) > (+body.state._ts || 0) && !body.force)
      return json(res, 409, { error: 'stale state — pull before pushing', ts: existing._ts || null });
    delete body.state.active;              // in-progress workouts stay device-local
    writeState(user.id, body.state);
    json(res, 200, { ok: true, ts: body.state._ts || null });
  },

  'GET /api/push/public-key': async (req, res) => json(res, 200, { key: vapid.publicKey }),

  'POST /api/push/subscribe': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    const body = await readBody(req);
    const sub = body.subscription;
    if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) return json(res, 400, { error: 'invalid subscription' });
    let ep; try { ep = new URL(sub.endpoint); } catch { return json(res, 400, { error: 'invalid subscription' }); }
    if (ep.protocol !== 'https:' || /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|\[?::1)/i.test(ep.hostname))
      return json(res, 400, { error: 'invalid subscription' });
    db.subs = db.subs.filter(s => s.endpoint !== sub.endpoint);
    db.subs.push({ userId: user.id, endpoint: sub.endpoint, keys: sub.keys, created: new Date().toISOString() });
    saveDb();
    json(res, 200, { ok: true });
  },

  'POST /api/push/unsubscribe': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    const body = await readBody(req);
    db.subs = db.subs.filter(s => !(s.userId === user.id && s.endpoint === body.endpoint));
    saveDb();
    json(res, 200, { ok: true });
  },

  'POST /api/push/test': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    await sendPush(user.id, { title: 'openGym', body: 'Test notification ✅ — this is what alerts look like.', tag: 'test' });
    json(res, 200, { ok: true });
  },

  'POST /api/push/rest-timer': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    const body = await readBody(req);
    const sec = Math.max(1, Math.min(3600, Math.round(+body.seconds || 0)));
    if (!sec) return json(res, 400, { error: 'seconds required' });
    scheduleRestTimer(user.id, sec);
    json(res, 200, { ok: true });
  },

  'POST /api/push/rest-timer/cancel': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    cancelRestTimer(user.id);
    json(res, 200, { ok: true });
  },

  // Live-workout heartbeat: client pings while a workout is on screen; { active:false } drops it.
  'POST /api/activity': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    const body = await readBody(req);
    if (body.active) {
      presence.set(user.id, {
        name: user.name,
        exIdx: +body.exIdx || 0, exTotal: +body.exTotal || 0,
        setsDone: +body.setsDone || 0, setsTotal: +body.setsTotal || 0,
        startedAt: +body.startedAt || Date.now(),
        updatedAt: Date.now()
      });
    } else presence.delete(user.id);
    json(res, 200, { ok: true });
  },

  /* ---------- enviar treino: admin envia, aluno aceita/recusa ---------- */
  'POST /api/admin/workout/send': async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const student = db.users.find(x => x.id === body.studentId);
    if (!student) return json(res, 404, { error: 'Aluno não encontrado.' });
    if (student.disabled) return json(res, 400, { error: 'Este aluno está com a conta desativada.' });
    const plan = sanitizePlan(body.plan);
    if (plan?.error) return json(res, 400, { error: plan.error });
    if (!plan || !plan.routines.length) return json(res, 400, { error: 'Escolha um treino válido para enviar.' });
    if (plan.routines.some(r => !r.ex.length)) return json(res, 400, { error: 'O treino escolhido está sem exercícios.' });
    const pending = db.workoutDeliveries.filter(d => d.studentId === student.id && d.status === 'pending');
    if (pending.length >= 20) return json(res, 429, { error: 'Este aluno já tem muitos treinos aguardando aceite.' });
    const name = cleanStr(body.name, 80) || plan.routines.map(r => r.name).join(' + ').slice(0, 80);
    const delivery = {
      id: crypto.randomBytes(12).toString('hex'),
      studentId: student.id, fromId: admin.id, fromName: admin.name,
      name, plan, status: 'pending', createdAt: new Date().toISOString()
    };
    db.workoutDeliveries.push(delivery);
    // Keep history bounded: last 200 deliveries overall.
    if (db.workoutDeliveries.length > 200) db.workoutDeliveries = db.workoutDeliveries.slice(-200);
    saveDb();
    sendPush(student.id, { title: 'Você recebeu um treino', body: name + ' — abra o JeffGyn para aceitar.', tag: 'workout-delivery' }).catch(() => {});
    json(res, 201, { ok: true, delivery: publicDelivery(delivery), student: { id: student.id, name: student.name } });
  },

  // Student inbox: only their own pending deliveries.
  'GET /api/workout/inbox': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    const deliveries = db.workoutDeliveries
      .filter(d => d.studentId === user.id && d.status === 'pending')
      .map(publicDelivery);
    json(res, 200, { deliveries });
  },

  'POST /api/workout/inbox/respond': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    const body = await readBody(req);
    const delivery = db.workoutDeliveries.find(d => d.id === body.id && d.studentId === user.id && d.status === 'pending');
    if (!delivery) return json(res, 404, { error: 'Treino recebido não encontrado.' });
    if (body.action === 'decline') {
      delivery.status = 'declined'; delivery.resolvedAt = new Date().toISOString();
      saveDb();
      return json(res, 200, { ok: true, status: 'declined' });
    }
    if (body.action !== 'accept') return json(res, 400, { error: 'Ação inválida.' });
    const S = readState(user.id) || {};
    const added = applyDeliveryToState(S, delivery.plan);
    S._workoutReceivedAt = S._ts;
    S._workoutReceivedFrom = delivery.fromId;
    writeState(user.id, S);
    delivery.status = 'accepted'; delivery.resolvedAt = new Date().toISOString();
    saveDb();
    json(res, 200, { ok: true, status: 'accepted', added, ts: S._ts });
  },


  /* ---------- mensalidade e anamnese do aluno logado ---------- */
  'GET /api/me/billing': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    json(res, 200, { billing: publicBilling(user.id) });
  },
  'GET /api/me/anamnesis': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    json(res, 200, { anamnesis: db.anamnesis[user.id] || null });
  },
  'PUT /api/me/anamnesis': async (req, res) => {
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'not signed in', code: 'session_invalid' });
    const body = await readBody(req);
    db.anamnesis[user.id] = sanitizeAnamnesis(body);
    saveDb();
    json(res, 200, { ok: true, anamnesis: db.anamnesis[user.id] });
  },

  /* ---------- mensalidades (admin/personal) ---------- */
  'GET /api/admin/billing': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const q = new URL(req.url, 'http://x').searchParams.get('month');
    const month = monthKeyOk(q) ? q : currentMonth();
    let expectedCents = 0, receivedCents = 0;
    const students = db.users.filter(u => !isAdmin(u)).map(u => {
      const b = publicBilling(u.id, month);
      if (b && !u.disabled) {
        expectedCents += b.amountCents;
        if (b.status === 'paid') receivedCents += b.amountCents;
      }
      return { id: u.id, name: u.name, email: u.email || null, disabled: !!u.disabled,
        billing: b, anamnesisFilled: !!db.anamnesis[u.id] };
    });
    json(res, 200, { month, students, totals: { expectedCents, receivedCents, pendingCents: expectedCents - receivedCents } });
  },
  'PUT /api/admin/billing': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const student = db.users.find(x => x.id === body.studentId);
    if (!student) return json(res, 404, { error: 'Aluno não encontrado.' });
    const amountRaw = String(body.amount ?? '').trim(); const amount = Number(amountRaw.includes(',') ? amountRaw.replace(/\./g, '').replace(',', '.') : amountRaw);
    const amountCents = body.amountCents !== undefined ? Math.round(Number(body.amountCents)) : Math.round(amount * 100);
    if (!Number.isFinite(amountCents) || amountCents < 0 || amountCents > 10000000)
      return json(res, 400, { error: 'Informe um valor de mensalidade válido.' });
    const dueDay = Math.round(clampNum(body.dueDay, 1, 31, 10));
    const whatsapp = String(body.whatsapp || '').replace(/\D/g, '').slice(0, 15);
    if (whatsapp && whatsapp.length < 10) return json(res, 400, { error: 'WhatsApp incompleto: informe DDD + número.' });
    const prev = db.billing[student.id] || { payments: {} };
    db.billing[student.id] = { ...prev, amountCents, dueDay, whatsapp, payments: prev.payments || {} };
    saveDb();
    json(res, 200, { ok: true, billing: publicBilling(student.id) });
  },
  'POST /api/admin/billing/payment': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const student = db.users.find(x => x.id === body.studentId);
    if (!student) return json(res, 404, { error: 'Aluno não encontrado.' });
    const b = db.billing[student.id];
    if (!b) return json(res, 400, { error: 'Cadastre a mensalidade deste aluno primeiro.' });
    const month = monthKeyOk(body.month) ? body.month : currentMonth();
    b.payments = b.payments || {};
    if (body.status === 'paid') b.payments[month] = { status: 'paid', amountCents: b.amountCents, paidAt: new Date().toISOString() };
    else if (body.status === 'pending') delete b.payments[month];
    else return json(res, 400, { error: 'Status inválido.' });
    saveDb();
    json(res, 200, { ok: true, billing: publicBilling(student.id, month) });
  },

  /* ---------- admin dashboard ---------- */
  // One row per user, cheap enough for a personal instance (reads each state file once).
  'GET /api/admin/users': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const users = db.users.map(u => {
      const S = readState(u.id) || {};
      const workouts = S.workouts || [];
      const last = workouts[workouts.length - 1];
      return {
        id: u.id, name: u.name, email: u.email || null, created: u.created || null,
        disabled: !!u.disabled, admin: isAdmin(u), invitedBy: u.invitedBy || null,
        workouts: workouts.length,
        routines: (S.routines || []).length,
        lastWorkout: last ? last.d : null,
        lastSync: S._ts || null,
        hasPush: db.subs.some(s => s.userId === u.id),
        live: livePresence(u.id)
      };
    });
    json(res, 200, { users, invite_only: INVITE_ONLY, now: Date.now() });
  },

  // Drill-down: full workout history + body-weight log for one user.
  'GET /api/admin/user': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = new URL(req.url, 'http://x').searchParams.get('id');
    const u = db.users.find(x => x.id === id);
    if (!u) return json(res, 404, { error: 'no such user' });
    const S = readState(u.id) || {};
    json(res, 200, {
      user: { id: u.id, name: u.name, created: u.created || null, disabled: !!u.disabled, admin: isAdmin(u), invitedBy: u.invitedBy || null },
      unit: S.unit || 'kg',
      lastSync: S._ts || null,
      routines: (S.routines || []).map(r => ({ id: r.id, name: r.name, emoji: r.emoji, count: (r.ex || []).length })),
      bodyweight: S.bodyweight || [],
      anamnesis: db.anamnesis[u.id] || null,
      billing: publicBilling(u.id),
      workouts: (S.workouts || []).slice().reverse()   // newest first for display
    });
  },

  // Full editable plan of one student (routines + weekly schedule), admin only.
  'GET /api/admin/user/plan': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const id = new URL(req.url, 'http://x').searchParams.get('id');
    const u = db.users.find(x => x.id === id);
    if (!u) return json(res, 404, { error: 'Aluno não encontrado.' });
    const S = readState(u.id) || {};
    json(res, 200, {
      user: { id: u.id, name: u.name, email: u.email || null, disabled: !!u.disabled, admin: isAdmin(u) },
      plan: {
        routines: Array.isArray(S.routines) ? S.routines : [],
        week: (S.week && typeof S.week === 'object' && !Array.isArray(S.week)) ? S.week : {},
        customEx: Array.isArray(S.customEx) ? S.customEx : []
      },
      unit: S.unit || 'kg',
      profile: (S.profile && typeof S.profile === 'object') ? S.profile : {},
      lastSync: S._ts || null
    });
  },

  // Save an admin-edited plan into the student's synced state. Everything else in
  // the state (workouts, bodyweight, settings) is preserved; _ts is bumped past
  // the student's last sync so their app pulls the new plan on next open/sync —
  // and a stale push from their device gets a 409 and pulls instead of overwriting.
  // baseTs (the _ts the admin loaded) guards against editing over a newer sync.
  'PUT /api/admin/user/plan': async (req, res) => {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const u = db.users.find(x => x.id === body.id);
    if (!u) return json(res, 404, { error: 'Aluno não encontrado.' });
    const plan = sanitizePlan(body.plan);
    if (plan?.error) return json(res, 400, { error: plan.error });
    if (!plan) return json(res, 400, { error: 'Plano inválido.' });
    const S = readState(u.id) || {};
    if (body.baseTs !== undefined && body.baseTs !== null && (+body.baseTs || 0) !== (+S._ts || 0))
      return json(res, 409, { error: 'O aluno sincronizou dados novos depois que você abriu o plano. Recarregue antes de salvar.', ts: S._ts || null });
    const ids = new Set(plan.routines.map(r => r.id));
    S.routines = plan.routines;
    S.week = plan.week;
    // Drop day overrides pointing at routines the admin deleted (keep 'rest').
    if (S.dayPlan && typeof S.dayPlan === 'object' && !Array.isArray(S.dayPlan)) {
      for (const k of Object.keys(S.dayPlan)) {
        if (S.dayPlan[k] !== 'rest' && !ids.has(S.dayPlan[k])) delete S.dayPlan[k];
      }
    } else S.dayPlan = {};
    if (plan.customExAdd.length) {
      const have = new Set((Array.isArray(S.customEx) ? S.customEx : []).map(x => x.id));
      S.customEx = [...(Array.isArray(S.customEx) ? S.customEx : []),
        ...plan.customExAdd.filter(x => !have.has(x.id))];
    }
    delete S.active;              // in-progress workouts stay device-local
    S._ts = Math.max(Date.now(), (+S._ts || 0) + 1);
    S._adminEditedAt = S._ts;
    S._adminEditedBy = admin.id;
    writeState(u.id, S);
    json(res, 200, { ok: true, ts: S._ts, routines: S.routines.length });
  },

  // Admin redefine a senha de um aluno (sem código de recuperação). A senha
  // nova é combinada fora do app; aqui ela nunca é devolvida nem registrada.
  'POST /api/admin/user/reset-password': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const u = db.users.find(x => x.id === body.id);
    if (!u) return json(res, 404, { error: 'Aluno não encontrado.' });
    const next = String(body.newPassword || '').normalize('NFC');
    if (next.length < 8 || next.length > 200) return json(res, 400, { error: 'A nova senha precisa ter entre 8 e 200 caracteres.' });
    await setPassword(u, next);
    const recoveryCode = issueRecoveryCode(u);
    saveDb();
    json(res, 200, { ok: true, id: u.id, recoveryCode });
  },

  'POST /api/admin/user/disable': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const u = db.users.find(x => x.id === body.id);
    if (!u) return json(res, 404, { error: 'no such user' });
    if (isAdmin(u)) return json(res, 400, { error: 'cannot disable an admin' });
    u.disabled = !!body.disabled;
    if (u.disabled) presence.delete(u.id);   // drop them off "training now" at once
    saveDb();
    json(res, 200, { ok: true, id: u.id, disabled: u.disabled });
  },

  'GET /api/admin/invites': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    // resolve usedBy uid → name for display
    const invites = db.invites.map(i => ({
      ...i, usedByName: i.usedBy ? (db.users.find(u => u.id === i.usedBy) || {}).name || null : null
    }));
    json(res, 200, { invites, invite_only: INVITE_ONLY });
  },

  'POST /api/admin/invites/new': async (req, res) => {
    const admin = requireAdmin(req, res); if (!admin) return;
    const body = await readBody(req);
    let code;
    // 16 hex chars = 64 bits, up from 8 chars / 32 bits. The app has no rate limiting by design
    // (that's the reverse proxy's job) and /api/register/options tells a caller whether a code is
    // good, so the code itself has to be the thing that isn't worth guessing. Codes already in
    // db.json keep working — validation is an exact string compare, never a length or format check.
    do { code = crypto.randomBytes(8).toString('hex').toUpperCase(); } while (db.invites.some(i => i.code === code));
    const invite = { code, note: String(body.note || '').slice(0, 60), createdBy: admin.id, created: new Date().toISOString() };
    db.invites.push(invite);
    saveDb();
    json(res, 200, { invite });
  },

  'POST /api/admin/invites/revoke': async (req, res) => {
    if (!requireAdmin(req, res)) return;
    const body = await readBody(req);
    const inv = db.invites.find(i => i.code === String(body.code || '').toUpperCase());
    if (!inv) return json(res, 404, { error: 'no such code' });
    if (inv.usedBy) return json(res, 400, { error: 'already used — cannot revoke' });
    db.invites = db.invites.filter(i => i.code !== inv.code);
    saveDb();
    json(res, 200, { ok: true });
  }
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  ...(SECURE ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {})
};
const server = http.createServer(async (req, res) => { for (const [k, v] of Object.entries({ ...SECURITY_HEADERS, ...corsHeaders(req) })) res.setHeader(k, v); if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const url = new URL(req.url, 'http://x');
  const key = req.method + ' ' + url.pathname;
  const handler = routes[key];
  // CSRF guard: state-changing API calls must be JSON (a cross-site form/fetch
  // "simple request" cannot set that content type without a CORS preflight,
  // which only allow-listed origins pass) and, when an Origin is sent, it must
  // be this site or an allow-listed app origin.
  if (handler && req.method !== 'GET' && req.method !== 'HEAD') {
    const origin = req.headers.origin || '';
    if (origin && !CORS_ORIGINS.has(origin)) return json(res, 403, { error: 'forbidden origin' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return json(res, 415, { error: 'content-type must be application/json' });
  }
  if (!handler) {
    // Serve the built React app from this same Render service. This keeps /api and
    // the frontend on one origin and avoids relying on Docker Compose service DNS.
    if ((req.method === 'GET' || req.method === 'HEAD') && !url.pathname.startsWith('/api/')) {
      const publicDir = path.resolve('/app/public');
      let requested;
      try { requested = decodeURIComponent(url.pathname); } catch { requested = '/'; }
      let file = path.resolve(publicDir, '.' + requested);
      if (!file.startsWith(publicDir + path.sep) && file !== publicDir) file = path.join(publicDir, 'index.html');
      try {
        if (!fs.existsSync(file) || !fs.statSync(file).isFile()) file = path.join(publicDir, 'index.html');
        const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff': 'font/woff', '.woff2': 'font/woff2', '.json': 'application/json' };
        const noCache = /(index\.html|sw\.js|manifest\.json)$/.test(file);
        res.writeHead(200, { 'Content-Type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': noCache ? 'no-cache' : 'public, max-age=31536000, immutable', ...(file.endsWith('.html') ? { 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src 'self' https:; connect-src 'self' https:; font-src 'self' data:; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'" } : {}) });
        if (req.method === 'HEAD') return res.end();
        return fs.createReadStream(file).pipe(res);
      } catch (e) {
        console.error('static file error', e);
        return json(res, 500, { error: 'static file error' });
      }
    }
    return json(res, 404, { error: 'not found' });
  }
  try { await handler(req, res); }
  catch (e) {
    console.error(key, e);
    if (!res.headersSent && !res.destroyed && !res.writableEnded) { try { json(res, 500, { error: 'server error' }); } catch {} }
  }
});
async function hydrateFromRemote() {
  if (!REMOTE) return;
  try {
    const r = await remoteFetch('jeffgyn_kv?select=key,value');
    const rows = await r.json();
    let restored = 0;
    for (const row of Array.isArray(rows) ? rows : []) {
      if (row.key === 'db' && row.value && Array.isArray(row.value.users)) {
        // Remote wins only when it actually has accounts, or local is empty:
        // never let an empty remote row erase a populated local db.
        if (row.value.users.length || !db.users.length) {
          db = row.value;
          db.users = Array.isArray(db.users) ? db.users : [];
          db.creds = Array.isArray(db.creds) ? db.creds : [];
          db.subs = db.subs || []; db.invites = db.invites || [];
          db.workoutDeliveries = Array.isArray(db.workoutDeliveries) ? db.workoutDeliveries : [];
          db.settings = db.settings || {}; db.settings.aiKeys = db.settings.aiKeys || {}; db.settings.aiModels = db.settings.aiModels || {};
db.billing = (db.billing && typeof db.billing === 'object' && !Array.isArray(db.billing)) ? db.billing : {};
db.anamnesis = (db.anamnesis && typeof db.anamnesis === 'object' && !Array.isArray(db.anamnesis)) ? db.anamnesis : {};
          atomicWrite(dbFile, JSON.stringify(db, null, 2)); restored++;
        }
      } else if (row.key.startsWith('state:') && row.value && typeof row.value === 'object') {
        const uid = row.key.slice(6);
        const local = readState(uid);
        if (!local || (+row.value._ts || 0) >= (+local._ts || 0)) { atomicWrite(stateFile(uid), JSON.stringify(row.value)); restored++; }
      } else if (row.key === 'vapid' && row.value?.publicKey && row.value?.privateKey) {
        vapid = row.value;
        fs.writeFileSync(vapidFile, JSON.stringify(vapid), { mode: 0o600 });
        webpush.setVapidDetails(VAPID_SUBJECT, vapid.publicKey, vapid.privateKey);
        restored++;
      }
    }
    console.log('remote persistence: restored', restored, 'record(s) from Supabase');
    // Seed/refresh remote with whatever local state survived (first run).
    queueRemote('db', db); queueRemote('vapid', vapid);
    for (const u of db.users) { const S = readState(u.id); if (S) queueRemote('state:' + u.id, S); }
  } catch (e) {
    console.error('remote persistence unavailable at boot, continuing with local files:', e.message);
  }
}
function grandfatherAiApproval() {
  // One-time migration when invite-only/AI gating arrives: accounts that
  // already exist are the owner's known students — keep their AI access.
  // New accounts only get in (and get AI) via invite from now on.
  if (db.settings.aiGrandfathered || !db.users.length) return; // empty db: nothing to grandfather, and never queue an empty db over the remote one
  for (const u of db.users) if (u.aiApproved === undefined) u.aiApproved = true;
  db.settings.aiGrandfathered = true;
  saveDb();
}
hydrateFromRemote().finally(() => { grandfatherAiApproval(); server.listen(PORT, () => console.log(`gym-api on :${PORT} (rpID=${RP_ID}, origin=${ORIGIN}, persistence=${REMOTE ? 'supabase' : 'local'}, inviteOnly=${INVITE_ONLY})`)); });
