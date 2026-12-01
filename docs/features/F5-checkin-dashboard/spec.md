# F5-checkin-dashboard — Spec
- Registra em `app.manageSections` duas seções (painel, check-in). Rotas sob `/organizer/events/:id/…` com `requireRole('organizer')` + `getOwnedEvent` (404 se alheio).
- `POST /organizer/events/:id/checkin` (campo `code`): ordem de R10; `UPDATE … SET checked_in=true WHERE id=$ AND checked_in=false AND status='confirmed'` evita dupla entrada concorrente (0 linhas → "Ingresso já utilizado"). Código com trim/maiúsculas. Resposta: re-renderiza a gestão com a mensagem (200).
- Em evento cancelado o campo continua exibido (vale a lista de R10).
- Painel, uma linha `Rótulo: valor`: Confirmados (`confirmed`, inclui checked_in), Pendentes, Check-ins (`confirmed AND checked_in`), Vagas disponíveis (`availableSeats` de F2), Receita (`sum(price_cents)` de confirmados, `brl()`), Estornados (`refunded`).
