import { api } from './api';

/** Pedido a uma rota /organizations/:orgId/... (o orgId vai no caminho, sem cabeçalho de tenant). */
export const orgApi = <T>(path: string, opts: Parameters<typeof api>[1] = {}) =>
  api<T>(path, { ...opts, tenant: false });

/** Alcances de gestão plena (exclui READ, ASSIGNED, REQUEST e REPORT). */
export const MANAGE_SCOPES = ['FULL', 'GROUP', 'LOCAL', 'SUBTREE', 'CHILDREN_ONLY'];

export const fmtDateTime = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString('pt-PT', { dateStyle: 'short', timeStyle: 'short' }) : '—';

/** Valor para <input type="datetime-local"> a partir de um ISO, na hora local. */
export function toLocalInput(d: string | Date | null | undefined): string {
  if (!d) return '';
  const x = new Date(d);
  return new Date(x.getTime() - x.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
export const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
