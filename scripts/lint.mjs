// Gate mínimo: checa sintaxe de todo .js/.mjs em src, test e scripts.
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const files = [];
(function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) walk(p);
    else if (/\.m?js$/.test(f)) files.push(p);
  }
})('.' + '/src');
for (const d of ['test', 'scripts']) (function walk(x) {
  for (const f of readdirSync(x)) { const p = join(x, f); if (statSync(p).isDirectory()) walk(p); else if (/\.m?js$/.test(f)) files.push(p); }
})(d);
let bad = 0;
for (const f of files) {
  const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
  if (r.status !== 0) { bad++; console.error(r.stderr); }
}
console.log(`lint: ${files.length} arquivos, ${bad} com erro`);
process.exit(bad ? 1 : 0);
