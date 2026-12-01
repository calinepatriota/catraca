# F4-partner-api — Contrato
Pré-requisitos: `./scripts/up.sh` rodou (app em http://localhost:3000, seed carregada). Credenciais e chave no README. `$WEB=$API=http://localhost:3000`, `$KEY=catraca-partner-key-123`. O avaliador **não** deve alterar `GATEWAY_DELAY_SCALE` (modo padrão do gateway).

## Itens
- **I1** As 3 rotas sem header e com `X-Api-Key: errada` → 401 e corpo exato `{"error":"unauthorized"}` (6 chamadas).
- **I2** `GET /api/partner/events`: 200, array; cada item tem exatamente `id,name,startsAt,priceCents,availableSeats`; `startsAt` ISO com offset.
- **I3** Rascunho ausente; publicado presente (cancelado ausente: ver F6).
- **I4** POST válido → 202 `{ticketId,code,status:"pending"}` (ids string, `code` 8 chars).
- **I5** Corpo sem campo / e-mail mal formado / cartão `123` → 422 `{"error":"invalid_request"}`, inclusive com evento inexistente (422 antes de 404).
- **I6** Evento inexistente ou rascunho com corpo válido → 404 `{"error":"event_not_available"}`.
- **I7** Sem vaga → 409 `{"error":"sold_out"}`.
- **I8** `GET /tickets/<id>` → 200 com 5 campos, `checkedIn:false`; id inexistente → 404 `{"error":"ticket_not_found"}`; funciona para ingresso comprado na vitrine.
- **I9** Rajada: evento novo lotação 5, `seq 30 | xargs -P 30 … curl` → exatamente 5×202 e 25×409; repetir com evento novo (≥3 vezes).
- **I10** Criar+publicar evento na UI (Org A, R$ 100,00, lotação 2) → na API `priceCents:10000`, `availableSeats:2`.
- **I11** Compra pela API (cartão 0004) → `availableSeats` cai 1 e a vitrine reflete; vitrine e API disputam a mesma lotação (lotação 1); com cartão 0001, `GET tickets` mostra `confirmed` em ≤5 s.

## Mapeamento
F4-C1: I1 · F4-C2: I2, I3 · F4-C3: I4, I5, I6, I7 · F4-C4: I8 · F4-C5: I9 · F4-X1: I10 · F4-X2: I11
