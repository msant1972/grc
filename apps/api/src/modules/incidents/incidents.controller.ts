import { Controller, Get, Param } from '@nestjs/common';
import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { incidentSubmissions, organizations, securityIncidents } from '../../db/generated/schema';
import { can } from '../rbac/permissions';

/**
 * Incidentes — Fase 2: apenas os prazos ativos para o banner da sala de crise (secção 5.3).
 * O ciclo de vida completo chega na Fase 5.
 */
@Controller('organizations/:orgId/incidents')
export class IncidentsController {
  constructor(private readonly ctx: RequestContext) {}

  /** Comunicações regulatórias por submeter (NIS2/RGPD) no alcance do utilizador (sub-árvore para papéis de Holding). */
  @RequireTenant()
  @Get('active-deadlines')
  async activeDeadlines(@Param('orgId', UuidPipe) _orgId: string) {
    const roles = this.ctx.tenant.roles;
    if (!can(roles, 'incidents.manage', 'read') && !can(roles, 'breaches.manage', 'read')) return [];
    return this.ctx.db
      .select({
        incidentId: securityIncidents.id,
        organizationId: securityIncidents.organizationId,
        organizationName: organizations.name,
        title: securityIncidents.title,
        severity: securityIncidents.severity,
        regime: incidentSubmissions.regime,
        stage: incidentSubmissions.stage,
        dueAt: incidentSubmissions.dueAt,
      })
      .from(incidentSubmissions)
      .innerJoin(securityIncidents, eq(securityIncidents.id, incidentSubmissions.incidentId))
      .innerJoin(organizations, eq(organizations.id, securityIncidents.organizationId))
      .where(
        and(
          isNull(incidentSubmissions.submittedAt),
          isNotNull(incidentSubmissions.dueAt),
          inArray(securityIncidents.status, ['OPEN', 'CONTAINED']),
          or(eq(securityIncidents.isNis2Significant, true), eq(securityIncidents.isPersonalDataBreach, true)),
        ),
      )
      .orderBy(asc(incidentSubmissions.dueAt))
      .limit(20);
  }
}
