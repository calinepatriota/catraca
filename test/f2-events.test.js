import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { pool } from '../src/lib/db.js';
import { newId, newCode } from '../src/lib/ids.js';
import * as svc from '../src/features/f2-events/service.js';

const app = await buildApp();
after(async () => { await app.close(); await pool.end(); });

const post = (url, payload, cookie) => app.inject({
  method: 'POST', url, payload: new URLSearchParams(payload).toString(),
  headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
});
const login = async (email, password) => `sid=${(await post('/login', { email, password })).cookies.find((c) => c.name === 'sid').value}`;
const A = await login('org-a@catraca.test', 'senha-org-a');
const B = await login('org-b@catraca.test', 'senha-org-b');
const PART = await login('participante@catraca.test', 'senha-participante');
const get = (url, cookie) => app.inject({ url, headers: cookie ? { cookie } : {} });
const future = (d = 30) => new Date(Date.now() + d * 86400e3 - 3 * 3600e3).toISOString().slice(0, 16);
const past = () => new Date(Date.now() - 86400e3 - 3 * 3600e3).toISOString().slice(0, 16);
const valid = (o = {}) => ({ name: `Show ${Math.random().toString(36).slice(2, 8)}`, startsAt: future(), location: 'Teatro', capacity: '3', price: '100,50', ...o });
const nEvents = async () => (await pool.query('SELECT count(*)::int n FROM events')).rows[0].n;
async function create(cookie = A, o = {}) {
  const r = await post('/organizer/events', valid(o), cookie);
  assert.equal(r.statusCode, 302);
  return r.headers.location.split('/').pop();
}
const addTicket = (eventId, status, price = 10000) => pool.query(
  `INSERT INTO tickets (id,code,event_id,buyer_email,price_cents,status,gateway_outcome,gateway_due_at)
   VALUES ($1,$2,$3,'x@x.test',$4,$5,'approved',now())`, [newId('tkt'), newCode(), eventId, price, status]);

test('F2-C1/C2: cria rascunho, rejeita inválidos, vitrine e detalhe', async () => {
  const r = await post('/organizer/events', valid({ name: 'Festival Único Teste' }), A);
  assert.equal(r.statusCode, 302);
  assert.match(r.headers.location, /^\/organizer\/events\/.+/);
  const id = r.headers.location.split('/').pop();
  const m = await get(r.headers.location, A);
  assert.match(m.body, /Rascunho/);
  assert.match(m.body, /name="startsAt"/);
  assert.match(m.body, /Publicar/);
  assert.equal((await pool.query('SELECT price_cents p FROM events WHERE id=$1', [id])).rows[0].p, 10050);

  const before = await nEvents();
  for (const o of [{ startsAt: past() }, { capacity: '0' }, { capacity: '1.5' }, { price: '0' }, { price: '-5' }, { price: 'abc' }, { name: ' ' }, { location: '' }]) {
    const e = await post('/organizer/events', valid(o), A);
    assert.ok(e.statusCode >= 400 && e.statusCode < 500, JSON.stringify(o));
  }
  assert.equal(await nEvents(), before);

  assert.doesNotMatch((await get('/')).body, /Festival Único Teste/);
  assert.equal((await get(`/events/${id}`)).statusCode, 404);
  assert.equal((await post(`/organizer/events/${id}/publish`, {}, A)).statusCode, 302);
  const home = (await get('/')).body;
  assert.match(home, /Festival Único Teste/);
  assert.match(home, /R\$ 100,50/);
  const d = await get(`/events/${id}`);
  assert.equal(d.statusCode, 200);
  assert.match(d.body, /Festival Único Teste/);
  assert.match(d.body, /Teatro/);
  assert.match(d.body, /R\$ 100,50/);

  const e = await post(`/organizer/events/${id}`, valid({ startsAt: past() }), A);
  assert.ok(e.statusCode >= 400 && e.statusCode < 500);
});

test('F2: vitrine mostra nome do usuário logado e seções registradas', async () => {
  assert.match((await get('/', PART)).body, /Participante Seed/);
  const id = await create();
  await post(`/organizer/events/${id}/publish`, {}, A);
  app.eventPageSections.push(async ({ event }) => `<p>SLOT-E-${event.id}</p>`);
  app.manageSections.push(async ({ event }) => `<p>SLOT-M-${event.id}</p>`);
  assert.match((await get(`/events/${id}`)).body, new RegExp(`SLOT-E-${id}`));
  assert.match((await get(`/organizer/events/${id}`, A)).body, new RegExp(`SLOT-M-${id}`));
  app.eventPageSections.pop(); app.manageSections.pop();
});

test('F2-C3: lotação vs ocupadas; preço não altera tickets', async () => {
  const id = await create(A, { capacity: '3', price: '100' });
  await addTicket(id, 'pending'); await addTicket(id, 'confirmed');
  const low = await post(`/organizer/events/${id}`, valid({ capacity: '1' }), A);
  assert.ok(low.statusCode >= 400 && low.statusCode < 500);
  assert.equal((await pool.query('SELECT capacity c FROM events WHERE id=$1', [id])).rows[0].c, 3);
  assert.equal((await post(`/organizer/events/${id}`, valid({ capacity: '1' }), A)).statusCode >= 400, true);
  assert.equal((await post(`/organizer/events/${id}`, valid({ capacity: '2', price: '150' }), A)).statusCode, 302);
  assert.equal((await post(`/organizer/events/${id}`, valid({ capacity: '5', price: '150' }), A)).statusCode, 302);
  const ev = (await pool.query('SELECT * FROM events WHERE id=$1', [id])).rows[0];
  assert.equal(ev.capacity, 5); assert.equal(ev.price_cents, 15000);
  const t = await pool.query('SELECT price_cents FROM tickets WHERE event_id=$1', [id]);
  assert.deepEqual(t.rows.map((r) => r.price_cents), [10000, 10000]);
});

test('F2-C5: availableSeats', async () => {
  const id = await create(A, { capacity: '3' });
  await addTicket(id, 'pending'); await addTicket(id, 'confirmed');
  for (const s of ['declined', 'cancelled', 'refunded']) await addTicket(id, s);
  const ev = (await pool.query('SELECT * FROM events WHERE id=$1', [id])).rows[0];
  assert.equal(await svc.occupiedSeats(pool, id), 2);
  assert.equal(svc.availableSeats({ ...ev, occupied: 2 }), 1);
  await pool.query(`UPDATE events SET status='cancelled' WHERE id=$1`, [id]);
  const c = (await pool.query('SELECT * FROM events WHERE id=$1', [id])).rows[0];
  assert.equal(svc.availableSeats({ ...c, occupied: 2 }), 0);
});

test('F2-C6: cancelado não edita nem publica', async () => {
  const id = await create();
  await pool.query(`UPDATE events SET status='cancelled' WHERE id=$1`, [id]);
  const uid = 'usr_seedorga';
  await assert.rejects(svc.updateEvent(id, uid, valid()), /cancelado/);
  await assert.rejects(svc.publishEvent(id, uid), /cancelado/);
  const m = await get(`/organizer/events/${id}`, A);
  assert.equal(m.statusCode, 200);
  assert.doesNotMatch(m.body, /name="startsAt"|Publicar/);
  assert.equal((await pool.query('SELECT status s FROM events WHERE id=$1', [id])).rows[0].s, 'cancelled');
});

test('F2-C7/X1: isolamento e acesso', async () => {
  const id = await create(A, { name: 'Segredo do A' });
  const list = await get('/organizer/events', B);
  assert.equal(list.statusCode, 200);
  assert.doesNotMatch(list.body, /Segredo do A/);
  const m = await get(`/organizer/events/${id}`, B);
  assert.equal(m.statusCode, 404);
  assert.doesNotMatch(m.body, /Segredo do A|Teatro/);
  assert.equal((await post(`/organizer/events/${id}`, valid({ name: 'Hack' }), B)).statusCode, 404);
  assert.equal((await post(`/organizer/events/${id}/publish`, {}, B)).statusCode, 404);
  assert.equal(await svc.getOwnedEvent(id, 'usr_seedorgb'), null);

  for (const u of ['/organizer/events', `/organizer/events/${id}`]) {
    const v = await get(u);
    assert.equal(v.statusCode, 302); assert.equal(v.headers.location, '/login');
    assert.equal((await get(u, PART)).statusCode, 403);
  }
});
