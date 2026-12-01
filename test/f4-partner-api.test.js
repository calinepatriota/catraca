import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { pool } from '../src/lib/db.js';
import { newId } from '../src/lib/ids.js';
import { PARTNER_KEY } from './helpers.js';

const app = await buildApp();
after(async () => { await app.close(); await pool.end(); });

const org = (await pool.query(`SELECT * FROM users WHERE email='org-a@catraca.test'`)).rows[0];
async function mkEvent({ capacity = 5, price = 10000, status = 'published' } = {}) {
  const id = newId('evt');
  await pool.query(
    `INSERT INTO events (id,organizer_id,name,starts_at,location,capacity,price_cents,status)
     VALUES ($1,$2,$3,now()+interval '30 days','Teatro',$4,$5,$6)`, [id, org.id, `Evento ${id}`, capacity, price, status]);
  return id;
}
const H = { 'x-api-key': PARTNER_KEY };
const call = (method, url, payload, headers = H) => app.inject({
  method, url, headers: payload === undefined ? headers : { 'content-type': 'application/json', ...headers },
  payload: payload === undefined ? undefined : (typeof payload === 'string' ? payload : JSON.stringify(payload)),
});
const good = { buyerEmail: 'p@x.test', cardNumber: '4000000000000004' };

test('F4-C1: 401 sem header e com chave errada nas 3 rotas', async () => {
  const routes = [['GET', '/api/partner/events'], ['POST', '/api/partner/events/x/purchases'], ['GET', '/api/partner/tickets/x']];
  for (const [m, u] of routes) {
    for (const headers of [{}, { 'x-api-key': 'errada' }]) {
      const r = await call(m, u, m === 'POST' ? good : undefined, headers);
      assert.equal(r.statusCode, 401);
      assert.equal(r.body, '{"error":"unauthorized"}');
    }
  }
});

test('F4-C2: listagem só publicados, formato exato, startsAt com offset', async () => {
  const pub = await mkEvent({ capacity: 3, price: 12345 });
  const draft = await mkEvent({ status: 'draft' });
  const cancelled = await mkEvent({ status: 'cancelled' });
  const r = await call('GET', '/api/partner/events');
  assert.equal(r.statusCode, 200);
  const list = r.json();
  assert.ok(Array.isArray(list));
  const e = list.find((x) => x.id === pub);
  assert.deepEqual(Object.keys(e).sort(), ['availableSeats', 'id', 'name', 'priceCents', 'startsAt']);
  assert.equal(e.priceCents, 12345);
  assert.equal(e.availableSeats, 3);
  assert.match(e.startsAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?-03:00$/);
  assert.ok(!list.some((x) => x.id === draft || x.id === cancelled));
});

test('F4-C3: compra 202, vaga ocupada, erros 422 -> 404 -> 409', async () => {
  const id = await mkEvent({ capacity: 1 });
  const bad = [{}, { buyerEmail: 'p@x.test' }, { cardNumber: '4000000000000004' },
    { buyerEmail: 'ruim', cardNumber: '4000000000000004' }, { buyerEmail: 'p@x.test', cardNumber: '123' }];
  for (const b of bad) for (const ev of [id, 'evt_inexistente']) {
    const r = await call('POST', `/api/partner/events/${ev}/purchases`, b);
    assert.equal(r.statusCode, 422);
    assert.equal(r.body, '{"error":"invalid_request"}');
  }
  for (const raw of ['{malformado', '']) {
    const r = await call('POST', `/api/partner/events/${id}/purchases`, raw);
    assert.equal(r.statusCode, 422, raw);
    assert.equal(r.body, '{"error":"invalid_request"}');
  }
  const sem = await call('POST', `/api/partner/events/${id}/purchases`);
  assert.equal(sem.statusCode, 422);
  const nf = await call('POST', '/api/partner/events/evt_inexistente/purchases', good);
  assert.equal(nf.statusCode, 404);
  assert.equal(nf.body, '{"error":"event_not_available"}');
  const dr = await call('POST', `/api/partner/events/${await mkEvent({ status: 'draft' })}/purchases`, good);
  assert.equal(dr.statusCode, 404);
  const ok = await call('POST', `/api/partner/events/${id}/purchases`, good);
  assert.equal(ok.statusCode, 202);
  const j = ok.json();
  assert.deepEqual(Object.keys(j).sort(), ['code', 'status', 'ticketId']);
  assert.equal(j.status, 'pending');
  assert.equal(typeof j.ticketId, 'string');
  assert.equal(j.code.length, 8);
  const so = await call('POST', `/api/partner/events/${id}/purchases`, good);
  assert.equal(so.statusCode, 409);
  assert.equal(so.body, '{"error":"sold_out"}');
  const ev = (await call('GET', '/api/partner/events')).json().find((x) => x.id === id);
  assert.equal(ev.availableSeats, 0);
});

test('F4-C4: GET ticket com 5 campos; 404 inexistente', async () => {
  const id = await mkEvent({ capacity: 2 });
  const j = (await call('POST', `/api/partner/events/${id}/purchases`, good)).json();
  const r = await call('GET', `/api/partner/tickets/${j.ticketId}`);
  assert.equal(r.statusCode, 200);
  assert.deepEqual(r.json(), { ticketId: j.ticketId, code: j.code, eventId: id, status: 'pending', checkedIn: false });
  const nf = await call('GET', '/api/partner/tickets/nao-existe');
  assert.equal(nf.statusCode, 404);
  assert.equal(nf.body, '{"error":"ticket_not_found"}');
});

test('F4-C5: 30 compras paralelas em lotação 5 -> 5x202 e 25x409 (2x)', async () => {
  for (let i = 0; i < 2; i++) {
    const id = await mkEvent({ capacity: 5 });
    const rs = await Promise.all(Array.from({ length: 30 }, () => call('POST', `/api/partner/events/${id}/purchases`, good)));
    assert.equal(rs.filter((r) => r.statusCode === 202).length, 5);
    assert.equal(rs.filter((r) => r.statusCode === 409).length, 25);
  }
});
