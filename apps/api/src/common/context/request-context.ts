import { Injectable } from '@nestjs/common';
import { ClsService, type ClsStore } from 'nestjs-cls';
import { applySecurityContext } from '../../db/tenant-tx';
import type { Tx } from '../../db/types';
import type { Role } from '../../modules/rbac/roles';

export interface AuthUser {
  id: string;
  email: string;
  isSuperAdmin: boolean;
  /** Instante (epoch s) da última verificação MFA; 0 se o token veio de um refresh. */
  mfaAt: number;
}

export interface TenantContext {
  activeOrgId: string;
  orgIds: string[];
  ancestorOrgIds: string[];
  /** Papéis efetivos na organização ativa (diretos e herdados). */
  roles: Role[];
  /** Papéis com alcance descendente (inherit_to_children). */
  subtreeRoles: Role[];
  /** Papéis obtidos por herança de uma organização ascendente (não atribuídos na própria organização ativa). */
  inheritedRoles: Role[];
}

export interface AppClsStore extends ClsStore {
  user?: AuthUser;
  tenant?: TenantContext;
  tx?: Tx;
  /** Para super-admin em rotas de plataforma: organizações abertas explicitamente pelo serviço. */
  platformOrgIds?: string[];
  auditRecorded?: boolean;
  ip?: string;
  sessionId?: string;
}

/** Acesso tipado ao contexto do pedido. */
@Injectable()
export class RequestContext {
  constructor(private readonly cls: ClsService<AppClsStore>) {}

  get user(): AuthUser {
    const u = this.cls.get('user');
    if (!u) throw new Error('Pedido sem utilizador autenticado');
    return u;
  }

  get maybeUser(): AuthUser | undefined {
    return this.cls.get('user');
  }

  get tenant(): TenantContext {
    const t = this.cls.get('tenant');
    if (!t) throw new Error('Pedido sem contexto de organização');
    return t;
  }

  get maybeTenant(): TenantContext | undefined {
    return this.cls.get('tenant');
  }

  /** Transação do pedido, com o contexto RLS aplicado. Não existe fora de um pedido autenticado. */
  get db(): Tx {
    const tx = this.cls.get('tx');
    if (!tx) throw new Error('Sem transação de tenant ativa (rota pública ou fora de um pedido?)');
    return tx;
  }

  get ip(): string | undefined {
    return this.cls.get('ip');
  }

  get sessionId(): string {
    const s = this.cls.get('sessionId');
    if (!s) throw new Error('Pedido sem sessão');
    return s;
  }

  /** Organizações efetivamente abertas na transação (tenant ou abertas por uma rota de plataforma). */
  get effectiveOrgIds(): string[] {
    return this.cls.get('tenant')?.orgIds ?? this.cls.get('platformOrgIds') ?? [];
  }

  /**
   * Acrescenta organizações ao contexto RLS da transação corrente. Usado quando o próprio pedido cria uma organização
   * (o id novo ainda não constava do alcance calculado pelo guard) e pelas rotas de plataforma do super-admin.
   * Quem chama é responsável por já ter validado a autorização.
   */
  async extendOrgIds(ids: string[]): Promise<void> {
    const tenant = this.cls.get('tenant');
    const merged = [...new Set([...this.effectiveOrgIds, ...ids])];
    if (tenant) this.set('tenant', { ...tenant, orgIds: merged });
    else this.set('platformOrgIds', merged);
    await applySecurityContext(this.db, {
      userId: this.maybeUser?.id ?? null,
      orgIds: merged,
      ancestorOrgIds: tenant?.ancestorOrgIds ?? [],
      isSuperAdmin: this.maybeUser?.isSuperAdmin ?? false,
    });
  }

  set(key: Exclude<keyof AppClsStore, symbol>, value: unknown) {
    (this.cls as unknown as { set(k: string, v: unknown): void }).set(key, value);
  }

  get raw(): ClsService<AppClsStore> {
    return this.cls;
  }
}
