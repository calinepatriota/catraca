import Fastify from 'fastify';
import formbody from '@fastify/formbody';
import cookie from '@fastify/cookie';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { pool } from './lib/db.js';
import { runSeed } from './seed.js';

const here = dirname(fileURLToPath(import.meta.url));

export async function migrate() {
  await pool.query('SELECT pg_advisory_lock(424242)');
  try {
    await pool.query(readFileSync(join(here, 'schema.sql'), 'utf8'));
  } finally {
    await pool.query('SELECT pg_advisory_unlock(424242)');
  }
}

/**
 * Monta o app. Cada pasta em src/features/<id>/index.js exporta default
 * `async function (app)` que registra rotas/hooks. Carregadas em ordem alfabética.
 */
export async function buildApp() {
  await migrate();
  await runSeed();
  const app = Fastify({ logger: false });
  await app.register(formbody);
  await app.register(cookie);
  app.get('/health', async () => ({ ok: true }));
  const dir = join(here, 'features');
  for (const f of readdirSync(dir).sort()) {
    const idx = join(dir, f, 'index.js');
    if (existsSync(idx)) await (await import(idx)).default(app);
  }
  return app;
}
