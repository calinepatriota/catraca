# Catraca

MVP de venda de ingressos para eventos pequenos, construído em modo agente (PRD → spec/plano/contrato por feature → implementação → avaliação independente).

## Como rodar
**Pré-requisitos:** Docker (com Compose v2), Git e Node.js LTS (o produto roda inteiro em containers; Node só é necessário se você quiser rodar scripts fora do Docker).

| Ação | Comando |
|---|---|
| Subir tudo (Postgres + app + seed carregada) | `./scripts/up.sh` |
| Derrubar tudo que a subida iniciou (containers, rede, volumes) | `./scripts/down.sh` |
| Gates (lint + testes automatizados, em containers com banco descartável) | `./scripts/gates.sh` |

Modo padrão = gateway de pagamento **simulado**, sem nenhuma chave real. A seed é idempotente (roda a cada boot).

## Endereços
- `$WEB` = http://localhost:3000 (vitrine, contas, área do organizador)
- `$API` = http://localhost:3000 (API de parceiros em `/api/partner/*`; mesma porta)

## Credenciais
| Conta | E-mail | Senha |
|---|---|---|
| Organizador A | org-a@catraca.test | senha-org-a |
| Organizador B | org-b@catraca.test | senha-org-b |
| Participante da seed | participante@catraca.test | senha-participante |

Chave de parceiro (`X-Api-Key`): `catraca-partner-key-123` (env `PARTNER_API_KEY`).
Cartões simulados: final `0001` aprova (2–5 s), `0002` recusa (2–5 s), `0003` aprova (30–40 s), `0004` recusa (30–40 s), qualquer outro recusa (2–5 s).

## Mapa dos artefatos
| Artefato | Caminho |
|---|---|
| PRD (features, Provides/Consumes, grafo, waves, critérios, fora de escopo) | [`docs/prd.md`](docs/prd.md) |
| Brief resumido | [`docs/brief.md`](docs/brief.md) |
| Estado do projeto | [`docs/state.json`](docs/state.json) |
| Porta de entrada dos agentes | [`AGENTS.md`](AGENTS.md) (`CLAUDE.md` aponta para ele) |
| F1 – contas e acesso | [`docs/features/F1-auth/`](docs/features/F1-auth) |
| F2 – eventos, vitrine, gestão | [`docs/features/F2-events/`](docs/features/F2-events) |
| F3 – compra, vagas, gateway | [`docs/features/F3-purchase/`](docs/features/F3-purchase) |
| F4 – API de parceiros | [`docs/features/F4-partner-api/`](docs/features/F4-partner-api) |
| F5 – check-in e painel | [`docs/features/F5-checkin-dashboard/`](docs/features/F5-checkin-dashboard) |
| F6 – cancelamento | [`docs/features/F6-cancellation/`](docs/features/F6-cancellation) |

Cada pasta de feature tem `spec.md`, `plan.md`, `contract.md` e `reports/` (relatórios de avaliação, imutáveis).

### PRs
- Wave 1 (F1): [#1](https://github.com/calinepatriota/catraca/pull/1) · Wave 2 (F2): [#2](https://github.com/calinepatriota/catraca/pull/2) · Wave 3 (F3): [#3](https://github.com/calinepatriota/catraca/pull/3)
- **Wave 4 – paralela (3 worktrees ao mesmo tempo):** F4 [#5](https://github.com/calinepatriota/catraca/pull/5) · F5 [#6](https://github.com/calinepatriota/catraca/pull/6) · F6 [#4](https://github.com/calinepatriota/catraca/pull/4)

## Decisões
- **Stack:** Node 22 + Fastify + Postgres 16 (`pg`), HTML renderizado no servidor, tudo em Docker Compose. Escolhida por ser a única exigência de runtime da máquina do avaliador (Node) e por permitir transações e locks de linha reais, necessários para R07, sem ORM nem build step.
- **R07 (lotação sob concorrência):** a compra abre uma transação, faz `SELECT … FROM events WHERE id=$1 FOR UPDATE`, conta pendentes+confirmados e só então insere o ingresso. O lock da linha do evento serializa as compras daquele evento, então as vagas ocupadas nunca passam da lotação. Prova: testes que disparam 30 compras paralelas em lotação 5 (5 sucessos + 25 `sold_out`), repetidos em eventos novos, e a rajada `xargs -P 30` do fluxo do avaliador.
- **Gateway assíncrono:** `purchaseTicket` grava `gateway_outcome` e `gateway_due_at` (conforme o final do cartão) e responde na hora, com o ingresso pendente. Um worker (poll de 250 ms, também no boot) aplica o resultado com `UPDATE … WHERE status='pending' AND gateway_due_at <= now()`. Como só altera ingressos ainda pendentes e o estado vive no banco, uma resposta tardia nunca reverte um cancelamento/estorno e um restart do app não perde ingressos. `GATEWAY_DELAY_SCALE` (só em testes) encolhe os atrasos; o modo padrão segue o brief.
- **Cancelamento (R11):** uma transação trava o evento, marca `cancelled`, e passa pendentes → cancelados e confirmados → estornados (imediato, bem abaixo dos 10 s).
- **Avaliação isolada:** o implementador de cada feature é um subagente; o avaliador é **outro subagente de contexto vazio**, que lê só PRD + contrato, sobe o ambiente em worktree/porta próprios e escreve um relatório novo (data, commit, ferramenta, modelo, veredito por item com evidência) em um único commit, nunca editado depois. Quem implementou não escreve relatório nem mexe no estado. A wave 4 foi avaliada na `main` integrada, para exercitar os critérios cross-feature.
