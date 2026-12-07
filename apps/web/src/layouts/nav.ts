import {
  Archive,
  BarChart3,
  Building2,
  Calculator,
  ClipboardCheck,
  FileCheck2,
  GraduationCap,
  Grid3x3,
  LayoutDashboard,
  Library,
  ListTodo,
  Lock,
  FlaskConical,
  Radar,
  ScrollText,
  Server,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Sparkles,
  Truck,
  type LucideIcon,
} from 'lucide-react';
import type { Action } from '../lib/types';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Permissões que tornam o item visível (basta uma com leitura). Sem ações: visível para todos. */
  actions?: Action[];
  /** Fase do roteiro em que o ecrã fica disponível (secção 9). */
  phase: number;
  description: string;
}

export interface NavSection {
  title: string;
  items: NavItem[];
}

/** Navegação da secção 5.3 (4 grupos lógicos). */
export const NAV: NavSection[] = [
  {
    title: 'Visão Geral',
    items: [
      {
        label: 'Dashboard Executivo',
        to: '/',
        icon: LayoutDashboard,
        phase: 7,
        description: 'Indicadores consolidados de cumprimento, risco e incidentes.',
      },
      {
        label: 'Heatmaps de Cumprimento',
        to: '/heatmaps',
        icon: Grid3x3,
        actions: ['heatmaps.entity.view'],
        phase: 7,
        description: 'Domínio × Entidade, Controlo × Estado, Referencial × Entidade, Cobertura e Tempo.',
      },
      {
        label: 'Referenciais & Matriz',
        to: '/frameworks',
        icon: Library,
        actions: ['frameworks.scope', 'heatmaps.entity.view'],
        phase: 3,
        description: 'ISO 27001, NIS2, SOC 2 e RGPD com mapeamento cruzado.',
      },
      {
        label: 'QNRCS',
        to: '/qnrcs',
        icon: ShieldCheck,
        actions: ['frameworks.scope', 'heatmaps.entity.view'],
        phase: 9,
        description: 'Nível de conformidade do CNCS, objetivos e medidas mínimas do Anexo III.',
      },
      {
        label: 'RJC',
        to: '/rjc',
        icon: ShieldCheck,
        actions: ['incidents.manage'],
        phase: 9,
        description: 'Relatório anual, responsável, ponto de contacto e acordos de partilha (DL 125/2025).',
      },
      {
        label: 'Plano vCISO',
        to: '/vciso',
        icon: Sparkles,
        actions: ['frameworks.scope', 'risks.edit'],
        phase: 4,
        description: 'Diagnóstico de maturidade e plano de remediação em 3 vagas.',
      },
    ],
  },
  {
    title: 'Governação & Risco',
    items: [
      {
        label: 'Políticas & Aprovações',
        to: '/policies',
        icon: FileCheck2,
        phase: 5,
        description: 'Ciclo de vida, assinatura executiva e adendas locais.',
      },
      {
        label: 'Formação & Revisão pela Direção',
        to: '/governance',
        icon: GraduationCap,
        phase: 5,
        description: 'Formação NIS2 Art. 20.º, revisão 9.3 e objetivos de segurança.',
      },
      {
        label: 'Ativos & BIA',
        to: '/assets',
        icon: Server,
        actions: ['risks.edit'],
        phase: 4,
        description: 'Inventário de ativos (CIA) e análise de impacto no negócio.',
      },
      {
        label: 'Gestão de Riscos',
        to: '/risks',
        icon: ShieldAlert,
        actions: ['risks.edit'],
        phase: 4,
        description: 'Matriz 5×5, tratamento e aceitação de riscos.',
      },
      {
        label: 'Quantificação & Exceções',
        to: '/risk-quantification',
        icon: Calculator,
        actions: ['riskquant.manage', 'exceptions.approve'],
        phase: 4,
        description: 'Impacto financeiro (Monte Carlo) e exceções temporárias.',
      },
      {
        label: 'Declaração SoA',
        to: '/soa',
        icon: ScrollText,
        actions: ['policies.local.approve', 'frameworks.scope'],
        phase: 4,
        description: 'Declaração de Aplicabilidade com snapshots imutáveis.',
      },
    ],
  },
  {
    title: 'Operações & Cadeia',
    items: [
      {
        label: 'Superfície de Ataque & Rating',
        to: '/exposure',
        icon: Radar,
        actions: ['exposure.manage'],
        phase: 7,
        description: 'Ativos externos, verificações passivas e rating 0–850.',
      },
      {
        label: 'Testes de resiliência (DORA)',
        to: '/resilience',
        icon: FlaskConical,
        actions: ['risks.edit'],
        phase: 9,
        description:
          'Programa de testes de resiliência operacional digital e TLPT (DORA, arts. 24.º a 27.º).',
      },
      {
        label: 'Tarefas',
        to: '/tasks',
        icon: ListTodo,
        actions: ['frameworks.scope', 'heatmaps.entity.view'],
        phase: 4,
        description: 'Tarefas de remediação, pedidos de auditoria e controlos recorrentes.',
      },
      {
        label: 'Incidentes & Violações',
        to: '/incidents',
        icon: Siren,
        actions: ['incidents.manage', 'breaches.manage'],
        phase: 5,
        description: 'Sala de crise com prazos NIS2 e RGPD.',
      },
      {
        label: 'Privacidade',
        to: '/privacy',
        icon: Lock,
        actions: ['privacy.manage'],
        phase: 5,
        description: 'RoPA, DPIA e pedidos de titulares.',
      },
      {
        label: 'Fornecedores (TPRM)',
        to: '/vendors',
        icon: Truck,
        actions: ['risks.edit'],
        phase: 5,
        description: 'Tiering, cláusulas NIS2 e relatórios de garantia.',
      },
      {
        label: 'Cofre de Evidências',
        to: '/evidence',
        icon: Archive,
        actions: ['evidence.submit'],
        phase: 6,
        description: 'Evidências com integridade SHA-256, validade e conectores.',
      },
    ],
  },
  {
    title: 'Auditoria, Relatórios & Grupo',
    items: [
      {
        label: 'Auditorias, Testes & NCs',
        to: '/audits',
        icon: ClipboardCheck,
        actions: ['audits.manage', 'auditpack.export'],
        phase: 6,
        description: 'Auditorias, testes ToD/ToE, janelas SOC 2 e CAPA.',
      },
      {
        label: 'Relatórios & KPIs',
        to: '/reports',
        icon: BarChart3,
        actions: ['reports.manage'],
        phase: 7,
        description: 'Modelos agendáveis e biblioteca de KPIs/KRIs.',
      },
      {
        label: 'Trilho de Auditoria',
        to: '/audit-log',
        icon: ScrollText,
        actions: ['audits.manage', 'auditpack.export'],
        phase: 6,
        description: 'Registo imutável de todas as alterações.',
      },
      {
        label: 'Estrutura Societária',
        to: '/structure',
        icon: Building2,
        actions: ['org.manage', 'users.manage'],
        phase: 2,
        description: 'Organizações do grupo, utilizadores e papéis.',
      },
    ],
  },
];

export const ALL_NAV_ITEMS = NAV.flatMap((s) => s.items);
