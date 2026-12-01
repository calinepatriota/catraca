# F3-purchase — Plano
1. `service.js` + teste de concorrência (30 paralelas, lotação 5, repetir 3×).
2. `worker.js` + registro no `index.js`.
3. Seção de compra, `POST /events/:id/buy`, `/my-tickets`.
4. Testes `test/f3-purchase.test.js` com `GATEWAY_DELAY_SCALE` pequeno.
5. State; PR.
