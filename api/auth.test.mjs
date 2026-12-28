// Login/recovery/persistence integration tests (no real accounts, no network
// beyond localhost). Run: node --test api/auth.test.mjs
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jeffgyn-test-'));
const PORT = 18741;

// Minimal Supabase REST mock for jeffgyn_kv (service-role side only).
const kv = new Map();
let mockDelayMs = 0, mockFailPosts = 0; // queue-drain / health tests
const mock = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let body = '';
  req.on('data', d => { body += d; });
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.method === 'GET' && url.pathname === '/rest/v1/jeffgyn_kv') {
      return res.end(JSON.stringify([...kv.entries()].map(([key, value]) => ({ key, value }))));
    }
    if (req.method === 'POST' && url.pathname === '/rest/v1/jeffgyn_kv') {
      const respond = () => {
        if (mockFailPosts > 0) { mockFailPosts--; res.writeHead(503); return res.end('{"message":"mock failure"}'); }
        for (const row of JSON.parse(body || '[]')) kv.set(row.key, row.value);
        res.writeHead(201); res.end('[]');
      };
      if (mockDelayMs) setTimeout(respond, mockDelayMs); else respond();
      return;
    }
    res.writeHead(404); res.end('{}');
  });
});

let server;
async function startServer() {
  server = spawn(process.execPath, [path.join(here, 'server.js')], {
    env: {
      ...process.env, PORT: String(PORT), DATA_DIR: dataDir,
      ADMIN_EMAILS: 'jsafera1@gmail.com,jsafera1@yahoo.com.br',
      SESSION_SECRET: 'test-secret-that-is-long-enough-0123456789',
      SUPABASE_URL: 'http://127.0.0.1:18742', SUPABASE_SERVICE_ROLE_KEY: 'test-service-key'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${PORT}/api/health`); if (r.ok) return await r.json(); } catch {}
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('server did not start');
}
async function stopServer() {
  if (!server) return;
  server.kill('SIGTERM');
  await new Promise(r => server.once('exit', r));
  server = null;
}
const call = async (method, p, body, headers = {}) => {
  const r = await fetch(`http://127.0.0.1:${PORT}${p}`, {
    method, headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: r.status, data: await r.json().catch(() => ({})), cookie: r.headers.get('set-cookie') || '' };
};

let recoveryCode = '';
let studentId = '';

before(async () => {
  await new Promise(r => mock.listen(18742, '127.0.0.1', r));
  const health = await startServer();
  assert.equal(health.persistence, 'supabase');
});
after(async () => { await stopServer(); mock.close(); fs.rmSync(dataDir, { recursive: true, force: true }); });

test('unknown e-mail is account_not_found, not wrong password', async () => {
  const r = await call('POST', '/api/auth/login', { email: 'ninguem@example.com', password: 'qualquer123' });
  assert.equal(r.status, 404);
  assert.equal(r.data.code, 'account_not_found');
});

test('invite-only by default: signup without invite is refused, owner is exempt', async () => {
  const cfg = await call('GET', '/api/config');
  assert.equal(cfg.data.invite_only, true, 'ADMIN_EMAILS configured => invite-only default on');
  const refused = await call('POST', '/api/auth/register', { name: 'Aluno Teste', email: 'aluno@example.com', password: 'senha-aluno-1' });
  assert.equal(refused.status, 403);
  assert.match(refused.data.error, /convite/);
  const badCode = await call('POST', '/api/auth/register', { name: 'Aluno Teste', email: 'aluno@example.com', password: 'senha-aluno-1', code: 'NAOEXISTE1234567' });
  assert.equal(badCode.status, 403);
  // Owner registers without invite (no admin exists yet to issue one).
  const owner = await call('POST', '/api/auth/register', { name: 'Jefferson', email: 'jsafera1@gmail.com', password: 'senha-dono-123' });
  assert.equal(owner.status, 201);
  assert.equal(owner.data.user.admin, true);
  assert.equal(owner.data.persistence, 'confirmed', 'signup waits for remote confirmation');
  // Admin generates an invite; student signs up with it and is NOT admin.
  const oc = { Cookie: owner.cookie.split(';')[0] };
  const inv = await call('POST', '/api/admin/invites/new', {}, oc);
  assert.equal(inv.status, 200);
  assert.ok(inv.data.invite.code);
  const r = await call('POST', '/api/auth/register', { name: 'Aluno Teste', email: 'aluno@example.com', password: 'senha-aluno-1', code: inv.data.invite.code });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.admin, false);
  assert.match(r.data.recoveryCode, /^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$/);
  recoveryCode = r.data.recoveryCode;
  studentId = r.data.user.id;
  // Invite is single-use.
  const reuse = await call('POST', '/api/auth/register', { name: 'Outro', email: 'outro@example.com', password: 'senha-outro-1', code: inv.data.invite.code });
  assert.equal(reuse.status, 403);
});

test('wrong password is distinct from missing account', async () => {
  const r = await call('POST', '/api/auth/login', { email: 'aluno@example.com', password: 'senha-errada-1' });
  assert.equal(r.status, 401);
  assert.equal(r.data.code, 'wrong_password');
});

test('owner yahoo also registers as admin without invite', async () => {
  for (const email of ['jsafera1@yahoo.com.br']) {
    const r = await call('POST', '/api/auth/register', { name: 'Jefferson', email, password: 'senha-dono-123' });
    assert.equal(r.status, 201, email);
    assert.equal(r.data.user.admin, true, email);
  }
});

test('recovery code resets password and rotates the code', async () => {
  const bad = await call('POST', '/api/auth/recover', { email: 'aluno@example.com', recoveryCode: 'AAAAAA-BBBBBB-CCCCCC', newPassword: 'nova-senha-123' });
  assert.equal(bad.status, 401);
  assert.equal(bad.data.code, 'wrong_recovery_code');
  const ok = await call('POST', '/api/auth/recover', { email: 'aluno@example.com', recoveryCode, newPassword: 'nova-senha-123' });
  assert.equal(ok.status, 200);
  assert.notEqual(ok.data.recoveryCode, recoveryCode);
  recoveryCode = ok.data.recoveryCode;
  const login = await call('POST', '/api/auth/login', { email: 'aluno@example.com', password: 'nova-senha-123' });
  assert.equal(login.status, 200);
});

test('admin can reset a student password; student cannot', async () => {
  const student = await call('POST', '/api/auth/login', { email: 'aluno@example.com', password: 'nova-senha-123' });
  const denied = await call('POST', '/api/admin/user/reset-password', { id: studentId, newPassword: 'hackeada-123' }, { Cookie: student.cookie.split(';')[0] });
  assert.equal(denied.status, 403);
  const owner = await call('POST', '/api/auth/login', { email: 'jsafera1@gmail.com', password: 'senha-dono-123' });
  const ok = await call('POST', '/api/admin/user/reset-password', { id: studentId, newPassword: 'senha-do-admin-1' }, { Cookie: owner.cookie.split(';')[0] });
  assert.equal(ok.status, 200);
  assert.ok(ok.data.recoveryCode);
  const login = await call('POST', '/api/auth/login', { email: 'aluno@example.com', password: 'senha-do-admin-1' });
  assert.equal(login.status, 200);
});


test('mensalidade e anamnese: admin cadastra, aluno vê e responde', async () => {
  const owner = await call('POST', '/api/auth/login', { email: 'jsafera1@gmail.com', password: 'senha-dono-123' });
  const oc = { Cookie: owner.cookie.split(';')[0] };
  const put = await call('PUT', '/api/admin/billing', { studentId, amount: '120,00', dueDay: 10, whatsapp: '27 99999-8888' }, oc);
  assert.equal(put.status, 200);
  assert.equal(put.data.billing.amountCents, 12000);
  const student = await call('POST', '/api/auth/login', { email: 'aluno@example.com', password: 'senha-do-admin-1' });
  const sc = { Cookie: student.cookie.split(';')[0] };
  const mine = await call('GET', '/api/me/billing', undefined, sc);
  assert.equal(mine.data.billing.amountCents, 12000);
  assert.ok(['pending', 'overdue'].includes(mine.data.billing.status));
  const denied = await call('PUT', '/api/admin/billing', { studentId, amount: '1,00', dueDay: 1 }, sc);
  assert.equal(denied.status, 403);
  const pay = await call('POST', '/api/admin/billing/payment', { studentId, status: 'paid' }, oc);
  assert.equal(pay.data.billing.status, 'paid');
  const list = await call('GET', '/api/admin/billing', undefined, oc);
  assert.equal(list.data.totals.receivedCents, 12000);
  const ana = await call('PUT', '/api/me/anamnesis',
    { goal: 'perder peso', injuries: 'joelho', days: ['Segunda', 'Quarta'], weightKg: '80,5', heightCm: 169 }, sc);
  assert.equal(ana.status, 200);
  assert.equal(ana.data.anamnesis.weightKg, 80.5);
  const detail = await call('GET', '/api/admin/user?id=' + studentId, undefined, oc);
  assert.equal(detail.data.anamnesis.goal, 'perder peso');
  assert.equal(detail.data.billing.status, 'paid');
});

test('admin saves a 94-routine plan whole (no silent 50 cut, no name truncation)', async () => {
  const owner = await call('POST', '/api/auth/login', { email: 'jsafera1@gmail.com', password: 'senha-dono-123' });
  const oc = { Cookie: owner.cookie.split(';')[0] };
  const longName = 'Upper/Lower — rotina com nome bem comprido numero ' + 'x'.repeat(30); // > 60 chars
  const routines = Array.from({ length: 94 }, (_, i) => ({
    id: 'r' + i, name: i === 0 ? longName : 'Rotina ' + i, emoji: 'dumbbell',
    ex: [{ id: '0743', sets: 3, reps: 10, rest: 90, note: 'observacao do exercicio' }]
  }));
  const put = await call('PUT', '/api/admin/user/plan', { id: studentId, plan: { routines, week: { 1: 'r0' } } }, oc);
  assert.equal(put.status, 200, JSON.stringify(put.data));
  assert.equal(put.data.routines, 94);
  const got = await call('GET', '/api/admin/user/plan?id=' + studentId, undefined, oc);
  assert.equal(got.data.plan.routines.length, 94, 'all 94 routines survived the save');
  assert.equal(got.data.plan.routines[0].name, longName, 'long name not truncated');
  assert.equal(got.data.plan.routines[0].ex[0].note, 'observacao do exercicio', 'exercise note preserved');
  // Above the limit: clear refusal, nothing saved (previous plan intact).
  const tooMany = Array.from({ length: 301 }, (_, i) => ({ id: 'x' + i, name: 'R' + i, ex: [] }));
  const refused = await call('PUT', '/api/admin/user/plan', { id: studentId, plan: { routines: tooMany, week: {} } }, oc);
  assert.equal(refused.status, 400);
  assert.match(refused.data.error, /limite/);
  const after = await call('GET', '/api/admin/user/plan?id=' + studentId, undefined, oc);
  assert.equal(after.data.plan.routines.length, 94, 'refused save changed nothing');
});

test('remote queue drains saves queued during a flush; health tells the truth', async () => {
  const owner = await call('POST', '/api/auth/login', { email: 'jsafera1@gmail.com', password: 'senha-dono-123' });
  const oc = { Cookie: owner.cookie.split(';')[0] };
  // Slow remote: first flush stays in flight while more saves queue up.
  mockDelayMs = 600;
  await call('PUT', '/api/admin/billing', { studentId, amount: '130,00', dueDay: 10, whatsapp: '27 99999-8888' }, oc);
  await new Promise(r => setTimeout(r, 1000)); // debounce 800ms fired, flush in flight
  const during = await call('GET', '/api/health');
  assert.equal(during.data.persistence, 'supabase');
  assert.ok(during.data.remote.flushing || during.data.remote.pending > 0, 'health shows pending/flushing');
  await call('PUT', '/api/admin/billing', { studentId, amount: '140,00', dueDay: 10, whatsapp: '27 99999-8888' }, oc);
  mockDelayMs = 0;
  // No further saves: the queue must drain on its own and land the LATEST value.
  for (let i = 0; i < 40 && kv.get('db')?.billing?.[studentId]?.amountCents !== 14000; i++)
    await new Promise(r => setTimeout(r, 250));
  assert.equal(kv.get('db')?.billing?.[studentId]?.amountCents, 14000, 'latest save reached remote without another trigger');
  const health = await call('GET', '/api/health');
  assert.equal(health.data.remote.pending, 0);
  assert.ok(health.data.remote.lastOkAt, 'health shows last confirmed write');
  assert.equal(health.data.remote.lastError, null);
});

test('health reports remote failure instead of claiming supabase is fine', async () => {
  const owner = await call('POST', '/api/auth/login', { email: 'jsafera1@gmail.com', password: 'senha-dono-123' });
  const oc = { Cookie: owner.cookie.split(';')[0] };
  mockFailPosts = 1;
  await call('PUT', '/api/admin/billing', { studentId, amount: '150,00', dueDay: 10, whatsapp: '27 99999-8888' }, oc);
  for (let i = 0; i < 40; i++) {
    const h = await call('GET', '/api/health');
    if (h.data.remote.lastError) {
      assert.match(h.data.remote.lastError, /supabase 503/);
      assert.ok(h.data.remote.pending > 0, 'failed write stays queued for retry');
      return;
    }
    await new Promise(r => setTimeout(r, 250));
  }
  assert.fail('health never reported the remote failure');
});

test('accounts survive a wiped DATA_DIR via remote persistence + stable secret', async () => {
  const owner = await call('POST', '/api/auth/login', { email: 'jsafera1@yahoo.com.br', password: 'senha-dono-123' });
  const cookie = owner.cookie.split(';')[0];
  await new Promise(r => setTimeout(r, 1500)); // let the remote queue flush
  assert.ok(kv.has('db'), 'db mirrored to remote');
  await stopServer();
  fs.rmSync(dataDir, { recursive: true, force: true }); // simulate ephemeral disk wipe
  fs.mkdirSync(dataDir, { recursive: true });
  await startServer();
  const me = await call('GET', '/api/me', undefined, { Cookie: cookie });
  assert.equal(me.status, 200, 'old session still valid after wipe+restart');
  assert.equal(me.data.user.admin, true);
  const login = await call('POST', '/api/auth/login', { email: 'aluno@example.com', password: 'senha-do-admin-1' });
  assert.equal(login.status, 200, 'student account restored from remote');
});
