// Serviço de cancelamento (F6).
//   cancelEvent(eventId, organizerId) -> { event, refunded, cancelled }
//     Erros: ServiceError (F2) com .status 404 (não-dono/inexistente) ou 409 (não publicado / já cancelado).
// Atômico: o FOR UPDATE no evento serializa contra purchaseTicket (que relê o status sob o mesmo lock).
import { tx } from '../../lib/db.js';
import { ServiceError } from '../f2-events/service.js';

export async function cancelEvent(eventId, organizerId) {
  return tx(async (c) => {
    const ev = (await c.query('SELECT * FROM events WHERE id=$1 AND organizer_id=$2 FOR UPDATE', [eventId, organizerId])).rows[0];
    if (!ev) throw new ServiceError(404, 'Evento não encontrado.');
    if (ev.status !== 'published') throw new ServiceError(409, 'Somente eventos publicados podem ser cancelados.');
    const updated = (await c.query(`UPDATE events SET status='cancelled' WHERE id=$1 RETURNING *`, [eventId])).rows[0];
    // Ordem importa (READ COMMITTED): primeiro pending->cancelled; se o worker de F3 confirmar
    // um ingresso entre as duas instruções, o refund seguinte (novo snapshot) o enxerga como confirmed.
    const cancelled = (await c.query(`UPDATE tickets SET status='cancelled' WHERE event_id=$1 AND status='pending'`, [eventId])).rowCount;
    const refunded = (await c.query(`UPDATE tickets SET status='refunded' WHERE event_id=$1 AND status='confirmed'`, [eventId])).rowCount;
    return { event: updated, refunded, cancelled };
  });
}
