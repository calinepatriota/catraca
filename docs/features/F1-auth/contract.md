# F1-auth — Contrato
Pré-requisitos: `./scripts/up.sh` rodou (app em http://localhost:3000, seed carregada). Credenciais e chave no README. `$WEB=$API=http://localhost:3000`, `$KEY=catraca-partner-key-123`. O avaliador **não** deve alterar `GATEWAY_DELAY_SCALE` (modo padrão do gateway).

## Itens verificáveis
- **I1** `POST /register` com name/email/password novos → 302 e cookie `sid`; `GET /` logado mostra o nome. Repetir o e-mail → 4xx com mensagem, sem 2º usuário (`docker compose exec db psql -U catraca -c "select count(*) from users where email='…'"` = 1).
- **I2** Campos vazios no `/register` → 4xx.
- **I3** Login com cada conta da seed (README) → 302 e cookie; senha errada → 4xx sem cookie.
- **I4** `POST /logout` encerra: com o cookie antigo `currentUser` é null (rota protegida redireciona).
- **I5** Visitante em rota `requireRole('organizer')` → 302 para `/login` (antes de F2, avaliar via `test/f1-auth.test.js`, que registra rota de teste com o guard).
- **I6** Participante nessa rota → 403; organizador → 200.
- **I7** `POST /register` com `role=organizer` extra → usuário criado tem `role='participant'`.
- **I8** `node src/seed.js` (ou subir 2×) não falha e `count(*) where email like '%@catraca.test'` continua 3.

## Mapeamento critério → itens
F1-C1: I1, I2, I4 · F1-C2: I3 · F1-C3: I5, I6 · F1-C4: I7 · F1-C5: I8
