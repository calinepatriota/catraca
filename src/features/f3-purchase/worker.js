// Worker do gateway simulado: aplica o resultado nos ingressos pending vencidos.
// Idempotente e guardado por status='pending' (R11): nunca altera cancelled/refunded.
import { pool } from '../../lib/db.js';

export async function processDueTickets() {
  const r = await pool.query(
    `UPDATE tickets SET status = CASE gateway_outcome WHEN 'approved' THEN 'confirmed' ELSE 'declined' END
     WHERE status='pending' AND gateway_due_at <= now()`);
  return r.rowCount;
}

export function startWorker(app, intervalMs = 250) {
  let running = false;
  let stopped = false;
  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try { await processDueTickets(); } catch { /* tenta de novo no próximo ciclo */ } finally { running = false; }
  };
  let timer;
  app.addHook('onReady', async () => {
    await tick(); // boot: processa vencidos
    timer = setInterval(tick, intervalMs);
  });
  app.addHook('onClose', async () => {
    stopped = true;
    clearInterval(timer);
    while (running) await new Promise((r) => setTimeout(r, 10));
  });
}
