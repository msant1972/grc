import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { canonicalJson, sha256 } from '../../common/util/hash';
import {
  incidentDelayNotices,
  incidentSubmissions,
  incidentTimelineEntries,
  nis2ScopingAssessments,
  organizations,
  securityIncidents,
  users,
} from '../../db/generated/schema';
import { can, canManage } from '../rbac/permissions';
import {
  doraRecipient,
  type DoraAuthority,
  type IncidentFacts,
  REPEATABLE,
  type Stage,
  isSignificant,
  nis2Applies,
  plan,
  regimeOf,
  urgency,
} from './deadlines';
import type {
  CreateIncidentSchema,
  IncidentQuerySchema,
  DelayNoticeSchema,
  SubmissionSchema,
  TimelineSchema,
  TriageSchema,
  UpdateIncidentSchema,
} from './incidents.schemas';

type Incident = typeof securityIncidents.$inferSelect;
type Submission = typeof incidentSubmissions.$inferSelect;

const TSP_BASES = ['QTSP', 'NON_QUALIFIED_TSP'];
const iso = (d: Date | null) => (d ? d.toISOString() : null);
const dt = (s: string | null) => (s ? new Date(s) : null);

/**
 * Ciclo de vida de incidentes (secção 4.5): registo, triagem NIS2/RGPD, prazos regulatórios calculados por `plan()`,
 * submissões imutáveis com hash SHA-256 e linha temporal, escalonamento à Holding e ao DPO.
 * Responsáveis por incidentes (NIS2) e por violações (RGPD) partilham o registo; cada metade da triagem e das
 * submissões exige a respetiva permissão.
 */
@Injectable()
export class IncidentsService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
  ) {}

  private get roles() {
    return this.ctx.tenant.roles;
  }

  private assertRead() {
    if (!can(this.roles, 'incidents.manage', 'read') && !can(this.roles, 'breaches.manage', 'read'))
      throw new ForbiddenException('Sem permissão para esta ação');
  }

  private manageNis2() {
    return canManage(this.roles, 'incidents.manage');
  }

  private manageGdpr() {
    return canManage(this.roles, 'breaches.manage');
  }

  private assertManageAny() {
    if (!this.manageNis2() && !this.manageGdpr())
      throw new ForbiddenException('Sem permissão para gerir incidentes');
  }

  // --- Leitura ---------------------------------------------------------------

  async list(orgId: string, q: z.infer<typeof IncidentQuerySchema>) {
    this.assertRead();
    const subtree = q.scope === 'subtree' && this.ctx.tenant.subtreeRoles.length > 0;
    const rows = await this.ctx.db
      .select({ i: securityIncidents, organizationName: organizations.name })
      .from(securityIncidents)
      .innerJoin(organizations, eq(organizations.id, securityIncidents.organizationId))
      .where(
        and(
          subtree
            ? inArray(securityIncidents.organizationId, this.ctx.tenant.orgIds)
            : eq(securityIncidents.organizationId, orgId),
          q.status ? eq(securityIncidents.status, q.status) : undefined,
        ),
      )
      .orderBy(desc(securityIncidents.detectedAt))
      .limit(500);
    if (rows.length === 0) return [];
    const pending = await this.ctx.db
      .select()
      .from(incidentSubmissions)
      .where(
        and(
          inArray(
            incidentSubmissions.incidentId,
            rows.map((r) => r.i.id),
          ),
          isNull(incidentSubmissions.submittedAt),
        ),
      )
      .orderBy(asc(incidentSubmissions.dueAt));
    const now = new Date();
    return rows.map(({ i, organizationName }) => {
      const mine = pending.filter((p) => p.incidentId === i.id);
      const next = mine.find((p) => p.dueAt);
      return {
        ...i,
        organizationName,
        pendingSubmissions: mine.length,
        nextDeadline: next
          ? {
              stage: next.stage,
              regime: next.regime,
              dueAt: next.dueAt,
              urgency: urgency(new Date(next.dueAt!), now),
            }
          : null,
      };
    });
  }

  async get(orgId: string, id: string) {
    this.assertRead();
    const inc = await this.load(orgId, id);
    const [subs, notices, timeline, facts] = await Promise.all([
      this.submissions(id),
      this.ctx.db
        .select()
        .from(incidentDelayNotices)
        .where(eq(incidentDelayNotices.incidentId, id))
        .orderBy(asc(incidentDelayNotices.informedAt)),
      this.ctx.db
        .select({ t: incidentTimelineEntries, createdByName: users.fullName })
        .from(incidentTimelineEntries)
        .leftJoin(users, eq(users.id, incidentTimelineEntries.createdBy))
        .where(eq(incidentTimelineEntries.incidentId, id))
        .orderBy(asc(incidentTimelineEntries.createdAt)),
      this.facts(orgId, inc),
    ]);
    const submitterIds = [...new Set(subs.map((s) => s.submittedBy).filter((x): x is string => !!x))];
    const names = submitterIds.length
      ? await this.ctx.db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, submitterIds))
      : [];
    const now = new Date();
    const planned = plan(facts);
    return {
      ...inc,
      classification: facts.classification,
      regulatoryProfile: facts.profile,
      trustServiceProvider: facts.trustServiceProvider,
      nis2Applies: nis2Applies(facts) && !facts.doraApplies,
      doraApplies: !!facts.doraApplies,
      doraEntity: facts.doraEntity,
      submissions: subs.map((s) => ({
        ...s,
        submittedByName: names.find((n) => n.id === s.submittedBy)?.fullName ?? null,
        note: planned.find((p) => p.stage === s.stage)?.note ?? null,
        urgency: !s.submittedAt && s.dueAt ? urgency(new Date(s.dueAt), now) : null,
        late: s.dueAt ? new Date(s.submittedAt ?? now) > new Date(s.dueAt) : false,
        delayNotices: notices
          .filter((n) => n.stage === s.stage)
          .map((n) => ({ ...n, afterDeadline: new Date(n.informedAt) > new Date(n.dueAt) })),
      })),
      timeline: timeline.map(({ t, createdByName }) => ({ ...t, createdByName })),
      can: {
        manageNis2: this.manageNis2(),
        manageGdpr: this.manageGdpr(),
      },
    };
  }

  // --- Escrita ---------------------------------------------------------------

  async create(orgId: string, input: z.infer<typeof CreateIncidentSchema>) {
    // Reportar basta (REPORT, p. ex. responsáveis por controlos); a triagem exige gestão.
    if (!can(this.roles, 'incidents.manage', 'write') && !can(this.roles, 'breaches.manage', 'write'))
      throw new ForbiddenException('Sem permissão para reportar incidentes');
    const detected = new Date(input.detectedAt);
    if (detected > new Date(Date.now() + 5 * 60_000))
      throw new BadRequestException('A data de deteção não pode ser futura');
    const aware = input.awareAt ? new Date(input.awareAt) : null;
    if (aware && aware < detected)
      throw new BadRequestException('A tomada de conhecimento não pode anteceder a deteção');

    const [inc] = await this.ctx.db
      .insert(securityIncidents)
      .values({
        organizationId: orgId,
        title: input.title,
        description: input.description,
        severity: input.severity,
        detectedAt: detected.toISOString(),
        awareAt: iso(aware),
        isPersonalDataBreach: input.isPersonalDataBreach,
        createdBy: this.ctx.user.id,
      })
      .returning();
    await this.timeline(orgId, inc!.id, 'STATUS_CHANGE', 'Incidente registado', {
      event: 'CREATED',
      status: 'OPEN',
    });
    await this.sync(orgId, inc!);
    await this.escalate(orgId, inc!);
    await this.audit.record({
      action: 'INCIDENT_CREATE',
      entityType: 'security_incident',
      entityId: inc!.id,
      after: inc,
    });
    return this.get(orgId, inc!.id);
  }

  async triage(orgId: string, id: string, input: z.infer<typeof TriageSchema>) {
    const before = await this.load(orgId, id);
    const nis2Fields = [
      'severity',
      'criteria',
      'maliciousSuspected',
      'crossBorderImpact',
      'affectedUsers',
      'geographicScope',
      'recoveryEstimate',
      'weeklyReportsRequestedAt',
      'doraMajor',
      'doraClassifiedAt',
      'doraCriteria',
    ] as const;
    const gdprFields = ['isPersonalDataBreach', 'gdprRiskLevel', 'gdprRole'] as const;
    if (nis2Fields.some((k) => input[k] !== undefined) && !this.manageNis2())
      throw new ForbiddenException('A triagem NIS2 exige permissão de gestão de incidentes');
    if (gdprFields.some((k) => input[k] !== undefined) && !this.manageGdpr())
      throw new ForbiddenException('A triagem RGPD exige permissão de gestão de violações de dados');
    if (input.awareAt !== undefined) this.assertManageAny();
    if (before.status === 'CLOSED') throw new ConflictException('Incidente encerrado');

    const patch: Partial<Incident> = { triagedAt: new Date().toISOString() };
    if (input.severity) patch.severity = input.severity;
    if (input.criteria) {
      patch.significanceCriteria = input.criteria;
      patch.isNis2Significant = isSignificant(input.criteria);
    }
    if (input.maliciousSuspected !== undefined) patch.maliciousSuspected = input.maliciousSuspected;
    if (input.crossBorderImpact !== undefined) patch.crossBorderImpact = input.crossBorderImpact;
    if (input.affectedUsers !== undefined) patch.affectedUsers = input.affectedUsers;
    if (input.geographicScope !== undefined) patch.geographicScope = input.geographicScope;
    if (input.recoveryEstimate !== undefined) patch.recoveryEstimate = input.recoveryEstimate;
    if (input.weeklyReportsRequestedAt !== undefined)
      patch.weeklyReportsRequestedAt = input.weeklyReportsRequestedAt
        ? new Date(input.weeklyReportsRequestedAt).toISOString()
        : null;
    if (input.isPersonalDataBreach !== undefined) patch.isPersonalDataBreach = input.isPersonalDataBreach;
    if (input.gdprRiskLevel !== undefined) patch.gdprRiskLevel = input.gdprRiskLevel;
    if (input.gdprRole) patch.gdprRole = input.gdprRole;
    if (input.awareAt !== undefined) {
      if (input.awareAt && new Date(input.awareAt) < new Date(before.detectedAt))
        throw new BadRequestException('A tomada de conhecimento não pode anteceder a deteção');
      patch.awareAt = input.awareAt ? new Date(input.awareAt).toISOString() : null;
    }
    if (patch.isPersonalDataBreach === false) patch.gdprRiskLevel = null;
    if (input.doraCriteria) patch.doraCriteria = input.doraCriteria;
    if (input.doraMajor !== undefined || input.doraClassifiedAt !== undefined) {
      const [o] = await this.ctx.db
        .select({ t: organizations.doraEntityType })
        .from(organizations)
        .where(eq(organizations.id, orgId));
      if (input.doraMajor !== false && o?.t !== 'FINANCIAL_ENTITY')
        throw new BadRequestException(
          'A classificação DORA só se aplica a entidades declaradas como entidade financeira (DORA)',
        );
      if (input.doraMajor === false) {
        if (
          before.isDoraMajor &&
          (await this.hasSubmitted(id, ['DORA_INITIAL', 'DORA_INTERMEDIATE', 'DORA_FINAL']))
        )
          throw new ConflictException(
            'Já existem comunicações DORA submetidas: a classificação como incidente severo não pode ser retirada',
          );
        patch.isDoraMajor = false;
        patch.doraClassifiedAt = null;
      } else {
        const classified = input.doraClassifiedAt
          ? new Date(input.doraClassifiedAt)
          : before.doraClassifiedAt
            ? new Date(before.doraClassifiedAt)
            : new Date();
        if (classified < new Date(before.detectedAt))
          throw new BadRequestException('A classificação não pode anteceder a deteção');
        if (classified > new Date(Date.now() + 5 * 60_000))
          throw new BadRequestException('A data de classificação não pode ser futura');
        patch.isDoraMajor = true;
        patch.doraClassifiedAt = classified.toISOString();
      }
    }

    const [after] = await this.ctx.db
      .update(securityIncidents)
      .set(patch)
      .where(eq(securityIncidents.id, id))
      .returning();
    const changes: string[] = [];
    if (patch.isNis2Significant !== undefined && patch.isNis2Significant !== before.isNis2Significant)
      changes.push(
        patch.isNis2Significant
          ? 'classificado como significativo (NIS2)'
          : 'deixou de ser significativo (NIS2)',
      );
    if (patch.gdprRiskLevel !== undefined && patch.gdprRiskLevel !== before.gdprRiskLevel)
      changes.push(`risco RGPD: ${patch.gdprRiskLevel ?? '—'}`);
    if (patch.isDoraMajor !== undefined && patch.isDoraMajor !== before.isDoraMajor)
      changes.push(
        patch.isDoraMajor
          ? 'classificado como incidente de caráter severo (DORA)'
          : 'deixou de ser incidente severo (DORA)',
      );
    if (patch.severity && patch.severity !== before.severity)
      changes.push(`severidade ${before.severity} → ${patch.severity}`);
    await this.timeline(
      orgId,
      id,
      'STATUS_CHANGE',
      `Triagem${changes.length ? `: ${changes.join('; ')}` : ' atualizada'}`,
      {
        event: 'TRIAGE',
        criteria: input.criteria ?? null,
      },
    );
    await this.sync(orgId, after!);
    await this.escalate(orgId, after!);
    await this.audit.record({
      action: 'INCIDENT_TRIAGE',
      entityType: 'security_incident',
      entityId: id,
      before,
      after,
    });
    return this.get(orgId, id);
  }

  async update(orgId: string, id: string, input: z.infer<typeof UpdateIncidentSchema>) {
    this.assertManageAny();
    const before = await this.load(orgId, id);
    if (before.status === 'CLOSED') throw new ConflictException('Incidente encerrado');
    const patch: Partial<Incident> = {};
    if (input.title) patch.title = input.title;
    if (input.description) patch.description = input.description;
    if (input.impactEndedAt !== undefined) {
      if (input.impactEndedAt && new Date(input.impactEndedAt) < new Date(before.detectedAt))
        throw new BadRequestException('O fim do impacto não pode anteceder a deteção');
      patch.impactEndedAt = input.impactEndedAt ? new Date(input.impactEndedAt).toISOString() : null;
    }
    if (input.status && input.status !== before.status) {
      if (input.status === 'CLOSED') {
        const pending = (await this.submissions(id)).filter((s) => !s.submittedAt);
        if (pending.length)
          throw new ConflictException(
            `Há comunicações regulatórias por submeter: ${pending.map((p) => p.stage).join(', ')}`,
          );
        if (before.status !== 'RESOLVED')
          throw new ConflictException('Só um incidente resolvido pode ser encerrado');
      }
      if (input.status === 'RESOLVED' && !before.resolvedAt) patch.resolvedAt = new Date().toISOString();
      if (
        (input.status === 'RESOLVED' || input.status === 'CLOSED') &&
        !before.impactEndedAt &&
        patch.impactEndedAt === undefined
      )
        patch.impactEndedAt = new Date().toISOString();
      patch.status = input.status;
    }
    if (Object.keys(patch).length === 0) return this.get(orgId, id);
    const [after] = await this.ctx.db
      .update(securityIncidents)
      .set(patch)
      .where(eq(securityIncidents.id, id))
      .returning();
    if (patch.status)
      await this.timeline(orgId, id, 'STATUS_CHANGE', `Estado: ${before.status} → ${patch.status}`, {
        event: 'STATUS',
        from: before.status,
        to: patch.status,
      });
    if (patch.impactEndedAt && !before.impactEndedAt)
      await this.timeline(orgId, id, 'STATUS_CHANGE', 'Fim do impacto significativo registado', {
        event: 'IMPACT_ENDED',
      });
    await this.sync(orgId, after!);
    await this.audit.record({
      action: 'INCIDENT_UPDATE',
      entityType: 'security_incident',
      entityId: id,
      before,
      after,
    });
    return this.get(orgId, id);
  }

  async addTimeline(orgId: string, id: string, input: z.infer<typeof TimelineSchema>) {
    if (!can(this.roles, 'incidents.manage', 'write') && !can(this.roles, 'breaches.manage', 'write'))
      throw new ForbiddenException('Sem permissão para esta ação');
    const inc = await this.load(orgId, id);
    if (inc.status === 'CLOSED') throw new ConflictException('Incidente encerrado');
    const entry = await this.timeline(orgId, id, input.entryType, input.content, null);
    await this.audit.record({
      action: 'INCIDENT_TIMELINE',
      entityType: 'security_incident',
      entityId: id,
      after: entry,
    });
    return entry;
  }

  /**
   * Aviso de atraso (DORA, Reg. Delegado (UE) 2025/301, art. 5.º, n.º 4): a entidade informa a autoridade, sem demora
   * injustificada e o mais tardar até ao termo do prazo, de que não conseguirá cumprir uma comunicação. O aviso é
   * registado (imutável); a comunicação em si continua a ser submetida depois, com a justificação do atraso.
   */
  async addDelayNotice(orgId: string, id: string, input: z.infer<typeof DelayNoticeSchema>) {
    if (!this.manageNis2()) throw new ForbiddenException('Os avisos DORA exigem gestão de incidentes');
    const inc = await this.load(orgId, id);
    if (inc.status === 'CLOSED') throw new ConflictException('Incidente encerrado');
    const facts = await this.facts(orgId, inc);
    if (!facts.doraApplies)
      throw new BadRequestException('O aviso de atraso aplica-se a incidentes severos DORA');
    const sub = (await this.submissions(id)).find((x) => x.stage === input.stage && !x.submittedAt);
    if (!sub?.dueAt) throw new BadRequestException('Não há prazo em curso para esta comunicação');
    const informedAt = input.informedAt ? new Date(input.informedAt) : new Date();
    if (informedAt > new Date(Date.now() + 5 * 60_000))
      throw new BadRequestException('A data do aviso não pode ser futura');
    if (input.expectedSubmissionAt && new Date(input.expectedSubmissionAt) < informedAt)
      throw new BadRequestException('A data prevista de submissão não pode anteceder o aviso');
    const [row] = await this.ctx.db
      .insert(incidentDelayNotices)
      .values({
        incidentId: id,
        organizationId: orgId,
        regime: 'DORA',
        stage: input.stage,
        recipient: sub.recipient,
        dueAt: sub.dueAt,
        informedAt: informedAt.toISOString(),
        reason: input.reason,
        externalReference: input.externalReference ?? null,
        expectedSubmissionAt: input.expectedSubmissionAt
          ? new Date(input.expectedSubmissionAt).toISOString()
          : null,
        createdBy: this.ctx.user.id,
      })
      .returning();
    const afterDeadline = informedAt > new Date(sub.dueAt);
    await this.timeline(
      orgId,
      id,
      'REGULATORY_SUBMISSION',
      `Aviso de atraso (${input.stage}) a ${sub.recipient}${afterDeadline ? ' — depois do termo do prazo' : ''}`,
      { event: 'DELAY_NOTICE', stage: input.stage, noticeId: row!.id, afterDeadline },
    );
    await this.audit.record({
      action: 'INCIDENT_DELAY_NOTICE',
      entityType: 'incident_delay_notice',
      entityId: row!.id,
      after: row,
    });
    return { ...row!, afterDeadline };
  }

  /** Regista uma comunicação regulatória (imutável depois de submetida — trigger protect_incident_submissions). */
  async submit(orgId: string, id: string, stage: Stage, input: z.infer<typeof SubmissionSchema>) {
    const regime = regimeOf(stage);
    if (regime === 'GDPR' ? !this.manageGdpr() : !this.manageNis2())
      throw new ForbiddenException(
        regime === 'GDPR'
          ? 'Comunicações RGPD exigem gestão de violações'
          : `Comunicações ${regime} exigem gestão de incidentes`,
      );
    const inc = await this.load(orgId, id);
    const facts = await this.facts(orgId, inc);
    const subs = await this.submissions(id);
    const submittedAt = input.submittedAt ? new Date(input.submittedAt) : new Date();
    if (submittedAt > new Date(Date.now() + 5 * 60_000))
      throw new BadRequestException('A data de submissão não pode ser futura');

    let row: Submission | undefined;
    if (REPEATABLE.includes(stage)) {
      const applicable =
        regime === 'DORA'
          ? !!facts.doraApplies
          : regime === 'NIS2'
            ? nis2Applies(facts) && !facts.doraApplies
            : facts.isPersonalDataBreach;
      if (!applicable) throw new BadRequestException('Esta comunicação não se aplica ao incidente');
      // Etapa planeada ainda por submeter (ex.: 1.º relatório intercalar DORA): é ela que se preenche.
      row = subs.find((x) => x.stage === stage && !x.submittedAt);
    } else {
      const existing = subs.filter((s) => s.stage === stage);
      if (existing.some((s) => s.submittedAt))
        throw new ConflictException('Esta comunicação já foi submetida');
      row = existing[0];
      if (!row)
        throw new BadRequestException(
          'Esta comunicação não está prevista para o incidente (rever a triagem)',
        );
      if ((stage === 'FINAL_REPORT' || stage === 'DORA_FINAL') && !row.dueAt)
        throw new ConflictException(
          'O relatório final só pode ser submetido depois da comunicação de que depende (fim do impacto, notificação ou resolução)',
        );
    }
    const late = !!row?.dueAt && submittedAt > new Date(row.dueAt);
    if (late && !input.delayJustification?.trim())
      throw new BadRequestException(
        stage === 'SA_NOTIFICATION'
          ? 'Notificação tardia à CNPD: indicar os motivos do atraso (RGPD, Art. 33.º, n.º 1)'
          : 'Submissão fora de prazo: indicar a justificação do atraso',
      );

    const hash = sha256(
      canonicalJson({ stage, payload: input.payload, externalReference: input.externalReference ?? null }),
    );
    const values = {
      submittedAt: submittedAt.toISOString(),
      submittedBy: this.ctx.user.id,
      payload: input.payload,
      sha256Hash: hash,
      externalReference: input.externalReference ?? null,
      delayJustification: input.delayJustification ?? null,
    };
    const [saved] = row
      ? await this.ctx.db
          .update(incidentSubmissions)
          .set(values)
          .where(eq(incidentSubmissions.id, row.id))
          .returning()
      : await this.ctx.db
          .insert(incidentSubmissions)
          .values({
            incidentId: id,
            organizationId: orgId,
            regime,
            stage,
            recipient:
              regime === 'DORA' ? doraRecipient(facts.doraAuthority) : regime === 'NIS2' ? 'CNCS' : 'CNPD',
            dueAt: null,
            ...values,
          })
          .returning();
    await this.timeline(
      orgId,
      id,
      'REGULATORY_SUBMISSION',
      `Comunicação ${stage} submetida a ${saved!.recipient}`,
      {
        event: 'SUBMITTED',
        stage,
        regime,
        submissionId: saved!.id,
        sha256: hash,
        late,
      },
    );
    await this.sync(orgId, await this.load(orgId, id));
    await this.audit.record({
      action: 'INCIDENT_SUBMISSION',
      entityType: 'incident_submission',
      entityId: saved!.id,
      after: saved,
    });
    return saved;
  }

  /** Dossiê regulatório (JSON) com hash do conteúdo, para arquivo e para a auditoria. */
  async dossier(orgId: string, id: string) {
    const detail = await this.get(orgId, id);
    const [org] = await this.ctx.db
      .select({
        name: organizations.name,
        taxId: organizations.taxId,
        sector: organizations.sector,
        nis2Classification: organizations.nis2Classification,
        cyberOfficerUserId: organizations.cyberOfficerUserId,
        contactPoint: organizations.contactPoint,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    const body = {
      generatedAt: new Date().toISOString(),
      organization: org ?? null,
      incident: { ...detail, submissions: undefined, timeline: undefined, can: undefined },
      submissions: detail.submissions,
      timeline: detail.timeline,
    };
    await this.audit.record({
      action: 'INCIDENT_DOSSIER_EXPORT',
      entityType: 'security_incident',
      entityId: id,
    });
    return { ...body, sha256: sha256(canonicalJson(body)) };
  }

  // --- Internos --------------------------------------------------------------

  private async load(orgId: string, id: string): Promise<Incident> {
    const [inc] = await this.ctx.db
      .select()
      .from(securityIncidents)
      .where(and(eq(securityIncidents.id, id), eq(securityIncidents.organizationId, orgId)));
    if (!inc) throw new NotFoundException('Incidente não encontrado');
    return inc;
  }

  private submissions(id: string) {
    return this.ctx.db
      .select()
      .from(incidentSubmissions)
      .where(eq(incidentSubmissions.incidentId, id))
      .orderBy(
        asc(sql`coalesce(${incidentSubmissions.dueAt}, ${incidentSubmissions.submittedAt}, 'infinity')`),
        asc(incidentSubmissions.createdAt),
      );
  }

  private async facts(orgId: string, inc: Incident): Promise<IncidentFacts> {
    const [org] = await this.ctx.db
      .select({
        classification: organizations.nis2Classification,
        profile: organizations.regulatoryProfile,
        doraType: organizations.doraEntityType,
        doraAuthority: organizations.doraAuthority,
        doraNoWeekendDerogation: organizations.doraNoWeekendDerogation,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    const [scoping] = await this.ctx.db
      .select({ basis: nis2ScopingAssessments.sizeIndependentBasis })
      .from(nis2ScopingAssessments)
      .where(eq(nis2ScopingAssessments.organizationId, orgId))
      .orderBy(desc(nis2ScopingAssessments.createdAt))
      .limit(1);
    const subs = await this.submissions(inc.id);
    const submitted: Partial<Record<Stage, Date>> = {};
    const latestSubmitted: Partial<Record<Stage, Date>> = {};
    for (const s of subs) {
      if (!s.submittedAt) continue;
      const st = s.stage as Stage;
      const at = new Date(s.submittedAt);
      if (!submitted[st] || at < submitted[st]!) submitted[st] = at;
      if (!latestSubmitted[st] || at > latestSubmitted[st]!) latestSubmitted[st] = at;
    }
    return {
      profile: org?.profile === 'EU' ? 'EU' : 'PT',
      classification: org?.classification ?? null,
      trustServiceProvider: !!scoping?.basis && TSP_BASES.includes(scoping.basis),
      isNis2Significant: inc.isNis2Significant,
      isPersonalDataBreach: inc.isPersonalDataBreach,
      gdprRiskLevel: (inc.gdprRiskLevel as IncidentFacts['gdprRiskLevel']) ?? null,
      gdprRole: inc.gdprRole === 'PROCESSOR' ? 'PROCESSOR' : 'CONTROLLER',
      detectedAt: new Date(inc.detectedAt),
      weeklyReportsRequestedAt: dt(inc.weeklyReportsRequestedAt),
      awareAt: dt(inc.awareAt),
      impactEndedAt: dt(inc.impactEndedAt),
      resolvedAt: dt(inc.resolvedAt),
      submitted,
      latestSubmitted,
      doraEntity: org?.doraType === 'FINANCIAL_ENTITY',
      doraApplies: org?.doraType === 'FINANCIAL_ENTITY' && inc.isDoraMajor,
      doraAuthority: (org?.doraAuthority as DoraAuthority | null) ?? null,
      doraNoWeekendDerogation: org?.doraNoWeekendDerogation ?? false,
      doraClassifiedAt: dt(inc.doraClassifiedAt),
    };
  }

  /** Alinha as comunicações pendentes com o plano atual e atualiza os campos de prazo em cache no incidente. */
  private async sync(orgId: string, inc: Incident) {
    const facts = await this.facts(orgId, inc);
    const planned = plan(facts);
    const subs = await this.submissions(inc.id);
    for (const p of planned) {
      const existing = subs.find((s) => s.stage === p.stage);
      const due = iso(p.dueAt);
      if (!existing) {
        await this.ctx.db.insert(incidentSubmissions).values({
          incidentId: inc.id,
          organizationId: orgId,
          regime: p.regime,
          stage: p.stage,
          recipient: p.recipient,
          dueAt: due,
          payload: {},
        });
      } else if (
        !existing.submittedAt &&
        (iso(dt(existing.dueAt)) !== due || existing.recipient !== p.recipient)
      ) {
        await this.ctx.db
          .update(incidentSubmissions)
          .set({ dueAt: due, recipient: p.recipient })
          .where(eq(incidentSubmissions.id, existing.id));
      }
    }
    const plannedStages = new Set(planned.map((p) => p.stage));
    const stale = subs.filter((s) => !s.submittedAt && !plannedStages.has(s.stage as Stage));
    if (stale.length)
      await this.ctx.db.delete(incidentSubmissions).where(
        inArray(
          incidentSubmissions.id,
          stale.map((s) => s.id),
        ),
      );

    const fresh = await this.submissions(inc.id);
    const pick = (stage: Stage) => fresh.find((s) => s.stage === stage);
    const ew = pick('EARLY_WARNING');
    const nt = pick('NOTIFICATION');
    const fr = pick('FINAL_REPORT');
    await this.ctx.db
      .update(securityIncidents)
      .set({
        earlyWarningDueAt: ew?.dueAt ?? null,
        earlyWarningSubmittedAt: ew?.submittedAt ?? null,
        notificationDueAt: nt?.dueAt ?? null,
        notificationSubmittedAt: nt?.submittedAt ?? null,
        finalReportDueAt: fr?.dueAt ?? null,
        finalReportSubmittedAt: fr?.submittedAt ?? null,
      })
      .where(eq(securityIncidents.id, inc.id));
  }

  private async timeline(
    orgId: string,
    incidentId: string,
    entryType: string,
    content: string,
    metadata: Record<string, unknown> | null,
  ) {
    const [row] = await this.ctx.db
      .insert(incidentTimelineEntries)
      .values({
        organizationId: orgId,
        incidentId,
        entryType,
        content,
        metadata,
        createdBy: this.ctx.user.id,
      })
      .returning();
    return row!;
  }

  private async hasSubmitted(incidentId: string, stages: string[]) {
    const [r] = await this.ctx.db
      .select({ id: incidentSubmissions.id })
      .from(incidentSubmissions)
      .where(
        and(
          eq(incidentSubmissions.incidentId, incidentId),
          inArray(incidentSubmissions.stage, stages),
          sql`${incidentSubmissions.submittedAt} is not null`,
        ),
      )
      .limit(1);
    return !!r;
  }

  private async hasEvent(incidentId: string, event: string) {
    const [r] = await this.ctx.db
      .select({ id: incidentTimelineEntries.id })
      .from(incidentTimelineEntries)
      .where(
        and(
          eq(incidentTimelineEntries.incidentId, incidentId),
          sql`${incidentTimelineEntries.metadata}->>'event' = ${event}`,
        ),
      )
      .limit(1);
    return !!r;
  }

  private async notify(
    orgId: string,
    roles: string[],
    ancestors: boolean,
    title: string,
    link: string,
  ): Promise<number> {
    const r = await this.ctx.db.execute(
      sql`SELECT app_notify_roles(${orgId}::uuid, ${`{${roles.join(',')}}`}::text[], ${ancestors}, 'INCIDENT', ${title}, ${link}) AS n`,
    );
    return Number((r.rows[0] as { n: number } | undefined)?.n ?? 0);
  }

  /** Escalonamento (secção 4.5): crítico ou significativo → CISO/Admin da Holding; violação de dados → DPO. Uma vez. */
  private async escalate(orgId: string, inc: Incident) {
    const link = `/incidents?id=${inc.id}`;
    if (
      (inc.severity === 'CRITICAL' || inc.isNis2Significant || inc.isDoraMajor) &&
      !(await this.hasEvent(inc.id, 'ESCALATED'))
    ) {
      const n = await this.notify(
        orgId,
        ['HOLDING_CISO', 'HOLDING_ADMIN', 'SUBSIDIARY_CISO', 'INCIDENT_RESPONDER'],
        true,
        `Incidente ${inc.isDoraMajor ? 'severo (DORA)' : inc.isNis2Significant ? 'significativo' : 'crítico'}: ${inc.title}`,
        link,
      );
      await this.timeline(
        orgId,
        inc.id,
        'STATUS_CHANGE',
        `Escalado à gestão de segurança do grupo (${n} destinatário(s))`,
        {
          event: 'ESCALATED',
          recipients: n,
        },
      );
    }
    if (inc.isPersonalDataBreach && !(await this.hasEvent(inc.id, 'DPO_NOTIFIED'))) {
      const n = await this.notify(
        orgId,
        ['DPO'],
        true,
        `Possível violação de dados pessoais: ${inc.title}`,
        link,
      );
      await this.timeline(orgId, inc.id, 'STATUS_CHANGE', `DPO notificado (${n} destinatário(s))`, {
        event: 'DPO_NOTIFIED',
        recipients: n,
      });
    }
  }
}
