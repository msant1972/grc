import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import type { z } from 'zod';
import { and, asc, eq, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { RequireFreshMfa, RequireTenant } from '../../common/decorators/permissions.decorator';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { incidentSubmissions, organizations, securityIncidents } from '../../db/generated/schema';
import { can } from '../rbac/permissions';
import type { Stage } from './deadlines';
import {
  CreateIncidentSchema,
  IncidentQuerySchema,
  STAGES,
  DelayNoticeSchema,
  SubmissionSchema,
  TimelineSchema,
  TriageSchema,
  UpdateIncidentSchema,
} from './incidents.schemas';
import { IncidentsService } from './incidents.service';

/** Incidentes (secção 4.5): sala de crise, triagem NIS2/RGPD, prazos e comunicações regulatórias. */
@Controller('organizations/:orgId/incidents')
export class IncidentsController {
  constructor(
    private readonly ctx: RequestContext,
    private readonly incidents: IncidentsService,
  ) {}

  /** Comunicações regulatórias por submeter (NIS2/DORA/RGPD) no alcance do utilizador (sub-árvore para papéis de Holding). */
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
          or(
            eq(securityIncidents.isNis2Significant, true),
            eq(securityIncidents.isDoraMajor, true),
            eq(securityIncidents.isPersonalDataBreach, true),
          ),
        ),
      )
      .orderBy(asc(incidentSubmissions.dueAt))
      .limit(20);
  }

  @RequireTenant()
  @Get()
  list(
    @Param('orgId', UuidPipe) orgId: string,
    @Query(new ZodPipe(IncidentQuerySchema)) q: z.infer<typeof IncidentQuerySchema>,
  ) {
    return this.incidents.list(orgId, q);
  }

  @RequireTenant()
  @Post()
  create(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(CreateIncidentSchema)) body: z.infer<typeof CreateIncidentSchema>,
  ) {
    return this.incidents.create(orgId, body);
  }

  @RequireTenant()
  @Get(':id')
  get(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.incidents.get(orgId, id);
  }

  @RequireTenant()
  @Patch(':id')
  update(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateIncidentSchema)) body: z.infer<typeof UpdateIncidentSchema>,
  ) {
    return this.incidents.update(orgId, id, body);
  }

  @RequireTenant()
  @Patch(':id/triage')
  triage(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(TriageSchema)) body: z.infer<typeof TriageSchema>,
  ) {
    return this.incidents.triage(orgId, id, body);
  }

  @RequireTenant()
  @Post(':id/timeline')
  timeline(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(TimelineSchema)) body: z.infer<typeof TimelineSchema>,
  ) {
    return this.incidents.addTimeline(orgId, id, body);
  }

  /** Submissão regulatória: exige MFA recente (secção 4.5). */
  @RequireTenant()
  @RequireFreshMfa()
  @Post(':id/submissions/:stage')
  submit(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Param('stage') stage: string,
    @Body(new ZodPipe(SubmissionSchema)) body: z.infer<typeof SubmissionSchema>,
  ) {
    if (!(STAGES as readonly string[]).includes(stage)) throw new BadRequestException('Etapa desconhecida');
    return this.incidents.submit(orgId, id, stage as Stage, body);
  }

  /** Aviso à autoridade de que um prazo DORA não será cumprido (Reg. Delegado (UE) 2025/301, art. 5.º, n.º 4). */
  @RequireTenant()
  @Post(':id/delay-notices')
  delayNotice(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(DelayNoticeSchema)) body: z.infer<typeof DelayNoticeSchema>,
  ) {
    return this.incidents.addDelayNotice(orgId, id, body);
  }

  @RequireTenant()
  @Get(':id/regulatory-dossier')
  dossier(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.incidents.dossier(orgId, id);
  }
}
