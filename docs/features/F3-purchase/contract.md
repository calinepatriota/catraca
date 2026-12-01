# F3-purchase — Contrato
Pré-requisitos: `./scripts/up.sh` rodou (app em http://localhost:3000, seed carregada). Credenciais e chave no README. `$WEB=$API=http://localhost:3000`, `$KEY=catraca-partner-key-123`. O avaliador **não** deve alterar `GATEWAY_DELAY_SCALE` (modo padrão do gateway).
Evento de teste: criar+publicar como Org A (lotação pequena, R$ 100,00, data futura).

## Itens
- **I1** Participante logado compra na vitrine com 4000000000000001 → ingresso em `/my-tickets` "pendente"; recarregando em ≤5 s vira "confirmado".
- **I2** Compra com cartão 4000000000000003 responde em < 1 s (`curl -w %{time_total}`) e o ingresso está pending.
- **I3** Cartão `123` ou com letras → rejeitado e `count(*) from tickets` não aumenta.
- **I4** Lotação 1: após uma compra pending, `GET /events/<id>` mostra "Ingressos esgotados" no lugar do formulário; tentativa de compra exibe "Ingressos esgotados".
- **I5** Teste de concorrência (`test/f3-purchase.test.js` e manual): 30 `purchaseTicket` paralelos em lotação 5 → 5 ok e 25 `sold_out`; ≥3 eventos novos; ocupadas (pending+confirmed) ≤ 5 no banco.
- **I6** Cartão 0002 → declined em 2–5 s e vaga liberada (nova compra aceita em lotação 1); final 0009 → declined; 0001 → confirmed em 2–5 s.
- **I7** Cartão 0003 → confirmed só após 30–40 s (aferir por timestamps); 0004 → declined após 30–40 s e, antes disso, ocupa vaga.
- **I8** `count(*)` = `count(distinct code)` em tickets; formato 8 chars; `/my-tickets` mostra nome do evento, rótulo e código.
- **I9** Evento rascunho/cancelado → `purchaseTicket` devolve `event_not_available`; POST da vitrine não cria ingresso.
- **I10** Ticket `cancelled`/`refunded` com `gateway_due_at` no passado: após o worker, status permanece.
- **I11** Ticket pending com `gateway_due_at` no passado + `docker compose restart app` → vira confirmed/declined após o boot.
- **I12** Visitante em `/my-tickets` → 302 login; compra na vitrine sem login não cria ingresso; participante 2 não vê ingressos do participante 1.
- **I13** Página do evento (F2) contém a seção de compra; aumentar lotação (F2) reabre a compra; reduzir abaixo das ocupadas é rejeitado (tickets reais de F3).
- **I14** Preço R$100 → compra → preço R$150 → compra: `price_cents` = 10000 e 15000.

## Mapeamento
F3-C1: I1, I2 · F3-C2: I3 · F3-C3: I4, I5 · F3-C4: I1, I6, I7 · F3-C5: I8 · F3-C6: I9 · F3-C7: I10 · F3-C8: I11 · F3-X1: I12 · F3-X2: I4, I13, I14
