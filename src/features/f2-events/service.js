// Serviço de eventos (F2) — única porta para escrever em `events`.
// API estável consumida por F3–F6:
//   createEvent(organizerId, input)            -> evento (status 'draft')
//   updateEvent(id, organizerId, input)        -> evento atualizado
//   publishEvent(id, organizerId)              -> evento publicado
//   getOwnedEvent(id, organizerId)             -> evento | null (null se alheio/inexistente)
//   listOwned(organizerId)                     -> eventos do organizador
//   listPublished()                            -> eventos publicados (não cancelados), por data
//   getPublishedEvent(id)                      -> evento publicado | null
//   occupiedSeats(clientOrPool, id)            -> nº de ingressos pending+confirmed
//   availableSeats(ev)                         -> 0 se cancelado, senão capacity - ocupadas
//     (ev precisa de `occupied`; use withAvailability(ev) para obtê-lo, ou calcule
//      dentro da transação de compra com occupiedSeats(client,id) após FOR UPDATE)
// input = { name, startsAt, location, capacity, price }. Erros: ServiceError com .status (400/404/409).
import { pool, tx } from '../../lib/db.js';
import { newId } from '../../lib/ids.js';

export class ServiceError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const bad = (m) => new ServiceError(400, m);

export function parseStartsAt(v) {
  const s = String(v ?? '').trim();
  if (!s) throw bad('Informe a data de início.');
  let iso = s;
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) iso = s.replace(' ', 'T') + '-03:00';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) throw bad('Data de início inválida.');
  if (d.getTime() <= Date.now()) throw bad('A data de início deve estar no futuro.');
  return d;
}

export function parsePriceCents(v) {
  let s = String(v ?? '').trim().replace(/^R\$\s*/, '').replace(/\s/g, '');
  if (!s) throw bad('Informe o preço.');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw bad('Preço inválido.');
  const cents = Math.round(parseFloat(s) * 100);
  if (!(cents > 0)) throw bad('O preço deve ser maior que zero.');
  if (cents > 2147483647) throw bad('Preço inválido.');
  return cents;
}

function validate(input) {
  const i = input || {};
  const name = String(i.name ?? '').trim();
  const location = String(i.location ?? '').trim();
  if (!name) throw bad('Informe o nome do evento.');
  if (!location) throw bad('Informe o local.');
  const cs = String(i.capacity ?? '').trim();
  if (!/^\d+$/.test(cs) || Number(cs) < 1 || Number(cs) > 2147483647) throw bad('A lotação deve ser um inteiro maior ou igual a 1.');
  return { name, location, capacity: Number(cs), startsAt: parseStartsAt(i.startsAt), priceCents: parsePriceCents(i.price) };
}

export async function occupiedSeats(client, id) {
  const r = await (client || pool).query(
    `SELECT count(*)::int n FROM tickets WHERE event_id=$1 AND status IN ('pending','confirmed')`, [id]);
  return r.rows[0].n;
}

export function availableSeats(ev) {
  if (ev.status === 'cancelled') return 0;
  return ev.capacity - (ev.occupied ?? 0);
}

export async function withAvailability(ev, client = pool) {
  const occupied = await occupiedSeats(client, ev.id);
  return { ...ev, occupied, available: availableSeats({ ...ev, occupied }) };
}

export async function createEvent(organizerId, input) {
  const v = validate(input);
  const r = await pool.query(
    `INSERT INTO events (id,organizer_id,name,starts_at,location,capacity,price_cents,status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'draft') RETURNING *`,
    [newId('evt'), organizerId, v.name, v.startsAt, v.location, v.capacity, v.priceCents]);
  return r.rows[0];
}

async function lockOwned(c, id, organizerId) {
  const r = await c.query('SELECT * FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE', [id, organizerId]);
  if (!r.rows[0]) throw new ServiceError(404, 'Evento não encontrado.');
  if (r.rows[0].status === 'cancelled') throw new ServiceError(409, 'Evento cancelado não pode ser alterado.');
  return r.rows[0];
}

export async function updateEvent(id, organizerId, input) {
  return tx(async (c) => {
    await lockOwned(c, id, organizerId);
    const v = validate(input);
    const occ = await occupiedSeats(c, id);
    if (v.capacity < occ) throw bad(`A lotação não pode ser menor que as vagas ocupadas (${occ}).`);
    const r = await c.query(
      `UPDATE events SET name=$3,starts_at=$4,location=$5,capacity=$6,price_cents=$7
       WHERE id=$1 AND organizer_id=$2 RETURNING *`,
      [id, organizerId, v.name, v.startsAt, v.location, v.capacity, v.priceCents]);
    return r.rows[0];
  });
}

export async function publishEvent(id, organizerId) {
  return tx(async (c) => {
    await lockOwned(c, id, organizerId);
    const r = await c.query(
      `UPDATE events SET status='published' WHERE id=$1 AND organizer_id=$2 AND status IN ('draft','published') RETURNING *`,
      [id, organizerId]);
    return r.rows[0];
  });
}

export async function getOwnedEvent(id, organizerId) {
  const r = await pool.query('SELECT * FROM events WHERE id=$1 AND organizer_id=$2', [id, organizerId]);
  return r.rows[0] || null;
}
export async function listOwned(organizerId) {
  return (await pool.query('SELECT * FROM events WHERE organizer_id=$1 ORDER BY starts_at', [organizerId])).rows;
}
export async function listPublished() {
  return (await pool.query(`SELECT * FROM events WHERE status='published' ORDER BY starts_at`)).rows;
}
export async function getPublishedEvent(id) {
  const r = await pool.query(`SELECT * FROM events WHERE id=$1 AND status='published'`, [id]);
  return r.rows[0] || null;
}
