import { layout, esc, brl } from '../../lib/html.js';
import { getPublishedEvent, withAvailability } from '../f2-events/service.js';
import { purchaseTicket, listTicketsByUser, PurchaseError, TICKET_LABELS } from './service.js';
import { startWorker } from './worker.js';

const fmtDate = (d) => new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });

export default async function (app) {
  startWorker(app);

  async function purchaseSection({ event, user }) {
    const ev = await withAvailability(event);
    if (ev.available <= 0) return '<section id="compra"><h2>Comprar ingresso</h2><p>Ingressos esgotados</p></section>';
    if (!user) return '<section id="compra"><h2>Comprar ingresso</h2><p><a href="/login">Entre</a> para comprar.</p></section>';
    if (user.role !== 'participant') return '<section id="compra"><h2>Comprar ingresso</h2><p>Organizadores não compram ingressos.</p></section>';
    return `<section id="compra"><h2>Comprar ingresso</h2>
<form method="post" action="/events/${esc(ev.id)}/buy">
  <label>Número do cartão <input name="cardNumber" inputmode="numeric" autocomplete="off" required></label>
  <button>Comprar</button>
</form></section>`;
  }
  app.eventPageSections.push(purchaseSection);

  const page = (reply, code, title, body, user) =>
    reply.code(code).type('text/html; charset=utf-8').send(layout(title, body, user));

  app.post('/events/:id/buy', { preHandler: app.requireRole('participant') }, async (req, reply) => {
    const cardNumber = typeof req.body?.cardNumber === 'string' ? req.body.cardNumber.trim() : '';
    try {
      await purchaseTicket({ eventId: req.params.id, buyerEmail: req.user.email, cardNumber, userId: req.user.id });
      return reply.redirect('/my-tickets', 302);
    } catch (e) {
      if (!(e instanceof PurchaseError)) throw e;
      if (e.code === 'event_not_available') {
        return page(reply, 404, 'Não encontrado', '<h1>Não encontrado</h1>', req.user);
      }
      const ev = await getPublishedEvent(req.params.id);
      if (!ev) return page(reply, 404, 'Não encontrado', '<h1>Não encontrado</h1>', req.user);
      const sec = await purchaseSection({ event: ev, user: req.user });
      const err = e.code === 'invalid_request' ? `<p role="alert">${esc(e.message)}</p>` : '';
      return page(reply, e.code === 'sold_out' ? 409 : 400, ev.name, `<h1>${esc(ev.name)}</h1>
<p>Data: ${esc(fmtDate(ev.starts_at))}</p><p>Local: ${esc(ev.location)}</p><p>Preço: ${brl(ev.price_cents)}</p>${err}${sec}`, req.user);
    }
  });

  app.get('/my-tickets', { preHandler: app.requireRole('participant') }, async (req, reply) => {
    const ts = await listTicketsByUser(req.user.id);
    const rows = ts.map((t) => `<li><strong>${esc(t.event_name)}</strong> — ${esc(TICKET_LABELS[t.status])} — código ${esc(t.code)} — ${brl(t.price_cents)}</li>`).join('');
    return page(reply, 200, 'Meus ingressos', `<h1>Meus ingressos</h1>${rows ? `<ul>${rows}</ul>` : '<p>Você ainda não tem ingressos.</p>'}`, req.user);
  });
}
