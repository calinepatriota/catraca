import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { pool } from '../src/lib/db.js';
import { newId, newCode } from '../src/lib/ids.js';
import { purchaseTicket } from '../src/features/f3-purchase/service.js';
import { processDueTickets } from '../src/features/f3-purchase/worker.js';
import { cancelEvent } from '../src/features/f6-cancellation/service.js';
import { waitFor } from './helpers.js';

const app = await buildApp();
after(async () => { await app.close(); await pool.end(); });

const post = (url, payload = {}, cookie) => app.inject({
  method: 'POST', url, payload: new URLSearchParams(payload).toString(),
  headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
});
const get = (url, cookie) => app.inject({ url, headers: cookie ? { cookie } : {} });
const login = async (email, password) => `sid=${(await post('/login', { email, password })).cookies.find((c) => c.name === 'sid').value}`;
const A = await login('org-a@catraca.test', 'senha-org-a');
const B = await login('org-b@catraca.test', 'senha-org-b');
const PART = await login('participante@catraca.test', 'senha-participante');
const user = async (email) => (await pool.query('SELECT * FROM users WHERE email=$1', [email])).rows[0];
const orgA = await user('org-a@catraca.test');
const part = await user('participante@catraca.test');

async function mkEvent({ capacity = 5, status = 'published' } = {}) {
  const id = newId('evt');
  await pool.query(
    `INSERT INTO events (id,organizer_id,name,starts_at,location,capacity,price_cents,status)
     VALUES ($1,$2,$3,now()+interval '30 days','Teatro',$4,10000,$5)`, [id, orgA.id, `Evento ${id}`, capacity, status]);
  return id;
}
const buy = (eventId, card = '4000000000000001') => purchaseTicket({ eventId, buyerEmail: 'p@x.test', cardNumber: card, userId: part.id });
const status = async (id) => (await pool.query('SELECT status FROM tickets WHERE id=$1', [id])).rows[0].status;
const evStatus = async (id) => (await pool.query('SELECT status FROM events WHERE id=$1', [id])).rows[0].status;
const code = (p) => p.then(() => 'ok', (e) => e.code || e.status);

test('F6-C1: dono cancela; segundo cancelamento, editar e publicar rejeitados', async () => {
  const id = await mkEvent();
  const page = await get(`/organizer/events/${id}`, A);
  assert.match(page.body, /Cancelar evento/);
  assert.match(page.body, /irrevers/);
  const r = await post(`/organizer/events/${id}/cancel`, {}, A);
  assert.equal(r.statusCode, 302);
  assert.equal(await evStatus(id), 'cancelled');
  const again = await post(`/organizer/events/${id}/cancel`, {}, A);
  assert.equal(again.statusCode, 409);
  const body = { name: 'X', startsAt: '2099-01-01T10:00', location: 'L', capacity: '5', price: '10,00' };
  assert.ok((await post(`/organizer/events/${id}`, body, A)).statusCode >= 400);
  assert.ok((await post(`/organizer/events/${id}/publish`, {}, A)).statusCode >= 400);
  assert.equal(await evStatus(id), 'cancelled');
  const after = await get(`/organizer/events/${id}`, A);
  assert.match(after.body, /Evento cancelado/);
  assert.doesNotMatch(after.body, /Cancelar evento/);
  assert.doesNotMatch(after.body, /action="\/organizer\/events\/[^"]+\/publish"/);
  assert.doesNotMatch(after.body, /Salvar alterações/);
});

test('F6-C1: rascunho não pode ser cancelado e não mostra botão', async () => {
  const id = await mkEvent({ status: 'draft' });
  assert.doesNotMatch((await get(`/organizer/events/${id}`, A)).body, /Cancelar evento/);
  assert.equal((await post(`/organizer/events/${id}/cancel`, {}, A)).statusCode, 409);
  assert.equal(await evStatus(id), 'draft');
});

test('F6-C2/X2: confirmado -> refunded, pendente -> cancelled, vagas 0', async () => {
  const id = await mkEvent({ capacity: 5 });
  const { ticket: t1 } = await buy(id, '4000000000000001');
  await waitFor(async () => (await status(t1.id)) === 'confirmed');
  const { ticket: t3 } = await buy(id, '4000000000000003');
  const t0 = Date.now();
  const r = await cancelEvent(id, orgA.id);
  assert.ok(Date.now() - t0 < 10000);
  assert.deepEqual([r.refunded, r.cancelled], [1, 1]);
  assert.equal(await status(t1.id), 'refunded');
  assert.equal(await status(t3.id), 'cancelled');
  assert.equal((await pool.query(`SELECT count(*)::int n FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')`, [id])).rows[0].n, 0);
  assert.equal(await code(buy(id)), 'event_not_available');
  assert.doesNotMatch((await get('/')).body, new RegExp(id));
  assert.equal((await get(`/events/${id}`)).statusCode, 404);
});

test('F6-C3: gateway tardio (pending vencido cancelado) não reverte nada', async () => {
  const id = await mkEvent();
  const { ticket } = await buy(id, '4000000000000003');
  await pool.query(`UPDATE tickets SET gateway_due_at = now() - interval '1 minute' WHERE id=$1`, [ticket.id]);
  // cancela antes de o worker (poll 250ms) tratar: força a ordem pelo lock do evento
  const c = await pool.connect();
  await c.query('BEGIN');
  await c.query('SELECT 1 FROM events WHERE id=$1 FOR UPDATE', [id]);
  const p = cancelEvent(id, orgA.id); // aguarda o lock
  await c.query('ROLLBACK'); c.release();
  await p;
  assert.equal(await status(ticket.id), 'cancelled');
  await processDueTickets();
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(await status(ticket.id), 'cancelled');
  // refunded também permanece
  const rid = newId('tkt');
  const id2 = await mkEvent();
  await pool.query(`INSERT INTO tickets (id,code,event_id,buyer_email,price_cents,status,gateway_outcome,gateway_due_at)
    VALUES ($1,$2,$3,'x@x.test',1,'confirmed','approved', now() - interval '1 minute')`, [rid, newCode(), id2]);
  await cancelEvent(id2, orgA.id);
  await processDueTickets();
  assert.equal(await status(rid), 'refunded');
});

test('F6-C4: outro organizador, participante e visitante não cancelam', async () => {
  const id = await mkEvent();
  assert.equal((await post(`/organizer/events/${id}/cancel`, {}, B)).statusCode, 404);
  assert.ok([302, 403].includes((await post(`/organizer/events/${id}/cancel`, {}, PART)).statusCode));
  assert.ok([302, 403].includes((await post(`/organizer/events/${id}/cancel`, {})).statusCode));
  assert.equal(await evStatus(id), 'published');
  assert.equal(await code(cancelEvent(id, 'usr_seedorgb')), 404);
});

test('F6-X2: cancelar durante rajada de compras não deixa pending/confirmed', async () => {
  for (let i = 0; i < 3; i++) {
    const id = await mkEvent({ capacity: 20 });
    const buys = Array.from({ length: 40 }, (_, k) => code(buy(id, k % 2 ? '4000000000000001' : '4000000000000003')));
    await new Promise((r) => setTimeout(r, 5));
    const cancel = cancelEvent(id, orgA.id);
    await Promise.all([...buys, cancel]);
    await waitFor(async () => (await pool.query(`SELECT count(*)::int n FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')`, [id])).rows[0].n === 0, { timeout: 20000 });
    await new Promise((r) => setTimeout(r, 1200)); // worker roda depois
    const n = (await pool.query(`SELECT count(*)::int n FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')`, [id])).rows[0].n;
    assert.equal(n, 0);
    assert.equal(await evStatus(id), 'cancelled');
  }
});

test('F6-X3 (parcial): estornados no banco = confirmados antes', async () => {
  const id = await mkEvent({ capacity: 5 });
  const ts = [];
  for (let i = 0; i < 3; i++) ts.push((await buy(id)).ticket.id);
  await waitFor(async () => (await Promise.all(ts.map(status))).every((s) => s === 'confirmed'));
  await cancelEvent(id, orgA.id);
  const r = (await pool.query(`SELECT status, count(*)::int n FROM tickets WHERE event_id=$1 GROUP BY status`, [id])).rows;
  assert.deepEqual(r, [{ status: 'refunded', n: 3 }]);
});
