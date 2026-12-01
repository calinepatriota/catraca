# F6-cancellation — Contrato
Pré-requisitos: `./scripts/up.sh` rodou (app em http://localhost:3000, seed carregada). Credenciais e chave no README. `$WEB=$API=http://localhost:3000`, `$KEY=catraca-partner-key-123`. O avaliador **não** deve alterar `GATEWAY_DELAY_SCALE` (modo padrão do gateway).

## Itens
- **I1** Org A cancela evento publicado na gestão: status cancelled; segundo cancelamento rejeitado; publicar/editar depois rejeitado.
- **I2** Com 1 confirmado (cartão 0001) e 1 pendente (cartão 0003), cancelar antes de 30 s: em ≤10 s o confirmado está `refunded` e o pendente `cancelled` (`GET /api/partner/tickets/<id>`).
- **I3** 45 s após a compra do 0003: continua `cancelled` (refunded continua refunded). Também: pending com `gateway_due_at` forçado ao passado + cancelamento → worker não altera.
- **I4** Org B, participante e visitante em `POST /organizer/events/<idDeA>/cancel` → sem efeito (404/403/302) e o evento continua publicado.
- **I5** Cancelado: ausente de `GET /` e de `GET /api/partner/events`; `POST /api/partner/events/<id>/purchases` → 404 `{"error":"event_not_available"}`; gestão sem formulário de edição.
- **I6** `availableSeats` 0 após cancelar e compra na vitrine rejeitada.
- **I7** Painel do cancelado: Confirmados 0, Pendentes 0, Check-ins 0, Vagas disponíveis 0, Receita R$ 0,00, Estornados = nº de confirmados antes.
- **I8** Check-in no cancelado com código do ticket refunded → "Evento cancelado".
- **I9** Cancelar durante rajada de compras: depois do cancelamento nenhum ticket fica pending/confirmed.

## Mapeamento
F6-C1: I1 · F6-C2: I2 · F6-C3: I3 · F6-C4: I4 · F6-X1: I1, I5 · F6-X2: I2, I3, I6, I9 · F6-X3: I7, I8
