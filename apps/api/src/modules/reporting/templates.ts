import type { Action } from '../rbac/permissions';
import type { TemplateCode } from './reporting.schemas';

export interface TemplateMeta {
  label: string;
  audience: string;
  /** Permissão de leitura exigida para pedir, receber ou descarregar o relatório. */
  requires: Action;
  /** Consolida a sub-árvore (exige o dashboard de grupo). */
  group?: boolean;
  /** Exige um referencial nos parâmetros. */
  needsFramework?: boolean;
  formats: readonly ('PDF' | 'CSV' | 'JSON')[];
}

export const TEMPLATES: Record<TemplateCode, TemplateMeta> = {
  BOARD_QUARTERLY: {
    label: 'Relatório trimestral para a administração',
    audience: 'Órgãos de direção',
    requires: 'heatmaps.entity.view',
    formats: ['PDF', 'JSON'],
  },
  FRAMEWORK_STATUS: {
    label: 'Estado de um referencial',
    audience: 'CISO / Auditor',
    requires: 'frameworks.scope',
    needsFramework: true,
    formats: ['PDF', 'CSV', 'JSON'],
  },
  GROUP_CONSOLIDATED: {
    label: 'Consolidado do grupo',
    audience: 'Holding',
    requires: 'dashboards.group.view',
    group: true,
    formats: ['PDF', 'CSV', 'JSON'],
  },
  NIS2_ANNUAL: {
    label: 'Base do relatório anual NIS2',
    audience: 'CISO / CNCS',
    requires: 'incidents.manage',
    formats: ['PDF', 'JSON'],
  },
  SOC2_READINESS: {
    label: 'Prontidão SOC 2',
    audience: 'CISO / Auditor',
    requires: 'audits.manage',
    formats: ['PDF', 'CSV', 'JSON'],
  },
  ROPA_EXPORT: {
    label: 'Registo das atividades de tratamento',
    audience: 'DPO',
    requires: 'privacy.manage',
    formats: ['CSV', 'PDF', 'JSON'],
  },
  PRIVACY_STATUS: {
    label: 'Estado da privacidade',
    audience: 'DPO',
    requires: 'privacy.manage',
    formats: ['PDF', 'JSON'],
  },
  MANAGEMENT_REVIEW: {
    label: 'Entradas da revisão pela direção (9.3.2)',
    audience: 'Direção',
    requires: 'heatmaps.entity.view',
    formats: ['PDF', 'JSON'],
  },
  VENDOR_RISK: {
    label: 'Risco de fornecedores',
    audience: 'CISO / Compras',
    requires: 'risks.edit',
    formats: ['PDF', 'CSV', 'JSON'],
  },
  EXTERNAL_RATING: {
    label: 'Rating de segurança externa',
    audience: 'CISO',
    requires: 'exposure.manage',
    formats: ['PDF', 'CSV', 'JSON'],
  },
  RANSOMWARE_SUSCEPTIBILITY: {
    label: 'Suscetibilidade a ransomware e impacto financeiro',
    audience: 'Órgãos de direção',
    requires: 'riskquant.manage',
    formats: ['PDF', 'JSON'],
  },
  DASHBOARD_SNAPSHOT: {
    label: 'Instantâneo do dashboard',
    audience: 'Qualquer utilizador',
    requires: 'heatmaps.entity.view',
    formats: ['PDF', 'JSON'],
  },
};
