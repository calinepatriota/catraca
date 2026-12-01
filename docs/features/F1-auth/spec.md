# F1-auth — Spec
- Sessão por cookie `sid` (httpOnly, path `/`), token aleatório de 32 bytes em tabela `sessions`.
- Senhas com scrypt + salt (`src/lib/password.js`). E-mail normalizado (trim + lowercase).
- Papéis: `participant` (criado pelo `/register`) e `organizer` (só seed). O POST de registro ignora qualquer campo `role`.
- Provê: `app.currentUser(req)` → `{id,name,email,role}|null`; `app.requireRole(role)` → preHandler: sem sessão → 302 `/login`; papel diferente → 403 HTML.
- Páginas: `GET/POST /register`, `GET/POST /login`, `POST /logout`. Login ok: organizer → `/organizer/events`, participant → `/`. `?next=` aceita só caminho relativo iniciado em `/`.
- Seed vive em `src/seed.js` (esqueleto); F1 só garante testes.
