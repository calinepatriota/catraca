import { createHash, timingSafeEqual } from 'node:crypto';
import { pool } from '../../lib/db.js';
import { listPublished, withAvailability } from '../f2-events/service.js';
import { purchaseTicket, PurchaseError } from '../f3-purchase/service.js';

const digest = (s) => createHash('sha256').update(String(s)).digest();

// ISO 8601 com offset -03:00 (America/Sao_Paulo, sem horário de verão).
function isoBrt(d) {
  const t = new Date(new Date(d).getTime() - 3 * 3600e3);
  return t.toISOString().replace('Z', '-03:00');
}

export default async function (app) {
  await app.register(async (api) => {
    // Autenticação por chave, comparação em tempo constante.
    api.addHook('onRequest', async (req, reply) => {
      const expected = process.env.PARTNER_API_KEY || 'catraca-partner-key-123';
      const got = req.headers['x-api-key'];
      const ok = typeof got === 'string' && timingSafeEqual(digest(got), digest(expected));
      if (!ok) return reply.code(401).send({ error: 'unauthorized' });
    });

    // Corpo ausente/malformado/não-JSON nunca vira 400/415: vira body=undefined -> 422.
    const lenient = (req, body, done) => {
      try { done(null, body ? JSON.parse(body) : undefined); } catch { done(null, undefined); }
    };
    api.addContentTypeParser('application/json', { parseAs: 'string' }, lenient);
    api.addContentTypeParser('*', { parseAs: 'string' }, (req, body, done) => done(null, undefined));

    api.get('/events', async () => {
      const evs = await listPublished();
      const out = [];
      for (const e of evs) {
        const ev = await withAvailability(e);
        out.push({
          id: ev.id, name: ev.name, startsAt: isoBrt(ev.starts_at),
          priceCents: ev.price_cents, availableSeats: ev.available,
        });
      }
      return out;
    });

    api.post('/events/:id/purchases', async (req, reply) => {
      const b = req.body && typeof req.body === 'object' && !Array.isArray(req.body) ? req.body : {};
      try {
        const { ticket } = await purchaseTicket({
          eventId: req.params.id, buyerEmail: b.buyerEmail ?? b.email, cardNumber: b.cardNumber ?? b.card, userId: null,
        });
        return reply.code(202).send({ ticketId: ticket.id, code: ticket.code, status: 'pending' });
      } catch (e) {
        if (!(e instanceof PurchaseError)) throw e;
        const status = { invalid_request: 422, event_not_available: 404, sold_out: 409 }[e.code];
        if (!status) throw e;
        return reply.code(status).send({ error: e.code });
      }
    });

    api.get('/tickets/:id', async (req, reply) => {
      const t = (await pool.query('SELECT * FROM tickets WHERE id=$1', [req.params.id])).rows[0];
      if (!t) return reply.code(404).send({ error: 'ticket_not_found' });
      return { ticketId: t.id, code: t.code, eventId: t.event_id, status: t.status, checkedIn: t.checked_in };
    });
  }, { prefix: '/api/partner' });
}
