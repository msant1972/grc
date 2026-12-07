/**
 * Conteúdo dos modelos de relatório (secção 4.10). Corre no worker com o role vciso_system: todas as consultas
 * filtram explicitamente pela organização do pedido (ou pela sua sub-árvore, nos modelos de grupo).
 */
import { sql, type SQL } from 'drizzle-orm';
import { FACTORS } from '../exposure/rating';
import type { CatalogService } from '../frameworks/catalog.service';
import { performanceLevel } from '../frameworks/scoring';
import { currentScore, riskLevel } from '../risks/risk-math';
import { contractGaps, type ClauseKey, type ClauseState, type Tier } from '../vendors/vendor-tiering';
import { complianceFor, ratingFor, riskExposure, snapshotOrg, type AnyDb } from './engine';
import { postureScore } from './indicators';
import { fmt, type Block, type Cell, type ReportDoc, type ReportSection } from './report-doc';
import type { TemplateCode } from './reporting.schemas';
import { TEMPLATES } from './templates';

type CatalogLike = Pick<CatalogService, 'framework' | 'frameworks' | 'pivot'>;

export interface RunInput {
  organizationId: string;
  templateCode: TemplateCode;
  title?: string | null;
  parameters: { frameworkCode?: string; view?: 'entity' | 'group' };
}

const uuidArr = (ids: readonly string[]) => sql`${`{${ids.join(',')}}`}::uuid[]`;
const STATUS_PT: Record<string, string> = {
  IMPLEMENTED: 'Implementado',
  IN_PROGRESS: 'Em curso',
  NEEDS_REVIEW: 'A rever',
  NOT_STARTED: 'Não iniciado',
  NOT_APPLICABLE: 'N/A',
};
const SEV_PT: Record<string, string> = {
  CRITICAL: 'Crítico',
  HIGH: 'Alto',
  MEDIUM: 'Médio',
  LOW: 'Baixo',
  INFORMATIONAL: 'Informativo',
};
const FACTOR_PT: Record<string, string> = {
  DARK_WEB: 'Dark Web',
  DNS: 'DNS',
  SSL_TLS: 'SSL/TLS',
  NETWORK: 'Rede',
  WEB_APP: 'Aplicação Web',
  OVERALL: 'Global',
};
const RISK_PT: Record<string, string> = { LOW: 'Baixo', MEDIUM: 'Médio', HIGH: 'Alto', CRITICAL: 'Crítico' };

export class ReportBuilder {
  constructor(
    private readonly db: AnyDb,
    private readonly catalog: CatalogLike,
  ) {}

  private async q<T>(query: SQL): Promise<T[]> {
    return (await this.db.execute(query)).rows as T[];
  }

  async build(run: RunInput): Promise<ReportDoc> {
    const [org] = await this.q<{ name: string; nis2_classification: string | null; path: string }>(
      sql`select name, nis2_classification, path::text from organizations where id = ${run.organizationId}`,
    );
    if (!org) throw new Error('Organização inexistente');
    const now = new Date().toISOString();
    const meta = TEMPLATES[run.templateCode];
    const sections = await this.sections(run, org);
    return {
      title: run.title || meta.label,
      subtitle: `${meta.label} · destinatários: ${meta.audience}`,
      organization: org.name,
      generatedAt: now,
      dataAsOf: now,
      sections,
    };
  }

  private async sections(
    run: RunInput,
    org: { name: string; nis2_classification: string | null; path: string },
  ): Promise<ReportSection[]> {
    const id = run.organizationId;
    switch (run.templateCode) {
      case 'BOARD_QUARTERLY':
        return this.board(id);
      case 'FRAMEWORK_STATUS':
        return this.frameworkStatus(id, run.parameters.frameworkCode!);
      case 'GROUP_CONSOLIDATED':
        return this.group(id, org.path);
      case 'NIS2_ANNUAL':
        return this.nis2Annual(id, org.nis2_classification);
      case 'SOC2_READINESS':
        return this.soc2(id);
      case 'ROPA_EXPORT':
        return this.ropa(id);
      case 'PRIVACY_STATUS':
        return this.privacy(id);
      case 'MANAGEMENT_REVIEW':
        return this.managementReview(id);
      case 'VENDOR_RISK':
        return this.vendorRisk(id);
      case 'EXTERNAL_RATING':
        return this.externalRating(id);
      case 'RANSOMWARE_SUSCEPTIBILITY':
        return this.ransomware(id);
      case 'DASHBOARD_SNAPSHOT':
        return run.parameters.view === 'group' ? this.group(id, org.path) : this.dashboard(id);
    }
  }

  // ---------------------------------------------------------------------------
  // Blocos reutilizáveis
  // ---------------------------------------------------------------------------

  private async complianceBlocks(orgId: string): Promise<Block[]> {
    const snap = await snapshotOrg(this.db, this.catalog, orgId);
    const prev = await this.q<{ code: string; score: string }>(
      sql`select distinct on (f.code) f.code, s.score from compliance_snapshots s join frameworks f on f.id = s.framework_id
           where s.organization_id = ${orgId} and s.domain is null and s.snapshot_date <= current_date - 90
           order by f.code, s.snapshot_date desc`,
    );
    return [
      {
        type: 'kv',
        items: [
          ['Pontuação de postura (0–10)', snap.posture === null ? '—' : fmt.num(snap.posture, 1)],
          ['Cumprimento global', fmt.pct(snap.compliance.overall)],
          [
            'Rating de segurança externa (0–850)',
            snap.rating.score === null
              ? 'Sem ativos avaliados'
              : `${snap.rating.score} (${snap.rating.grade})`,
          ],
          [
            'Riscos acima do apetite',
            `${snap.exposure.aboveAppetite} de ${snap.exposure.open} em aberto (apetite ${snap.exposure.appetite})`,
          ],
        ],
      },
      {
        type: 'bars',
        items: snap.compliance.frameworks.map((f) => ({
          label: f.shortName,
          value: f.score,
          target: f.targetScore,
        })),
      },
      {
        type: 'table',
        columns: [
          'Referencial',
          'Pontuação',
          'Há 90 dias',
          'Variação',
          'Implementados',
          'Total aplicável',
          'Certificação',
        ],
        widths: [2.2, 1, 1, 1, 1.1, 1.1, 1.4],
        rows: snap.compliance.frameworks.map((f) => {
          const p = prev.find((x) => x.code === f.code);
          const pv = p ? Number(p.score) : null;
          return [
            f.shortName,
            fmt.pct(f.score),
            fmt.pct(pv),
            f.score !== null && pv !== null
              ? `${f.score - pv >= 0 ? '+' : ''}${(f.score - pv).toFixed(1).replace('.', ',')}`
              : '—',
            f.counts.IMPLEMENTED,
            f.counts.total - f.counts.NOT_APPLICABLE,
            f.certificationStatus,
          ];
        }),
      },
    ];
  }

  private async risksAboveAppetite(orgIds: string[]): Promise<Block> {
    const exp = await riskExposure(this.db, orgIds);
    const rows = await this.q<{
      org: string;
      title: string;
      il: number;
      ii: number;
      rl: number | null;
      ri: number | null;
      status: string;
      treatment: string | null;
      owner: string | null;
      organization_id: string;
    }>(
      sql`select o.name as org, r.organization_id, r.title, r.inherent_likelihood as il, r.inherent_impact as ii,
                 r.residual_likelihood as rl, r.residual_impact as ri, r.status, r.treatment_strategy as treatment,
                 u.full_name as owner
            from risks r join organizations o on o.id = r.organization_id left join users u on u.id = r.owner_user_id
           where r.organization_id = any(${uuidArr(orgIds)}) and r.status <> 'CLOSED'`,
    );
    const list = rows
      .map((r) => ({
        ...r,
        score: currentScore({
          inherentLikelihood: r.il,
          inherentImpact: r.ii,
          residualLikelihood: r.rl,
          residualImpact: r.ri,
        }),
      }))
      .filter((r) => r.score > (exp.get(r.organization_id)?.appetite ?? 9))
      .sort((a, b) => b.score - a.score);
    return {
      type: 'table',
      columns: [
        ...(orgIds.length > 1 ? ['Entidade'] : []),
        'Risco',
        'Nível',
        'Estado',
        'Tratamento',
        'Responsável',
      ],
      widths: [...(orgIds.length > 1 ? [1.5] : []), 3, 1, 1, 1, 1.5],
      rows: list.map((r) => [
        ...(orgIds.length > 1 ? [r.org] : []),
        r.title,
        `${r.score} (${RISK_PT[riskLevel(r.score)]})`,
        r.status,
        r.treatment ?? '—',
        r.owner ?? '—',
      ]),
    };
  }

  private async incidentsBlock(orgIds: string[], days: number): Promise<Block[]> {
    const inc = await this.q<{
      title: string;
      severity: string;
      status: string;
      aware_at: string | null;
      nis2: boolean;
      breach: boolean;
      due: number;
      on_time: number;
      late: number;
      pending_overdue: number;
    }>(
      sql`select i.title, i.severity, i.status, i.aware_at::text, i.is_nis2_significant as nis2, i.is_personal_data_breach as breach,
                 count(s.*)::int as due,
                 count(s.*) filter (where s.submitted_at is not null and s.submitted_at <= s.due_at)::int as on_time,
                 count(s.*) filter (where s.submitted_at > s.due_at)::int as late,
                 count(s.*) filter (where s.submitted_at is null and s.due_at < now())::int as pending_overdue
            from security_incidents i left join incident_submissions s on s.incident_id = i.id
           where i.organization_id = any(${uuidArr(orgIds)}) and coalesce(i.aware_at, i.created_at) > now() - make_interval(days => ${days})
           group by i.id order by coalesce(i.aware_at, i.created_at) desc`,
    );
    const totalDue = inc.reduce((a, i) => a + i.on_time + i.late, 0);
    return [
      {
        type: 'kv',
        items: [
          ['Incidentes no período', inc.length],
          ['Significativos NIS2', inc.filter((i) => i.nis2).length],
          ['Violações de dados pessoais', inc.filter((i) => i.breach).length],
          [
            'Comunicações dentro do prazo',
            totalDue ? fmt.pct((inc.reduce((a, i) => a + i.on_time, 0) / totalDue) * 100) : '—',
          ],
          ['Comunicações em atraso por submeter', inc.reduce((a, i) => a + i.pending_overdue, 0)],
        ],
      },
      {
        type: 'table',
        columns: [
          'Incidente',
          'Severidade',
          'Estado',
          'Conhecimento',
          'NIS2',
          'RGPD',
          'No prazo',
          'Atrasadas',
        ],
        widths: [3, 1, 1, 1.2, 0.7, 0.7, 0.8, 0.9],
        rows: inc.map((i) => [
          i.title,
          i.severity,
          i.status,
          fmt.date(i.aware_at),
          i.nis2 ? 'Sim' : 'Não',
          i.breach ? 'Sim' : 'Não',
          i.on_time,
          i.late + i.pending_overdue,
        ]),
      },
    ];
  }

  // ---------------------------------------------------------------------------
  // Modelos
  // ---------------------------------------------------------------------------

  private async board(orgId: string): Promise<ReportSection[]> {
    const pending = await this.q<{ kind: string; title: string; since: string }>(
      sql`select 'Política' as kind, p.title || ' v' || pv.version_number as title, pv.created_at::text as since
            from policy_versions pv join policies p on p.id = pv.policy_id
           where pv.organization_id = ${orgId} and pv.status in ('IN_REVIEW', 'APPROVED')
          union all
          select 'Exceção', left(ce.justification, 120), ce.created_at::text from control_exceptions ce
           where ce.organization_id = ${orgId} and ce.status = 'REQUESTED'
          union all
          select 'AIPD', d.title, d.created_at::text from dpias d where d.organization_id = ${orgId} and d.status = 'IN_REVIEW'
          union all
          select 'Revisão pela direção', mr.title, mr.created_at::text from management_reviews mr
           where mr.organization_id = ${orgId} and mr.approved_at is null
          order by 3`,
    );
    const [train] = await this.q<{ board: number; trained: number }>(
      sql`select count(distinct r.user_id)::int as board,
                 count(distinct t.user_id)::int as trained
            from user_organization_roles r
            left join training_records t on t.user_id = r.user_id and t.organization_id = ${orgId} and t.audience = 'BOARD'
                  and t.completed_at is not null and (t.valid_until is null or t.valid_until >= current_date)
           where r.organization_id = ${orgId} and r.role in ('ENTITY_BOARD_MEMBER', 'HOLDING_BOARD_MEMBER')
             and (r.expires_at is null or r.expires_at > now())`,
    );
    return [
      { heading: 'Cumprimento e tendência', blocks: await this.complianceBlocks(orgId) },
      { heading: 'Riscos acima do apetite', blocks: [await this.risksAboveAppetite([orgId])] },
      { heading: 'Incidentes e prazos (últimos 90 dias)', blocks: await this.incidentsBlock([orgId], 90) },
      {
        heading: 'Decisões pendentes de aprovação',
        blocks: [
          {
            type: 'table',
            columns: ['Tipo', 'Assunto', 'Desde'],
            widths: [1.2, 4, 1],
            rows: pending.map((p) => [p.kind, p.title, fmt.date(p.since)]),
          },
        ],
      },
      {
        heading: 'Formação do órgão de direção (NIS2 Art. 20.º, n.º 2)',
        blocks: [
          {
            type: 'kv',
            items: [
              ['Membros do órgão de direção', train?.board ?? 0],
              ['Com formação válida', train?.trained ?? 0],
              ['Taxa de conclusão', train?.board ? fmt.pct((train.trained / train.board) * 100) : '—'],
            ],
          },
        ],
      },
    ];
  }

  private async frameworkStatus(orgId: string, code: string): Promise<ReportSection[]> {
    const fw = await this.catalog.framework(code);
    const comp = (await complianceFor(this.db, this.catalog, [orgId])).get(orgId)!;
    const f = comp.frameworks.find((x) => x.code === fw.code);
    if (!f)
      return [
        {
          heading: fw.shortName,
          blocks: [
            { type: 'text', text: 'O referencial não está no âmbito desta entidade.', tone: 'warning' },
          ],
        },
      ];
    const ctrlCodes = new Map((await this.catalog.pivot()).requirements.map((r) => [r.id, r.code]));
    const ownCodes = new Map(fw.requirements.map((r) => [r.id, r.code]));
    const codeOf = (id: string) => ctrlCodes.get(id) ?? ownCodes.get(id) ?? id;
    const gaps: Cell[][] = [];
    for (const id of f.controlIds) {
      const s = comp.state.get(id);
      if (!s || !s.isApplicable) continue;
      if (s.status !== 'IMPLEMENTED' || !s.hasValidEvidence)
        gaps.push([
          codeOf(id),
          STATUS_PT[s.status] ?? s.status,
          s.hasValidEvidence ? 'Sim' : 'Não',
          fmt.date(s.dueDate),
        ]);
    }
    gaps.sort((a, b) => String(a[0]).localeCompare(String(b[0]), 'pt', { numeric: true }));
    const exceptions = await this.q<{ code: string; justification: string; expires_at: string | null }>(
      sql`select fc.control_code as code, ce.justification, ce.expires_at::text
            from control_exceptions ce join organization_controls oc on oc.id = ce.organization_control_id
            join framework_controls fc on fc.id = oc.control_id
           where ce.organization_id = ${orgId} and ce.status = 'APPROVED' and (ce.expires_at is null or ce.expires_at > now())`,
    );
    const tasks = await this.q<{
      title: string;
      wave: string | null;
      severity: string | null;
      status: string;
      due_date: string | null;
    }>(
      sql`select title, wave, severity, status, due_date::text from remediation_tasks
           where organization_id = ${orgId} and status <> 'DONE' order by due_date nulls last limit 60`,
    );
    return [
      {
        heading: `${fw.name}`,
        blocks: [
          {
            type: 'kv',
            items: [
              ['Pontuação', fmt.pct(f.score)],
              ['Meta', fmt.pct(f.targetScore)],
              [
                'Controlos implementados',
                `${f.counts.IMPLEMENTED} de ${f.counts.total - f.counts.NOT_APPLICABLE}`,
              ],
              ['Versão do mapeamento', f.mappingVersion ?? '—'],
              ['Estado de certificação', f.certificationStatus],
            ],
          },
          {
            type: 'bars',
            items: f.domains.map((d) => ({ label: d.title, value: d.score, target: f.targetScore })),
          },
        ],
      },
      {
        heading: 'Domínios',
        blocks: [
          {
            type: 'table',
            primary: true,
            columns: ['Domínio', 'Pontuação', 'Implementados', 'Em curso', 'A rever', 'Não iniciados', 'N/A'],
            widths: [3, 1, 1, 1, 1, 1, 0.7],
            rows: f.domains.map((d) => [
              d.title,
              fmt.pct(d.score),
              d.counts.IMPLEMENTED,
              d.counts.IN_PROGRESS,
              d.counts.NEEDS_REVIEW,
              d.counts.NOT_STARTED,
              d.counts.NOT_APPLICABLE,
            ]),
          },
        ],
      },
      {
        heading: 'Lacunas (controlos não implementados ou sem evidência válida)',
        blocks: [
          {
            type: 'table',
            columns: ['Controlo', 'Estado', 'Evidência válida', 'Prazo'],
            widths: [1.2, 1.2, 1, 1],
            rows: gaps,
          },
        ],
      },
      {
        heading: 'Exceções ativas',
        blocks: [
          {
            type: 'table',
            columns: ['Controlo', 'Justificação', 'Expira'],
            widths: [1, 4, 1],
            rows: exceptions.map((e) => [e.code, e.justification, fmt.date(e.expires_at)]),
          },
        ],
      },
      {
        heading: 'Plano de remediação (tarefas em aberto)',
        blocks: [
          {
            type: 'table',
            columns: ['Tarefa', 'Vaga', 'Severidade', 'Estado', 'Prazo'],
            widths: [4, 1.2, 1, 1, 1],
            rows: tasks.map((t) => [
              t.title,
              t.wave ?? '—',
              t.severity ?? '—',
              t.status,
              fmt.date(t.due_date),
            ]),
          },
        ],
      },
    ];
  }

  private async group(rootId: string, path: string): Promise<ReportSection[]> {
    const ents = await this.q<{ id: string; name: string; nis2_classification: string | null }>(
      sql`select id, name, nis2_classification from organizations where path <@ ${path}::ltree order by path`,
    );
    const ids = ents.map((e) => e.id);
    const [root] = await this.q<{ compliance_target: string }>(
      sql`select compliance_target from organizations where id = ${rootId}`,
    );
    const target = Number(root?.compliance_target ?? 85);
    const comp = await complianceFor(this.db, this.catalog, ids);
    const ratings = await ratingFor(this.db, ids);
    const exposure = await riskExposure(this.db, ids);
    const codes = [...new Set([...comp.values()].flatMap((c) => c.frameworks.map((f) => f.shortName)))];
    const rows = ents.map((e) => {
      const c = comp.get(e.id)!;
      const r = ratings.get(e.id)!;
      return [
        e.name,
        e.nis2_classification ?? '—',
        ...codes.map((code) => {
          const f = c.frameworks.find((x) => x.shortName === code);
          return f ? fmt.pct(f.score) : 'Fora do âmbito';
        }),
        fmt.pct(c.overall),
        (() => {
          const p = postureScore(c.overall, r.score, exposure.get(e.id)?.exposurePct ?? 0);
          return p === null ? '—' : fmt.num(p, 1);
        })(),
        r.score === null ? '—' : `${r.score} ${r.grade}`,
      ] as Cell[];
    });
    const below = ents
      .map((e) => ({ e, c: comp.get(e.id)! }))
      .flatMap(({ e, c }) =>
        c.frameworks
          .filter((f) => f.score !== null && f.score < target)
          .map((f) => [e.name, f.shortName, fmt.pct(f.score), fmt.pct(target)] as Cell[]),
      );
    const hist = await this.q<{ name: string; code: string; month: string; score: string }>(
      sql`select distinct on (s.organization_id, f.code, to_char(s.snapshot_date, 'YYYY-MM')) o.name, f.short_name as code,
                 to_char(s.snapshot_date, 'YYYY-MM') as month, s.score
            from compliance_snapshots s join organizations o on o.id = s.organization_id join frameworks f on f.id = s.framework_id
           where s.organization_id = any(${uuidArr(ids)}) and s.domain is null and s.snapshot_date > current_date - 190
           order by s.organization_id, f.code, to_char(s.snapshot_date, 'YYYY-MM'), s.snapshot_date desc`,
    );
    const months = [...new Set(hist.map((h) => h.month))].sort();
    const series = [...new Set(hist.map((h) => `${h.name}|${h.code}`))];
    return [
      {
        heading: 'Comparação entre entidades',
        blocks: [
          { type: 'text', text: `Meta de cumprimento do grupo: ${fmt.pct(target)}.`, tone: 'muted' },
          {
            type: 'table',
            primary: true,
            columns: ['Entidade', 'NIS2', ...codes, 'Global', 'Postura', 'Rating'],
            rows,
          },
        ],
      },
      {
        heading: 'Entidades abaixo da meta',
        blocks: [
          {
            type: 'table',
            columns: ['Entidade', 'Referencial', 'Pontuação', 'Meta'],
            widths: [2, 1.5, 1, 1],
            rows: below,
          },
        ],
      },
      {
        heading: 'Evolução mensal (últimos 6 meses)',
        blocks: [
          months.length
            ? {
                type: 'table',
                columns: ['Entidade / referencial', ...months],
                rows: series.map((s) => {
                  const [name, code] = s.split('|');
                  return [
                    `${name} — ${code}`,
                    ...months.map((m) => {
                      const h = hist.find((x) => x.name === name && x.code === code && x.month === m);
                      return h ? fmt.pct(Number(h.score)) : '—';
                    }),
                  ];
                }),
              }
            : {
                type: 'text',
                text: 'Ainda não há histórico (o worker grava um instantâneo diário).',
                tone: 'muted',
              },
        ],
      },
      { heading: 'Riscos acima do apetite', blocks: [await this.risksAboveAppetite(ids)] },
    ];
  }

  private async nis2Annual(orgId: string, classification: string | null): Promise<ReportSection[]> {
    const nis2 = (await this.catalog.frameworks()).find((f) => f.code.startsWith('NIS2'));
    const comp = (await complianceFor(this.db, this.catalog, [orgId])).get(orgId)!;
    const f = nis2 ? comp.frameworks.find((x) => x.code === nis2.code) : undefined;
    const assets = await this.q<{ asset_type: string; n: number }>(
      sql`select asset_type, count(*)::int as n from assets where organization_id = ${orgId} group by asset_type order by 1`,
    );
    const procs = await this.q<{
      name: string;
      criticality: string | null;
      mtpd: number | null;
      rto: number | null;
    }>(
      sql`select name, criticality, mtpd_hours as mtpd, rto_hours as rto from business_processes where organization_id = ${orgId}
           order by mtpd_hours nulls last`,
    );
    return [
      {
        heading: 'Enquadramento',
        blocks: [
          {
            type: 'kv',
            items: [
              ['Classificação NIS2', classification ?? 'Não classificada'],
              ['Cumprimento das medidas do Art. 21.º', f ? fmt.pct(f.score) : 'NIS2 fora do âmbito'],
            ],
          },
          {
            type: 'text',
            text: 'Base de trabalho para o relatório anual previsto na regulamentação do CNCS; confirmar o formato oficial antes de submeter.',
            tone: 'muted',
          },
        ],
      },
      ...(f
        ? [
            {
              heading: 'Medidas implementadas (Art. 21.º, n.º 2)',
              blocks: [
                { type: 'bars', items: f.domains.map((d) => ({ label: d.title, value: d.score })) } as Block,
                {
                  type: 'table',
                  primary: true,
                  columns: ['Domínio', 'Pontuação', 'Implementados', 'Total aplicável'],
                  widths: [4, 1, 1, 1],
                  rows: f.domains.map((d) => [
                    d.title,
                    fmt.pct(d.score),
                    d.counts.IMPLEMENTED,
                    d.counts.total - d.counts.NOT_APPLICABLE,
                  ]),
                } as Block,
              ],
            },
          ]
        : []),
      { heading: 'Incidentes e notificações (12 meses)', blocks: await this.incidentsBlock([orgId], 365) },
      {
        heading: 'Ativos e processos',
        blocks: [
          {
            type: 'table',
            columns: ['Tipo de ativo', 'N.º'],
            widths: [3, 1],
            rows: assets.map((a) => [a.asset_type, a.n]),
          },
          {
            type: 'table',
            columns: ['Processo', 'Criticidade', 'MTPD (h)', 'RTO (h)'],
            widths: [3, 1, 1, 1],
            rows: procs.map((p) => [p.name, p.criticality ?? '—', p.mtpd, p.rto]),
          },
        ],
      },
    ];
  }

  private async soc2(orgId: string): Promise<ReportSection[]> {
    const soc2 = (await this.catalog.frameworks()).find((f) => f.code.startsWith('SOC2'));
    const comp = (await complianceFor(this.db, this.catalog, [orgId])).get(orgId)!;
    const f = soc2 ? comp.frameworks.find((x) => x.code === soc2.code) : undefined;
    if (!soc2 || !f)
      return [
        {
          heading: 'SOC 2',
          blocks: [{ type: 'text', text: 'O SOC 2 não está no âmbito desta entidade.', tone: 'warning' }],
        },
      ];
    const tests = await this.q<{
      code: string;
      test_type: string;
      result: string;
      tested_at: string | null;
      sample: number | null;
      exc: number;
    }>(
      sql`select fc.control_code as code, t.test_type, t.result, t.tested_at::text, t.sample_size as sample, t.exceptions_found as exc
            from control_tests t join organization_controls oc on oc.id = t.organization_control_id
            join framework_controls fc on fc.id = oc.control_id
           where t.organization_id = ${orgId} and t.created_at > now() - interval '12 months' order by t.tested_at desc nulls last`,
    );
    const audits = await this.q<{
      title: string;
      audit_type: string;
      status: string;
      ps: string | null;
      pe: string | null;
      opinion: string | null;
    }>(
      sql`select title, audit_type, status, period_start::text as ps, period_end::text as pe, opinion from audits
           where organization_id = ${orgId} and audit_type in ('SOC2_TYPE_I', 'SOC2_TYPE_II') order by scheduled_date desc`,
    );
    const noEvidence: Cell[][] = [];
    const pivotCodes = new Map((await this.catalog.pivot()).requirements.map((r) => [r.id, r.code]));
    for (const id of f.controlIds) {
      const s = comp.state.get(id);
      if (s && s.isApplicable && !s.hasValidEvidence)
        noEvidence.push([pivotCodes.get(id) ?? id, STATUS_PT[s.status] ?? s.status]);
    }
    return [
      {
        heading: 'Critérios por categoria',
        blocks: [
          {
            type: 'kv',
            items: [
              ['Pontuação SOC 2', fmt.pct(f.score)],
              [
                'Controlos implementados',
                `${f.counts.IMPLEMENTED} de ${f.counts.total - f.counts.NOT_APPLICABLE}`,
              ],
            ],
          },
          { type: 'bars', items: f.domains.map((d) => ({ label: d.title, value: d.score })) },
          {
            type: 'table',
            primary: true,
            columns: ['Critério', 'Pontuação', 'Implementados', 'A rever', 'Não iniciados'],
            widths: [4, 1, 1, 1, 1],
            rows: f.domains.map((d) => [
              d.title,
              fmt.pct(d.score),
              d.counts.IMPLEMENTED,
              d.counts.NEEDS_REVIEW,
              d.counts.NOT_STARTED,
            ]),
          },
        ],
      },
      {
        heading: 'Janelas de observação',
        blocks: [
          {
            type: 'table',
            columns: ['Auditoria', 'Tipo', 'Estado', 'Início', 'Fim', 'Opinião'],
            widths: [3, 1.3, 1, 1, 1, 1.2],
            rows: audits.map((a) => [
              a.title,
              a.audit_type,
              a.status,
              fmt.date(a.ps),
              fmt.date(a.pe),
              a.opinion ?? '—',
            ]),
          },
        ],
      },
      {
        heading: 'Testes de controlos (12 meses)',
        blocks: [
          {
            type: 'table',
            columns: ['Controlo', 'Tipo', 'Resultado', 'Data', 'Amostra', 'Exceções'],
            widths: [1, 1.6, 1.6, 1, 0.8, 0.8],
            rows: tests.map((t) => [t.code, t.test_type, t.result, fmt.date(t.tested_at), t.sample, t.exc]),
          },
        ],
      },
      {
        heading: 'Lacunas de evidência',
        blocks: [{ type: 'table', columns: ['Controlo', 'Estado'], widths: [1, 2], rows: noEvidence }],
      },
    ];
  }

  private async ropa(orgId: string): Promise<ReportSection[]> {
    const rows = await this.q<Record<string, unknown>>(
      sql`select name, role, purposes, lawful_basis, data_subject_categories, personal_data_categories, special_categories,
                 recipients, international_transfers, retention_period, security_measures_summary, dpia_required, next_review_date::text
            from processing_activities where organization_id = ${orgId} order by name`,
    );
    const arr = (v: unknown) =>
      Array.isArray(v)
        ? v.join(', ')
        : v == null
          ? '—'
          : typeof v === 'object'
            ? JSON.stringify(v)
            : String(v);
    return [
      {
        heading: 'Registo das atividades de tratamento (RGPD Art. 30.º)',
        blocks: [
          {
            type: 'table',
            primary: true,
            columns: [
              'Atividade',
              'Papel',
              'Finalidades',
              'Fundamento',
              'Titulares',
              'Dados',
              'Destinatários',
              'Transferências',
              'Conservação',
              'Medidas',
              'AIPD',
            ],
            rows: rows.map((r) => [
              String(r.name),
              String(r.role),
              arr(r.purposes),
              String(r.lawful_basis ?? '—'),
              arr(r.data_subject_categories),
              arr(r.personal_data_categories),
              arr(r.recipients),
              arr(r.international_transfers),
              String(r.retention_period ?? '—'),
              String(r.security_measures_summary ?? '—'),
              r.dpia_required ? 'Sim' : 'Não',
            ]),
          },
        ],
      },
    ];
  }

  private async privacy(orgId: string): Promise<ReportSection[]> {
    const [c] = await this.q<Record<string, number>>(
      sql`select
        (select count(*) from processing_activities where organization_id = ${orgId})::int as ropa,
        (select count(*) from processing_activities where organization_id = ${orgId} and dpia_required)::int as dpia_required,
        (select count(*) from dpias where organization_id = ${orgId} and status = 'APPROVED')::int as dpia_approved,
        (select count(*) from dpias where organization_id = ${orgId} and status in ('DRAFT', 'IN_REVIEW', 'REQUIRES_REVIEW'))::int as dpia_open,
        (select count(*) from data_subject_requests where organization_id = ${orgId} and status not in ('COMPLETED', 'REJECTED'))::int as dsr_open,
        (select count(*) from data_subject_requests where organization_id = ${orgId} and status not in ('COMPLETED', 'REJECTED') and coalesce(extended_due_at, due_at) < now())::int as dsr_overdue,
        (select count(*) from data_subject_requests where organization_id = ${orgId} and closed_at > now() - interval '12 months')::int as dsr_closed,
        (select count(*) from security_incidents where organization_id = ${orgId} and is_personal_data_breach and created_at > now() - interval '12 months')::int as breaches,
        (select count(*) from incident_submissions where organization_id = ${orgId} and stage = 'SA_NOTIFICATION' and submitted_at is not null and created_at > now() - interval '12 months')::int as sa_notified`,
    );
    const dsr = await this.q<{
      request_type: string;
      status: string;
      due: string | null;
      received_at: string;
    }>(
      sql`select request_type, status, coalesce(extended_due_at, due_at)::text as due, received_at::text from data_subject_requests
           where organization_id = ${orgId} and status not in ('COMPLETED', 'REJECTED') order by coalesce(extended_due_at, due_at)`,
    );
    return [
      {
        heading: 'Resumo',
        blocks: [
          {
            type: 'kv',
            items: [
              ['Atividades de tratamento registadas', c?.ropa ?? 0],
              ['Atividades que exigem AIPD', c?.dpia_required ?? 0],
              ['AIPD aprovadas / em curso', `${c?.dpia_approved ?? 0} / ${c?.dpia_open ?? 0}`],
              [
                'Pedidos de titulares em curso (fora de prazo)',
                `${c?.dsr_open ?? 0} (${c?.dsr_overdue ?? 0})`,
              ],
              ['Pedidos concluídos (12 meses)', c?.dsr_closed ?? 0],
              [
                'Violações de dados (12 meses) / notificadas à CNPD',
                `${c?.breaches ?? 0} / ${c?.sa_notified ?? 0}`,
              ],
            ],
          },
        ],
      },
      {
        heading: 'Pedidos de titulares em curso',
        blocks: [
          {
            type: 'table',
            primary: true,
            columns: ['Tipo', 'Estado', 'Recebido', 'Prazo'],
            rows: dsr.map((d) => [d.request_type, d.status, fmt.date(d.received_at), fmt.date(d.due)]),
          },
        ],
      },
    ];
  }

  private async managementReview(orgId: string): Promise<ReportSection[]> {
    const [last] = await this.q<{ title: string; approved_at: string | null; decisions: unknown }>(
      sql`select title, approved_at::text, decisions from management_reviews where organization_id = ${orgId} and approved_at is not null
           order by approved_at desc limit 1`,
    );
    const since = last?.approved_at ?? '1970-01-01';
    const findings = await this.q<{ type: string; status: string; n: number }>(
      sql`select finding_type as type, status, count(*)::int as n from audit_findings
           where organization_id = ${orgId} and created_at > ${since}::timestamptz group by 1, 2 order by 1, 2`,
    );
    const objectives = await this.q<{
      title: string;
      status: string;
      target: string | null;
      current: string | null;
      due: string | null;
    }>(
      sql`select title, status, target_value::text as target, current_value::text as current, due_date::text as due
            from security_objectives where organization_id = ${orgId} order by due_date nulls last`,
    );
    const kpis = await snapshotOrg(this.db, this.catalog, orgId);
    return [
      {
        heading: 'a) Estado das ações de revisões anteriores',
        blocks: [
          last
            ? {
                type: 'text',
                text: `Última revisão aprovada: ${last.title} (${fmt.date(last.approved_at)}). Decisões: ${JSON.stringify(last.decisions ?? []).slice(0, 1500)}`,
              }
            : { type: 'text', text: 'Não existe revisão anterior aprovada.', tone: 'muted' },
        ],
      },
      { heading: 'c) Desempenho: monitorização e medição', blocks: await this.complianceBlocks(orgId) },
      {
        heading: 'c) Não conformidades e ações corretivas; resultados de auditorias',
        blocks: [
          {
            type: 'table',
            columns: ['Tipo', 'Estado', 'N.º'],
            widths: [2, 2, 1],
            rows: findings.map((f) => [f.type, f.status, f.n]),
          },
        ],
      },
      {
        heading: 'c) Cumprimento dos objetivos de segurança da informação',
        blocks: [
          {
            type: 'table',
            primary: true,
            columns: ['Objetivo', 'Estado', 'Meta', 'Atual', 'Prazo'],
            widths: [4, 1, 1, 1, 1],
            rows: objectives.map((o) => [
              o.title,
              o.status,
              o.target ?? '—',
              o.current ?? '—',
              fmt.date(o.due),
            ]),
          },
        ],
      },
      {
        heading: 'e) Resultados da apreciação do risco e estado do tratamento',
        blocks: [
          {
            type: 'kv',
            items: [
              ['Riscos em aberto', kpis.exposure.open],
              ['Acima do apetite', kpis.exposure.aboveAppetite],
              ['Exceções ativas', kpis.metrics.ACTIVE_EXCEPTIONS],
            ],
          },
          await this.risksAboveAppetite([orgId]),
        ],
      },
    ];
  }

  private async vendorRisk(orgId: string): Promise<ReportSection[]> {
    const vendors = await this.q<{
      id: string;
      name: string;
      tier: Tier | null;
      inherent: number | null;
      residual: number | null;
      status: string;
      next_review_date: string | null;
      processes_personal_data: boolean;
      clauses: Partial<Record<ClauseKey, ClauseState>>;
      hours: number | null;
      score: string | null;
      completed_at: string | null;
    }>(
      sql`select v.id, v.name, v.tier, v.inherent_risk_score as inherent, v.residual_risk_score as residual, v.status,
                 v.next_review_date::text, v.processes_personal_data, v.contract_clauses_status as clauses,
                 o.vendor_notification_hours as hours, la.calculated_score as score, la.completed_at::text
            from vendors v join organizations o on o.id = ${orgId}
            left join lateral (select calculated_score, completed_at from vendor_assessments va
                                where va.vendor_id = v.id and va.completed_at is not null order by completed_at desc limit 1) la on true
           where v.organization_id = ${orgId} and v.status <> 'OFFBOARDED'
           order by v.tier nulls last, v.name`,
    );
    const vr = await this.q<{ vendor_id: string; score: number; grade: string }>(
      sql`select distinct on (vendor_id) vendor_id, score, grade from security_ratings
           where organization_id = ${orgId} and vendor_id is not null and factor = 'OVERALL' order by vendor_id, rating_date desc`,
    );
    const today = new Date().toISOString().slice(0, 10);
    const rows = vendors.map((v) => {
      const gaps = v.tier
        ? contractGaps(v.tier, v.processes_personal_data, v.clauses ?? {}, v.hours ?? 12).gaps
        : [];
      const rating = vr.find((r) => r.vendor_id === v.id);
      return [
        v.name,
        v.tier ?? 'Por classificar',
        v.residual ?? v.inherent ?? '—',
        v.score === null ? '—' : fmt.pct(Number(v.score)),
        fmt.date(v.completed_at),
        v.next_review_date && v.next_review_date < today
          ? `${fmt.date(v.next_review_date)} (em atraso)`
          : fmt.date(v.next_review_date),
        gaps.length ? gaps.map((g) => g.label).join('; ') : 'OK',
        rating ? `${rating.score} ${rating.grade}` : '—',
      ] as Cell[];
    });
    return [
      {
        heading: 'Resumo',
        blocks: [
          {
            type: 'kv',
            items: [
              ['Fornecedores ativos', vendors.length],
              ['Críticos (TIER 1)', vendors.filter((v) => v.tier === 'TIER_1_CRITICAL').length],
              [
                'Revisões em atraso',
                vendors.filter((v) => v.next_review_date && v.next_review_date < today).length,
              ],
              [
                'Sem DPA (com dados pessoais)',
                vendors.filter((v) => v.processes_personal_data && !v.clauses?.DPA_ART28?.present).length,
              ],
            ],
          },
        ],
      },
      {
        heading: 'Fornecedores',
        blocks: [
          {
            type: 'table',
            primary: true,
            columns: [
              'Fornecedor',
              'Classe',
              'Risco',
              'Última avaliação',
              'Data',
              'Próxima revisão',
              'Cláusulas em falta',
              'Rating externo',
            ],
            widths: [2, 1.3, 0.7, 1, 1, 1.3, 3, 1],
            rows,
          },
        ],
      },
    ];
  }

  private async externalRating(orgId: string): Promise<ReportSection[]> {
    const r = (await ratingFor(this.db, [orgId])).get(orgId)!;
    const open = await this.q<{
      factor: string;
      severity: string;
      title: string;
      asset: string | null;
      first: string;
      code: string | null;
    }>(
      sql`select s.factor, s.severity, s.title, a.value as asset, s.first_seen_at::text as first, fc.control_code as code
            from security_findings s left join external_assets a on a.id = s.external_asset_id
            left join framework_controls fc on fc.id = s.control_id
           where s.organization_id = ${orgId} and s.status = 'OPEN' and s.vendor_id is null
           order by case s.severity when 'CRITICAL' then 0 when 'HIGH' then 1 when 'MEDIUM' then 2 when 'LOW' then 3 else 4 end, s.first_seen_at`,
    );
    const hist = await this.q<{ month: string; factor: string; score: number }>(
      sql`select distinct on (factor, to_char(rating_date, 'YYYY-MM')) to_char(rating_date, 'YYYY-MM') as month, factor, score
            from security_ratings where organization_id = ${orgId} and vendor_id is null and rating_date > current_date - 250
           order by factor, to_char(rating_date, 'YYYY-MM'), rating_date desc`,
    );
    const months = [...new Set(hist.map((h) => h.month))].sort();
    return [
      {
        heading: 'Rating global e por fator',
        blocks: [
          {
            type: 'kv',
            items: [
              [
                'Rating global (0–850)',
                r.score === null ? 'Sem ativos avaliados' : `${r.score} — nota ${r.grade}`,
              ],
              ['Ativos registados / verificados', `${r.assets} / ${r.verifiedAssets}`],
              ['Última verificação', fmt.date(r.lastScanAt)],
            ],
          },
          {
            type: 'bars',
            items: r.factors.map((f) => ({
              label: `${FACTOR_PT[f.factor]}${f.score === null ? ' (não avaliado)' : ` — ${f.grade}`}`,
              value: f.score,
              max: 850,
            })),
          },
          {
            type: 'kv',
            items: Object.entries(r.bySeverity).map(([s, n]) => [SEV_PT[s] ?? s, n] as [string, Cell]),
          },
        ],
      },
      {
        heading: 'Principais fatores que afetam o rating',
        blocks: [
          {
            type: 'table',
            columns: ['Problema', 'Severidade', 'Penalização', 'Controlo ISO', 'Recomendação'],
            widths: [3, 1, 1, 1, 3.5],
            rows: r.topIssues.map((t) => [
              t.title,
              SEV_PT[t.severity] ?? t.severity,
              t.penalty,
              t.controlCode ?? '—',
              t.recommendation ?? '—',
            ]),
          },
        ],
      },
      {
        heading: 'Problemas em aberto',
        blocks: [
          {
            type: 'table',
            primary: true,
            columns: ['Fator', 'Severidade', 'Problema', 'Ativo', 'Desde', 'Controlo'],
            widths: [1, 1, 4, 2, 1, 0.8],
            rows: open.map((o) => [
              FACTOR_PT[o.factor] ?? o.factor,
              SEV_PT[o.severity] ?? o.severity,
              o.title,
              o.asset ?? '—',
              fmt.date(o.first),
              o.code ?? '—',
            ]),
          },
        ],
      },
      {
        heading: 'Evolução mensal',
        blocks: [
          months.length
            ? {
                type: 'table',
                columns: ['Fator', ...months],
                rows: ['OVERALL', ...FACTORS].map((f) => [
                  FACTOR_PT[f] ?? f,
                  ...months.map((m) => hist.find((h) => h.factor === f && h.month === m)?.score ?? '—'),
                ]),
              }
            : {
                type: 'text',
                text: 'Ainda não há histórico (o worker grava o rating diariamente).',
                tone: 'muted',
              },
        ],
      },
    ];
  }

  private async ransomware(orgId: string): Promise<ReportSection[]> {
    const snap = await snapshotOrg(this.db, this.catalog, orgId);
    const [org] = await this.q<{ sector: string | null }>(
      sql`select sector from organizations where id = ${orgId}`,
    );
    const [bench] = org?.sector
      ? await this.q<{ value: string; source_name: string; source_year: number }>(
          sql`select value, source_name, source_year from industry_benchmarks where sector = ${org.sector}
               and metric = 'RANSOMWARE_SUSCEPTIBILITY' order by source_year desc limit 1`,
        )
      : [];
    const [q] = await this.q<Record<string, string | null>>(
      sql`select title, loss_min_eur, loss_likely_eur, loss_max_eur, loss_p10_eur, loss_p50_eur, loss_p90_eur,
                 daily_revenue_loss_eur, reputational_loss_eur, regulatory_fine_cap_eur, calculated_at::text
            from risk_quantifications where organization_id = ${orgId} and scenario = 'RANSOMWARE' order by created_at desc limit 1`,
    );
    const n = (k: string) => (q?.[k] == null ? null : Number(q[k]));
    const s = snap.susceptibility;
    return [
      {
        heading: 'Impacto financeiro provável',
        blocks: q
          ? [
              {
                type: 'kv',
                items: [
                  ['Cenário', q.title ?? '—'],
                  ['Perda mais provável', fmt.eur(n('loss_likely_eur'))],
                  ['Mínimo / máximo', `${fmt.eur(n('loss_min_eur'))} / ${fmt.eur(n('loss_max_eur'))}`],
                  [
                    'P10 / P50 / P90 (Monte Carlo)',
                    `${fmt.eur(n('loss_p10_eur'))} / ${fmt.eur(n('loss_p50_eur'))} / ${fmt.eur(n('loss_p90_eur'))}`,
                  ],
                  ['Perda diária de receita', fmt.eur(n('daily_revenue_loss_eur'))],
                  ['Perda reputacional (mais provável)', fmt.eur(n('reputational_loss_eur'))],
                  ['Teto de coimas regulatórias (não somado)', fmt.eur(n('regulatory_fine_cap_eur'))],
                  ['Calculado em', fmt.date(q.calculated_at)],
                ],
              },
            ]
          : [
              {
                type: 'text',
                text: 'Ainda não existe uma quantificação do cenário de ransomware.',
                tone: 'muted',
              },
            ],
      },
      {
        heading: 'Rating de segurança externa',
        blocks: [
          {
            type: 'kv',
            items: [
              [
                'Rating global',
                snap.rating.score === null
                  ? 'Sem ativos avaliados'
                  : `${snap.rating.score} — nota ${snap.rating.grade}`,
              ],
              [
                'Problemas críticos / altos em aberto',
                `${snap.rating.bySeverity.CRITICAL} / ${snap.rating.bySeverity.HIGH}`,
              ],
            ],
          },
        ],
      },
      {
        heading: 'Índice de suscetibilidade a ransomware',
        blocks: [
          {
            type: 'kv',
            items: [
              ['Índice (0–100, maior = mais suscetível)', fmt.pct(s.index)],
              [
                'Média do setor',
                bench
                  ? `${fmt.pct(Number(bench.value))} (${bench.source_name}, ${bench.source_year})`
                  : 'Sem dados de referência para o setor',
              ],
              ...(bench
                ? [
                    [
                      'Comparação',
                      (() => {
                        const rel = ((s.index - Number(bench.value)) / Number(bench.value)) * 100;
                        return `${Math.abs(rel).toFixed(0)}% ${rel >= 0 ? 'mais' : 'menos'} suscetível do que a média do setor`;
                      })(),
                    ] as [string, Cell],
                  ]
                : []),
            ],
          },
          {
            type: 'table',
            primary: true,
            columns: [
              'Controlo',
              'Descrição',
              'Estado',
              'Contributo para o índice',
              'Redução esperada se implementado',
            ],
            widths: [0.8, 2.5, 1.2, 1.2, 1.4],
            rows: s.contributors.map((c) => [
              c.code,
              c.title,
              STATUS_PT[c.status] ?? c.status,
              fmt.num(c.contribution, 1),
              `−${fmt.num(c.reductionIfImplemented, 1)} pts`,
            ]),
          },
        ],
      },
    ];
  }

  private async dashboard(orgId: string): Promise<ReportSection[]> {
    const snap = await snapshotOrg(this.db, this.catalog, orgId);
    const m = snap.metrics;
    const sections: ReportSection[] = [
      { heading: 'Indicadores', blocks: await this.complianceBlocks(orgId) },
      {
        heading: 'KPIs/KRIs',
        blocks: [
          {
            type: 'table',
            primary: true,
            columns: ['Indicador', 'Valor'],
            widths: [3, 1],
            rows: [
              ['Controlos implementados', fmt.pct(m.CONTROLS_IMPLEMENTED_PCT)],
              ['Evidências válidas', fmt.pct(m.EVIDENCE_VALID_PCT)],
              [
                'Tarefas de remediação em aberto (em atraso)',
                `${m.OPEN_REMEDIATION_TASKS} (${m.OVERDUE_REMEDIATION_TASKS})`,
              ],
              ['Constatações críticas em aberto', m.OPEN_CRITICAL_FINDINGS],
              ['Não conformidades em atraso', m.OVERDUE_NONCONFORMITIES],
              ['Pedidos de titulares fora de prazo', m.DSR_OVERDUE],
              ['Exceções ativas', m.ACTIVE_EXCEPTIONS],
              ['Conclusão da formação', fmt.pct(m.TRAINING_COMPLETION_PCT)],
              ['Fornecedores críticos avaliados', fmt.pct(m.CRITICAL_VENDORS_ASSESSED_PCT)],
              ['Suscetibilidade a ransomware', fmt.pct(m.RANSOMWARE_SUSCEPTIBILITY)],
            ],
          },
        ],
      },
      { heading: 'Riscos acima do apetite', blocks: [await this.risksAboveAppetite([orgId])] },
      {
        heading: 'Domínios por referencial',
        blocks: snap.compliance.frameworks.map((f): Block => ({
          type: 'bars',
          items: f.domains.map((d) => ({
            label: `${f.shortName} · ${d.code}`,
            value: d.score,
            target: f.targetScore,
          })),
        })),
      },
    ];
    return sections.map((s) => ({
      ...s,
      blocks: s.blocks.length ? s.blocks : [{ type: 'text', text: 'Sem dados.', tone: 'muted' } as Block],
    }));
  }
}

export { performanceLevel };
