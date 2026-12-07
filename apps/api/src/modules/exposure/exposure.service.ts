import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { sql, type SQL } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { sha256Buffer } from '../../common/storage/storage';
import { ROOT_DB } from '../../db/db.module';
import type { Db } from '../../db/types';
import { ratingFor } from '../reporting/engine';
import { can, canManage, scopesFor } from '../rbac/permissions';
import type {
  AssetQuerySchema,
  AssetSchema,
  ConnectorSchema,
  FindingQuerySchema,
  RatingQuerySchema,
  UpdateAssetSchema,
  UpdateConnectorSchema,
  UpdateFindingSchema,
} from './exposure.schemas';
import { FindingsWebhookSchema } from './exposure.schemas';
import { challengeRecord, hostOf, verifyOwnership, type NetDeps } from './passive-checks';
import {
  computeRating,
  FACTORS,
  factorsForAsset,
  SEVERITIES,
  type Factor,
  type OpenFinding,
  type Severity,
} from './rating';

type I<T extends z.ZodType> = z.infer<T>;

export const NET_DEPS = Symbol('NET_DEPS');

/** Token de conector: prefixo identificável (vcf_) e 32 bytes aleatórios; guarda-se só o SHA-256. */
function newToken() {
  const token = `vcf_${randomBytes(32).toString('base64url')}`;
  return { token, hash: sha256Buffer(Buffer.from(token, 'utf8')), prefix: token.slice(0, 12) };
}

/**
 * Superfície de ataque externa e rating de segurança (secção 4.12).
 * Só ativos com controlo do domínio provado (DNS TXT) são verificados; varrimentos ativos (rede) só chegam por
 * conectores e exigem a autorização escrita registada no ativo.
 */
@Injectable()
export class ExposureService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    @Inject(ROOT_DB) private readonly rootDb: Db,
    @Inject(NET_DEPS) private readonly net: NetDeps,
  ) {}

  private get roles() {
    return this.ctx.tenant.roles;
  }
  private get db() {
    return this.ctx.db;
  }
  private async q<T>(query: SQL): Promise<T[]> {
    return (await this.db.execute(query)).rows as T[];
  }
  private assertRead() {
    if (!can(this.roles, 'exposure.manage', 'read'))
      throw new ForbiddenException('Sem acesso à superfície de ataque');
  }
  private assertManage() {
    if (!canManage(this.roles, 'exposure.manage'))
      throw new ForbiddenException('Sem permissão para gerir a superfície de ataque');
  }

  // ---------------------------------------------------------------------------
  // Ativos externos
  // ---------------------------------------------------------------------------

  async assets(orgId: string, q: I<typeof AssetQuerySchema>) {
    this.assertRead();
    const filter = q.vendorId
      ? sql`and a.vendor_id = ${q.vendorId}`
      : q.includeVendors
        ? sql``
        : sql`and a.vendor_id is null`;
    return this.q<Record<string, unknown>>(
      sql`select a.id, a.asset_type as "assetType", a.value, a.vendor_id as "vendorId", v.name as "vendorName",
                 a.ownership_verified_at as "ownershipVerifiedAt", a.active_scan_authorized as "activeScanAuthorized",
                 a.authorization_evidence_id as "authorizationEvidenceId", a.is_active as "isActive", a.notes,
                 a.last_scan_at as "lastScanAt", a.last_scan_error as "lastScanError", a.created_at as "createdAt",
                 a.verification_token as "verificationToken",
                 (select count(*)::int from security_findings s where s.external_asset_id = a.id and s.status = 'OPEN') as "openFindings"
            from external_assets a left join vendors v on v.id = a.vendor_id
           where a.organization_id = ${orgId} ${filter}
           order by a.vendor_id nulls first, a.value`,
    ).then((rows) =>
      rows.map((r) => {
        const host = hostOf(r.assetType as string, r.value as string);
        return {
          ...r,
          challenge:
            host && r.verificationToken && !r.vendorId
              ? challengeRecord(host, r.verificationToken as string)
              : null,
          verificationToken: undefined,
        };
      }),
    );
  }

  private async loadAsset(orgId: string, id: string) {
    const [a] = await this.q<{
      id: string;
      asset_type: string;
      value: string;
      vendor_id: string | null;
      ownership_verified_at: string | null;
      verification_token: string | null;
      active_scan_authorized: boolean;
      authorization_evidence_id: string | null;
      is_active: boolean;
      notes: string | null;
    }>(sql`select * from external_assets where id = ${id} and organization_id = ${orgId}`);
    if (!a) throw new NotFoundException('Ativo externo não encontrado');
    return a;
  }

  private async checkEvidence(orgId: string, id: string | null | undefined) {
    if (!id) return;
    const [e] = await this.q<{ id: string }>(
      sql`select id from evidences where id = ${id} and organization_id = ${orgId}`,
    );
    if (!e) throw new BadRequestException('Evidência de autorização não encontrada nesta organização');
  }

  async createAsset(orgId: string, b: I<typeof AssetSchema>) {
    this.assertManage();
    if (b.vendorId) {
      const [v] = await this.q<{ id: string }>(
        sql`select id from vendors where id = ${b.vendorId} and organization_id = ${orgId}`,
      );
      if (!v) throw new BadRequestException('Fornecedor não encontrado nesta organização');
    }
    await this.checkEvidence(orgId, b.authorizationEvidenceId);
    const token = b.vendorId || b.assetType === 'IP' ? null : randomBytes(18).toString('base64url');
    try {
      const [row] = await this.q<{ id: string }>(
        sql`insert into external_assets (organization_id, vendor_id, asset_type, value, active_scan_authorized,
                                         authorization_evidence_id, is_active, notes, verification_token, created_by)
            values (${orgId}, ${b.vendorId}, ${b.assetType}, ${b.value}, ${b.activeScanAuthorized},
                    ${b.authorizationEvidenceId}, ${b.isActive}, ${b.notes}, ${token}, ${this.ctx.user.id})
            returning id`,
      );
      await this.audit.record({
        action: 'EXTERNAL_ASSET_CREATE',
        entityType: 'external_assets',
        entityId: row!.id,
        after: b,
      });
      const host = hostOf(b.assetType, b.value);
      return { id: row!.id, challenge: host && token ? challengeRecord(host, token) : null };
    } catch (err) {
      if ((err as { code?: string }).code === '23505') throw new ConflictException('Ativo já registado');
      throw err;
    }
  }

  async updateAsset(orgId: string, id: string, b: I<typeof UpdateAssetSchema>) {
    this.assertManage();
    const cur = await this.loadAsset(orgId, id);
    const evidence =
      b.authorizationEvidenceId !== undefined ? b.authorizationEvidenceId : cur.authorization_evidence_id;
    const active = b.activeScanAuthorized ?? cur.active_scan_authorized;
    if (active && !evidence)
      throw new BadRequestException(
        'Varrimentos ativos exigem a autorização escrita registada como evidência',
      );
    await this.checkEvidence(orgId, evidence);
    await this.db.execute(
      sql`update external_assets set
            notes = ${b.notes !== undefined ? b.notes : cur.notes},
            active_scan_authorized = ${active}, authorization_evidence_id = ${evidence},
            is_active = ${b.isActive ?? cur.is_active}
          where id = ${id}`,
    );
    await this.audit.record({
      action: 'EXTERNAL_ASSET_UPDATE',
      entityType: 'external_assets',
      entityId: id,
      before: cur,
      after: b,
    });
    return { id };
  }

  async removeAsset(orgId: string, id: string) {
    this.assertManage();
    const cur = await this.loadAsset(orgId, id);
    await this.db.execute(sql`delete from external_assets where id = ${id}`);
    await this.audit.record({
      action: 'EXTERNAL_ASSET_DELETE',
      entityType: 'external_assets',
      entityId: id,
      before: cur,
    });
  }

  /** Prova de controlo: registo TXT _vciso-challenge.<host> = vciso-verify=<token>; IP: autorização escrita. */
  async verifyAsset(orgId: string, id: string) {
    this.assertManage();
    const a = await this.loadAsset(orgId, id);
    if (a.vendor_id) throw new BadRequestException('Os ativos de fornecedores só têm verificações passivas');
    if (a.ownership_verified_at) return { verified: true, at: a.ownership_verified_at };
    if (a.asset_type === 'IP') {
      if (!a.authorization_evidence_id)
        throw new UnprocessableEntityException('Registe a evidência que prova o controlo do endereço IP');
    } else {
      const host = hostOf(a.asset_type, a.value)!;
      let ok = false;
      try {
        ok = await verifyOwnership(host, a.verification_token ?? '', this.net);
      } catch (err) {
        throw new UnprocessableEntityException(`Falha na consulta DNS: ${(err as Error).message}`);
      }
      if (!ok) {
        const c = challengeRecord(host, a.verification_token ?? '');
        throw new UnprocessableEntityException(
          `Registo TXT não encontrado: publique ${c.name} = "${c.value}"`,
        );
      }
    }
    const [r] = await this.q<{ at: string }>(
      sql`update external_assets set ownership_verified_at = now() where id = ${id} returning ownership_verified_at::text as at`,
    );
    await this.audit.record({
      action: 'EXTERNAL_ASSET_VERIFY',
      entityType: 'external_assets',
      entityId: id,
      after: { verifiedAt: r!.at },
    });
    await this.db.execute(sql`select pg_notify('exposure_scan', ${id})`);
    return { verified: true, at: r!.at };
  }

  /** Pede uma verificação passiva imediata (executada pelo worker). */
  async scanAsset(orgId: string, id: string) {
    this.assertManage();
    const a = await this.loadAsset(orgId, id);
    if (!a.is_active) throw new ConflictException('Ativo inativo');
    if (!a.vendor_id && !a.ownership_verified_at)
      throw new ConflictException('Prove primeiro o controlo do domínio (registo DNS TXT)');
    if (a.asset_type === 'IP')
      throw new ConflictException('Endereços IP só recebem resultados de conectores autorizados');
    await this.db.execute(sql`select pg_notify('exposure_scan', ${id})`);
    await this.audit.record({
      action: 'EXTERNAL_ASSET_SCAN_REQUEST',
      entityType: 'external_assets',
      entityId: id,
    });
    return { queued: true };
  }

  // ---------------------------------------------------------------------------
  // Problemas de segurança
  // ---------------------------------------------------------------------------

  async findings(orgId: string, q: I<typeof FindingQuerySchema>) {
    this.assertRead();
    const where: SQL[] = [sql`s.organization_id = ${orgId}`];
    if (q.status !== 'ALL') where.push(sql`s.status = ${q.status}`);
    if (q.severity) where.push(sql`s.severity = ${q.severity}`);
    if (q.factor) where.push(sql`s.factor = ${q.factor}`);
    if (q.assetId) where.push(sql`s.external_asset_id = ${q.assetId}`);
    if (q.source) where.push(sql`s.source = ${q.source}`);
    where.push(q.vendorId ? sql`s.vendor_id = ${q.vendorId}` : sql`s.vendor_id is null`);
    return this.q<Record<string, unknown>>(
      sql`select s.id, s.factor, s.severity, s.source, s.check_code as "checkCode", s.title, s.details, s.recommendation,
                 s.status, s.status_reason as "statusReason", s.first_seen_at as "firstSeenAt", s.last_seen_at as "lastSeenAt",
                 s.resolved_at as "resolvedAt", s.external_asset_id as "assetId", a.value as asset,
                 fc.control_code as "controlCode", fc.title as "controlTitle", u.full_name as "statusChangedBy",
                 exists (select 1 from remediation_tasks t where t.security_finding_id = s.id) as "hasTask"
            from security_findings s
            left join external_assets a on a.id = s.external_asset_id
            left join framework_controls fc on fc.id = s.control_id
            left join users u on u.id = s.status_changed_by
           where ${sql.join(where, sql` and `)}
           order by case s.severity when 'CRITICAL' then 0 when 'HIGH' then 1 when 'MEDIUM' then 2 when 'LOW' then 3 else 4 end,
                    s.last_seen_at desc
           limit 500`,
    );
  }

  async updateFinding(orgId: string, id: string, b: I<typeof UpdateFindingSchema>) {
    this.assertRead();
    const [f] = await this.q<{ id: string; status: string; control_id: string | null }>(
      sql`select id, status, control_id from security_findings where id = ${id} and organization_id = ${orgId}`,
    );
    if (!f) throw new NotFoundException('Problema não encontrado');
    if (!canManage(this.roles, 'exposure.manage')) {
      // Alcance "Atribuídos": só problemas ligados a controlos de que é responsável.
      const assigned = scopesFor(this.roles, 'exposure.manage').includes('ASSIGNED');
      const [own] =
        assigned && f.control_id
          ? await this.q<{ id: string }>(
              sql`select id from organization_controls where organization_id = ${orgId} and control_id = ${f.control_id}
                  and owner_user_id = ${this.ctx.user.id}`,
            )
          : [];
      if (!own)
        throw new ForbiddenException('Só pode tratar problemas ligados aos controlos de que é responsável');
    }
    if (f.status === b.status) return { id, status: f.status };
    await this.db.execute(
      sql`update security_findings set status = ${b.status}, status_reason = ${b.reason},
                 status_changed_by = ${this.ctx.user.id}, status_changed_at = now(),
                 resolved_at = ${b.status === 'RESOLVED' ? sql`now()` : sql`null`}
           where id = ${id}`,
    );
    await this.audit.record({
      action: 'SECURITY_FINDING_STATUS',
      entityType: 'security_findings',
      entityId: id,
      before: { status: f.status },
      after: b,
    });
    return { id, status: b.status };
  }

  /** Cria uma tarefa de remediação a partir de um problema (ligada ao controlo ISO, se existir). */
  async createTask(orgId: string, id: string) {
    this.assertManage();
    const [f] = await this.q<{
      id: string;
      title: string;
      severity: Severity;
      recommendation: string | null;
      control_id: string | null;
    }>(
      sql`select id, title, severity, recommendation, control_id from security_findings where id = ${id} and organization_id = ${orgId}`,
    );
    if (!f) throw new NotFoundException('Problema não encontrado');
    const [exists] = await this.q<{ id: string }>(
      sql`select id from remediation_tasks where security_finding_id = ${id}`,
    );
    if (exists) throw new ConflictException('Já existe uma tarefa para este problema');
    const severity = f.severity === 'INFORMATIONAL' ? 'LOW' : f.severity;
    const days = { CRITICAL: 7, HIGH: 30, MEDIUM: 90, LOW: 180 }[severity];
    const wave = { CRITICAL: 'WAVE_1_30D', HIGH: 'WAVE_1_30D', MEDIUM: 'WAVE_2_90D', LOW: 'WAVE_3_180D' }[
      severity
    ];
    const priority = { CRITICAL: 100, HIGH: 75, MEDIUM: 50, LOW: 25 }[severity];
    const [t] = await this.q<{ id: string }>(
      sql`insert into remediation_tasks (organization_id, control_id, title, action_plan, priority_score, wave, severity,
                                         security_finding_id, status, due_date)
          values (${orgId}, ${f.control_id}, ${f.title.slice(0, 255)}, ${f.recommendation ?? f.title}, ${priority}, ${wave},
                  ${severity}, ${id}, 'TODO', current_date + ${days}::int)
          returning id`,
    );
    await this.audit.record({
      action: 'REMEDIATION_TASK_FROM_FINDING',
      entityType: 'remediation_tasks',
      entityId: t!.id,
      after: { findingId: id },
    });
    return { id: t!.id };
  }

  // ---------------------------------------------------------------------------
  // Rating e resumo (6.5)
  // ---------------------------------------------------------------------------

  async summary(orgId: string, vendorId?: string) {
    this.assertRead();
    let rating;
    if (vendorId) {
      const list = await this.q<OpenFinding & { factor: Factor; severity: Severity }>(
        sql`select s.id, s.factor, s.severity, s.title, s.recommendation, fc.control_code as "controlCode", a.value as asset
              from security_findings s left join framework_controls fc on fc.id = s.control_id
              left join external_assets a on a.id = s.external_asset_id
             where s.organization_id = ${orgId} and s.vendor_id = ${vendorId} and s.status = 'OPEN'`,
      );
      const scanned = await this.q<{ asset_type: string }>(
        sql`select asset_type from external_assets where organization_id = ${orgId} and vendor_id = ${vendorId} and last_scan_at is not null`,
      );
      rating = {
        ...computeRating(
          list,
          scanned.flatMap((a) => factorsForAsset(a.asset_type)),
        ),
        lastScanAt: null,
        assets: scanned.length,
        verifiedAssets: 0,
      };
    } else rating = (await ratingFor(this.db, [orgId])).get(orgId)!;

    // Problemas em aberto no fim de cada um dos últimos 8 meses, por severidade (C6).
    const months: string[] = [];
    const now = new Date();
    for (let i = 7; i >= 0; i--)
      months.push(
        new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1)).toISOString().slice(0, 7),
      );
    const vendorFilter = vendorId ? sql`and vendor_id = ${vendorId}` : sql`and vendor_id is null`;
    const trend = await this.q<{ month: string; severity: Severity; n: number }>(
      sql`with m as (
            select to_char(d, 'YYYY-MM') as month, (d + interval '1 month') as month_end
              from generate_series(date_trunc('month', current_date) - interval '7 months', date_trunc('month', current_date), interval '1 month') d)
          select m.month, s.severity, count(*)::int as n
            from m join security_findings s
              on s.organization_id = ${orgId} ${vendorFilter}
             and s.status <> 'FALSE_POSITIVE'
             and s.first_seen_at < least(m.month_end, now() + interval '1 second')
             and (s.resolved_at is null or s.resolved_at >= least(m.month_end, now()))
             and (s.status <> 'ACCEPTED' or s.status_changed_at is null or s.status_changed_at >= least(m.month_end, now()))
           group by m.month, s.severity`,
    );
    const severityTrend = months.map((m) => ({
      month: m,
      ...Object.fromEntries(
        SEVERITIES.map((s) => [s, trend.find((t) => t.month === m && t.severity === s)?.n ?? 0]),
      ),
    }));

    // Evolução dos ratings por fator (último valor de cada mês).
    const hist = await this.q<{ factor: string; month: string; score: number }>(
      sql`select distinct on (factor, to_char(rating_date, 'YYYY-MM')) factor, to_char(rating_date, 'YYYY-MM') as month, score
            from security_ratings
           where organization_id = ${orgId} and ${vendorId ? sql`vendor_id = ${vendorId}` : sql`vendor_id is null`}
             and rating_date >= ${months[0] + '-01'}::date
           order by factor, to_char(rating_date, 'YYYY-MM'), rating_date desc`,
    );
    const current = months[months.length - 1]!;
    const ratingTrend = months.map((m) => {
      const row: Record<string, unknown> = { month: m };
      for (const f of ['OVERALL', ...FACTORS]) {
        if (m === current)
          row[f] =
            f === 'OVERALL' ? rating.score : (rating.factors.find((x) => x.factor === f)?.score ?? null);
        else row[f] = hist.find((h) => h.factor === f && h.month === m)?.score ?? null;
      }
      return row;
    });
    const [lastScan] = await this.q<{ at: string | null; sources: string[] }>(
      sql`select max(last_seen_at)::text as at, array_agg(distinct source) as sources from security_findings
           where organization_id = ${orgId} ${vendorFilter}`,
    );
    return {
      rating,
      severityTrend,
      ratingTrend,
      lastFindingAt: lastScan?.at ?? null,
      sources: (lastScan?.sources ?? []).filter(Boolean),
    };
  }

  async ratings(orgId: string, q: I<typeof RatingQuerySchema>) {
    this.assertRead();
    return this.q<Record<string, unknown>>(
      sql`select rating_date::text as date, factor, score, grade, open_findings as "openFindings"
            from security_ratings
           where organization_id = ${orgId} and ${q.vendorId ? sql`vendor_id = ${q.vendorId}` : sql`vendor_id is null`}
             ${q.from ? sql`and rating_date >= ${q.from}::date` : sql``}
             ${q.to ? sql`and rating_date <= ${q.to}::date` : sql``}
           order by rating_date, factor`,
    );
  }

  // ---------------------------------------------------------------------------
  // Conectores externos
  // ---------------------------------------------------------------------------

  async connectors(orgId: string) {
    this.assertRead();
    return this.q<Record<string, unknown>>(
      sql`select c.id, c.name, c.source_code as "sourceCode", c.default_factor as "defaultFactor", c.token_prefix as "tokenPrefix",
                 c.is_active as "isActive", c.expires_at as "expiresAt", c.last_received_at as "lastReceivedAt",
                 c.received_count as "receivedCount", c.created_at as "createdAt", u.full_name as "createdBy"
            from finding_connectors c left join users u on u.id = c.created_by
           where c.organization_id = ${orgId} order by c.created_at`,
    );
  }

  async createConnector(orgId: string, b: I<typeof ConnectorSchema>) {
    this.assertManage();
    const t = newToken();
    try {
      const [row] = await this.q<{ id: string }>(
        sql`insert into finding_connectors (organization_id, name, source_code, default_factor, token_hash, token_prefix, expires_at, created_by)
            values (${orgId}, ${b.name}, ${b.sourceCode}, ${b.defaultFactor}, ${t.hash}, ${t.prefix},
                    now() + make_interval(days => ${b.expiresInDays}), ${this.ctx.user.id})
            returning id`,
      );
      await this.audit.record({
        action: 'FINDING_CONNECTOR_CREATE',
        entityType: 'finding_connectors',
        entityId: row!.id,
        after: b,
      });
      return { id: row!.id, token: t.token };
    } catch (err) {
      if ((err as { code?: string }).code === '23505')
        throw new ConflictException('Já existe um conector com este código de origem');
      throw err;
    }
  }

  private async loadConnector(orgId: string, id: string) {
    const [c] = await this.q<Record<string, unknown>>(
      sql`select id, name, source_code, default_factor, is_active from finding_connectors where id = ${id} and organization_id = ${orgId}`,
    );
    if (!c) throw new NotFoundException('Conector não encontrado');
    return c;
  }

  async updateConnector(orgId: string, id: string, b: I<typeof UpdateConnectorSchema>) {
    this.assertManage();
    const cur = await this.loadConnector(orgId, id);
    await this.db.execute(
      sql`update finding_connectors set name = coalesce(${b.name ?? null}, name),
                 default_factor = ${b.defaultFactor !== undefined ? b.defaultFactor : (cur.default_factor as string | null)},
                 is_active = coalesce(${b.isActive ?? null}, is_active)
           where id = ${id}`,
    );
    await this.audit.record({
      action: 'FINDING_CONNECTOR_UPDATE',
      entityType: 'finding_connectors',
      entityId: id,
      before: cur,
      after: b,
    });
    return { id };
  }

  async rotateConnector(orgId: string, id: string) {
    this.assertManage();
    await this.loadConnector(orgId, id);
    const t = newToken();
    await this.db.execute(
      sql`update finding_connectors set token_hash = ${t.hash}, token_prefix = ${t.prefix}, is_active = true,
                 expires_at = now() + interval '365 days' where id = ${id}`,
    );
    await this.audit.record({
      action: 'FINDING_CONNECTOR_ROTATE',
      entityType: 'finding_connectors',
      entityId: id,
    });
    return { id, token: t.token };
  }

  async removeConnector(orgId: string, id: string) {
    this.assertManage();
    const cur = await this.loadConnector(orgId, id);
    await this.db.execute(sql`delete from finding_connectors where id = ${id}`);
    await this.audit.record({
      action: 'FINDING_CONNECTOR_DELETE',
      entityType: 'finding_connectors',
      entityId: id,
      before: cur,
    });
  }

  /** Webhook público: autentica pelo token antes de validar o corpo (401 antes de 400). */
  async ingest(authorization: string | undefined, body: unknown) {
    const m = /^Bearer\s+(vcf_[A-Za-z0-9_-]{20,100})$/.exec(authorization ?? '');
    if (!m) throw new UnauthorizedException('Token do conector em falta ou inválido');
    const hash = sha256Buffer(Buffer.from(m[1]!, 'utf8'));
    const res = await this.rootDb.execute<{ connector_id: string; default_factor: string | null }>(
      sql`SELECT * FROM app_finding_connector_resolve(${hash})`,
    );
    const c = res.rows[0];
    if (!c) throw new UnauthorizedException('Token do conector inválido, inativo ou expirado');
    const parsed = FindingsWebhookSchema.safeParse(body);
    if (!parsed.success)
      throw new BadRequestException({
        message: 'Dados inválidos',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    if (!c.default_factor && parsed.data.findings.some((f) => !f.factor && !f.resolved))
      throw new BadRequestException(
        'Indique o fator de cada problema (o conector não tem fator por omissão)',
      );
    const r = await this.rootDb.execute<{ created: number; updated: number; resolved: number }>(
      sql`SELECT * FROM app_finding_connector_ingest(${c.connector_id}::uuid, ${JSON.stringify(parsed.data.findings)}::jsonb)`,
    );
    return r.rows[0];
  }
}
