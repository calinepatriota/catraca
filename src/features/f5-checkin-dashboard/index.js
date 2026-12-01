import { layout, esc, brl } from '../../lib/html.js';
import { getOwnedEvent } from '../f2-events/service.js';
import * as svc from './service.js';

const PLACEHOLDER = '<!--checkin-result-->';

export default async function (app) {
  async function dashboardSection({ event }) {
    const d = await svc.dashboard(event.id);
    return `<section id="painel"><h2>Painel</h2>
<p>Confirmados: ${d.confirmed}</p><p>Pendentes: ${d.pending}</p><p>Check-ins: ${d.checkedIn}</p>
<p>Vagas disponíveis: ${d.available}</p><p>Receita: ${brl(d.revenueCents)}</p><p>Estornados: ${d.refunded}</p></section>`;
  }
  async function checkinSection({ event }) {
    return `<section id="checkin"><h2>Check-in</h2>${PLACEHOLDER}
<form method="post" action="/organizer/events/${esc(event.id)}/checkin">
  <label>Código do ingresso <input name="code" autocomplete="off" required></label>
  <button>Validar entrada</button>
</form></section>`;
  }
  app.manageSections.push(dashboardSection, checkinSection);

  app.post('/organizer/events/:id/checkin', { preHandler: app.requireRole('organizer') }, async (req, reply) => {
    const ev = await getOwnedEvent(req.params.id, req.user.id);
    if (!ev) {
      return reply.code(404).type('text/html; charset=utf-8')
        .send(layout('Não encontrado', '<h1>Não encontrado</h1>', req.user));
    }
    const res = await svc.checkIn(ev.id, req.body?.code);
    const page = await app.inject({ url: `/organizer/events/${ev.id}`, headers: { cookie: req.headers.cookie || '' } });
    const msg = `<p role="status">${esc(res.message)}</p>`;
    return reply.code(200).type('text/html; charset=utf-8').send(page.body.replace(PLACEHOLDER, msg));
  });
}
