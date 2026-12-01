// Serviço de check-in e painel (F5).
//   dashboard(eventId) -> { confirmed, pending, checkedIn, available, revenueCents, refunded }
//   checkIn(eventId, code) -> { ok, message }
import { pool } from '../../lib/db.js';
import { getEvent } from './events.js';
import { availableSeats, occupiedSeats } from '../f2-events/service.js';

export const MSG = {
  ok: 'Entrada liberada',
  used: 'Ingresso já utilizado',
  unconfirmed: 'Ingresso não confirmado',
  cancelled: 'Evento cancelado',
  invalid: 'Ingresso inválido para este evento',
};

export async function dashboard(eventId) {
  const ev = await getEvent(eventId);
  const r = await pool.query(
    `SELECT
       count(*) FILTER (WHERE status='confirmed')::int confirmed,
       count(*) FILTER (WHERE status='pending')::int pending,
       count(*) FILTER (WHERE status='confirmed' AND checked_in)::int checked_in,
       COALESCE(sum(price_cents) FILTER (WHERE status='confirmed'),0)::bigint revenue,
       count(*) FILTER (WHERE status='refunded')::int refunded
     FROM tickets WHERE event_id=$1`, [eventId]);
  const x = r.rows[0];
  const occupied = await occupiedSeats(null, eventId);
  return {
    confirmed: x.confirmed, pending: x.pending, checkedIn: x.checked_in,
    available: ev ? availableSeats({ ...ev, occupied }) : 0,
    revenueCents: Number(x.revenue), refunded: x.refunded,
  };
}

export async function checkIn(eventId, rawCode) {
  const code = String(rawCode ?? '').trim().toUpperCase();
  const t = (await pool.query('SELECT * FROM tickets WHERE code=$1 AND event_id=$2', [code, eventId])).rows[0];
  if (!t) return { ok: false, message: MSG.invalid };
  const ev = await getEvent(eventId);
  if (ev?.status === 'cancelled') return { ok: false, message: MSG.cancelled };
  if (t.status !== 'confirmed') return { ok: false, message: MSG.unconfirmed };
  const u = await pool.query(
    `UPDATE tickets SET checked_in=true WHERE id=$1 AND checked_in=false AND status='confirmed'`, [t.id]);
  if (u.rowCount === 1) return { ok: true, message: MSG.ok };
  const again = (await pool.query('SELECT status FROM tickets WHERE id=$1', [t.id])).rows[0];
  return { ok: false, message: again.status === 'confirmed' ? MSG.used : MSG.unconfirmed };
}
