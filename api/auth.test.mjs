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
      for (const row of JSON.parse(body || '[]')) kv.set(row.key, row.value);
      res.writeHead(201); return res.end('[]');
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

test('first signup after wipe is NOT admin when owner e-mails configured', async () => {
  const r = await call('POST', '/api/auth/register', { name: 'Aluno Teste', email: 'aluno@example.com', password: 'senha-aluno-1' });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.admin, false);
  assert.match(r.data.recoveryCode, /^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$/);
  recoveryCode = r.data.recoveryCode;
  studentId = r.data.user.id;
});

test('wrong password is distinct from missing account', async () => {
  const r = await call('POST', '/api/auth/login', { email: 'aluno@example.com', password: 'senha-errada-1' });
  assert.equal(r.status, 401);
  assert.equal(r.data.code, 'wrong_password');
});

test('owner gmail and yahoo both register as admin', async () => {
  for (const email of ['jsafera1@gmail.com', 'jsafera1@yahoo.com.br']) {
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
