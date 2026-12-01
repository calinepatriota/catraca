import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { pool } from '../src/lib/db.js';
import { newId, newCode } from '../src/lib/ids.js';
import { purchaseTicket } from '../src/features/f3-purchase/service.js';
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
const B = await login('org-b@catraca.test', 'senha-org-b');
const PART = await login('participante@catraca.test', 'senha-participante');
const org = (await pool.query(`SELECT * FROM users WHERE email='org-a@catraca.test'`)).rows[0];
const part = (await pool.query(`SELECT * FROM users WHERE email='participante@catraca.test'`)).rows[0];

async function mkEvent({ capacity = 10, price = 10000, status = 'published' } = {}) {
  const id = newId('evt');
  await pool.query(
    `INSERT INTO events (id,organizer_id,name,starts_at,location,capacity,price_cents,status)
     VALUES ($1,$2,$3,now()+interval '30 days','Teatro',$4,$5,$6)`, [id, org.id, `Evento ${id}`, capacity, price, status]);
  return id;
}
async function mkTicket(eventId, status = 'confirmed', price = 10000, checkedIn = false) {
  const code = newCode();
  await pool.query(
    `INSERT INTO tickets (id,code,event_id,buyer_email,price_cents,status,checked_in,gateway_outcome,gateway_due_at)
     VALUES ($1,$2,$3,'x@x.test',$4,$5,$6,'approved',now())`, [newId('tkt'), code, eventId, price, status, checkedIn]);
  return code;
}
const checkin = async (eventId, code, cookie = A) => (await post(`/organizer/events/${eventId}/checkin`, { code }, cookie));
const checked = async (code) => (await pool.query('SELECT checked_in FROM tickets WHERE code=$1', [code])).rows[0].checked_in;

test('F5-C1: mensagens e ordem de R10', async () => {
  const ev = await mkEvent();
  const other = await mkEvent();
  const ok = await mkTicket(ev);
  let r = await checkin(ev, ` ${ok.toLowerCase()} `);
  assert.equal(r.statusCode, 200);
  assert.match(r.body, /Entrada liberada/);
  assert.match((await checkin(ev, ok)).body, /Ingresso já utilizado/);
  assert.match((await checkin(ev, await mkTicket(ev, 'pending'))).body, /Ingresso não confirmado/);
  assert.match((await checkin(ev, await mkTicket(ev, 'declined'))).body, /Ingresso não confirmado/);
  assert.match((await checkin(ev, 'ZZZZZZZZ')).body, /Ingresso inválido para este evento/);
  assert.match((await checkin(ev, await mkTicket(other))).body, /Ingresso inválido para este evento/);
  const cx = await mkEvent({ status: 'cancelled' });
  const refunded = await mkTicket(cx, 'refunded');
  r = await checkin(cx, refunded);
  assert.match(r.body, /Evento cancelado/);
  assert.match(r.body, /name="code"/, 'campo continua visível');
  assert.match((await checkin(cx, 'ZZZZZZZZ')).body, /Ingresso inválido para este evento/);
});

test('F5-C1: check-in concorrente libera só uma vez', async () => {
  const ev = await mkEvent();
  const code = await mkTicket(ev);
  const rs = await Promise.all(Array.from({ length: 10 }, () => checkin(ev, code)));
  assert.equal(rs.filter((r) => /Entrada liberada/.test(r.body)).length, 1);
  assert.equal(rs.filter((r) => /Ingresso já utilizado/.test(r.body)).length, 9);
});

test('F5-C2: painel e contagens', async () => {
  const ev = await mkEvent({ capacity: 10 });
  await mkTicket(ev); await mkTicket(ev); const c3 = await mkTicket(ev);
  await mkTicket(ev, 'pending'); await mkTicket(ev, 'declined'); await mkTicket(ev, 'refunded');
  await checkin(ev, c3);
  const body = (await get(`/organizer/events/${ev}`, A)).body;
  assert.match(body, /Confirmados: 3/);
  assert.match(body, /Pendentes: 1/);
  assert.match(body, /Check-ins: 1/);
  assert.match(body, /Vagas disponíveis: 6/);
  assert.match(body, /Estornados: 1/);
});

test('F5-C3: receita soma price_cents dos confirmados', async () => {
  const ev = await mkEvent({ price: 99900 });
  await mkTicket(ev, 'confirmed', 10000); await mkTicket(ev, 'confirmed', 10000); await mkTicket(ev, 'confirmed', 15000, true);
  await mkTicket(ev, 'pending', 50000); await mkTicket(ev, 'declined', 50000); await mkTicket(ev, 'refunded', 50000);
  const body = (await get(`/organizer/events/${ev}`, A)).body;
  assert.match(body, /Receita: R\$ 350,00/);
  assert.match(body, /Confirmados: 3/);
});

test('F5-X1: acesso restrito ao dono', async () => {
  const ev = await mkEvent();
  const code = await mkTicket(ev);
  const rb = await get(`/organizer/events/${ev}`, B);
  assert.equal(rb.statusCode, 404);
  assert.doesNotMatch(rb.body, /Confirmados|Receita/);
  assert.equal((await get(`/organizer/events/${ev}`, PART)).statusCode, 403);
  assert.equal((await get(`/organizer/events/${ev}`)).statusCode, 302);
  assert.equal((await checkin(ev, code, B)).statusCode, 404);
  assert.equal((await checkin(ev, code, PART)).statusCode, 403);
  assert.equal((await checkin(ev, code, undefined)).statusCode, 302);
  assert.equal(await checked(code), false);
  assert.match((await get(`/organizer/events/${ev}`, A)).body, /id="painel"[\s\S]*id="checkin"/);
});

test('F5-X2: ingressos de F3 (vitrine e API) entram no painel e no check-in', async () => {
  const ev = await mkEvent({ capacity: 5, price: 12000 });
  const web = await purchaseTicket({ eventId: ev, buyerEmail: part.email, cardNumber: '4000000000000002', userId: part.id });
  const api = await purchaseTicket({ eventId: ev, buyerEmail: 'api@x.test', cardNumber: '4000000000000002' });
  await waitFor(async () => (await pool.query(`SELECT count(*)::int n FROM tickets WHERE event_id=$1 AND status='confirmed'`, [ev])).rows[0].n === 2);
  const body = (await get(`/organizer/events/${ev}`, A)).body;
  assert.match(body, /Confirmados: 2/);
  assert.match(body, /Receita: R\$ 240,00/);
  assert.match((await checkin(ev, web.ticket.code)).body, /Entrada liberada/);
  assert.match((await checkin(ev, api.ticket.code)).body, /Entrada liberada/);
  const other = await mkEvent();
  assert.match((await checkin(other, web.ticket.code)).body, /Ingresso inválido para este evento/);
});
