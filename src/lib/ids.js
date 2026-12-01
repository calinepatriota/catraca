import { randomBytes } from 'node:crypto';
const B36 = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function newId(prefix) {
  const b = randomBytes(8);
  let s = '';
  for (const x of b) s += B36[x % 36];
  return `${prefix}_${s}`;
}
const CODE = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function newCode() {
  const b = randomBytes(8);
  let s = '';
  for (const x of b) s += CODE[x % CODE.length];
  return s;
}
