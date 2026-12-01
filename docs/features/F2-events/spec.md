# F2-events — Spec
- `src/features/f2-events/service.js` é a única porta para mexer em `events`. Valida: nome/local não vazios; `capacity` inteiro ≥1; preço em reais (>0, vírgula ou ponto) → `price_cents` inteiro; `starts_at` > now (criação e edição).
- Estados: `draft → published → cancelled`. `updateEvent`/`publishEvent` rejeitam `cancelled`. `updateEvent` rejeita `capacity < occupiedSeats` (conta `pending+confirmed` na mesma transação, com `FOR UPDATE` no evento). Editar preço só muda `events.price_cents` (tickets guardam o seu).
- `availableSeats(ev)` = `cancelled ? 0 : capacity − occupied`.
- UI: `/` vitrine (publicados, não cancelados), `/events/:id` detalhe (404 se não publicado/cancelado) que renderiza `app.eventPageSections`; `/organizer/events` (lista própria + criação), `/organizer/events/:id` gestão (editar, publicar, `app.manageSections`). Todas as `/organizer/*` usam `requireRole('organizer')`; o service filtra por `organizer_id`; evento alheio → 404 sem dados.
- `app.eventPageSections` / `app.manageSections`: arrays de `async (ctx)=>html` com `ctx={event,user,app}`. F3/F5/F6 registram neles.
- Datas: `datetime-local` interpretado como horário de Brasília (-03:00).
