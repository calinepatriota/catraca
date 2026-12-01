import { pool } from '../../lib/db.js';
export async function getEvent(id) {
  return (await pool.query('SELECT * FROM events WHERE id=$1', [id])).rows[0] || null;
}
