# PRD — Catraca MVP

Ingressos para eventos pequenos. Atores: Visitante, Participante, Organizador (da seed), Parceiro (API + chave). Regras R01–R13 conforme `docs/brief.md`.

## 1. Features
IDs de pasta em `docs/features/<id>/`.

| ID | Feature | Provides | Consumes |
|---|---|---|---|
| **F1-auth** | Contas e acesso | `/register`, `/login`, `/logout`; `app.currentUser(req)`; `app.requireRole(role)` (preHandler: visitante→302 `/login`, papel errado→403); seed de 2 organizadores + 1 participante | — |
| **F2-events** | Eventos, vitrine e página de gestão | `service.js`: `createEvent/updateEvent/publishEvent`, `getOwnedEvent(id, organizerId)`, `listPublished()`, `occupiedSeats(client,id)`, `availableSeats(ev)`; vitrine `/` e `/events/:id`; `/organizer/events`, `/organizer/events/:id` (gestão); registros `app.eventPageSections[]` e `app.manageSections[]` (slots de UI para outras features); estado `draft/published/cancelled` | F1 |
| **F3-purchase** | Compra, vagas e gateway assíncrono | `service.js`: `purchaseTicket({eventId,buyerEmail,cardNumber,userId})` → `{ticket}` ou erro `invalid_request/event_not_available/sold_out`; worker do gateway; seção de compra na página do evento; `/my-tickets`; ingressos `pending/confirmed/declined` | F1, F2 |
| **F4-partner-api** | API de parceiros | `GET /api/partner/events`, `POST /api/partner/events/:id/purchases`, `GET /api/partner/tickets/:id` | F2 (listagem, estado), F3 (`purchaseTicket`) |
| **F5-checkin-dashboard** | Check-in e painel | seção de check-in e painel em `manageSections`; `POST /organizer/events/:id/checkin` | F1 (guard), F2 (página de gestão, estado), F3 (ingressos) |
| **F6-cancellation** | Cancelamento | `service.js`: `cancelEvent(eventId, organizerId)`; botão em `manageSections`; `POST /organizer/events/:id/cancel`; transições `confirmed→refunded`, `pending→cancelled` | F1 (guard), F2 (estado/gestão), F3 (ingressos, worker) |

## 2. Grafo e waves
```
F1 ─► F2 ─► F3 ─┬─► F4
                ├─► F5
                └─► F6      (F5 e F6 também consomem F1 e F2)
```
| Wave | Features | Modo |
|---|---|---|
| 0 | harness + esqueleto (`AGENTS.md`, scripts, schema, loader) | sequencial |
| 1 | F1 | sequencial |
| 2 | F2 | sequencial |
| 3 | F3 | sequencial |
| 4 | **F4, F5, F6** | **paralela** — 3 worktrees/branches, PRs para `main` |

F4, F5 e F6 tocam áreas separadas (`src/features/f4…`, `f5…`, `f6…`), exceto `docs/state.json`, README e testes compartilhados — conflitos esperados e resolvidos no merge.

## 3. Critérios de aceite
Prefixo `X` = cross-feature (prova que o que uma feature provê chega e funciona na que consome).

### F1-auth
- **F1-C1** Visitante cria conta (nome, e-mail, senha), entra e sai; e-mail duplicado e campos vazios são rejeitados.
- **F1-C2** As contas da seed (org A, org B, participante) entram com as credenciais do README; senha errada é rejeitada.
- **F1-C3** `requireRole('organizer')`: visitante recebe 302 para `/login`; participante recebe 403; organizador passa. (R13)
- **F1-C4** O cadastro pelo produto só cria participantes; não há como criar organizador. 
- **F1-C5** A seed pode rodar várias vezes sem erro nem duplicar usuários.

### F2-events
- **F2-C1** Criar evento exige nome, local, início, lotação inteira ≥1 e preço >0; início no passado é rejeitado ao criar e ao editar. (R01)
- **F2-C2** Todo evento nasce rascunho; só publicado e não cancelado aparece na vitrine. (R02)
- **F2-C3** Reduzir lotação abaixo das vagas ocupadas é rejeitado; aumentar é aceito; mudar preço não altera `price_cents` de ingressos já existentes. (R03)
- **F2-C4** Cada evento tem página de gestão em `/organizer/events/:id` com editar e publicar. (R04)
- **F2-C5** `availableSeats` = lotação − (pendentes + confirmados); 0 em evento cancelado. (R05)
- **F2-C6** Evento cancelado não pode ser editado nem publicado (guarda no service). (R11)
- **F2-C7** A lista do organizador só traz os próprios eventos; abrir o endereço de gestão de evento alheio não mostra dado nenhum (404). (R13)
- **F2-X1** *(F1→F2)* Visitante é redirecionado e participante barrado (403) em `/organizer/events` e na gestão; o dono é identificado pela sessão de F1. (R13)

### F3-purchase
- **F3-C1** Compra nasce `pending`, ocupa vaga e responde sem esperar o gateway (resposta < 1 s mesmo com cartão final 0003). (R05, R06)
- **F3-C2** Cartão que não tem 16 dígitos é rejeitado antes de criar o ingresso. (R06)
- **F3-C3** Sem vaga: a vitrine mostra "Ingressos esgotados" e `purchaseTicket` devolve `sold_out`; sob 30 compras simultâneas em lotação 5, exatamente 5 sucessos e 25 `sold_out`, repetido em eventos novos. (R07)
- **F3-C4** Gateway: 0001 → confirmed em 2–5 s; 0002 e finais desconhecidos → declined em 2–5 s; 0003 → confirmed em 30–40 s; 0004 → declined em 30–40 s; recusa libera a vaga. (R08)
- **F3-C5** Cada ingresso tem código único de 8 caracteres; "Meus ingressos" mostra evento, status (rótulo pt-BR) e código. (R09)
- **F3-C6** Só evento publicado e não cancelado aceita compra. (R02)
- **F3-C7** Resposta do gateway só altera ingresso ainda `pending`; ingresso cancelado/estornado nunca muda por resposta tardia. (R11)
- **F3-C8** Ingressos pendentes cujo gateway já venceu são processados no boot (sobrevive a restart). (R08)
- **F3-X1** *(F1→F3)* Comprar na vitrine exige participante logado; "Meus ingressos" lista só os ingressos do próprio usuário; visitante é redirecionado ao login.
- **F3-X2** *(F2→F3)* A página do evento (F2) exibe a seção de compra de F3 e, esgotado, "Ingressos esgotados"; com ingressos reais de F3, F2 rejeita lotação < ocupadas e aceita lotação maior; compras após mudança de preço usam o preço novo e as anteriores mantêm o antigo. (R03, R05)

### F4-partner-api
- **F4-C1** As três rotas sem `X-Api-Key` ou com chave errada: 401 `{"error":"unauthorized"}`.
- **F4-C2** `GET /api/partner/events` devolve só publicados e não cancelados, com `id, name, startsAt (ISO com offset), priceCents, availableSeats`. (R02, R05)
- **F4-C3** `POST …/purchases`: 202 `{ticketId, code, status:"pending"}`; erros nesta ordem: 422 `invalid_request`, 404 `event_not_available`, 409 `sold_out`. (R06, R07)
- **F4-C4** `GET /api/partner/tickets/:id`: 200 `{ticketId, code, eventId, status, checkedIn}` de ingresso de qualquer canal; inexistente 404 `ticket_not_found`.
- **F4-C5** 30 compras simultâneas pela API em lotação 5 → exatamente 5×202 e 25×409, em duas rodadas com eventos novos. (R07)
- **F4-X1** *(F2→F4)* Evento criado e publicado pela UI de F2 aparece na API com `priceCents` e `availableSeats` corretos; rascunho não aparece. (R02)
- **F4-X2** *(F3→F4)* Compra pela API usa `purchaseTicket` de F3: ocupa vaga (visível na vitrine), compete com compras da vitrine pela mesma lotação, e o ticket vira `confirmed`/`declined` conforme o cartão, visível em `GET tickets`. (R05, R06, R08)

### F5-checkin-dashboard
- **F5-C1** Check-in com mensagens exatas, na ordem: "Ingresso inválido para este evento" (código inexistente ou de outro evento) → "Evento cancelado" → "Ingresso não confirmado" → "Ingresso já utilizado" → "Entrada liberada". (R10)
- **F5-C2** Painel com Confirmados (inclui já com check-in), Pendentes, Check-ins, Vagas disponíveis, Receita, Estornados conforme R12. (R12)
- **F5-C3** Receita = soma de `price_cents` (valor na compra) dos confirmados, formatada em reais. (R12, R03)
- **F5-X1** *(F1,F2→F5)* Painel e check-in aparecem na página de gestão de F2; organizador B, participante e visitante não acessam nem fazem check-in de evento alheio. (R13)
- **F5-X2** *(F3→F5)* Ingressos de F3 (vitrine e API) entram nos números do painel e no check-in, sem diferença de canal; código de outro evento é "inválido". (R10, R12)

### F6-cancellation
- **F6-C1** Organizador dono cancela evento publicado; cancelamento é irreversível (não republica, não edita). (R11)
- **F6-C2** Em até 10 s confirmados → `refunded`, pendentes → `cancelled`; hoje feito na mesma transação. (R11)
- **F6-C3** Resposta do gateway que chegue depois do cancelamento não muda o status. (R11)
- **F6-C4** Só o dono cancela; outro organizador, participante e visitante não conseguem. (R13)
- **F6-X1** *(F2→F6)* Cancelado: sai da vitrine e da API (compra pela API 404 `event_not_available`); página de gestão (F2) não permite editar. (R02, R11)
- **F6-X2** *(F3→F6)* Ingressos reais de F3 (pending/confirmed) são transformados, `availableSeats`=0 e o worker de F3 não os reverte ao responder. (R05, R11)
- **F6-X3** *(integração com F4/F5)* Após cancelar: painel mostra Estornados correto, Confirmados 0, Pendentes 0, Receita R$ 0,00; check-in mostra "Evento cancelado". (R10, R12)

### Cobertura de regras
R01 F2-C1 · R02 F2-C2, F3-C6, F4-C2 · R03 F2-C3, F3-X2, F5-C3 · R04 F2-C4 · R05 F2-C5, F3-C1 · R06 F3-C1, F4-C3 · R07 F3-C3, F4-C5 · R08 F3-C4 · R09 F3-C5 · R10 F5-C1 · R11 F6-C1…C3 · R12 F5-C2 · R13 F1-C3, F2-C7, F5-X1, F6-C4.

### Cobertura de dependências (grafo → critério cross)
F1→F2 F2-X1 · F1→F3 F3-X1 · F2→F3 F3-X2 · F2→F4 F4-X1 · F3→F4 F4-X2 · F1,F2→F5 F5-X1 · F3→F5 F5-X2 · F1,F2→F6 F6-C4, F6-X1 · F3→F6 F6-X2 (e F6-X3 de integração).

## 4. Fora de escopo
Deploy/ambientes além do local; gateway, e-mail e notificações reais; app mobile e qualidade visual; cadastro de organizador pelo produto; mais de um ingresso por compra, mapa de assentos, cancelamento/transferência pelo participante; tempo real (recarregar basta); tratamento sofisticado de fuso horário.
