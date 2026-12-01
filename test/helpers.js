// Helpers compartilhados pelos testes das features.
import { buildApp } from '../src/app.js';
import { pool } from '../src/lib/db.js';
export async function startApp() { return buildApp(); }
export async function stopApp(app) { await app.close(); await pool.end(); }
export const PARTNER_KEY = process.env.PARTNER_API_KEY || 'catraca-partner-key-123';
export const futureISO = (days = 30) => new Date(Date.now() + days * 86400e3).toISOString();
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
/** Espera até fn() retornar truthy (ou estoura). */
export async function waitFor(fn, { timeout = 20000, step = 50 } = {}) {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > timeout) throw new Error('waitFor timeout');
    await sleep(step);
  }
}
