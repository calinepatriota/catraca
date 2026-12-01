# F2-events — Contrato
Pré-requisitos: `./scripts/up.sh` rodou (app em http://localhost:3000, seed carregada). Credenciais e chave no README. `$WEB=$API=http://localhost:3000`, `$KEY=catraca-partner-key-123`. O avaliador **não** deve alterar `GATEWAY_DELAY_SCALE` (modo padrão do gateway).

## Itens
- **I1** Logado como Org A, criar evento válido → 302 para `/organizer/events/<id>`; status exibido "Rascunho".
- **I2** Criar com data de ontem → rejeitado (4xx, nenhuma linha nova). Editar para data passada → rejeitado. Lotação 0, preço 0 ou negativo, nome vazio → rejeitado.
- **I3** Rascunho não aparece em `GET /` (deslogado). Após publicar aparece com nome e preço.
- **I4** Publicado: `GET /events/<id>` deslogado → 200; rascunho → 404.
- **I5** Com ingressos pending/confirmed inseridos no banco (2 de 2), editar lotação para 1 → rejeitado; para 3 → aceito.
- **I6** Mudar preço de R$100 para R$150 não altera `tickets.price_cents` existentes.
- **I7** `GET /organizer/events/<id>` do dono → 200 com formulário de editar e botão publicar; URL estável.
- **I8** `availableSeats`: lotação 3 com 1 pending + 1 confirmed → 1; declined/cancelled/refunded não contam; evento cancelado (status direto no banco) → 0.
- **I9** Evento `cancelled` no banco: `updateEvent` e `publishEvent` rejeitam; formulário de edição não aparece na gestão.
- **I10** Org B em `/organizer/events` não vê eventos de A; `/organizer/events/<idDeA>` como B → 404 sem nome/dados do evento.
- **I11** Visitante em `/organizer/events` → 302 `/login`; participante → 403; idem no endereço de gestão.
- **I12** `./scripts/gates.sh` verde.

## Mapeamento
F2-C1: I1, I2 · F2-C2: I1, I3, I4 · F2-C3: I5, I6 · F2-C4: I7 · F2-C5: I8 · F2-C6: I9 · F2-C7: I10 · F2-X1: I11
