import { layout, esc } from '../../lib/html.js';
import { ServiceError } from '../f2-events/service.js';
import { cancelEvent } from './service.js';

export default async function (app) {
  const page = (reply, code, title, body, user) =>
    reply.code(code).type('text/html; charset=utf-8').send(layout(title, body, user));

  function cancelSection({ event }) {
    if (event.status === 'cancelled') return '<section id="cancelamento"><h2>Cancelamento</h2><p>Evento cancelado</p></section>';
    if (event.status !== 'published') return '';
    return `<section id="cancelamento"><h2>Cancelamento</h2>
<p>Atenção: o cancelamento é irreversível. Ingressos confirmados serão estornados e os pendentes cancelados.</p>
<form method="post" action="/organizer/events/${esc(event.id)}/cancel"><button>Cancelar evento</button></form></section>`;
  }
  app.manageSections.push(cancelSection);

  app.post('/organizer/events/:id/cancel', { preHandler: app.requireRole('organizer') }, async (req, reply) => {
    try {
      await cancelEvent(req.params.id, req.user.id);
      return reply.redirect(`/organizer/events/${req.params.id}`, 302);
    } catch (e) {
      if (!(e instanceof ServiceError)) throw e;
      if (e.status === 404) return page(reply, 404, 'Não encontrado', '<h1>Não encontrado</h1>', req.user);
      return page(reply, e.status, 'Cancelamento', `<h1>Cancelamento</h1><p role="alert">${esc(e.message)}</p>`, req.user);
    }
  });
}
