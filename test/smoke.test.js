import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';
import { pool } from '../src/lib/db.js';
const app = await buildApp();
after(async () => { await app.close(); await pool.end(); });
test('health', async () => {
  const r = await app.inject({ method: 'GET', url: '/health' });
  assert.equal(r.statusCode, 200);
});
test('seed idempotente', async () => {
  const { runSeed } = await import('../src/seed.js');
  await runSeed(); await runSeed();
  const r = await pool.query("SELECT count(*)::int n FROM users WHERE email LIKE '%@catraca.test'");
  assert.equal(r.rows[0].n, 3);
});
