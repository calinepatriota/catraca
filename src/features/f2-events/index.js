import { layout, esc, brl } from '../../lib/html.js';
import * as svc from './service.js';

const STATUS = { draft: 'Rascunho', published: 'Publicado', cancelled: 'Cancelado' };
const fmtDate = (d) => new Date(d).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
const localInput = (d) => {
  const p = new Date(new Date(d).getTime() - 3 * 3600e3).toISOString();
  return p.slice(0, 16);
};
const priceInput = (c) => (c / 100).toFixed(2).replace('.', ',');

function eventForm(action, v = {}, label = 'Salvar') {
  return `<form method="post" action="${action}">
  <label>Nome <input name="name" value="${esc(v.name)}" required></label>
  <label>Início <input name="startsAt" type="datetime-local" value="${esc(v.startsAt)}" required></label>
  <label>Local <input name="location" value="${esc(v.location)}" required></label>
  <label>Lotação <input name="capacity" type="number" min="1" step="1" value="${esc(v.capacity)}" required></label>
  <label>Preço (R$) <input name="price" value="${esc(v.price)}" required></label>
  <button>${label}</button>
</form>`;
}
const formValues = (b = {}) => ({ name: b.name, startsAt: b.startsAt, location: b.location, capacity: b.capacity, price: b.price });
const dbValues = (e) => ({ name: e.name, startsAt: localInput(e.starts_at), location: e.location, capacity: e.capacity, price: priceInput(e.price_cents) });

export default async function (app) {
  app.decorate('eventPageSections', []);
  app.decorate('manageSections', []);
  const page = (reply, code, title, body, user) =>
    reply.code(code).type('text/html; charset=utf-8').send(layout(title, body, user));
  const notFound = async (req, reply) =>
    page(reply, 404, 'Não encontrado', '<h1>Não encontrado</h1>', await app.currentUser(req));
  const guard = { preHandler: app.requireRole('organizer') };
  const sections = async (list, ctx) => (await Promise.all(list.map((fn) => fn(ctx)))).join('\n');

  app.get('/', async (req, reply) => {
    const user = await app.currentUser(req);
    const evs = await svc.listPublished();
    const items = evs.map((e) => `<li><a href="/events/${esc(e.id)}">${esc(e.name)}</a> — ${esc(fmtDate(e.starts_at))} — ${esc(e.location)} — ${brl(e.price_cents)}</li>`).join('');
    return page(reply, 200, 'Eventos', `<h1>Eventos</h1>${items ? `<ul>${items}</ul>` : '<p>Nenhum evento disponível.</p>'}`, user);
  });

  app.get('/events/:id', async (req, reply) => {
    const ev = await svc.getPublishedEvent(req.params.id);
    if (!ev) return notFound(req, reply);
    const user = await app.currentUser(req);
    const extra = await sections(app.eventPageSections, { event: ev, user, app });
    return page(reply, 200, ev.name, `<h1>${esc(ev.name)}</h1>
<p>Data: ${esc(fmtDate(ev.starts_at))}</p><p>Local: ${esc(ev.location)}</p><p>Preço: ${brl(ev.price_cents)}</p>${extra}`, user);
  });

  const listPage = async (req, reply, code = 200, error = '', values = {}) => {
    const evs = await svc.listOwned(req.user.id);
    const items = evs.map((e) => `<li><a href="/organizer/events/${esc(e.id)}">${esc(e.name)}</a> — ${STATUS[e.status]}</li>`).join('');
    return page(reply, code, 'Meus eventos', `<h1>Meus eventos</h1>${items ? `<ul>${items}</ul>` : '<p>Nenhum evento ainda.</p>'}
<h2>Novo evento</h2>${error ? `<p role="alert">${esc(error)}</p>` : ''}${eventForm('/organizer/events', values, 'Criar evento')}`, req.user);
  };
  app.get('/organizer/events', guard, (req, reply) => listPage(req, reply));
  app.post('/organizer/events', guard, async (req, reply) => {
    try {
      const ev = await svc.createEvent(req.user.id, req.body || {});
      return reply.redirect(`/organizer/events/${ev.id}`, 302);
    } catch (e) {
      if (!(e instanceof svc.ServiceError)) throw e;
      return listPage(req, reply, e.status, e.message, formValues(req.body));
    }
  });

  const managePage = async (req, reply, code = 200, error = '', values = null) => {
    const ev = await svc.getOwnedEvent(req.params.id, req.user.id);
    if (!ev) return notFound(req, reply);
    const occ = await svc.occupiedSeats(null, ev.id);
    const cancelled = ev.status === 'cancelled';
    const editor = cancelled ? '<p>Evento cancelado: não pode ser editado.</p>'
      : `<h2>Editar</h2>${eventForm(`/organizer/events/${esc(ev.id)}`, values || dbValues(ev), 'Salvar alterações')}
${ev.status === 'draft' ? `<form method="post" action="/organizer/events/${esc(ev.id)}/publish"><button>Publicar</button></form>` : ''}`;
    const extra = await sections(app.manageSections, { event: ev, user: req.user, app });
    return page(reply, code, ev.name, `<h1>${esc(ev.name)}</h1>
<p>Status: ${STATUS[ev.status]}</p><p>Data: ${esc(fmtDate(ev.starts_at))}</p><p>Local: ${esc(ev.location)}</p>
<p>Preço: ${brl(ev.price_cents)}</p><p>Lotação: ${ev.capacity} (ocupadas: ${occ}, disponíveis: ${svc.availableSeats({ ...ev, occupied: occ })})</p>
${error ? `<p role="alert">${esc(error)}</p>` : ''}${editor}${extra}`, req.user);
  };
  app.get('/organizer/events/:id', guard, (req, reply) => managePage(req, reply));
  const act = (fn) => async (req, reply) => {
    try {
      await fn(req);
      return reply.redirect(`/organizer/events/${req.params.id}`, 302);
    } catch (e) {
      if (!(e instanceof svc.ServiceError)) throw e;
      if (e.status === 404) return notFound(req, reply);
      return managePage(req, reply, e.status, e.message, req.body?.name === undefined ? null : formValues(req.body));
    }
  };
  app.post('/organizer/events/:id', guard, act((req) => svc.updateEvent(req.params.id, req.user.id, req.body || {})));
  app.post('/organizer/events/:id/publish', guard, act((req) => svc.publishEvent(req.params.id, req.user.id)));
}
