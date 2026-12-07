import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, gte, lt } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import {
  infoSharingAgreements,
  organizations,
  rjcAnnualReports,
  securityIncidents,
  users,
} from '../../db/generated/schema';
import { can, canManage } from '../rbac/permissions';
import type {
  AgreementSchema,
  CreateReportSchema,
  UpdateAgreementSchema,
  UpdateReportSchema,
} from './rjc.schemas';

type Report = typeof rjcAnnualReports.$inferSelect;
const SEVERITIES = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'] as const;

/** Último dia útil de janeiro de `year` (art. 30.º, n.º 2: prazo de submissão do relatório do ano anterior). */
export function reportDeadline(reportYear: number): string {
  const d = new Date(Date.UTC(reportYear + 1, 1, 0)); // 31 de janeiro
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

const hours = (a: string, b: string | null) =>
  b ? Math.round(((new Date(b).getTime() - new Date(a).getTime()) / 3_600_000) * 10) / 10 : null;

/**
 * Regime Jurídico da Cibersegurança (DL n.º 125/2025): relatório anual (art. 30.º), responsável de cibersegurança
 * e ponto de contacto (arts. 31.º e 32.º) e acordos de partilha de informações (art. 24.º).
 */
@Injectable()
export class RjcService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
  ) {}

  private assertRead() {
    if (!can(this.ctx.tenant.roles, 'incidents.manage', 'read'))
      throw new ForbiddenException('Sem permissão para esta ação');
  }
  private assertWrite() {
    if (!canManage(this.ctx.tenant.roles, 'incidents.manage'))
      throw new ForbiddenException('Sem permissão para gerir o RJC');
  }

  private async org(orgId: string) {
    const [o] = await this.ctx.db
      .select({
        classification: organizations.nis2Classification,
        officerId: organizations.cyberOfficerUserId,
        officerNotifiedAt: organizations.cyberOfficerNotifiedAt,
        contactPoint: organizations.contactPoint,
        contactNotifiedAt: organizations.contactPointNotifiedAt,
        officerName: users.fullName,
      })
      .from(organizations)
      .leftJoin(users, eq(users.id, organizations.cyberOfficerUserId))
      .where(eq(organizations.id, orgId));
    if (!o) throw new NotFoundException('Entidade não encontrada');
    return o;
  }

  /** Estado das obrigações RJC aplicáveis às entidades essenciais e importantes. */
  async status(orgId: string) {
    this.assertRead();
    const o = await this.org(orgId);
    const applies = o.classification === 'ESSENTIAL' || o.classification === 'IMPORTANT';
    const lastYear = new Date().getUTCFullYear() - 1;
    const [rep] = await this.ctx.db
      .select()
      .from(rjcAnnualReports)
      .where(and(eq(rjcAnnualReports.organizationId, orgId), eq(rjcAnnualReports.year, lastYear)));
    return {
      applies,
      classification: o.classification,
      officer: {
        designated: !!o.officerId,
        name: o.officerName,
        notifiedAt: o.officerNotifiedAt,
        note: 'Art. 31.º: comunicar à autoridade no prazo de 20 dias úteis a contar do início de funções.',
      },
      contactPoint: {
        designated: !!o.contactPoint,
        notifiedAt: o.contactNotifiedAt,
        note: 'Art. 32.º: disponibilidade 24/7 nos períodos de ativação; comunicar à autoridade no prazo de 20 dias úteis.',
      },
      annualReport: {
        year: lastYear,
        deadline: reportDeadline(lastYear),
        // Só as entidades essenciais a remetem por sua iniciativa; as importantes quando solicitado (art. 30.º, n.os 2 e 4).
        mandatory: o.classification === 'ESSENTIAL',
        status: rep?.status ?? null,
      },
    };
  }

  // --- Relatório anual (art. 30.º) -------------------------------------------

  async listReports(orgId: string) {
    this.assertRead();
    return this.ctx.db
      .select()
      .from(rjcAnnualReports)
      .where(eq(rjcAnnualReports.organizationId, orgId))
      .orderBy(desc(rjcAnnualReports.year));
  }

  async getReport(orgId: string, id: string) {
    this.assertRead();
    return this.load(orgId, id);
  }

  private async load(orgId: string, id: string): Promise<Report> {
    const [r] = await this.ctx.db
      .select()
      .from(rjcAnnualReports)
      .where(and(eq(rjcAnnualReports.id, id), eq(rjcAnnualReports.organizationId, orgId)));
    if (!r) throw new NotFoundException('Relatório não encontrado');
    return r;
  }

  /** Estatística trimestral, análise agregada dos incidentes significativos (art. 30.º, n.º 1, alíneas b) e c)). */
  async snapshot(orgId: string, year: number) {
    const rows = await this.ctx.db
      .select()
      .from(securityIncidents)
      .where(
        and(
          eq(securityIncidents.organizationId, orgId),
          gte(securityIncidents.detectedAt, `${year}-01-01T00:00:00Z`),
          lt(securityIncidents.detectedAt, `${year + 1}-01-01T00:00:00Z`),
        ),
      )
      .orderBy(asc(securityIncidents.detectedAt));
    const quarters = [1, 2, 3, 4].map((q) => ({
      quarter: q,
      total: 0,
      bySeverity: Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<string, number>,
      significant: 0,
      personalDataBreaches: 0,
    }));
    for (const i of rows) {
      const q = quarters[Math.floor(new Date(i.detectedAt).getUTCMonth() / 3)]!;
      q.total++;
      q.bySeverity[i.severity] = (q.bySeverity[i.severity] ?? 0) + 1;
      if (i.isNis2Significant || i.isDoraMajor) q.significant++;
      if (i.isPersonalDataBreach) q.personalDataBreaches++;
    }
    const significant = rows
      .filter((i) => i.isNis2Significant || i.isDoraMajor)
      .map((i) => ({
        id: i.id,
        title: i.title,
        severity: i.severity,
        detectedAt: i.detectedAt,
        impactEndedAt: i.impactEndedAt,
        durationHours: hours(i.detectedAt, i.impactEndedAt ?? i.resolvedAt),
        crossBorder: i.crossBorderImpact,
        affectedUsers: i.affectedUsers,
        geographicScope: i.geographicScope,
        regime: i.isDoraMajor ? 'DORA' : 'NIS2',
        status: i.status,
      }));
    const affectedUsers = significant.reduce((n, i) => n + (i.affectedUsers ?? 0), 0);
    return { year, total: rows.length, quarters, significant, affectedUsers };
  }

  async createReport(orgId: string, input: z.infer<typeof CreateReportSchema>) {
    this.assertWrite();
    const [dup] = await this.ctx.db
      .select({ id: rjcAnnualReports.id })
      .from(rjcAnnualReports)
      .where(and(eq(rjcAnnualReports.organizationId, orgId), eq(rjcAnnualReports.year, input.year)));
    if (dup) throw new ConflictException('Já existe um relatório para esse ano');
    const snapshot = await this.snapshot(orgId, input.year);
    const [row] = await this.ctx.db
      .insert(rjcAnnualReports)
      .values({
        organizationId: orgId,
        year: input.year,
        snapshot,
        snapshotAt: new Date().toISOString(),
        createdBy: this.ctx.user.id,
      })
      .returning();
    await this.audit.record({
      action: 'RJC_REPORT_CREATE',
      entityType: 'rjc_annual_report',
      entityId: row!.id,
      after: { year: input.year },
    });
    return row!;
  }

  async updateReport(orgId: string, id: string, input: z.infer<typeof UpdateReportSchema>) {
    this.assertWrite();
    const before = await this.load(orgId, id);
    const patch: Partial<typeof rjcAnnualReports.$inferInsert> = { updatedAt: new Date().toISOString() };
    const textChange =
      input.activitiesSummary !== undefined ||
      input.recommendations !== undefined ||
      input.problemsMeasures !== undefined ||
      input.otherInfo !== undefined;
    if (before.status !== 'DRAFT' && textChange)
      throw new ConflictException('Um relatório assinado já não pode ser alterado');
    if (input.activitiesSummary !== undefined) patch.activitiesSummary = input.activitiesSummary;
    if (input.recommendations !== undefined) patch.recommendations = input.recommendations;
    if (input.problemsMeasures !== undefined) patch.problemsMeasures = input.problemsMeasures;
    if (input.otherInfo !== undefined) patch.otherInfo = input.otherInfo;
    if (input.status && input.status !== before.status) {
      const o = await this.org(orgId);
      if (before.status === 'DRAFT' && input.status === 'SIGNED') {
        // Art. 30.º, n.º 2: assinado pelo responsável de cibersegurança.
        if (!o.officerId) throw new BadRequestException('Designe primeiro o responsável de cibersegurança');
        if (o.officerId !== this.ctx.user.id)
          throw new ForbiddenException(
            'Só o responsável de cibersegurança designado pode assinar o relatório',
          );
        patch.status = 'SIGNED';
        patch.signedBy = this.ctx.user.id;
        patch.signedAt = new Date().toISOString();
      } else if (before.status === 'SIGNED' && input.status === 'SUBMITTED') {
        patch.status = 'SUBMITTED';
        patch.submittedAt = new Date().toISOString();
      } else throw new ConflictException('Transição de estado inválida');
    }
    const [row] = await this.ctx.db
      .update(rjcAnnualReports)
      .set(patch)
      .where(eq(rjcAnnualReports.id, id))
      .returning();
    await this.audit.record({
      action: 'RJC_REPORT_UPDATE',
      entityType: 'rjc_annual_report',
      entityId: id,
      before: { status: before.status },
      after: { status: row!.status },
    });
    return row!;
  }

  /** Atualiza a estatística de um relatório ainda em rascunho. */
  async refreshReport(orgId: string, id: string) {
    this.assertWrite();
    const r = await this.load(orgId, id);
    if (r.status !== 'DRAFT') throw new ConflictException('Um relatório assinado já não pode ser atualizado');
    const snapshot = await this.snapshot(orgId, r.year);
    const [row] = await this.ctx.db
      .update(rjcAnnualReports)
      .set({ snapshot, snapshotAt: new Date().toISOString(), updatedAt: new Date().toISOString() })
      .where(eq(rjcAnnualReports.id, id))
      .returning();
    return row!;
  }

  async deleteReport(orgId: string, id: string) {
    this.assertWrite();
    const r = await this.load(orgId, id);
    if (r.status !== 'DRAFT') throw new ConflictException('Só os rascunhos podem ser removidos');
    await this.ctx.db.delete(rjcAnnualReports).where(eq(rjcAnnualReports.id, id));
    await this.audit.record({
      action: 'RJC_REPORT_DELETE',
      entityType: 'rjc_annual_report',
      entityId: id,
      before: { year: r.year },
    });
  }

  /** Exportação em Markdown com a estrutura do n.º 1 do art. 30.º. */
  async exportReport(orgId: string, id: string) {
    this.assertRead();
    const r = await this.load(orgId, id);
    const o = await this.org(orgId);
    const s = r.snapshot as Awaited<ReturnType<RjcService['snapshot']>>;
    const t = (v: string | null) => (v && v.trim() ? v.trim() : '_A preencher pela entidade._');
    const quarters = (s.quarters ?? [])
      .map(
        (q) =>
          `| ${q.quarter}.º | ${q.total} | ${q.bySeverity.LOW ?? 0} | ${q.bySeverity.MEDIUM ?? 0} | ${q.bySeverity.HIGH ?? 0} | ${q.bySeverity.CRITICAL ?? 0} | ${q.significant} | ${q.personalDataBreaches} |`,
      )
      .join('\n');
    const significant = (s.significant ?? []).length
      ? (s.significant ?? [])
          .map(
            (i) =>
              `| ${i.title.replace(/\|/g, '/')} | ${i.regime} | ${i.severity} | ${i.detectedAt.slice(0, 10)} | ${i.durationHours ?? 'em curso'} | ${i.crossBorder ? 'Sim' : i.crossBorder === false ? 'Não' : 'n/d'} | ${i.affectedUsers ?? 'n/d'} | ${(i.geographicScope ?? 'n/d').replace(/\|/g, '/')} |`,
          )
          .join('\n')
      : '| — | | | | | | | |';
    const md = `# Relatório anual de cibersegurança — ${r.year}

Regime Jurídico da Cibersegurança (DL n.º 125/2025), art. 30.º. Responsável de cibersegurança: ${o.officerName ?? 'não designado'}. Estado: ${r.status}.

## a) Principais atividades em matéria de segurança das redes e dos sistemas de informação

${t(r.activitiesSummary)}

## b) Estatística trimestral de incidentes

| Trimestre | Total | Baixa | Média | Alta | Crítica | Com impacto significativo | Violações de dados pessoais |
|---|---|---|---|---|---|---|---|
${quarters}

## c) Análise agregada dos incidentes com impacto significativo

| Incidente | Regime | Gravidade | Deteção | Duração (h) | Impacto transfronteiriço | Utilizadores afetados | Zona afetada |
|---|---|---|---|---|---|---|---|
${significant}

Total de utilizadores afetados pelos incidentes significativos: ${s.affectedUsers ?? 0}.

${r.otherInfo?.trim() ? r.otherInfo.trim() : ''}

## d) Recomendações de atividades, medidas ou práticas

${t(r.recommendations)}

## e) Problemas identificados e medidas implementadas na sequência dos incidentes

${t(r.problemsMeasures)}
`;
    return { filename: `relatorio-anual-${r.year}.md`, markdown: md };
  }

  // --- Acordos de partilha de informações (art. 24.º, n.os 4 a 7) ----------------

  async listAgreements(orgId: string) {
    this.assertRead();
    const rows = await this.ctx.db
      .select()
      .from(infoSharingAgreements)
      .where(eq(infoSharingAgreements.organizationId, orgId))
      .orderBy(desc(infoSharingAgreements.joinedAt));
    return rows.map((a) => ({
      ...a,
      pendingNotification: !a.notifiedAt || (!!a.withdrawnAt && !a.withdrawalNotifiedAt),
    }));
  }

  async createAgreement(orgId: string, input: z.infer<typeof AgreementSchema>) {
    this.assertWrite();
    const [row] = await this.ctx.db
      .insert(infoSharingAgreements)
      .values({ ...input, organizationId: orgId, createdBy: this.ctx.user.id })
      .returning();
    await this.audit.record({
      action: 'INFO_SHARING_CREATE',
      entityType: 'info_sharing_agreement',
      entityId: row!.id,
      after: { name: row!.name },
    });
    return row!;
  }

  async updateAgreement(orgId: string, id: string, input: z.infer<typeof UpdateAgreementSchema>) {
    this.assertWrite();
    const [cur] = await this.ctx.db
      .select()
      .from(infoSharingAgreements)
      .where(and(eq(infoSharingAgreements.id, id), eq(infoSharingAgreements.organizationId, orgId)));
    if (!cur) throw new NotFoundException('Acordo não encontrado');
    const joined = input.joinedAt ?? cur.joinedAt;
    const withdrawn = input.withdrawnAt === undefined ? cur.withdrawnAt : input.withdrawnAt;
    if (withdrawn && withdrawn < joined)
      throw new BadRequestException('A retirada não pode ser anterior à adesão');
    const wn =
      input.withdrawalNotifiedAt === undefined ? cur.withdrawalNotifiedAt : input.withdrawalNotifiedAt;
    if (wn && !withdrawn) throw new BadRequestException('Indique a data de retirada antes de a notificar');
    const [row] = await this.ctx.db
      .update(infoSharingAgreements)
      .set(input)
      .where(eq(infoSharingAgreements.id, id))
      .returning();
    await this.audit.record({
      action: 'INFO_SHARING_UPDATE',
      entityType: 'info_sharing_agreement',
      entityId: id,
      before: { notifiedAt: cur.notifiedAt, withdrawnAt: cur.withdrawnAt },
      after: { notifiedAt: row!.notifiedAt, withdrawnAt: row!.withdrawnAt },
    });
    return row!;
  }

  async deleteAgreement(orgId: string, id: string) {
    this.assertWrite();
    const res = await this.ctx.db
      .delete(infoSharingAgreements)
      .where(and(eq(infoSharingAgreements.id, id), eq(infoSharingAgreements.organizationId, orgId)))
      .returning({ id: infoSharingAgreements.id });
    if (!res.length) throw new NotFoundException('Acordo não encontrado');
    await this.audit.record({
      action: 'INFO_SHARING_DELETE',
      entityType: 'info_sharing_agreement',
      entityId: id,
    });
  }
}
