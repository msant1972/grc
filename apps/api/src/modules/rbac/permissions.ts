import type { Role } from './roles';

/**
 * Alcance de uma permissão (legenda da secção 3.4):
 * FULL = "Sim"; GROUP = toda a sub-árvore da Holding; LOCAL = só a entidade; SUBTREE = "Apenas sub-árvore";
 * CHILDREN_ONLY = "Apenas filhas"; ASSIGNED = só registos de que é responsável; REQUEST = pode pedir;
 * REPORT = pode reportar; READ = só leitura; NONE = sem acesso.
 */
export type Scope =
  | 'FULL'
  | 'GROUP'
  | 'LOCAL'
  | 'SUBTREE'
  | 'CHILDREN_ONLY'
  | 'ASSIGNED'
  | 'REQUEST'
  | 'REPORT'
  | 'READ'
  | 'NONE';

const COLUMNS = [
  'HOLDING_ADMIN',
  'HOLDING_CISO',
  'HOLDING_BOARD_MEMBER',
  'HOLDING_AUDITOR',
  'SUBSIDIARY_ADMIN',
  'SUBSIDIARY_CISO',
  'ENTITY_BOARD_MEMBER',
  'CONTROL_OWNER',
  'INCIDENT_RESPONDER',
  'DPO',
  'ENTITY_AUDITOR',
] as const satisfies readonly Role[];

type Row = readonly [Scope, Scope, Scope, Scope, Scope, Scope, Scope, Scope, Scope, Scope, Scope];

// Matriz 3.4, linha a linha, pela ordem das colunas acima.
const MATRIX = {
  /** Criar/Editar Sub-empresas */
  'org.manage': [
    'FULL',
    'NONE',
    'NONE',
    'NONE',
    'CHILDREN_ONLY',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
  ],
  /** Gerir Utilizadores e RBAC */
  'users.manage': ['GROUP', 'NONE', 'NONE', 'NONE', 'LOCAL', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE', 'NONE'],
  /** Gerir Âmbito de Referenciais */
  'frameworks.scope': [
    'GROUP',
    'GROUP',
    'READ',
    'READ',
    'READ',
    'LOCAL',
    'READ',
    'NONE',
    'NONE',
    'READ',
    'READ',
  ],
  /** Aprovar Políticas de Grupo */
  'policies.group.approve': [
    'FULL',
    'FULL',
    'FULL',
    'READ',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
  ],
  /** Publicar Políticas de Grupo (já aprovadas) */
  'policies.group.publish': [
    'FULL',
    'FULL',
    'NONE',
    'READ',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
  ],
  /** Aprovar Políticas / SoA Locais */
  'policies.local.approve': [
    'FULL',
    'FULL',
    'READ',
    'READ',
    'NONE',
    'FULL',
    'FULL',
    'NONE',
    'NONE',
    'NONE',
    'READ',
  ],
  /** Editar Riscos e Ativos Locais */
  'risks.edit': ['FULL', 'FULL', 'READ', 'READ', 'FULL', 'FULL', 'READ', 'ASSIGNED', 'READ', 'READ', 'READ'],
  /** Aprovar Exceções */
  'exceptions.approve': [
    'NONE',
    'GROUP',
    'READ',
    'READ',
    'NONE',
    'LOCAL',
    'READ',
    'REQUEST',
    'NONE',
    'NONE',
    'READ',
  ],
  /** Submeter Evidências */
  'evidence.submit': ['FULL', 'FULL', 'NONE', 'READ', 'FULL', 'FULL', 'NONE', 'FULL', 'NONE', 'FULL', 'READ'],
  /** Gerir Testes de Controlos e Auditorias */
  'audits.manage': [
    'NONE',
    'GROUP',
    'READ',
    'GROUP',
    'NONE',
    'LOCAL',
    'READ',
    'ASSIGNED',
    'NONE',
    'READ',
    'LOCAL',
  ],
  /** Gerir Incidentes NIS2 */
  'incidents.manage': [
    'GROUP',
    'GROUP',
    'READ',
    'READ',
    'LOCAL',
    'LOCAL',
    'READ',
    'REPORT',
    'LOCAL',
    'READ',
    'READ',
  ],
  /** Gerir Violações de Dados (RGPD) */
  'breaches.manage': [
    'GROUP',
    'GROUP',
    'READ',
    'READ',
    'LOCAL',
    'LOCAL',
    'READ',
    'REPORT',
    'LOCAL',
    'FULL',
    'READ',
  ],
  /** Gerir Privacidade (RoPA, DPIA, Pedidos de Titulares) */
  'privacy.manage': ['NONE', 'READ', 'READ', 'READ', 'NONE', 'READ', 'READ', 'NONE', 'NONE', 'FULL', 'READ'],
  /** Ver Dashboard Consolidado e Heatmaps de Grupo */
  'dashboards.group.view': [
    'FULL',
    'FULL',
    'FULL',
    'FULL',
    'SUBTREE',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'SUBTREE',
    'NONE',
  ],
  /** Gerir Superfície de Ataque (ativos, problemas) */
  'exposure.manage': [
    'GROUP',
    'GROUP',
    'READ',
    'READ',
    'LOCAL',
    'LOCAL',
    'READ',
    'ASSIGNED',
    'LOCAL',
    'NONE',
    'READ',
  ],
  /** Gerir Quantificação Financeira do Risco */
  'riskquant.manage': [
    'NONE',
    'GROUP',
    'READ',
    'READ',
    'NONE',
    'LOCAL',
    'READ',
    'NONE',
    'NONE',
    'NONE',
    'READ',
  ],
  /** Ver Heatmaps da Entidade */
  'heatmaps.entity.view': [
    'FULL',
    'FULL',
    'FULL',
    'FULL',
    'FULL',
    'FULL',
    'FULL',
    'READ',
    'NONE',
    'FULL',
    'FULL',
  ],
  /** Gerir e Agendar Relatórios */
  'reports.manage': [
    'GROUP',
    'GROUP',
    'NONE',
    'GROUP',
    'LOCAL',
    'LOCAL',
    'NONE',
    'NONE',
    'NONE',
    'LOCAL',
    'LOCAL',
  ],
  /** Exportar Pacote de Auditoria */
  'auditpack.export': [
    'GROUP',
    'GROUP',
    'NONE',
    'GROUP',
    'LOCAL',
    'LOCAL',
    'NONE',
    'NONE',
    'NONE',
    'NONE',
    'LOCAL',
  ],
} as const satisfies Record<string, Row>;

export type Action = keyof typeof MATRIX;
export const ACTIONS = Object.keys(MATRIX) as Action[];

export function scopeOf(role: Role, action: Action): Scope {
  const idx = COLUMNS.indexOf(role);
  return (MATRIX[action] as Row)[idx] ?? 'NONE';
}

/** Alcances que um conjunto de papéis tem para uma ação (sem NONE). */
export function scopesFor(roles: readonly Role[], action: Action): Scope[] {
  const out = new Set<Scope>();
  for (const r of roles) {
    const s = scopeOf(r, action);
    if (s !== 'NONE') out.add(s);
  }
  return [...out];
}

export type AccessMode = 'read' | 'write';

/** Leitura: qualquer alcance; escrita: qualquer alcance exceto READ. */
export function can(roles: readonly Role[], action: Action, mode: AccessMode): boolean {
  const scopes = scopesFor(roles, action);
  return mode === 'read' ? scopes.length > 0 : scopes.some((s) => s !== 'READ');
}

/** Matriz efetiva para o frontend (usePermission): ação -> { read, write, scopes }. */
export function effectivePermissions(roles: readonly Role[]) {
  return Object.fromEntries(
    ACTIONS.map((a) => [
      a,
      { read: can(roles, a, 'read'), write: can(roles, a, 'write'), scopes: scopesFor(roles, a) },
    ]),
  ) as Record<Action, { read: boolean; write: boolean; scopes: Scope[] }>;
}

/** Alcances de gestão plena (exclui leitura e os alcances restritos ASSIGNED/REQUEST/REPORT). */
const MANAGE_SCOPES: readonly Scope[] = ['FULL', 'GROUP', 'LOCAL', 'SUBTREE', 'CHILDREN_ONLY'];

/** O conjunto de papéis gere a ação sem restrições de alcance de registo (não só "Atribuídos" ou "Pedir")? */
export function canManage(roles: readonly Role[], action: Action): boolean {
  return scopesFor(roles, action).some((s) => MANAGE_SCOPES.includes(s));
}

export function hasScope(roles: readonly Role[], action: Action, scope: Scope): boolean {
  return scopesFor(roles, action).includes(scope);
}
