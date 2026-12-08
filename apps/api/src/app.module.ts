import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ClsModule } from 'nestjs-cls';
import { CommonModule } from './common/common.module';
import { AllExceptionsFilter } from './common/filters/pg-exception.filter';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { TenantGuard } from './common/guards/tenant.guard';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { TenantTxInterceptor } from './common/interceptors/tenant-tx.interceptor';
import { DbModule } from './db/db.module';
import { AuthModule } from './modules/auth/auth.module';
import { HealthController } from './modules/health/health.controller';
import { FrameworksModule } from './modules/frameworks/frameworks.module';
import { QnrcsModule } from './modules/qnrcs/qnrcs.module';
import { ResilienceModule } from './modules/resilience/resilience.module';
import { RjcModule } from './modules/rjc/rjc.module';
import { IncidentsModule } from './modules/incidents/incidents.module';
import { GovernanceModule } from './modules/governance/governance.module';
import { AiModule } from './modules/ai/ai.module';
import { PolicyTemplatesModule } from './modules/policy-templates/policy-templates.module';
import { PrivacyModule } from './modules/privacy/privacy.module';
import { VendorsModule } from './modules/vendors/vendors.module';
import { EvidenceModule } from './modules/evidence/evidence.module';
import { AuditsModule } from './modules/audits/audits.module';
import { ExposureModule } from './modules/exposure/exposure.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { RbacModule } from './modules/rbac/rbac.module';
import { RisksModule } from './modules/risks/risks.module';
import { VcisoModule } from './modules/vciso/vciso.module';

@Module({
  imports: [
    ClsModule.forRoot({ global: true, middleware: { mount: true } }),
    DbModule,
    CommonModule,
    AuthModule,
    RbacModule,
    OrganizationsModule,
    FrameworksModule,
    QnrcsModule,
    ResilienceModule,
    RjcModule,
    IncidentsModule,
    GovernanceModule,
    AiModule,
    PolicyTemplatesModule,
    PrivacyModule,
    VendorsModule,
    EvidenceModule,
    AuditsModule,
    ExposureModule,
    ReportingModule,
    VcisoModule,
    RisksModule,
  ],
  controllers: [HealthController],
  providers: [
    // Ordem importa: autenticação -> organização ativa -> permissões.
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    // Transação de tenant (exterior) -> auditoria (interior, dentro da transação).
    { provide: APP_INTERCEPTOR, useClass: TenantTxInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
