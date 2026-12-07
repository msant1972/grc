import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import {
  DashboardSnapshotSchema,
  HeatmapQuerySchema,
  HistoryQuerySchema,
  KpiDefinitionSchema,
  KpiQuerySchema,
  OrgSettingsSchema,
  ProfileQuerySchema,
  ReportDefinitionSchema,
  UpdateKpiDefinitionSchema,
  UpdateReportDefinitionSchema,
} from './reporting.schemas';
import { ReportingService } from './reporting.service';

type I<T extends z.ZodType> = z.infer<T>;
const Org = () => Param('orgId', UuidPipe);
const Id = () => Param('id', UuidPipe);
const NotificationsQuerySchema = z.object({ unread: z.stringbool().default(false) }).strict();

/** Dashboards, heatmaps, histórico, KPIs/KRIs e relatórios (secções 4.10, 4.11 e 6). */
@RequireTenant()
@Controller('organizations/:orgId')
export class ReportingController {
  constructor(private readonly svc: ReportingService) {}

  @Get('dashboard')
  dashboard(@Org() orgId: string) {
    return this.svc.dashboard(orgId);
  }

  @Get('dashboard/group')
  group(@Org() orgId: string) {
    return this.svc.groupDashboard(orgId);
  }

  @Get('dashboard/profile')
  profile(@Org() orgId: string, @Query(new ZodPipe(ProfileQuerySchema)) q: I<typeof ProfileQuerySchema>) {
    return this.svc.profile(orgId, q);
  }

  @Get('heatmaps/:view')
  heatmap(
    @Org() orgId: string,
    @Param('view') view: string,
    @Query(new ZodPipe(HeatmapQuerySchema)) q: I<typeof HeatmapQuerySchema>,
  ) {
    return this.svc.heatmap(orgId, view, q);
  }

  @Get('compliance/history')
  history(@Org() orgId: string, @Query(new ZodPipe(HistoryQuerySchema)) q: I<typeof HistoryQuerySchema>) {
    return this.svc.history(orgId, q);
  }

  @Get('kpis')
  kpis(@Org() orgId: string, @Query(new ZodPipe(KpiQuerySchema)) q: I<typeof KpiQuerySchema>) {
    return this.svc.kpis(orgId, q);
  }

  @Get('kpi-definitions')
  kpiDefinitions(@Org() orgId: string) {
    return this.svc.kpiDefinitions(orgId);
  }

  @Post('kpi-definitions')
  createKpi(@Org() orgId: string, @Body(new ZodPipe(KpiDefinitionSchema)) b: I<typeof KpiDefinitionSchema>) {
    return this.svc.createKpi(orgId, b);
  }

  @Patch('kpi-definitions/:id')
  updateKpi(
    @Org() orgId: string,
    @Id() id: string,
    @Body(new ZodPipe(UpdateKpiDefinitionSchema)) b: I<typeof UpdateKpiDefinitionSchema>,
  ) {
    return this.svc.updateKpi(orgId, id, b);
  }

  @Delete('kpi-definitions/:id')
  removeKpi(@Org() orgId: string, @Id() id: string) {
    return this.svc.removeKpi(orgId, id);
  }

  @Get('reporting-settings')
  settings(@Org() orgId: string) {
    return this.svc.settings(orgId);
  }

  @Patch('reporting-settings')
  updateSettings(@Org() orgId: string, @Body(new ZodPipe(OrgSettingsSchema)) b: I<typeof OrgSettingsSchema>) {
    return this.svc.updateSettings(orgId, b);
  }

  @Get('report-templates')
  templates() {
    return this.svc.templates();
  }

  @Get('report-definitions')
  definitions(@Org() orgId: string) {
    return this.svc.definitions(orgId);
  }

  @Post('report-definitions')
  createDefinition(
    @Org() orgId: string,
    @Body(new ZodPipe(ReportDefinitionSchema)) b: I<typeof ReportDefinitionSchema>,
  ) {
    return this.svc.createDefinition(orgId, b);
  }

  @Patch('report-definitions/:id')
  updateDefinition(
    @Org() orgId: string,
    @Id() id: string,
    @Body(new ZodPipe(UpdateReportDefinitionSchema)) b: I<typeof UpdateReportDefinitionSchema>,
  ) {
    return this.svc.updateDefinition(orgId, id, b);
  }

  @Delete('report-definitions/:id')
  removeDefinition(@Org() orgId: string, @Id() id: string) {
    return this.svc.removeDefinition(orgId, id);
  }

  @Post('report-definitions/:id/run')
  @HttpCode(202)
  run(@Org() orgId: string, @Id() id: string) {
    return this.svc.runDefinition(orgId, id);
  }

  @Post('reports/dashboard-snapshot')
  @HttpCode(202)
  snapshot(
    @Org() orgId: string,
    @Body(new ZodPipe(DashboardSnapshotSchema)) b: I<typeof DashboardSnapshotSchema>,
  ) {
    return this.svc.dashboardSnapshot(orgId, b);
  }

  @Get('report-runs')
  runs(@Org() orgId: string) {
    return this.svc.runs(orgId);
  }

  @Get('report-runs/:runId/download')
  download(@Org() orgId: string, @Param('runId', UuidPipe) runId: string) {
    return this.svc.downloadRun(orgId, runId);
  }
}

/** Central de notificações in-app (todas as organizações do utilizador; RLS por user_id). */
@Controller('me/notifications')
export class NotificationsController {
  constructor(private readonly svc: ReportingService) {}

  @Get()
  list(@Query(new ZodPipe(NotificationsQuerySchema)) q: I<typeof NotificationsQuerySchema>) {
    return this.svc.notifications(q.unread);
  }

  @Patch('read-all')
  readAll() {
    return this.svc.markAllRead();
  }

  @Patch(':id/read')
  read(@Param('id') id: string) {
    return this.svc.markRead(id);
  }
}
