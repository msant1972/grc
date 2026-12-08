import { describe, expect, it } from 'vitest';
import { ACTIONS, can, effectivePermissions, scopeOf } from '../src/modules/rbac/permissions';
import { resolveInherit, ROLES } from '../src/modules/rbac/roles';

describe('Matriz de permissões (secção 3.4)', () => {
  it('tem as 19 ações da especificação com um valor por papel', () => {
    expect(ACTIONS).toHaveLength(19);
    for (const a of ACTIONS) for (const r of ROLES) expect(scopeOf(r, a)).toBeTruthy();
  });

  it('aprovação de políticas de grupo: o administrador da Holding aprova e publica (decisão do cliente, 2026-12-08); a administração só aprova', () => {
    expect(can(['HOLDING_ADMIN'], 'policies.group.approve', 'write')).toBe(true);
    expect(can(['HOLDING_ADMIN'], 'policies.group.publish', 'write')).toBe(true);
    expect(can(['HOLDING_BOARD_MEMBER'], 'policies.group.approve', 'write')).toBe(true);
    expect(can(['HOLDING_BOARD_MEMBER'], 'policies.group.publish', 'write')).toBe(false);
  });

  it('auditores só leem (exceto onde a matriz lhes dá gestão de auditorias/relatórios)', () => {
    expect(can(['ENTITY_AUDITOR'], 'risks.edit', 'read')).toBe(true);
    expect(can(['ENTITY_AUDITOR'], 'risks.edit', 'write')).toBe(false);
    expect(can(['ENTITY_AUDITOR'], 'audits.manage', 'write')).toBe(true);
    expect(can(['HOLDING_AUDITOR'], 'evidence.submit', 'write')).toBe(false);
  });

  it('DPO gere privacidade e violações; não gere incidentes NIS2', () => {
    expect(can(['DPO'], 'privacy.manage', 'write')).toBe(true);
    expect(can(['DPO'], 'breaches.manage', 'write')).toBe(true);
    expect(can(['DPO'], 'incidents.manage', 'write')).toBe(false);
    expect(can(['DPO'], 'exposure.manage', 'read')).toBe(false);
  });

  it('papéis combinam-se pelo melhor alcance', () => {
    const p = effectivePermissions(['CONTROL_OWNER', 'INCIDENT_RESPONDER']);
    expect(p['incidents.manage'].scopes.sort()).toEqual(['LOCAL', 'REPORT']);
    expect(p['incidents.manage'].write).toBe(true);
  });

  it('regras de herança da tabela 3.3', () => {
    expect(resolveInherit('HOLDING_CISO', false)).toBe(true);
    expect(resolveInherit('SUBSIDIARY_CISO', true)).toBe(false);
    expect(resolveInherit('DPO', true)).toBe(true);
    expect(resolveInherit('DPO', undefined)).toBe(false);
  });
});
