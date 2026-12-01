import { pool } from './lib/db.js';
import { hashPassword } from './lib/password.js';
export const SEED_USERS = [
  { id: 'usr_seedorga', name: 'Organizador A', email: 'org-a@catraca.test', password: 'senha-org-a', role: 'organizer' },
  { id: 'usr_seedorgb', name: 'Organizador B', email: 'org-b@catraca.test', password: 'senha-org-b', role: 'organizer' },
  { id: 'usr_seedpart', name: 'Participante Seed', email: 'participante@catraca.test', password: 'senha-participante', role: 'participant' },
];
/** Idempotente: pode rodar quantas vezes quiser. */
export async function runSeed() {
  for (const u of SEED_USERS) {
    await pool.query(
      `INSERT INTO users (id,name,email,password_hash,role) VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (email) DO NOTHING`,
      [u.id, u.name, u.email, hashPassword(u.password), u.role],
    );
  }
}
if (import.meta.url === `file://${process.argv[1]}`) {
  await runSeed();
  console.log('seed ok');
  await pool.end();
}
