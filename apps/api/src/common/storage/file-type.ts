/**
 * Validação por "magic bytes" (secção 4.7): o tipo é determinado pelo conteúdo e tem de coincidir com a extensão.
 * Lista fechada de formatos; HTML e SVG ficam de fora (conteúdo ativo).
 */
export interface DetectedType {
  ext: string;
  mime: string;
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  msg: 'application/vnd.ms-outlook',
  txt: 'text/plain; charset=utf-8',
  log: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  json: 'application/json',
  xml: 'application/xml',
  yaml: 'text/yaml; charset=utf-8',
  yml: 'text/yaml; charset=utf-8',
  eml: 'message/rfc822',
};

const ZIP_FAMILY = new Set(['zip', 'docx', 'xlsx', 'pptx', 'odt', 'ods']);
const OLE_FAMILY = new Set(['doc', 'xls', 'ppt', 'msg']);
const TEXT_FAMILY = new Set(['txt', 'log', 'md', 'csv', 'json', 'xml', 'yaml', 'yml', 'eml']);

export const ALLOWED_EXTENSIONS = Object.keys(MIME);

const startsWith = (buf: Buffer, sig: number[], offset = 0) =>
  buf.length >= offset + sig.length && sig.every((b, i) => buf[offset + i] === b);

export function extensionOf(filename: string): string {
  const m = /\.([a-z0-9]{1,8})$/i.exec(filename.trim());
  return m ? m[1]!.toLowerCase() : '';
}

function isUtf8Text(buf: Buffer): boolean {
  if (buf.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

/** Devolve o tipo detetado, ou null se o conteúdo não for de um formato permitido ou não coincidir com a extensão. */
export function detectFileType(buf: Buffer, filename: string): DetectedType | null {
  const ext = extensionOf(filename);
  if (!MIME[ext] || buf.length === 0) return null;
  const ok = (e: string): DetectedType => ({ ext: e === 'jpeg' ? 'jpg' : e, mime: MIME[e]! });

  if (startsWith(buf, [0x25, 0x50, 0x44, 0x46, 0x2d])) return ext === 'pdf' ? ok(ext) : null; // %PDF-
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return ext === 'png' ? ok(ext) : null;
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return ext === 'jpg' || ext === 'jpeg' ? ok(ext) : null;
  if (startsWith(buf, [0x47, 0x49, 0x46, 0x38])) return ext === 'gif' ? ok(ext) : null;
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8))
    return ext === 'webp' ? ok(ext) : null;
  if (startsWith(buf, [0x50, 0x4b, 0x03, 0x04]) || startsWith(buf, [0x50, 0x4b, 0x05, 0x06]))
    return ZIP_FAMILY.has(ext) ? ok(ext) : null;
  if (startsWith(buf, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) return OLE_FAMILY.has(ext) ? ok(ext) : null;

  if (TEXT_FAMILY.has(ext) && isUtf8Text(buf)) {
    const head = buf.subarray(0, 512).toString('utf8').trimStart().toLowerCase();
    // Texto que é afinal HTML/SVG não é aceite (seria conteúdo ativo se aberto no navegador).
    if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.includes('<svg') || head.includes('<script'))
      return null;
    if (ext === 'json') {
      try {
        JSON.parse(buf.toString('utf8'));
      } catch {
        return null;
      }
    }
    return ok(ext);
  }
  return null;
}
