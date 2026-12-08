// Pós-processamento do `drizzle-kit pull`: tipos que o introspector não conhece e remoção dos artefactos
// que não usamos (o SQL em db/migrations é a fonte de verdade).
import { readFileSync, writeFileSync, rmSync } from 'node:fs';

const dir = new URL('../src/db/generated/', import.meta.url);
const file = new URL('schema.ts', dir);
let src = readFileSync(file, 'utf8');

const replacements = [
  [/\/\/ TODO: failed to parse database type '(ltree|bytea)'\n\s*/g, ''],
  [/unknown\("path"\)/g, 'ltree("path")'],
  [/unknown\("(mfa_secret_enc|requester_details_enc|api_key_enc)"\)/g, 'bytea("$1")'],
  // O introspector escreve DEFAULT '' como .default(') — string por terminar.
  [/\.default\('\)/g, ".default('')"],
];
for (const [re, to] of replacements) src = src.replace(re, to);

if (/unknown\(/.test(src)) {
  console.error('[postpull] ainda há colunas de tipo desconhecido em schema.ts:');
  for (const m of src.matchAll(/.*unknown\(.*/g)) console.error('  ' + m[0].trim());
  process.exit(1);
}
// Tabelas só acedidas por SQL: o schema completo excede o limite de instanciação de tipos do TypeScript (TS2589).
for (const t of ['aiCallLogs'])
  src = src.replace(new RegExp(`export const ${t} = pgTable\\([\\s\\S]*?(?=\\nexport const |$)`), '');
src = src.replace(/^(import .*\n)/, `$1import { ltree, bytea } from '../custom-types';\n`);
src = `// GERADO por \`pnpm db:pull\` a partir da base de dados — não editar à mão.\n` + src;
writeFileSync(file, src);

for (const f of ['meta']) rmSync(new URL(f, dir), { recursive: true, force: true });
for (const f of (await import('node:fs')).readdirSync(dir)) if (f.endsWith('.sql')) rmSync(new URL(f, dir));
console.log('[postpull] schema.ts pronto');
