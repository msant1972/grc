import { Body, Controller, ForbiddenException, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import type { z } from 'zod';
import { RequestContext } from '../../common/context/request-context';
import { RequirePermission, RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { can } from '../rbac/permissions';
import { AssessmentsService } from './assessments.service';
import { Nis2Service } from './nis2.service';
import {
  AnswersSchema,
  AuthorityQualificationSchema,
  CreateAssessmentSchema,
  ScopingSchema,
  TaskQuerySchema,
  UpdateTaskSchema,
} from './vciso.schemas';

/**
 * Motor vCISO da entidade (secção 4.2): enquadramento NIS2, diagnóstico de maturidade e plano de remediação.
 * Escrita: "Gerir Âmbito de Referenciais"; leitura: quem lê o âmbito ou vê os heatmaps da entidade.
 */
@Controller('organizations/:orgId')
export class VcisoController {
  constructor(
    private readonly nis2: Nis2Service,
    private readonly assessments: AssessmentsService,
    private readonly ctx: RequestContext,
  ) {}

  // --- Enquadramento NIS2 ----------------------------------------------------

  @RequireTenant()
  @Get('nis2-scoping')
  scoping(@Param('orgId', UuidPipe) orgId: string) {
    this.assertCanView();
    return this.nis2.overview(orgId);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Post('nis2-scoping')
  runScoping(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ScopingSchema)) body: z.infer<typeof ScopingSchema>,
  ) {
    return this.nis2.run(orgId, body);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Post('nis2-scoping/:scopingId/authority')
  authority(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('scopingId', UuidPipe) id: string,
    @Body(new ZodPipe(AuthorityQualificationSchema)) body: z.infer<typeof AuthorityQualificationSchema>,
  ) {
    return this.nis2.registerAuthority(orgId, id, body);
  }

  // --- Diagnósticos de maturidade --------------------------------------------

  @RequireTenant()
  @Get('assessments')
  list(@Param('orgId', UuidPipe) orgId: string) {
    this.assertCanView();
    return this.assessments.list(orgId);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Post('assessments')
  create(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(CreateAssessmentSchema)) body: z.infer<typeof CreateAssessmentSchema>,
  ) {
    return this.assessments.create(orgId, body);
  }

  @RequireTenant()
  @Get('assessments/:assessmentId')
  get(@Param('orgId', UuidPipe) orgId: string, @Param('assessmentId', UuidPipe) id: string) {
    this.assertCanView();
    return this.assessments.get(orgId, id);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Put('assessments/:assessmentId/answers')
  answers(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('assessmentId', UuidPipe) id: string,
    @Body(new ZodPipe(AnswersSchema)) body: z.infer<typeof AnswersSchema>,
  ) {
    return this.assessments.saveAnswers(orgId, id, body);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Post('assessments/:assessmentId/complete')
  complete(@Param('orgId', UuidPipe) orgId: string, @Param('assessmentId', UuidPipe) id: string) {
    return this.assessments.complete(orgId, id);
  }

  @RequirePermission('frameworks.scope', 'write')
  @Post('assessments/:assessmentId/roadmap')
  roadmap(@Param('orgId', UuidPipe) orgId: string, @Param('assessmentId', UuidPipe) id: string) {
    return this.assessments.generateRoadmap(orgId, id);
  }

  // --- Plano de remediação ---------------------------------------------------

  @RequireTenant()
  @Get('remediation-tasks')
  tasks(
    @Param('orgId', UuidPipe) orgId: string,
    @Query(new ZodPipe(TaskQuerySchema)) q: z.infer<typeof TaskQuerySchema>,
  ) {
    this.assertCanView();
    return this.assessments.tasks(orgId, q);
  }

  @RequirePermission('risks.edit', 'write')
  @Patch('remediation-tasks/:taskId')
  updateTask(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('taskId', UuidPipe) taskId: string,
    @Body(new ZodPipe(UpdateTaskSchema)) body: z.infer<typeof UpdateTaskSchema>,
  ) {
    return this.assessments.updateTask(orgId, taskId, body);
  }

  private assertCanView() {
    const roles = this.ctx.tenant.roles;
    if (!can(roles, 'frameworks.scope', 'read') && !can(roles, 'heatmaps.entity.view', 'read')) {
      throw new ForbiddenException('Sem permissão para esta ação');
    }
  }
}
