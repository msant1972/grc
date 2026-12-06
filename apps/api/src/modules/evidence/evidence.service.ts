import { randomBytes, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  StreamableFile,
  UnauthorizedException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { AuditService } from '../../common/audit/audit.service';
import { RequestContext } from '../../common/context/request-context';
import { ALLOWED_EXTENSIONS, detectFileType, extensionOf } from '../../common/storage/file-type';
import {
  openStored,
  removeStored,
  sha256Buffer,
  sha256Stored,
  storedPath,
  storedSize,
  writeStored,
} from '../../common/storage/storage';
import { notifyRoles } from '../../common/util/notify';
import { loadConfig } from '../../config';
import { ROOT_DB } from '../../db/db.module';
import {
  auditRequests,
  controlEvidences,
  controlTests,
  evidenceCollectors,
  evidences,
  frameworkControls,
  frameworks,
  organizationControls,
  users,
} from '../../db/generated/schema';
import type { Db } from '../../db/types';
import { can, canManage, scopeOf } from '../rbac/permissions';
import type {
  CollectorSchema,
  EvidenceQuerySchema,
  UpdateCollectorSchema,
  UpdateEvidenceSchema,
  UploadFieldsSchema,
} from './evidence.schemas';

import { EXPIRING_DAYS } from './evidence-rules';
export { EXPIRING_DAYS };

type Evidence = typeof evidences.$inferSelect;
export type EvidenceStatus = 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'REJECTED';

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

const today = () => new Date().toISOString().slice(0, 10);
const plusDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Estado derivado do prazo de validade (as evidências rejeitadas mantêm-se rejeitadas). */
export function statusFor(
  validUntil: string | null | undefined,
  ref = today(),
): Exclude<EvidenceStatus, 'REJECTED'> {
  if (!validUntil) return 'VALID';
  if (validUntil < ref) return 'EXPIRED';
  if (validUntil <= plusDays(ref, EXPIRING_DAYS)) return 'EXPIRING_SOON';
  return 'VALID';
}

/** Nome de ficheiro seguro para Content-Disposition. */
function downloadName(e: Pick<Evidence, 'originalFilename' | 'title' | 'filePath'>): string {
  const ext = extensionOf(e.filePath);
  const base = (e.originalFilename ?? `${e.title}.${ext}`).replace(/[^\p{L}\p{N}._ -]+/gu, '_').slice(0, 150);
  return base || `evidencia.${ext}`;
}

export const contentDisposition = (name: string) =>
  `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

/**
 * Cofre de evidências (secção 4.7): carregamento com validação por magic bytes e SHA-256, armazenamento fora da
 * raiz web, ligação a controlos, verificação de integridade e coletores automáticos (webhooks com token por controlo).
 */
@Injectable()
export class EvidenceService {
  constructor(
    private readonly ctx: RequestContext,
    private readonly audit: AuditService,
    @Inject(ROOT_DB) private readonly rootDb: Db,
  ) {}

  private get roles() {
    return this.ctx.tenant.roles;
  }

  private assertRead() {
    if (!can(this.roles, 'evidence.submit', 'read'))
      throw new ForbiddenException('Sem permissão para esta ação');
  }

  private assertWrite() {
    if (!can(this.roles, 'evidence.submit', 'write'))
      throw new ForbiddenException('Sem permissão para submeter evidências');
  }

  /** Gestão do cofre (remover evidências de terceiros, coletores): alcance pleno, excluindo o responsável de controlo. */
  private get privileged() {
    return this.roles.some((r) => r !== 'CONTROL_OWNER' && scopeOf(r, 'evidence.submit') === 'FULL');
  }

  private assertPrivileged() {
    this.assertWrite();
    if (!this.privileged) throw new ForbiddenException('Sem permissão para gerir o cofre de evidências');
  }

  // --------------------------------------------------------------------------
  // Evidências
  // --------------------------------------------------------------------------
  async list(orgId: string, q: z.infer<typeof EvidenceQuerySchema>) {
    this.assertRead();
    const linked = q.organizationControlId
      ? sql`${evidences.id} IN (SELECT ${controlEvidences.evidenceId} FROM ${controlEvidences}
             WHERE ${controlEvidences.organizationControlId} = ${q.organizationControlId})`
      : undefined;
    const rows = await this.ctx.db
      .select({ e: evidences, uploaderName: users.fullName, collectorName: evidenceCollectors.name })
      .from(evidences)
      .leftJoin(users, eq(users.id, evidences.uploadedBy))
      .leftJoin(evidenceCollectors, eq(evidenceCollectors.id, evidences.collectorId))
      .where(
        and(
          eq(evidences.organizationId, orgId),
          q.status ? eq(evidences.status, q.status) : undefined,
          q.sourceType ? eq(evidences.sourceType, q.sourceType) : undefined,
          q.q
            ? or(ilike(evidences.title, `%${q.q}%`), ilike(evidences.originalFilename, `%${q.q}%`))
            : undefined,
          linked,
        ),
      )
      .orderBy(desc(evidences.createdAt))
      .limit(1000);
    const links = await this.linksOf(rows.map((r) => r.e.id));
    return rows.map(({ e, uploaderName, collectorName }) =>
      this.present(e, links.get(e.id) ?? [], uploaderName, collectorName),
    );
  }

  async get(orgId: string, id: string) {
    this.assertRead();
    const e = await this.load(orgId, id);
    const [u] = e.uploadedBy
      ? await this.ctx.db.select({ n: users.fullName }).from(users).where(eq(users.id, e.uploadedBy))
      : [];
    const [c] = e.collectorId
      ? await this.ctx.db
          .select({ n: evidenceCollectors.name })
          .from(evidenceCollectors)
          .where(eq(evidenceCollectors.id, e.collectorId))
      : [];
    const links = await this.linksOf([id]);
    const requests = await this.ctx.db
      .select({
        id: auditRequests.id,
        auditId: auditRequests.auditId,
        description: auditRequests.description,
        status: auditRequests.status,
      })
      .from(auditRequests)
      .where(
        and(eq(auditRequests.organizationId, orgId), sql`${id}::uuid = ANY (${auditRequests.evidenceIds})`),
      );
    return { ...this.present(e, links.get(id) ?? [], u?.n ?? null, c?.n ?? null), auditRequests: requests };
  }

  async upload(orgId: string, file: UploadedFile | undefined, f: z.infer<typeof UploadFieldsSchema>) {
    this.assertWrite();
    if (!file) throw new BadRequestException('Ficheiro em falta (campo "file")');
    const max = loadConfig().EVIDENCE_MAX_BYTES;
    if (file.size > max)
      throw new PayloadTooLargeException(`O ficheiro excede ${Math.round(max / 1048576)} MB`);
    const type = detectFileType(file.buffer, file.originalname);
    if (!type)
      throw new UnsupportedMediaTypeException(
        `Formato não aceite ou conteúdo não corresponde à extensão. Formatos aceites: ${ALLOWED_EXTENSIONS.join(', ')}`,
      );
    const validFrom = f.validFrom ?? today();
    if (f.validUntil && f.validUntil < validFrom)
      throw new BadRequestException('A data de validade tem de ser posterior à data de início');
    const controlIds = [...new Set(f.organizationControlIds ?? [])];
    await this.assertControls(orgId, controlIds);

    const id = randomUUID();
    const rel = storedPath('evidence', orgId, id, type.ext);
    const hash = sha256Buffer(file.buffer);
    const [dup] = await this.ctx.db
      .select({ id: evidences.id, title: evidences.title })
      .from(evidences)
      .where(and(eq(evidences.organizationId, orgId), eq(evidences.sha256Hash, hash)))
      .limit(1);
    await writeStored(rel, file.buffer);
    try {
      const [e] = await this.ctx.db
        .insert(evidences)
        .values({
          id,
          organizationId: orgId,
          title: f.title,
          description: f.description ?? null,
          sourceType: 'MANUAL_UPLOAD',
          filePath: rel,
          mimeType: type.mime,
          fileSizeBytes: file.size,
          sha256Hash: hash,
          status: statusFor(f.validUntil),
          validFrom,
          validUntil: f.validUntil ?? null,
          uploadedBy: this.ctx.user.id,
          originalFilename: file.originalname.slice(0, 255),
        })
        .returning();
      if (controlIds.length)
        await this.ctx.db
          .insert(controlEvidences)
          .values(
            controlIds.map((oc) => ({ organizationId: orgId, organizationControlId: oc, evidenceId: id })),
          );
      await this.audit.record({
        action: 'EVIDENCE_UPLOADED',
        entityType: 'evidences',
        entityId: id,
        after: { ...e, organizationControlIds: controlIds },
      });
      return { ...(await this.get(orgId, id)), duplicateOf: dup ?? null };
    } catch (err) {
      await removeStored(rel);
      throw err;
    }
  }

  async update(orgId: string, id: string, b: z.infer<typeof UpdateEvidenceSchema>) {
    this.assertWrite();
    const before = await this.load(orgId, id);
    this.assertOwnOrPrivileged(before);
    const validFrom = b.validFrom ?? before.validFrom;
    const validUntil = b.validUntil === undefined ? before.validUntil : b.validUntil;
    if (validUntil && validUntil < validFrom)
      throw new BadRequestException('A data de validade tem de ser posterior à data de início');
    const [after] = await this.ctx.db
      .update(evidences)
      .set({
        title: b.title ?? before.title,
        description: b.description === undefined ? before.description : b.description,
        validFrom,
        validUntil,
        ...(before.status !== 'REJECTED' ? { status: statusFor(validUntil) } : {}),
      })
      .where(eq(evidences.id, id))
      .returning();
    await this.audit.record({
      action: 'EVIDENCE_UPDATED',
      entityType: 'evidences',
      entityId: id,
      before,
      after,
    });
    return this.get(orgId, id);
  }

  /** Rejeição pela revisão de qualidade (CISO/auditor): deixa de contar como evidência válida. */
  async reject(orgId: string, id: string, reason: string) {
    if (!canManage(this.roles, 'audits.manage'))
      throw new ForbiddenException('Só o CISO ou o auditor podem rejeitar evidências');
    const before = await this.load(orgId, id);
    if (before.status === 'REJECTED') throw new ConflictException('A evidência já está rejeitada');
    const [after] = await this.ctx.db
      .update(evidences)
      .set({ status: 'REJECTED', rejectionReason: reason, statusChangedAt: sql`now()` as unknown as string })
      .where(eq(evidences.id, id))
      .returning();
    await this.audit.record({
      action: 'EVIDENCE_REJECTED',
      entityType: 'evidences',
      entityId: id,
      before,
      after,
    });
    return this.get(orgId, id);
  }

  async remove(orgId: string, id: string) {
    this.assertWrite();
    const e = await this.load(orgId, id);
    this.assertOwnOrPrivileged(e);
    const [req] = await this.ctx.db
      .select({ id: auditRequests.id })
      .from(auditRequests)
      .where(
        and(eq(auditRequests.organizationId, orgId), sql`${id}::uuid = ANY (${auditRequests.evidenceIds})`),
      )
      .limit(1);
    const [test] = await this.ctx.db
      .select({ id: controlTests.id })
      .from(controlTests)
      .where(
        and(
          eq(controlTests.organizationId, orgId),
          sql`${id}::uuid = ANY (${controlTests.sampleEvidenceIds})`,
        ),
      )
      .limit(1);
    if (req || test)
      throw new ConflictException(
        'A evidência foi entregue a uma auditoria ou usada como amostra de um teste: não pode ser removida (pode ser rejeitada)',
      );
    await this.ctx.db.delete(evidences).where(eq(evidences.id, id));
    await this.audit.record({ action: 'EVIDENCE_DELETED', entityType: 'evidences', entityId: id, before: e });
    await removeStored(e.filePath);
  }

  async linkControl(orgId: string, id: string, organizationControlId: string) {
    this.assertWrite();
    await this.load(orgId, id);
    await this.assertControls(orgId, [organizationControlId]);
    await this.ctx.db
      .insert(controlEvidences)
      .values({ organizationId: orgId, organizationControlId, evidenceId: id })
      .onConflictDoNothing();
    await this.audit.record({
      action: 'EVIDENCE_LINKED',
      entityType: 'evidences',
      entityId: id,
      after: { organizationControlId },
    });
    return this.get(orgId, id);
  }

  async unlinkControl(orgId: string, id: string, organizationControlId: string) {
    this.assertWrite();
    await this.load(orgId, id);
    const r = await this.ctx.db
      .delete(controlEvidences)
      .where(
        and(
          eq(controlEvidences.organizationId, orgId),
          eq(controlEvidences.evidenceId, id),
          eq(controlEvidences.organizationControlId, organizationControlId),
        ),
      )
      .returning();
    if (!r.length) throw new NotFoundException('Ligação não encontrada');
    await this.audit.record({
      action: 'EVIDENCE_UNLINKED',
      entityType: 'evidences',
      entityId: id,
      before: { organizationControlId },
    });
    return this.get(orgId, id);
  }

  /** Download em streaming, registado no trilho de auditoria (cadeia de custódia). */
  async download(orgId: string, id: string) {
    this.assertRead();
    const e = await this.load(orgId, id);
    if ((await storedSize(e.filePath)) === null)
      throw new NotFoundException('Ficheiro em falta no armazenamento');
    await this.audit.record({ action: 'EVIDENCE_DOWNLOADED', entityType: 'evidences', entityId: id });
    return new StreamableFile(openStored(e.filePath), {
      type: e.mimeType,
      length: Number(e.fileSizeBytes),
      disposition: contentDisposition(downloadName(e)),
    });
  }

  /** Recalcula o SHA-256 do ficheiro guardado e compara com o registado no carregamento. */
  async verify(orgId: string, id: string) {
    this.assertRead();
    const e = await this.load(orgId, id);
    const size = await storedSize(e.filePath);
    if (size === null)
      return { ok: false, expected: e.sha256Hash, actual: null, reason: 'Ficheiro em falta' };
    const actual = await sha256Stored(e.filePath);
    const ok = actual === e.sha256Hash && size === Number(e.fileSizeBytes);
    await this.audit.record({
      action: ok ? 'EVIDENCE_INTEGRITY_OK' : 'EVIDENCE_INTEGRITY_FAILED',
      entityType: 'evidences',
      entityId: id,
      after: { expected: e.sha256Hash, actual, size },
    });
    if (!ok)
      await notifyRoles(
        this.ctx.db,
        orgId,
        ['SUBSIDIARY_CISO', 'HOLDING_CISO'],
        true,
        'EVIDENCE_EXPIRY',
        `Falha de integridade na evidência "${e.title}"`,
        `/evidence?id=${id}`,
      );
    return { ok, expected: e.sha256Hash, actual, size, checkedAt: new Date().toISOString() };
  }

  /** Controlos da organização para os seletores (aplicáveis, com o referencial). */
  async controls(orgId: string) {
    this.assertRead();
    return this.ctx.db
      .select({
        id: organizationControls.id,
        code: frameworkControls.controlCode,
        title: frameworkControls.title,
        framework: frameworks.code,
        frameworkId: frameworks.id,
        frequency: organizationControls.controlFrequency,
        status: organizationControls.implementationStatus,
        ownerUserId: organizationControls.ownerUserId,
      })
      .from(organizationControls)
      .innerJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
      .innerJoin(frameworks, eq(frameworks.id, frameworkControls.frameworkId))
      .where(and(eq(organizationControls.organizationId, orgId), eq(organizationControls.isApplicable, true)))
      .orderBy(asc(frameworks.code), asc(frameworkControls.sortOrder), asc(frameworkControls.controlCode));
  }

  // --------------------------------------------------------------------------
  // Coletores (webhooks)
  // --------------------------------------------------------------------------
  async collectors(orgId: string) {
    this.assertRead();
    const rows = await this.ctx.db
      .select({
        c: evidenceCollectors,
        code: frameworkControls.controlCode,
        title: frameworkControls.title,
        framework: frameworks.code,
        organizationControlId: organizationControls.id,
      })
      .from(evidenceCollectors)
      .innerJoin(frameworkControls, eq(frameworkControls.id, evidenceCollectors.targetControlId))
      .innerJoin(frameworks, eq(frameworks.id, frameworkControls.frameworkId))
      .leftJoin(
        organizationControls,
        and(
          eq(organizationControls.organizationId, evidenceCollectors.organizationId),
          eq(organizationControls.controlId, evidenceCollectors.targetControlId),
        ),
      )
      .where(eq(evidenceCollectors.organizationId, orgId))
      .orderBy(asc(evidenceCollectors.name));
    const now = Date.now();
    return rows.map(({ c, ...rest }) => {
      const { tokenHash: _t, ...safe } = c;
      const lastMs = c.lastReceivedAt ? Date.parse(c.lastReceivedAt) : null;
      return {
        ...safe,
        ...rest,
        expired: Date.parse(c.expiresAt) <= now,
        expiresSoon: Date.parse(c.expiresAt) - now < 30 * 86_400_000,
        // Sem dados há mais do que o prazo de validade: a evidência automática já expirou.
        stale:
          c.isActive &&
          (lastMs === null ? Date.parse(c.createdAt) : lastMs) < now - c.validityDays * 86_400_000,
      };
    });
  }

  async createCollector(orgId: string, b: z.infer<typeof CollectorSchema>) {
    this.assertPrivileged();
    const [oc] = await this.ctx.db
      .select({ controlId: organizationControls.controlId })
      .from(organizationControls)
      .where(
        and(
          eq(organizationControls.id, b.organizationControlId),
          eq(organizationControls.organizationId, orgId),
        ),
      );
    if (!oc) throw new BadRequestException('Controlo fora do âmbito da organização');
    const { token, hash, prefix } = newToken();
    const [c] = await this.ctx.db
      .insert(evidenceCollectors)
      .values({
        organizationId: orgId,
        targetControlId: oc.controlId,
        name: b.name,
        tokenHash: hash,
        tokenPrefix: prefix,
        validityDays: b.validityDays,
        expiresAt: new Date(Date.now() + b.expiresInDays * 86_400_000).toISOString(),
        createdBy: this.ctx.user.id,
      })
      .returning();
    const { tokenHash: _t, ...safe } = c!;
    await this.audit.record({
      action: 'COLLECTOR_CREATED',
      entityType: 'evidence_collectors',
      entityId: c!.id,
      after: safe,
    });
    // O token só é mostrado agora; na base fica apenas o SHA-256.
    return { ...safe, token };
  }

  async rotateCollector(orgId: string, id: string, expiresInDays = 365) {
    this.assertPrivileged();
    const before = await this.loadCollector(orgId, id);
    const { token, hash, prefix } = newToken();
    const [c] = await this.ctx.db
      .update(evidenceCollectors)
      .set({
        tokenHash: hash,
        tokenPrefix: prefix,
        isActive: true,
        expiresAt: new Date(Date.now() + expiresInDays * 86_400_000).toISOString(),
      })
      .where(eq(evidenceCollectors.id, id))
      .returning();
    const { tokenHash: _t, ...safe } = c!;
    const { tokenHash: _b, ...safeBefore } = before;
    await this.audit.record({
      action: 'COLLECTOR_ROTATED',
      entityType: 'evidence_collectors',
      entityId: id,
      before: safeBefore,
      after: safe,
    });
    return { ...safe, token };
  }

  async updateCollector(orgId: string, id: string, b: z.infer<typeof UpdateCollectorSchema>) {
    this.assertPrivileged();
    const { tokenHash: _b, ...before } = await this.loadCollector(orgId, id);
    const [c] = await this.ctx.db
      .update(evidenceCollectors)
      .set(b)
      .where(eq(evidenceCollectors.id, id))
      .returning();
    const { tokenHash: _t, ...after } = c!;
    await this.audit.record({
      action: 'COLLECTOR_UPDATED',
      entityType: 'evidence_collectors',
      entityId: id,
      before,
      after,
    });
    return after;
  }

  async removeCollector(orgId: string, id: string) {
    this.assertPrivileged();
    const { tokenHash: _b, ...before } = await this.loadCollector(orgId, id);
    await this.ctx.db.delete(evidenceCollectors).where(eq(evidenceCollectors.id, id));
    await this.audit.record({
      action: 'COLLECTOR_DELETED',
      entityType: 'evidence_collectors',
      entityId: id,
      before,
    });
  }

  /**
   * Receção pelo webhook público (POST /integrations/webhooks/evidence): o token identifica o coletor, e por ele a
   * organização e o controlo. Sem contexto RLS: só as funções SECURITY DEFINER app_collector_* tocam na base.
   */
  async ingest(
    authorization: string | undefined,
    file: UploadedFile | undefined,
    body: { title?: string; data?: unknown },
  ) {
    const m = /^Bearer\s+(vce_[A-Za-z0-9_-]{20,100})$/.exec(authorization ?? '');
    if (!m) throw new UnauthorizedException('Token do coletor em falta ou inválido');
    const tokenHash = sha256Buffer(Buffer.from(m[1]!, 'utf8'));
    const res = await this.rootDb.execute<{
      collector_id: string;
      organization_id: string;
      organization_control_id: string;
      validity_days: number;
      name: string;
    }>(sql`SELECT * FROM app_collector_resolve(${tokenHash})`);
    const col = res.rows[0];
    if (!col) throw new UnauthorizedException('Token do coletor inválido, inativo ou expirado');

    let buf: Buffer;
    let name: string;
    if (file) {
      buf = file.buffer;
      name = file.originalname;
    } else if (body.data !== undefined) {
      buf = Buffer.from(JSON.stringify(body.data, null, 2), 'utf8');
      name = `${col.name.replace(/[^\p{L}\p{N}_-]+/gu, '_')}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
    } else throw new BadRequestException('Envie um ficheiro (multipart "file") ou um objeto JSON em "data"');
    const max = loadConfig().EVIDENCE_MAX_BYTES;
    if (buf.length > max) throw new PayloadTooLargeException('Ficheiro demasiado grande');
    const type = detectFileType(buf, name);
    if (!type)
      throw new UnsupportedMediaTypeException('Formato não aceite ou conteúdo não corresponde à extensão');

    const rel = storedPath('evidence', col.organization_id, randomUUID(), type.ext);
    await writeStored(rel, buf);
    try {
      const title = body.title ?? `${col.name} — ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      const r = await this.rootDb.execute<{ id: string }>(
        sql`SELECT app_collector_ingest(${col.collector_id}::uuid, ${title}, ${rel}, ${type.mime},
                                        ${buf.length}::bigint, ${sha256Buffer(buf)}, ${name}) AS id`,
      );
      return { id: r.rows[0]!.id, sha256: sha256Buffer(buf), size: buf.length };
    } catch (err) {
      await removeStored(rel);
      throw err;
    }
  }

  // --------------------------------------------------------------------------
  private async load(orgId: string, id: string): Promise<Evidence> {
    const [e] = await this.ctx.db
      .select()
      .from(evidences)
      .where(and(eq(evidences.id, id), eq(evidences.organizationId, orgId)));
    if (!e) throw new NotFoundException('Evidência não encontrada');
    return e;
  }

  private async loadCollector(orgId: string, id: string) {
    const [c] = await this.ctx.db
      .select()
      .from(evidenceCollectors)
      .where(and(eq(evidenceCollectors.id, id), eq(evidenceCollectors.organizationId, orgId)));
    if (!c) throw new NotFoundException('Coletor não encontrado');
    return c;
  }

  private assertOwnOrPrivileged(e: Evidence) {
    if (!this.privileged && e.uploadedBy !== this.ctx.user.id)
      throw new ForbiddenException('Só pode alterar evidências que carregou');
  }

  private async assertControls(orgId: string, ids: string[]) {
    if (!ids.length) return;
    const found = await this.ctx.db
      .select({ id: organizationControls.id })
      .from(organizationControls)
      .where(and(eq(organizationControls.organizationId, orgId), inArray(organizationControls.id, ids)));
    if (found.length !== ids.length) throw new BadRequestException('Controlo fora do âmbito da organização');
  }

  private async linksOf(ids: string[]) {
    const map = new Map<
      string,
      { organizationControlId: string; code: string; title: string; framework: string }[]
    >();
    if (!ids.length) return map;
    const rows = await this.ctx.db
      .select({
        evidenceId: controlEvidences.evidenceId,
        organizationControlId: controlEvidences.organizationControlId,
        code: frameworkControls.controlCode,
        title: frameworkControls.title,
        framework: frameworks.code,
      })
      .from(controlEvidences)
      .innerJoin(organizationControls, eq(organizationControls.id, controlEvidences.organizationControlId))
      .innerJoin(frameworkControls, eq(frameworkControls.id, organizationControls.controlId))
      .innerJoin(frameworks, eq(frameworks.id, frameworkControls.frameworkId))
      .where(inArray(controlEvidences.evidenceId, ids))
      .orderBy(asc(frameworks.code), asc(frameworkControls.sortOrder));
    for (const { evidenceId, ...l } of rows) map.set(evidenceId, [...(map.get(evidenceId) ?? []), l]);
    return map;
  }

  private present(
    e: Evidence,
    controls: { organizationControlId: string; code: string; title: string; framework: string }[],
    uploaderName: string | null,
    collectorName: string | null,
  ) {
    const { filePath: _p, ...rest } = e;
    const daysToExpiry = e.validUntil
      ? Math.round(
          (Date.parse(`${e.validUntil}T00:00:00Z`) - Date.parse(`${today()}T00:00:00Z`)) / 86_400_000,
        )
      : null;
    return {
      ...rest,
      fileSizeBytes: Number(e.fileSizeBytes),
      extension: extensionOf(e.filePath),
      controls,
      uploaderName,
      collectorName,
      daysToExpiry,
    };
  }
}

/** Token de coletor: prefixo identificável (vce_) e 32 bytes aleatórios; guarda-se só o SHA-256. */
function newToken() {
  const token = `vce_${randomBytes(32).toString('base64url')}`;
  return { token, hash: sha256Buffer(Buffer.from(token, 'utf8')), prefix: token.slice(0, 12) };
}
