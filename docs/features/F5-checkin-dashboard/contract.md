# F5-checkin-dashboard — Contrato
Pré-requisitos: `./scripts/up.sh` rodou (app em http://localhost:3000, seed carregada). Credenciais e chave no README. `$WEB=$API=http://localhost:3000`, `$KEY=catraca-partner-key-123`. O avaliador **não** deve alterar `GATEWAY_DELAY_SCALE` (modo padrão do gateway).
Cenário: Org A cria e publica evento (lotação 3); compras via UI (participante) e API.

## Itens
- **I1** Código de ingresso confirmado → "Entrada liberada"; de novo → "Ingresso já utilizado".
- **I2** Código de ingresso pending (ou declined) → "Ingresso não confirmado".
- **I3** `ZZZZZZZZ` → "Ingresso inválido para este evento".
- **I4** Código de ingresso confirmado de **outro** evento → "Ingresso inválido para este evento".
- **I5** Evento cancelled (banco): código de refunded → "Evento cancelado"; código inexistente → "Ingresso inválido para este evento" (vem antes).
- **I6** 3 confirmados (um com check-in), 1 pendente, 1 recusado: "Confirmados: 3", "Pendentes: 1", "Check-ins: 1", "Vagas disponíveis" = lotação − 4, "Estornados: 0".
- **I7** R$100,00 + R$100,00 + R$150,00 (preço mudado entre compras) confirmados → "Receita: R$ 350,00"; pendente/recusado/estornado não somam.
- **I8** Check-in feito não reduz Confirmados.
- **I9** Painel e check-in aparecem em `/organizer/events/<id>` (F2); Org B → 404 sem dados; participante → 403; visitante → 302; POST de check-in de B/participante/visitante no evento de A não altera `checked_in`.
- **I10** Ingressos da vitrine e da API entram nos números do painel e fazem check-in igualmente.

## Mapeamento
F5-C1: I1, I2, I3, I4, I5 · F5-C2: I6, I8 · F5-C3: I7 · F5-X1: I9 · F5-X2: I4, I10
