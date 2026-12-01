import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { pool } from '../src/lib/db.js';
import { newId, newCode } from '../src/lib/ids.js';
import { purchaseTicket } from '../src/features/f3-purchase/service.js';
import { processDueTickets } from '../src/features/f3-purchase/worker.js';
import { waitFor } from './helpers.js';

const app = await buildApp();
after(async () => { await app.close(); await pool.end(); });

const post = (url, payload, cookie) => app.inject({
  method: 'POST', url, payload: new URLSearchParams(payload).toString(),
  headers: { 'content-type': 'application/x-www-form-urlencoded', ...(cookie ? { cookie } : {}) },
});
const get = (url, cookie) => app.inject({ url, headers: cookie ? { cookie } : {} });
const login = async (email, password) => `sid=${(await post('/login', { email, password })).cookies.find((c) => c.name === 'sid').value}`;
const A = await login('org-a@catraca.test', 'senha-org-a');
const PART = await login('participante@catraca.test', 'senha-participante');
const part = (await pool.query(`SELECT * FROM users WHERE email='participante@catraca.test'`)).rows[0];
const org = (await pool.query(`SELECT * FROM users WHERE email='org-a@catraca.test'`)).rows[0];

async function mkEvent({ capacity = 5, price = 10000, status = 'published' } = {}) {
  const id = newId('evt');
  await pool.query(
    `INSERT INTO events (id,organizer_id,name,starts_at,location,capacity,price_cents,status)
     VALUES ($1,$2,$3,now()+interval '30 days','Teatro',$4,$5,$6)`, [id, org.id, `Evento ${id}`, capacity, price, status]);
  return id;
}
const buy = (eventId, card = '4000000000000001') => purchaseTicket({ eventId, buyerEmail: 'p@x.test', cardNumber: card, userId: part.id });
const codeOf = async (p) => p.then(() => 'ok', (e) => e.code);
const nTickets = async () => (await pool.query('SELECT count(*)::int n FROM tickets')).rows[0].n;
const status = async (id) => (await pool.query('SELECT status FROM tickets WHERE id=$1', [id])).rows[0].status;

test('F3-C3: 30 compras paralelas em lotação 5 -> 5 ok e 25 sold_out (3x)', async () => {
  for (let i = 0; i < 3; i++) {
    const id = await mkEvent({ capacity: 5 });
    const res = await Promise.all(Array.from({ length: 30 }, () => codeOf(buy(id, '4000000000000003'))));
    assert.equal(res.filter((r) => r === 'ok').length, 5);
    assert.equal(res.filter((r) => r === 'sold_out').length, 25);
    const n = (await pool.query(`SELECT count(*)::int n FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')`, [id])).rows[0].n;
    assert.equal(n, 5);
  }
});

test('F3-C1/C2/C5: nasce pending, código de 8, validação sem tocar no banco', async () => {
  const id = await mkEvent({ capacity: 5 });
  const { ticket } = await buy(id, '4000000000000003');
  assert.equal(ticket.status, 'pending');
  assert.match(ticket.code, /^[A-Z0-9]{8}$/);
  const before = await nTickets();
  for (const card of ['123', '40000000000000a1', '', undefined, '40000000000000011']) {
    assert.equal(await codeOf(purchaseTicket({ eventId: id, buyerEmail: 'p@x.test', cardNumber: card })), 'invalid_request');
  }
  assert.equal(await codeOf(purchaseTicket({ eventId: id, buyerEmail: 'ruim', cardNumber: '4000000000000001' })), 'invalid_request');
  assert.equal(await nTickets(), before);
});

test('F3-C6: rascunho, cancelado e inexistente -> event_not_available', async () => {
  for (const s of ['draft', 'cancelled']) assert.equal(await codeOf(buy(await mkEvent({ status: s }))), 'event_not_available');
  assert.equal(await codeOf(buy('evt_nope')), 'event_not_available');
});

test('F3-C4: gateway 0001 confirma, 0002/0009 recusam e liberam vaga; 0003 segue pending', async () => {
  const id = await mkEvent({ capacity: 1 });
  const { ticket: t2 } = await buy(id, '4000000000000002');
  assert.equal(await codeOf(buy(id)), 'sold_out');
  await waitFor(async () => (await status(t2.id)) === 'declined');
  const { ticket: t1 } = await buy(id, '4000000000000001');
  await waitFor(async () => (await status(t1.id)) === 'confirmed');
  const id2 = await mkEvent({ capacity: 2 });
  const { ticket: t9 } = await buy(id2, '4000000000000009');
  await waitFor(async () => (await status(t9.id)) === 'declined');
  const { ticket: t3 } = await buy(id2, '4000000000000003');
  const due = (await pool.query('SELECT extract(epoch FROM gateway_due_at - created_at)::float AS d FROM tickets WHERE id=$1', [t3.id])).rows[0].d;
  assert.ok(due >= 0.5 && due <= 0.9, String(due)); // 30-40s * 0.02
});

test('F3-C7: worker não altera cancelled/refunded vencidos', async () => {
  const id = await mkEvent({ capacity: 5 });
  const ids = [];
  for (const s of ['cancelled', 'refunded']) {
    const t = newId('tkt'); ids.push([t, s]);
    await pool.query(`INSERT INTO tickets (id,code,event_id,buyer_email,price_cents,status,gateway_outcome,gateway_due_at)
      VALUES ($1,$2,$3,'x@x.test',1,$4,'approved', now() - interval '1 minute')`, [t, newCode(), id, s]);
  }
  await processDueTickets();
  await new Promise((r) => setTimeout(r, 600));
  for (const [t, s] of ids) assert.equal(await status(t), s);
});

test('F3-C8: pendente vencido é processado por ciclo do worker (boot)', async () => {
  const id = await mkEvent({ capacity: 5 });
  const t = newId('tkt');
  await pool.query(`INSERT INTO tickets (id,code,event_id,buyer_email,price_cents,status,gateway_outcome,gateway_due_at)
    VALUES ($1,$2,$3,'x@x.test',1,'pending','approved', now() - interval '1 minute')`, [t, newCode(), id]);
  const app2 = await buildApp();
  await app2.ready();
  assert.equal(await status(t), 'confirmed');
  await app2.close();
});

test('F3-X1/UI: vitrine, compra, esgotado, meus ingressos, visitante, isolamento, preço', async () => {
  const id = await mkEvent({ capacity: 1, price: 10000 });
  let page = await get(`/events/${id}`, PART);
  assert.match(page.body, new RegExp(`action="/events/${id}/buy"`));
  assert.match((await get(`/events/${id}`)).body, /href="\/login"/);
  const before = await nTickets();
  const anon = await post(`/events/${id}/buy`, { cardNumber: '4000000000000001' });
  assert.equal(anon.statusCode, 302);
  assert.match(anon.headers.location, /\/login/);
  assert.equal(await nTickets(), before);
  assert.equal((await get('/my-tickets')).statusCode, 302);

  const bad = await post(`/events/${id}/buy`, { cardNumber: '123' }, PART);
  assert.equal(bad.statusCode, 400);
  assert.equal(await nTickets(), before);

  const ok = await post(`/events/${id}/buy`, { cardNumber: '4000000000000003' }, PART);
  assert.equal(ok.statusCode, 302);
  const mine = await get('/my-tickets', PART);
  assert.match(mine.body, /pendente/);
  assert.match(mine.body, /Evento evt_/);
  const code = (await pool.query('SELECT code FROM tickets WHERE event_id=$1', [id])).rows[0].code;
  assert.ok(mine.body.includes(code));

  page = await get(`/events/${id}`, PART);
  assert.match(page.body, /Ingressos esgotados/);
  assert.doesNotMatch(page.body, /name="cardNumber"/);
  const again = await post(`/events/${id}/buy`, { cardNumber: '4000000000000001' }, PART);
  assert.equal(again.statusCode, 409);
  assert.match(again.body, /Ingressos esgotados/);

  // outro participante não vê
  const reg = await post('/register', { name: 'Outro', email: `o${Date.now()}@x.test`, password: 'x' });
  const C2 = `sid=${reg.cookies.find((c) => c.name === 'sid').value}`;
  assert.doesNotMatch((await get('/my-tickets', C2)).body, new RegExp(code));
  // organizador não compra
  assert.equal((await post(`/events/${id}/buy`, { cardNumber: '4000000000000001' }, A)).statusCode, 403);
});

test('F3-X2: preço novo vale só para compras novas; rascunho não vende via POST', async () => {
  const id = await mkEvent({ capacity: 5, price: 10000 });
  const { ticket: a } = await buy(id);
  await pool.query('UPDATE events SET price_cents=15000 WHERE id=$1', [id]);
  const { ticket: b } = await buy(id);
  assert.equal(a.price_cents, 10000);
  assert.equal(b.price_cents, 15000);
  const d = await mkEvent({ status: 'draft' });
  const before = await nTickets();
  assert.equal((await post(`/events/${d}/buy`, { cardNumber: '4000000000000001' }, PART)).statusCode, 404);
  assert.equal(await nTickets(), before);
});
