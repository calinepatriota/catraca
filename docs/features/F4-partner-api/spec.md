# F4-partner-api — Spec
- Plugin Fastify com prefixo `/api/partner`; hook `onRequest` valida `X-Api-Key === process.env.PARTNER_API_KEY` (default `catraca-partner-key-123`) em tempo constante → senão 401 `{"error":"unauthorized"}`.
- `GET /events`: `listPublished()` (F2) → `{id,name,startsAt (ISO com offset -03:00),priceCents,availableSeats}`.
- `POST /events/:id/purchases`: corpo inválido (422 `invalid_request`) → `purchaseTicket` de F3 (`event_not_available`→404, `sold_out`→409). Sucesso 202 `{ticketId,code,status:"pending"}`. `userId` = null. JSON malformado/ausente = 422.
- `GET /tickets/:id` → `{ticketId,code,eventId,status,checkedIn}`; 404 `ticket_not_found`.
