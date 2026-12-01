// Serviço de compra (F3) — única porta para criar ingressos.
// API estável consumida por F4–F6:
//   purchaseTicket({ eventId, buyerEmail, cardNumber, userId })
//     -> { ticket }  (ticket = linha de `tickets`: id, code, status 'pending', price_cents, ...)
//     ou LANÇA PurchaseError com .code em:
//       'invalid_request'     e-mail inválido ou cartão fora de ^\d{16}$ (nada é gravado)
//       'event_not_available' evento inexistente ou status != 'published'
//       'sold_out'            sem vagas (pending+confirmed >= capacity)
//     userId pode ser null (compras pela API de parceiros).
//   listTicketsByUser(userId) -> ingressos do usuário com nome do evento
//   TICKET_LABELS             -> rótulos pt-BR por status
// Concorrência (R07): SELECT … FOR UPDATE no evento + contagem + INSERT na mesma transação.
import { pool, tx } from '../../lib/db.js';
import { newId, newCode } from '../../lib/ids.js';
import { simulateGateway } from '../../lib/gateway-config.js';
import { occupiedSeats } from '../f2-events/service.js';

export class PurchaseError extends Error {
  constructor(code, message) { super(message || code); this.code = code; }
}

export const TICKET_LABELS = {
  pending: 'pendente', confirmed: 'confirmado', declined: 'recusado', cancelled: 'cancelado', refunded: 'estornado',
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function purchaseTicket({ eventId, buyerEmail, cardNumber, userId = null } = {}) {
  if (typeof eventId !== 'string' || !eventId) throw new PurchaseError('invalid_request', 'Evento inválido.');
  if (typeof buyerEmail !== 'string' || !EMAIL.test(buyerEmail.trim())) throw new PurchaseError('invalid_request', 'E-mail inválido.');
  if (typeof cardNumber !== 'string' || !/^\d{16}$/.test(cardNumber)) throw new PurchaseError('invalid_request', 'O cartão deve ter 16 dígitos.');
  const gw = simulateGateway(cardNumber);
  return tx(async (c) => {
    const ev = (await c.query('SELECT * FROM events WHERE id=$1 FOR UPDATE', [eventId])).rows[0];
    if (!ev || ev.status !== 'published') throw new PurchaseError('event_not_available', 'Evento indisponível.');
    const occupied = await occupiedSeats(c, eventId);
    if (occupied >= ev.capacity) throw new PurchaseError('sold_out', 'Ingressos esgotados');
    for (let attempt = 0; ; attempt++) {
      await c.query('SAVEPOINT ins');
      try {
        const r = await c.query(
          `INSERT INTO tickets (id,code,event_id,user_id,buyer_email,price_cents,status,gateway_outcome,gateway_due_at)
           VALUES ($1,$2,$3,$4,$5,$6,'pending',$7, now() + ($8 || ' milliseconds')::interval) RETURNING *`,
          [newId('tkt'), newCode(), eventId, userId, buyerEmail.trim(), ev.price_cents, gw.outcome, String(gw.delayMs)]);
        return { ticket: r.rows[0] };
      } catch (e) {
        if (e.code === '23505' && attempt < 5) { await c.query('ROLLBACK TO SAVEPOINT ins'); continue; }
        throw e;
      }
    }
  });
}

export async function listTicketsByUser(userId) {
  return (await pool.query(
    `SELECT t.*, e.name AS event_name FROM tickets t JOIN events e ON e.id=t.event_id
     WHERE t.user_id=$1 ORDER BY t.created_at DESC, t.id`, [userId])).rows;
}
