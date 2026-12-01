import { randomBytes } from 'node:crypto';
import { pool } from '../../lib/db.js';
import { newId } from '../../lib/ids.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { layout, esc } from '../../lib/html.js';

const COOKIE = 'sid';
const html = (reply, code, title, body, user = null) =>
  reply.code(code).type('text/html; charset=utf-8').send(layout(title, body, user));
const str = (v) => (typeof v === 'string' ? v : '');
const safeNext = (n) => (typeof n === 'string' && /^\/(?![/\\])/.test(n) ? n : null);

function registerForm({ error = '', name = '', email = '' } = {}) {
  return `<h1>Criar conta</h1>${error ? `<p role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/register">
  <label>Nome <input name="name" value="${esc(name)}" required></label>
  <label>E-mail <input name="email" type="email" value="${esc(email)}" required></label>
  <label>Senha <input name="password" type="password" required></label>
  <button>Criar conta</button>
</form>`;
}

function loginForm({ error = '', email = '', next = '' } = {}) {
  return `<h1>Entrar</h1>${error ? `<p role="alert">${esc(error)}</p>` : ''}
<form method="post" action="/login">
  <input type="hidden" name="next" value="${esc(next)}">
  <label>E-mail <input name="email" type="email" value="${esc(email)}" required></label>
  <label>Senha <input name="password" type="password" required></label>
  <button>Entrar</button>
</form>`;
}

export default async function (app) {
  async function currentUser(req) {
    const token = req.cookies?.[COOKIE];
    if (!token) return null;
    const r = await pool.query(
      `SELECT u.id, u.name, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = $1`,
      [token],
    );
    return r.rows[0] || null;
  }
  app.decorate('currentUser', currentUser);

  app.decorate('requireRole', (role) => async (req, reply) => {
    const user = await currentUser(req);
    if (!user) return reply.redirect('/login', 302);
    if (user.role !== role) return html(reply, 403, 'Acesso negado', '<h1>Acesso negado</h1><p>Você não tem permissão para acessar esta página.</p>', user);
    req.user = user;
  });

  async function startSession(reply, userId) {
    const token = randomBytes(32).toString('hex');
    await pool.query('INSERT INTO sessions (token, user_id) VALUES ($1,$2)', [token, userId]);
    reply.setCookie(COOKIE, token, { httpOnly: true, path: '/', sameSite: 'lax' });
  }

  // Página inicial provisória; F2 (vitrine) assume `/`.
  app.get('/', async (req, reply) => {
    const user = await currentUser(req);
    return html(reply, 200, 'Início', `<h1>Catraca</h1>${user ? `<p>Olá, ${esc(user.name)}!</p>` : '<p>Bem-vindo.</p>'}`, user);
  });

  app.get('/register', async (req, reply) => html(reply, 200, 'Criar conta', registerForm(), await currentUser(req)));

  app.post('/register', async (req, reply) => {
    const b = req.body || {};
    const name = str(b.name).trim();
    const email = str(b.email).trim().toLowerCase();
    const password = str(b.password);
    if (!name || !email || !password) {
      return html(reply, 400, 'Criar conta', registerForm({ error: 'Preencha nome, e-mail e senha.', name, email }));
    }
    // papel é sempre participant: qualquer campo `role` do corpo é ignorado
    const r = await pool.query(
      `INSERT INTO users (id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,'participant')
       ON CONFLICT (email) DO NOTHING RETURNING id`,
      [newId('usr'), name, email, hashPassword(password)],
    );
    if (!r.rows[0]) {
      return html(reply, 409, 'Criar conta', registerForm({ error: 'Este e-mail já está cadastrado.', name, email }));
    }
    await startSession(reply, r.rows[0].id);
    return reply.redirect('/', 302);
  });

  app.get('/login', async (req, reply) =>
    html(reply, 200, 'Entrar', loginForm({ next: safeNext(req.query?.next) || '' }), await currentUser(req)));

  app.post('/login', async (req, reply) => {
    const b = req.body || {};
    const email = str(b.email).trim().toLowerCase();
    const password = str(b.password);
    const next = safeNext(b.next) || '';
    const r = email && password ? await pool.query('SELECT * FROM users WHERE email = $1', [email]) : { rows: [] };
    const u = r.rows[0];
    if (!u || !verifyPassword(password, u.password_hash)) {
      return html(reply, 401, 'Entrar', loginForm({ error: 'E-mail ou senha inválidos.', email, next }));
    }
    await startSession(reply, u.id);
    return reply.redirect(next || (u.role === 'organizer' ? '/organizer/events' : '/'), 302);
  });

  app.post('/logout', async (req, reply) => {
    const token = req.cookies?.[COOKIE];
    if (token) await pool.query('DELETE FROM sessions WHERE token = $1', [token]);
    reply.clearCookie(COOKIE, { path: '/' });
    return reply.redirect('/login', 302);
  });
}
