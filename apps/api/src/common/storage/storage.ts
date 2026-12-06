import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { loadConfig } from '../../config';

/** Raiz absoluta do armazenamento. */
export function storageRoot(): string {
  return resolve(loadConfig().STORAGE_DIR);
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Caminho relativo à raiz: {kind}/{org_id}/{YYYY}/{MM}/{uuid}.{ext} (secção 4.7). O nome nunca vem do utilizador.
 */
export function storedPath(kind: 'evidence' | 'reports', orgId: string, id: string, ext: string, at = new Date()): string {
  if (!UUID_RE.test(orgId) || !UUID_RE.test(id) || !/^[a-z0-9]{1,8}$/.test(ext)) throw new Error('Caminho inválido');
  const yyyy = String(at.getUTCFullYear());
  const mm = String(at.getUTCMonth() + 1).padStart(2, '0');
  return `${kind}/${orgId}/${yyyy}/${mm}/${id}.${ext}`;
}

/** Converte um caminho guardado em absoluto, recusando qualquer saída da raiz. */
export function resolveStored(rel: string): string {
  const root = storageRoot();
  const abs = resolve(root, rel);
  const r = relative(root, abs);
  if (!r || r.startsWith('..') || isAbsolute(r)) throw new Error('Caminho fora do armazenamento');
  return abs;
}

/** Escrita atómica (ficheiro temporário + rename), permissões 0640. */
export async function writeStored(rel: string, data: Buffer): Promise<void> {
  const abs = resolveStored(rel);
  await mkdir(dirname(abs), { recursive: true, mode: 0o750 });
  const tmp = join(dirname(abs), `.${randomUUID()}.tmp`);
  await writeFile(tmp, data, { mode: 0o640 });
  await rename(tmp, abs);
}

export async function removeStored(rel: string): Promise<void> {
  await rm(resolveStored(rel), { force: true });
}

export async function storedSize(rel: string): Promise<number | null> {
  try {
    return (await stat(resolveStored(rel))).size;
  } catch {
    return null;
  }
}

export const sha256Buffer = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** SHA-256 de um ficheiro guardado, em streaming (verificação de integridade). */
export function sha256Stored(rel: string): Promise<string> {
  return new Promise((ok, fail) => {
    const h = createHash('sha256');
    createReadStream(resolveStored(rel))
      .on('data', (c) => h.update(c))
      .on('error', fail)
      .on('end', () => ok(h.digest('hex')));
  });
}

export function openStored(rel: string) {
  return createReadStream(resolveStored(rel));
}
