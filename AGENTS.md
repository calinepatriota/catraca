# AGENTS.md — porta de entrada dos agentes (Catraca)

Catraca vende ingressos de eventos pequenos. Brief original: ver `docs/brief.md`. Regras R01–R13 são rastreadas no PRD.

## Comandos
| O quê | Comando |
|---|---|
| Subir tudo (postgres + app + seed) | `./scripts/up.sh` → http://localhost:3000 |
| Derrubar tudo que a subida iniciou | `./scripts/down.sh` |
| Gates (lint + testes automatizados, em containers) | `./scripts/gates.sh` |
| Seed manual (idempotente; já roda no boot) | `npm run seed` |

Modo padrão = gateway simulado, sem chave real. `GATEWAY_DELAY_SCALE` (só em testes) encolhe os atrasos de 2–5s / 30–40s.
Chave de parceiro padrão: `catraca-partner-key-123` (env `PARTNER_API_KEY`).

## Regras do projeto
1. **Contrato é lei.** Implemente contra `docs/features/<feature>/contract.md`; o avaliador só olha o contrato.
2. **Quem implementa não avalia.** Avaliação = agente de contexto vazio, relatório novo em `docs/features/<feature>/reports/<data>-<n>.md`. **Relatório commitado nunca é editado**; nova avaliação = novo arquivo.
3. Atualize `docs/state.json` (status + relatório mais recente) quando uma feature mudar de estado.
4. Stack: Node 22 ESM, Fastify, Postgres (`pg`). HTML renderizado no servidor. Sem build step.
5. Cada feature vive em `src/features/<id>/index.js` (default export `async (app)`); carregadas em ordem alfabética. Compartilhe lógica por `service.js` da feature provedora (ver "Provides" no PRD) — não copie.
6. **Concorrência (R07):** a compra trava a linha do evento (`SELECT … FOR UPDATE`) na mesma transação que conta vagas e insere o ingresso. Nunca conte vagas fora dessa transação.
7. **Gateway assíncrono:** a compra grava `gateway_outcome` + `gateway_due_at` e responde na hora; um worker (poll no banco) aplica o resultado com `UPDATE … WHERE status='pending'`. Qualquer transição de status deve ser guardada pelo status esperado.
8. Dinheiro em centavos inteiros; formatar com `brl()` de `src/lib/html.js`.
9. Branch por feature (`feat/<id>`), PR para `main`; merge só com gates verdes.

## Mapa dos artefatos
- PRD: `docs/prd.md` — features, Provides/Consumes, grafo, waves, critérios (incl. cross-feature)
- Por feature: `docs/features/<id>/{spec.md,plan.md,contract.md,reports/}`
- Estado: `docs/state.json`
- Esquema do banco: `src/schema.sql`; seed: `src/seed.js`
