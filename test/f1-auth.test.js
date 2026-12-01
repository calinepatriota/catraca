import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { pool } from '../src/lib/db.js';
import { SEED_USERS, runSeed } from '../src/seed.js';

const app = await buildApp();
app.get('/_t/org', { preHandler: app.requireRole('organizer') }, async () => 'ok');
after(async () => { await app.close(); await pool.end(); });

const form = (url, payload, cookie) => app.inject({
  method: 'POST', url, payload: new URLSearchParams(payload).toString(),
  headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
});
const sid = (r) => r.cookies.find((c) => c.name === 'sid')?.value;
const uniq = () => `t${Date.now()}${Math.floor(Math.random() * 1e6)}@x.test`;
const count = async (email) => (await pool.query('SELECT count(*)::int n FROM users WHERE email=$1', [email])).rows[0].n;

test('F1-C1: registra, mostra nome, rejeita duplicado e vazios, logout encerra', async () => {
  const email = uniq();
  const r = await form('/register', { name: 'Maria Teste', email: ` ${email.toUpperCase()} `, password: 'abc123' });
  assert.equal(r.statusCode, 302);
  const token = sid(r);
  assert.ok(token);
  const home = await app.inject({ url: '/', headers: { cookie: `sid=${token}` } });
  assert.match(home.body, /Maria Teste/);

  const dup = await form('/register', { name: 'Outra', email, password: 'x' });
  assert.ok(dup.statusCode >= 400 && dup.statusCode < 500);
  assert.match(dup.body, /já está cadastrado/);
  assert.equal(await count(email), 1);

  for (const p of [{ name: '', email: uniq(), password: 'x' }, { name: 'a', email: '', password: 'x' }, { name: 'a', email: uniq(), password: '' }, {}]) {
    const e = await form('/register', p);
    assert.ok(e.statusCode >= 400 && e.statusCode < 500);
    assert.equal(sid(e), undefined);
  }

  const out = await form('/logout', {}, `sid=${token}`);
  assert.equal(out.statusCode, 302);
  assert.equal(await app.currentUser({ cookies: { sid: token } }), null);
  const g = await app.inject({ url: '/_t/org', headers: { cookie: `sid=${token}` } });
  assert.equal(g.statusCode, 302);
});

test('F1-C2: contas da seed entram; senha errada é rejeitada', async () => {
  for (const u of SEED_USERS) {
    const r = await form('/login', { email: u.email, password: u.password });
    assert.equal(r.statusCode, 302);
    assert.ok(sid(r));
    assert.equal(r.headers.location, u.role === 'organizer' ? '/organizer/events' : '/');
    const cu = await app.currentUser({ cookies: { sid: sid(r) } });
    assert.equal(cu.email, u.email);
    assert.deepEqual(Object.keys(cu).sort(), ['email', 'id', 'name', 'role']);
  }
  const bad = await form('/login', { email: SEED_USERS[0].email, password: 'errada' });
  assert.ok(bad.statusCode >= 400 && bad.statusCode < 500);
  assert.equal(sid(bad), undefined);
  const none = await form('/login', { email: 'ninguem@x.test', password: 'x' });
  assert.equal(none.statusCode, 401);
});

test('login: next aceita só caminho relativo', async () => {
  const u = SEED_USERS[2];
  const ok = await form('/login', { email: u.email, password: u.password, next: '/my-tickets' });
  assert.equal(ok.headers.location, '/my-tickets');
  for (const n of ['//evil.com', 'https://evil.com', '/\\evil.com']) {
    const r = await form('/login', { email: u.email, password: u.password, next: n });
    assert.equal(r.headers.location, '/');
  }
});

test('F1-C3: guard requireRole (visitante 302, participante 403, organizador 200)', async () => {
  const v = await app.inject({ url: '/_t/org' });
  assert.equal(v.statusCode, 302);
  assert.equal(v.headers.location, '/login');
  const p = await form('/login', { email: SEED_USERS[2].email, password: SEED_USERS[2].password });
  const pr = await app.inject({ url: '/_t/org', headers: { cookie: `sid=${sid(p)}` } });
  assert.equal(pr.statusCode, 403);
  const o = await form('/login', { email: SEED_USERS[0].email, password: SEED_USERS[0].password });
  const or = await app.inject({ url: '/_t/org', headers: { cookie: `sid=${sid(o)}` } });
  assert.equal(or.statusCode, 200);
  const bogus = await app.inject({ url: '/_t/org', headers: { cookie: 'sid=inexistente' } });
  assert.equal(bogus.statusCode, 302);
});

test('F1-C4: registro ignora role=organizer', async () => {
  const email = uniq();
  const r = await form('/register', { name: 'Esperto', email, password: 'x', role: 'organizer' });
  assert.equal(r.statusCode, 302);
  const row = await pool.query('SELECT role FROM users WHERE email=$1', [email]);
  assert.equal(row.rows[0].role, 'participant');
});

test('F1-C5: seed idempotente', async () => {
  await runSeed(); await runSeed();
  const r = await pool.query("SELECT count(*)::int n FROM users WHERE email LIKE '%@catraca.test'");
  assert.equal(r.rows[0].n, 3);
});
