import { createHash } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { organizationControls, organizations, soaSnapshots, users } from '../../db/generated/schema';
import { CatalogService } from '../frameworks/catalog.service';
import { FrameworksService } from '../frameworks/frameworks.service';
import { effectiveStatus } from '../frameworks/scoring';
import { hasScope } from '../rbac/permissions';
import type { SoaApplicabilitySchema } from './risks.schemas';

const THEMES: Record<string, string> = {
  'A.5': 'Organizacionais',
  'A.6': 'Pessoas',
  'A.7': 'Físicos',
  'A.8': 'Tecnológicos',
};

/** JSON canónico (chaves ordenadas), para que o hash não dependa da ordem em que o jsonb devolve as chaves. */
export function canonicalJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

export const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * Declaração de Aplicabilidade (ISO/IEC 27001:2022, 6.1.3 d): os 93 controlos do Anexo A com a aplicabilidade,
 * justificação e estado; publicação em snapshots imutáveis (trigger + sem UPDATE/DELETE) com SHA-256.
 */
@Injectable()
export class SoaService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    private readonly catalog: CatalogService,
    private readonly frameworks: FrameworksService,
  ) {}

  async current(orgId: string) {
    const pivot = await this.catalog.pivot();
    const scope = await this.frameworks.scopeRow(orgId, pivot.code);
    if (!scope) throw new BadRequestException('A ISO/IEC 27001 não está no âmbito da entidade');
    const state = (await this.frameworks.loadState([orgId])).get(orgId) ?? new Map();
    const locked = await this.nis2Locked(orgId);
    const exceptions = await this.ctx.db.execute<{ organization_control_id: string; n: number }>(
      sql`select organization_control_id, count(*)::int as n from control_exceptions
           where organization_id = ${orgId} and status = 'APPROVED' and expires_at >= current_date
           group by organization_control_id`,
    );
    const exc = new Map(exceptions.rows.map((r) => [r.organization_control_id, Number(r.n)]));

    const controls = pivot.requirements
      .filter((r) => r.code.startsWith('A.'))
      .map((r) => {
        const s = state.get(r.id);
        return {
          controlId: r.id,
          organizationControlId: s?.id ?? null,
          code: r.code,
          title: r.title,
          theme: THEMES[r.code.split('.').slice(0, 2).join('.')] ?? r.domain,
          isApplicable: s?.isApplicable ?? true,
          justification: s?.justification ?? null,
          status: effectiveStatus(s),
          scopeOrigin: s?.scopeOrigin ?? null,
          nis2Required: locked.has(r.id),
          activeExceptions: s ? (exc.get(s.id) ?? 0) : 0,
        };
      });
    const [latest] = await this.ctx.db
      .select({ versionLabel: soaSnapshots.versionLabel, approvedAt: soaSnapshots.approvedAt })
      .from(soaSnapshots)
      .where(eq(soaSnapshots.organizationId, orgId))
      .orderBy(desc(soaSnapshots.createdAt))
      .limit(1);
    const applicable = controls.filter((c) => c.isApplicable);
    return {
      framework: { code: pivot.code, name: pivot.name, version: pivot.version },
      latestSnapshot: latest ?? null,
      summary: {
        total: controls.length,
        applicable: applicable.length,
        excluded: controls.length - applicable.length,
        implemented: applicable.filter((c) => c.status === 'IMPLEMENTED').length,
        missingJustification: controls.filter((c) => !c.isApplicable && !c.justification).length,
      },
      controls,
    };
  }

  /**
   * Aplicabilidade de um controlo do Anexo A (organizationControlId). A exclusão exige justificação, não é
   * permitida a controlos exigidos por um requisito NIS2 em âmbito (mapeamento FULL/PARTIAL) e, nos controlos
   * impostos pela Holding, exige o âmbito de grupo.
   */
  async setApplicability(orgId: string, orgControlId: string, input: z.infer<typeof SoaApplicabilitySchema>) {
    const [before] = await this.ctx.db
      .select()
      .from(organizationControls)
      .where(and(eq(organizationControls.id, orgControlId), eq(organizationControls.organizationId, orgId)));
    if (!before) throw new NotFoundException('Controlo não encontrado');
    const ctl = await this.catalog.control(before.controlId);
    const pivot = await this.catalog.pivot();
    if (!ctl || ctl.frameworkCode !== pivot.code || !ctl.code.startsWith('A.')) {
      throw new BadRequestException('A SoA abrange apenas os controlos do Anexo A');
    }
    if (!input.isApplicable) {
      if ((await this.nis2Locked(orgId)).has(before.controlId)) {
        throw new ConflictException(
          'Controlo exigido por um requisito NIS2 em âmbito: não pode ser excluído da SoA',
        );
      }
      if (
        before.scopeOrigin === 'MANDATORY_GROUP' &&
        !hasScope(this.ctx.tenant.roles, 'frameworks.scope', 'GROUP')
      ) {
        throw new ForbiddenException('Controlo imposto pela Holding: só o âmbito de grupo o pode excluir');
      }
    }
    const [after] = await this.ctx.db
      .update(organizationControls)
      .set({
        isApplicable: input.isApplicable,
        justification: input.justification ?? (input.isApplicable ? before.justification : null),
        updatedAt: sql`now()` as unknown as string,
      })
      .where(eq(organizationControls.id, orgControlId))
      .returning();
    await this.audit.record({
      action: 'SOA_APPLICABILITY_UPDATED',
      entityType: 'organization_control',
      entityId: orgControlId,
      before,
      after,
    });
    return after;
  }

  /** Publica a SoA atual num snapshot imutável vN (aprovação local com MFA recente). */
  async publish(orgId: string) {
    const soa = await this.current(orgId);
    if (soa.summary.missingJustification) {
      throw new BadRequestException(
        `Há ${soa.summary.missingJustification} controlos excluídos sem justificação`,
      );
    }
    const [org] = await this.ctx.db
      .select({ name: organizations.name })
      .from(organizations)
      .where(eq(organizations.id, orgId));
    const [me] = await this.ctx.db
      .select({ fullName: users.fullName })
      .from(users)
      .where(eq(users.id, this.ctx.user.id));
    const [{ n }] = (
      await this.ctx.db.execute<{ n: number }>(
        sql`select count(*)::int as n from soa_snapshots where organization_id = ${orgId}`,
      )
    ).rows as [{ n: number }];
    const versionLabel = `v${Number(n) + 1}`;
    const approvedAt = new Date().toISOString();
    const data = {
      organization: { id: orgId, name: org?.name ?? null },
      framework: soa.framework,
      versionLabel,
      approvedBy: { id: this.ctx.user.id, name: me?.fullName ?? null },
      approvedAt,
      summary: soa.summary,
      controls: soa.controls.map((c) => ({
        code: c.code,
        title: c.title,
        theme: c.theme,
        isApplicable: c.isApplicable,
        justification: c.justification,
        status: c.status,
        scopeOrigin: c.scopeOrigin,
        nis2Required: c.nis2Required,
        activeExceptions: c.activeExceptions,
      })),
    };
    const hash = sha256(canonicalJson(data));
    const [row] = await this.ctx.db
      .insert(soaSnapshots)
      .values({
        organizationId: orgId,
        versionLabel,
        snapshotData: data,
        approvedBy: this.ctx.user.id,
        approvedAt,
        sha256Hash: hash,
      })
      .returning({
        id: soaSnapshots.id,
        versionLabel: soaSnapshots.versionLabel,
        sha256Hash: soaSnapshots.sha256Hash,
        approvedAt: soaSnapshots.approvedAt,
      });
    await this.audit.record({
      action: 'SOA_PUBLISHED',
      entityType: 'soa_snapshot',
      entityId: row!.id,
      after: { versionLabel, sha256Hash: hash, summary: soa.summary },
    });
    return row;
  }

  async snapshots(orgId: string) {
    return this.ctx.db
      .select({
        id: soaSnapshots.id,
        versionLabel: soaSnapshots.versionLabel,
        approvedAt: soaSnapshots.approvedAt,
        approvedByName: users.fullName,
        sha256Hash: soaSnapshots.sha256Hash,
        summary: sql<unknown>`${soaSnapshots.snapshotData} -> 'summary'`,
        createdAt: soaSnapshots.createdAt,
      })
      .from(soaSnapshots)
      .leftJoin(users, eq(users.id, soaSnapshots.approvedBy))
      .where(eq(soaSnapshots.organizationId, orgId))
      .orderBy(desc(soaSnapshots.createdAt));
  }

  /** Snapshot completo, com verificação de integridade (o hash é recalculado sobre os dados guardados). */
  async snapshot(orgId: string, id: string) {
    const [row] = await this.ctx.db
      .select()
      .from(soaSnapshots)
      .where(and(eq(soaSnapshots.id, id), eq(soaSnapshots.organizationId, orgId)));
    if (!row) throw new NotFoundException('Snapshot não encontrado');
    return { ...row, integrityVerified: sha256(canonicalJson(row.snapshotData)) === row.sha256Hash };
  }

  async exportCsv(orgId: string, id: string): Promise<{ filename: string; body: string }> {
    const s = await this.snapshot(orgId, id);
    const data = s.snapshotData as { controls: Record<string, unknown>[]; organization: { name: string } };
    const header = [
      'Código',
      'Controlo',
      'Tema',
      'Aplicável',
      'Justificação',
      'Estado',
      'Origem',
      'Exigido NIS2',
      'Exceções ativas',
    ];
    const lines = data.controls.map((c) =>
      [
        c.code,
        c.title,
        c.theme,
        c.isApplicable ? 'Sim' : 'Não',
        c.justification,
        c.status,
        c.scopeOrigin,
        c.nis2Required ? 'Sim' : 'Não',
        c.activeExceptions,
      ]
        .map(csvCell)
        .join(';'),
    );
    const meta = `# SoA ${s.versionLabel} — ${data.organization.name} — aprovada em ${s.approvedAt} — SHA-256 ${s.sha256Hash}`;
    return {
      filename: `soa-${s.versionLabel}.csv`,
      body: `﻿${meta}\r\n${header.join(';')}\r\n${lines.join('\r\n')}\r\n`,
    };
  }

  /** Controlos ISO alvo de mapeamentos FULL/PARTIAL de requisitos NIS2, quando a NIS2 está em âmbito. */
  private async nis2Locked(orgId: string): Promise<Set<string>> {
    const out = new Set<string>();
    const nis2 = (await this.catalog.frameworks()).find((f) => f.code === 'NIS2');
    if (!nis2 || !(await this.frameworks.scopeRow(orgId, nis2.code))) return out;
    for (const list of nis2.mappings.values()) {
      for (const m of list) if (m.strength !== 'RELATED') out.add(m.targetId);
    }
    return out;
  }
}
