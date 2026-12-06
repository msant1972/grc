/** Etiqueta ltree estável derivada do id (imune a mudanças de nome): 'o_' + uuid sem hífens. */
export function orgLabel(id: string): string {
  return 'o_' + id.replace(/-/g, '').toLowerCase();
}

export function childPath(parentPath: string | null, id: string): string {
  return parentPath ? `${parentPath}.${orgLabel(id)}` : orgLabel(id);
}
