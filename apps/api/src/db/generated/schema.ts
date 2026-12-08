// GERADO por `pnpm db:pull` a partir da base de dados — não editar à mão.
import {
  pgTable,
  index,
  foreignKey,
  pgPolicy,
  check,
  uuid,
  varchar,
  integer,
  jsonb,
  timestamp,
  numeric,
  date,
  boolean,
  text,
  uniqueIndex,
  unique,
  bigint,
  char,
  inet,
  bigserial,
  smallint,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { ltree, bytea } from '../custom-types';
import { sql } from 'drizzle-orm';

export const organizations = pgTable(
  'organizations',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    parentId: uuid('parent_id'),
    path: ltree('path').notNull(),
    name: varchar({ length: 255 }).notNull(),
    taxId: varchar('tax_id', { length: 50 }),
    orgType: varchar('org_type', { length: 30 }).notNull(),
    nis2Classification: varchar('nis2_classification', { length: 30 }),
    sector: varchar({ length: 100 }),
    riskAppetiteThreshold: integer('risk_appetite_threshold').default(9).notNull(),
    regulatoryProfile: varchar('regulatory_profile', { length: 10 }).default('PT').notNull(),
    cyberOfficerUserId: uuid('cyber_officer_user_id'),
    contactPoint: jsonb('contact_point'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    employees: integer(),
    annualTurnoverEur: numeric('annual_turnover_eur', { precision: 15, scale: 2 }),
    balanceSheetEur: numeric('balance_sheet_eur', { precision: 15, scale: 2 }),
    vendorNotificationHours: integer('vendor_notification_hours').default(12).notNull(),
    lossToleranceEur: numeric('loss_tolerance_eur', { precision: 15, scale: 2 }),
    complianceTarget: numeric('compliance_target', { precision: 5, scale: 2 }).default('85').notNull(),
    qnrcsLevel: varchar('qnrcs_level', { length: 20 }),
    qnrcsLevelNotifiedAt: date('qnrcs_level_notified_at'),
    qnrcsLevelReference: varchar('qnrcs_level_reference', { length: 255 }),
    qnrcsRiskScore: integer('qnrcs_risk_score'),
    doraEntityType: varchar('dora_entity_type', { length: 30 }),
    doraSimplifiedFramework: boolean('dora_simplified_framework').default(false).notNull(),
    qnrcsPublicGroup: varchar('qnrcs_public_group', { length: 1 }),
    doraAuthority: varchar('dora_authority', { length: 10 }),
    cyberOfficerNotifiedAt: date('cyber_officer_notified_at'),
    contactPointNotifiedAt: date('contact_point_notified_at'),
    doraNoWeekendDerogation: boolean('dora_no_weekend_derogation').default(false).notNull(),
    profileDescription: text('profile_description'),
  },
  (table) => [
    index('idx_organizations_path').using('gist', table.path.asc().nullsLast().op('gist_ltree_ops')),
    foreignKey({
      columns: [table.cyberOfficerUserId],
      foreignColumns: [users.id],
      name: 'fk_org_cyber_officer',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.parentId],
      foreignColumns: [table.id],
      name: 'organizations_parent_id_fkey',
    }).onDelete('restrict'),
    pgPolicy('org_delete', {
      as: 'permissive',
      for: 'delete',
      to: ['public'],
      using: sql`(id = ANY (app_org_ids()))`,
    }),
    pgPolicy('org_update', { as: 'permissive', for: 'update', to: ['public'] }),
    pgPolicy('org_insert', { as: 'permissive', for: 'insert', to: ['public'] }),
    pgPolicy('org_select', { as: 'permissive', for: 'select', to: ['public'] }),
    check('organizations_annual_turnover_eur_check', sql`annual_turnover_eur >= (0)::numeric`),
    check('organizations_balance_sheet_eur_check', sql`balance_sheet_eur >= (0)::numeric`),
    check(
      'organizations_compliance_target_check',
      sql`(compliance_target >= (0)::numeric) AND (compliance_target <= (100)::numeric)`,
    ),
    check(
      'organizations_dora_authority_check',
      sql`(dora_authority IS NULL) OR ((dora_authority)::text = ANY ((ARRAY['BDP'::character varying, 'ASF'::character varying, 'CMVM'::character varying])::text[]))`,
    ),
    check(
      'organizations_dora_entity_type_check',
      sql`(dora_entity_type IS NULL) OR ((dora_entity_type)::text = ANY ((ARRAY['FINANCIAL_ENTITY'::character varying, 'ICT_THIRD_PARTY_PROVIDER'::character varying])::text[]))`,
    ),
    check('organizations_employees_check', sql`employees >= 0`),
    check(
      'organizations_loss_tolerance_eur_check',
      sql`(loss_tolerance_eur IS NULL) OR (loss_tolerance_eur >= (0)::numeric)`,
    ),
    check(
      'organizations_nis2_classification_check',
      sql`(nis2_classification)::text = ANY ((ARRAY['ESSENTIAL'::character varying, 'IMPORTANT'::character varying, 'OUT_OF_SCOPE'::character varying])::text[])`,
    ),
    check(
      'organizations_org_type_check',
      sql`(org_type)::text = ANY ((ARRAY['HOLDING'::character varying, 'SUB_HOLDING'::character varying, 'SUBSIDIARY'::character varying, 'BUSINESS_UNIT'::character varying])::text[])`,
    ),
    check('organizations_profile_description_check', sql`length(profile_description) <= 4000`),
    check(
      'organizations_qnrcs_level_check',
      sql`(qnrcs_level IS NULL) OR ((qnrcs_level)::text = ANY ((ARRAY['BASICO'::character varying, 'SUBSTANCIAL'::character varying, 'ELEVADO'::character varying])::text[]))`,
    ),
    check(
      'organizations_qnrcs_level_notice_check',
      sql`(qnrcs_level IS NOT NULL) OR ((qnrcs_level_notified_at IS NULL) AND (qnrcs_level_reference IS NULL) AND (qnrcs_risk_score IS NULL))`,
    ),
    check(
      'organizations_qnrcs_public_group_check',
      sql`(qnrcs_public_group IS NULL) OR ((qnrcs_public_group)::text = ANY ((ARRAY['A'::character varying, 'B'::character varying])::text[]))`,
    ),
    check(
      'organizations_qnrcs_risk_score_check',
      sql`(qnrcs_risk_score IS NULL) OR ((qnrcs_risk_score >= 0) AND (qnrcs_risk_score <= 1200))`,
    ),
    check(
      'organizations_regulatory_profile_check',
      sql`(regulatory_profile)::text = ANY ((ARRAY['EU'::character varying, 'PT'::character varying])::text[])`,
    ),
    check(
      'organizations_vendor_notification_hours_check',
      sql`(vendor_notification_hours >= 1) AND (vendor_notification_hours <= 72)`,
    ),
  ],
);

export const users = pgTable(
  'users',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    email: varchar({ length: 255 }).notNull(),
    passwordHash: text('password_hash').notNull(),
    fullName: varchar('full_name', { length: 255 }).notNull(),
    mfaSecretEnc: bytea('mfa_secret_enc'),
    mfaEnabled: boolean('mfa_enabled').default(false).notNull(),
    uiTheme: varchar('ui_theme', { length: 15 }).default('SYSTEM').notNull(),
    isSuperAdmin: boolean('is_super_admin').default(false).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    failedLoginCount: integer('failed_login_count').default(0).notNull(),
    lockedUntil: timestamp('locked_until', { withTimezone: true, mode: 'string' }),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    mfaLastUsedStep: bigint('mfa_last_used_step', { mode: 'number' }),
    passwordChangedAt: timestamp('password_changed_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_users_email_lower').using('btree', sql`lower((email)::text)`),
    unique('users_email_key').on(table.email),
    check(
      'users_ui_theme_check',
      sql`(ui_theme)::text = ANY ((ARRAY['LIGHT'::character varying, 'DARK'::character varying, 'SYSTEM'::character varying])::text[])`,
    ),
  ],
);

export const userSessions = pgTable(
  'user_sessions',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    refreshTokenHash: char('refresh_token_hash', { length: 64 }).notNull(),
    userAgent: text('user_agent'),
    ipAddress: inet('ip_address'),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
    replacedBy: uuid('replaced_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_user_sessions_user')
      .using('btree', table.userId.asc().nullsLast().op('uuid_ops'))
      .where(sql`(revoked_at IS NULL)`),
    foreignKey({
      columns: [table.replacedBy],
      foreignColumns: [table.id],
      name: 'user_sessions_replaced_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'user_sessions_user_id_fkey',
    }).onDelete('cascade'),
    unique('user_sessions_refresh_token_hash_key').on(table.refreshTokenHash),
  ],
);

export const frameworks = pgTable(
  'frameworks',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    code: varchar({ length: 50 }).notNull(),
    name: varchar({ length: 255 }).notNull(),
    version: varchar({ length: 50 }).notNull(),
    frameworkType: varchar('framework_type', { length: 20 }).notNull(),
    isPivot: boolean('is_pivot').default(false).notNull(),
    shortName: varchar('short_name', { length: 50 }),
    description: text(),
  },
  (table) => [
    uniqueIndex('uq_frameworks_single_pivot')
      .using('btree', table.isPivot.asc().nullsLast().op('bool_ops'))
      .where(sql`is_pivot`),
    unique('frameworks_code_key').on(table.code),
    check(
      'frameworks_framework_type_check',
      sql`(framework_type)::text = ANY ((ARRAY['STANDARD'::character varying, 'REGULATION'::character varying, 'ATTESTATION'::character varying])::text[])`,
    ),
  ],
);

export const maturityAssessments = pgTable(
  'maturity_assessments',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    frameworkId: uuid('framework_id').notNull(),
    title: varchar({ length: 255 }).notNull(),
    targetMaturity: integer('target_maturity').default(3).notNull(),
    status: varchar({ length: 30 }).default('IN_PROGRESS').notNull(),
    createdBy: uuid('created_by'),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    questionnaireAnswers: jsonb('questionnaire_answers').default({}).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'maturity_assessments_created_by_fkey',
    }),
    foreignKey({
      columns: [table.frameworkId],
      foreignColumns: [frameworks.id],
      name: 'maturity_assessments_framework_id_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'maturity_assessments_organization_id_fkey',
    }).onDelete('cascade'),
    unique('maturity_assessments_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'maturity_assessments_status_check',
      sql`(status)::text = ANY ((ARRAY['IN_PROGRESS'::character varying, 'COMPLETED'::character varying, 'ARCHIVED'::character varying])::text[])`,
    ),
    check(
      'maturity_assessments_target_maturity_check',
      sql`(target_maturity >= 1) AND (target_maturity <= 5)`,
    ),
  ],
);

export const organizationControls = pgTable(
  'organization_controls',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    controlId: uuid('control_id').notNull(),
    scopeOrigin: varchar('scope_origin', { length: 30 }).default('LOCAL').notNull(),
    isApplicable: boolean('is_applicable').default(true).notNull(),
    justification: text(),
    implementationStatus: varchar('implementation_status', { length: 30 }).default('NOT_STARTED').notNull(),
    ownerUserId: uuid('owner_user_id'),
    dueDate: date('due_date'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    controlFrequency: varchar('control_frequency', { length: 20 }),
  },
  (table) => [
    index('idx_organization_controls_control').using(
      'btree',
      table.controlId.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.controlId],
      foreignColumns: [frameworkControls.id],
      name: 'organization_controls_control_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'organization_controls_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
      name: 'organization_controls_owner_user_id_fkey',
    }).onDelete('set null'),
    unique('organization_controls_organization_id_control_id_key').on(table.controlId, table.organizationId),
    unique('organization_controls_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'organization_controls_control_frequency_check',
      sql`(control_frequency)::text = ANY ((ARRAY['CONTINUOUS'::character varying, 'DAILY'::character varying, 'WEEKLY'::character varying, 'MONTHLY'::character varying, 'QUARTERLY'::character varying, 'ANNUAL'::character varying, 'AD_HOC'::character varying])::text[])`,
    ),
    check(
      'organization_controls_implementation_status_check',
      sql`(implementation_status)::text = ANY ((ARRAY['NOT_STARTED'::character varying, 'IN_PROGRESS'::character varying, 'IMPLEMENTED'::character varying, 'NEEDS_REVIEW'::character varying])::text[])`,
    ),
    check(
      'organization_controls_scope_origin_check',
      sql`(scope_origin)::text = ANY ((ARRAY['MANDATORY_GROUP'::character varying, 'RECOMMENDED_GROUP'::character varying, 'LOCAL'::character varying])::text[])`,
    ),
  ],
);

export const assessmentResponses = pgTable(
  'assessment_responses',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    assessmentId: uuid('assessment_id').notNull(),
    controlId: uuid('control_id').notNull(),
    currentMaturity: integer('current_maturity').notNull(),
    notes: text(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.assessmentId],
      foreignColumns: [maturityAssessments.id, maturityAssessments.organizationId],
      name: 'assessment_responses_assessment_id_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.controlId],
      foreignColumns: [frameworkControls.id],
      name: 'assessment_responses_control_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'assessment_responses_organization_id_fkey',
    }).onDelete('cascade'),
    unique('assessment_responses_assessment_id_control_id_key').on(table.assessmentId, table.controlId),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'assessment_responses_current_maturity_check',
      sql`(current_maturity >= 0) AND (current_maturity <= 5)`,
    ),
  ],
);

export const businessProcesses = pgTable(
  'business_processes',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    name: varchar({ length: 255 }).notNull(),
    department: varchar({ length: 100 }),
    ownerUserId: uuid('owner_user_id'),
    mtpdHours: integer('mtpd_hours').notNull(),
    rtoHours: integer('rto_hours').notNull(),
    rpoHours: integer('rpo_hours').notNull(),
    criticality: varchar({ length: 20 }).notNull(),
    impactMatrix: jsonb('impact_matrix').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'business_processes_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
      name: 'business_processes_owner_user_id_fkey',
    }).onDelete('set null'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'business_processes_criticality_check',
      sql`(criticality)::text = ANY ((ARRAY['LOW'::character varying, 'MEDIUM'::character varying, 'HIGH'::character varying, 'CRITICAL'::character varying])::text[])`,
    ),
  ],
);

export const controlExceptions = pgTable(
  'control_exceptions',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    organizationControlId: uuid('organization_control_id'),
    policyId: uuid('policy_id'),
    riskId: uuid('risk_id'),
    justification: text().notNull(),
    compensatingControls: text('compensating_controls'),
    status: varchar({ length: 20 }).default('REQUESTED').notNull(),
    requestedBy: uuid('requested_by'),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
    expiresAt: date('expires_at').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    decisionNotes: text('decision_notes'),
  },
  (table) => [
    foreignKey({
      columns: [table.approvedBy],
      foreignColumns: [users.id],
      name: 'control_exceptions_approved_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationControlId],
      foreignColumns: [organizationControls.id],
      name: 'control_exceptions_organization_control_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'control_exceptions_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.requestedBy],
      foreignColumns: [users.id],
      name: 'control_exceptions_requested_by_fkey',
    }),
    foreignKey({
      columns: [table.riskId],
      foreignColumns: [risks.id],
      name: 'control_exceptions_risk_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.policyId],
      foreignColumns: [policies.id],
      name: 'fk_exception_policy',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('control_exceptions_check', sql`(organization_control_id IS NOT NULL) OR (policy_id IS NOT NULL)`),
    check(
      'control_exceptions_status_check',
      sql`(status)::text = ANY ((ARRAY['REQUESTED'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying, 'EXPIRED'::character varying, 'REVOKED'::character varying])::text[])`,
    ),
  ],
);

export const policies = pgTable(
  'policies',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    code: varchar({ length: 50 }).notNull(),
    title: varchar({ length: 255 }).notNull(),
    scope: varchar({ length: 30 }).default('LOCAL').notNull(),
    reviewCycleMonths: integer('review_cycle_months').default(12).notNull(),
    nextReviewDate: date('next_review_date'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    templateId: uuid('template_id'),
    source: varchar({ length: 10 }).default('MANUAL').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'policies_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.templateId],
      foreignColumns: [policyTemplates.id],
      name: 'policies_template_id_fkey',
    }).onDelete('set null'),
    unique('policies_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('group_shared_read', {
      as: 'permissive',
      for: 'select',
      to: ['public'],
      using: sql`(((scope)::text = ANY ((ARRAY['MANDATORY_GROUP'::character varying, 'RECOMMENDED_GROUP'::character varying])::text[])) AND (organization_id = ANY (app_ancestor_org_ids())))`,
    }),
    pgPolicy('tenant_isolation', { as: 'permissive', for: 'all', to: ['public'] }),
    check(
      'policies_scope_check',
      sql`(scope)::text = ANY ((ARRAY['MANDATORY_GROUP'::character varying, 'RECOMMENDED_GROUP'::character varying, 'LOCAL'::character varying])::text[])`,
    ),
    check(
      'policies_source_check',
      sql`(source)::text = ANY ((ARRAY['MANUAL'::character varying, 'TEMPLATE'::character varying, 'UPLOAD'::character varying])::text[])`,
    ),
  ],
);

export const controlTests = pgTable(
  'control_tests',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    organizationControlId: uuid('organization_control_id').notNull(),
    auditId: uuid('audit_id'),
    testType: varchar('test_type', { length: 30 }).notNull(),
    testProcedure: text('test_procedure').notNull(),
    controlFrequency: varchar('control_frequency', { length: 20 }),
    periodStart: date('period_start'),
    periodEnd: date('period_end'),
    populationSize: integer('population_size'),
    sampleSize: integer('sample_size'),
    exceptionsFound: integer('exceptions_found').default(0).notNull(),
    result: varchar({ length: 20 }).default('PENDING').notNull(),
    testedBy: uuid('tested_by'),
    testedAt: timestamp('tested_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    sampleEvidenceIds: uuid('sample_evidence_ids').array().default(['']).notNull(),
    exceptionsDescription: text('exceptions_description'),
    conclusion: text(),
    createdBy: uuid('created_by'),
  },
  (table) => [
    index('idx_control_tests_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('timestamptz_ops'),
      table.organizationControlId.asc().nullsLast().op('timestamptz_ops'),
      table.testedAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'control_tests_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationControlId],
      foreignColumns: [organizationControls.id],
      name: 'control_tests_organization_control_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'control_tests_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.testedBy],
      foreignColumns: [users.id],
      name: 'control_tests_tested_by_fkey',
    }),
    foreignKey({
      columns: [table.auditId],
      foreignColumns: [audits.id],
      name: 'fk_control_test_audit',
    }).onDelete('set null'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'chk_control_tests_exceptions',
      sql`(exceptions_found >= 0) AND ((sample_size IS NULL) OR (exceptions_found <= sample_size))`,
    ),
    check(
      'chk_control_tests_period',
      sql`(period_end IS NULL) OR (period_start IS NULL) OR (period_end >= period_start)`,
    ),
    check(
      'chk_control_tests_sample',
      sql`(sample_size IS NULL) OR (population_size IS NULL) OR (sample_size <= population_size)`,
    ),
    check(
      'control_tests_control_frequency_check',
      sql`(control_frequency)::text = ANY ((ARRAY['CONTINUOUS'::character varying, 'DAILY'::character varying, 'WEEKLY'::character varying, 'MONTHLY'::character varying, 'QUARTERLY'::character varying, 'ANNUAL'::character varying, 'AD_HOC'::character varying])::text[])`,
    ),
    check(
      'control_tests_result_check',
      sql`(result)::text = ANY ((ARRAY['PENDING'::character varying, 'PASSED'::character varying, 'PASSED_WITH_EXCEPTIONS'::character varying, 'FAILED'::character varying])::text[])`,
    ),
    check(
      'control_tests_test_type_check',
      sql`(test_type)::text = ANY (ARRAY[('DESIGN'::character varying)::text, ('OPERATING_EFFECTIVENESS'::character varying)::text])`,
    ),
  ],
);

export const policyVersions = pgTable(
  'policy_versions',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    policyId: uuid('policy_id').notNull(),
    versionNumber: varchar('version_number', { length: 20 }).notNull(),
    contentMarkdown: text('content_markdown').notNull(),
    status: varchar({ length: 20 }).default('DRAFT').notNull(),
    sha256Hash: char('sha256_hash', { length: 64 }),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
    approvalIp: inet('approval_ip'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    changeSummary: text('change_summary'),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'string' }),
  },
  (table) => [
    foreignKey({
      columns: [table.approvedBy],
      foreignColumns: [users.id],
      name: 'policy_versions_approved_by_fkey',
    }),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'policy_versions_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'policy_versions_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId, table.policyId],
      foreignColumns: [policies.id, policies.organizationId],
      name: 'policy_versions_policy_id_organization_id_fkey',
    }).onDelete('cascade'),
    unique('policy_versions_policy_id_version_number_key').on(table.policyId, table.versionNumber),
    unique('policy_versions_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('group_shared_read', {
      as: 'permissive',
      for: 'select',
      to: ['public'],
      using: sql`(((status)::text = ANY ((ARRAY['PUBLISHED'::character varying, 'ARCHIVED'::character varying])::text[])) AND (organization_id = ANY (app_ancestor_org_ids())) AND (EXISTS ( SELECT 1
   FROM policies p
  WHERE ((p.id = policy_versions.policy_id) AND ((p.scope)::text = ANY ((ARRAY['MANDATORY_GROUP'::character varying, 'RECOMMENDED_GROUP'::character varying])::text[]))))))`,
    }),
    pgPolicy('tenant_isolation', { as: 'permissive', for: 'all', to: ['public'] }),
    check(
      'policy_versions_status_check',
      sql`(status)::text = ANY ((ARRAY['DRAFT'::character varying, 'IN_REVIEW'::character varying, 'APPROVED'::character varying, 'PUBLISHED'::character varying, 'ARCHIVED'::character varying])::text[])`,
    ),
  ],
);

export const policyLocalAddenda = pgTable(
  'policy_local_addenda',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    policyVersionId: uuid('policy_version_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    contentMarkdown: text('content_markdown').notNull(),
    status: varchar({ length: 20 }).default('DRAFT').notNull(),
    sha256Hash: char('sha256_hash', { length: 64 }),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
    approvalIp: inet('approval_ip'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    publishedAt: timestamp('published_at', { withTimezone: true, mode: 'string' }),
  },
  (table) => [
    foreignKey({
      columns: [table.approvedBy],
      foreignColumns: [users.id],
      name: 'policy_local_addenda_approved_by_fkey',
    }),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'policy_local_addenda_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'policy_local_addenda_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.policyVersionId],
      foreignColumns: [policyVersions.id],
      name: 'policy_local_addenda_policy_version_id_fkey',
    }).onDelete('cascade'),
    unique('policy_local_addenda_policy_version_id_organization_id_key').on(
      table.organizationId,
      table.policyVersionId,
    ),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'policy_local_addenda_status_check',
      sql`(status)::text = ANY ((ARRAY['DRAFT'::character varying, 'IN_REVIEW'::character varying, 'APPROVED'::character varying, 'PUBLISHED'::character varying, 'ARCHIVED'::character varying])::text[])`,
    ),
  ],
);

export const policyAcknowledgments = pgTable(
  'policy_acknowledgments',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    policyVersionId: uuid('policy_version_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    userId: uuid('user_id').notNull(),
    isBoardMember: boolean('is_board_member').default(false).notNull(),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true, mode: 'string' }),
    requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_policy_ack_user')
      .using('btree', table.userId.asc().nullsLast().op('uuid_ops'))
      .where(sql`(acknowledged_at IS NULL)`),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'policy_acknowledgments_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.policyVersionId],
      foreignColumns: [policyVersions.id],
      name: 'policy_acknowledgments_policy_version_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'policy_acknowledgments_user_id_fkey',
    }).onDelete('cascade'),
    unique('policy_acknowledgments_policy_version_id_organization_id_us_key').on(
      table.organizationId,
      table.policyVersionId,
      table.userId,
    ),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const managementReviews = pgTable(
  'management_reviews',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    reviewDate: date('review_date').notNull(),
    inputs: jsonb().notNull(),
    decisions: text().notNull(),
    attendees: uuid().array().notNull(),
    minutesEvidenceId: uuid('minutes_evidence_id'),
    approvedBy: uuid('approved_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    title: varchar({ length: 255 }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
    createdBy: uuid('created_by'),
  },
  (table) => [
    foreignKey({
      columns: [table.minutesEvidenceId],
      foreignColumns: [evidences.id],
      name: 'fk_review_minutes',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.approvedBy],
      foreignColumns: [users.id],
      name: 'management_reviews_approved_by_fkey',
    }),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'management_reviews_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'management_reviews_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const securityObjectives = pgTable(
  'security_objectives',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    title: varchar({ length: 255 }).notNull(),
    kpiCode: varchar('kpi_code', { length: 50 }),
    targetValue: numeric('target_value', { precision: 10, scale: 2 }),
    currentValue: numeric('current_value', { precision: 10, scale: 2 }),
    ownerUserId: uuid('owner_user_id'),
    dueDate: date('due_date'),
    status: varchar({ length: 20 }).default('ON_TRACK').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'security_objectives_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
      name: 'security_objectives_owner_user_id_fkey',
    }).onDelete('set null'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'security_objectives_status_check',
      sql`(status)::text = ANY ((ARRAY['ON_TRACK'::character varying, 'AT_RISK'::character varying, 'OFF_TRACK'::character varying, 'ACHIEVED'::character varying])::text[])`,
    ),
  ],
);

export const incidentSubmissions = pgTable(
  'incident_submissions',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    incidentId: uuid('incident_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    regime: varchar({ length: 10 }).notNull(),
    stage: varchar({ length: 30 }).notNull(),
    recipient: varchar({ length: 100 }).notNull(),
    dueAt: timestamp('due_at', { withTimezone: true, mode: 'string' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'string' }),
    submittedBy: uuid('submitted_by'),
    payload: jsonb().notNull(),
    sha256Hash: char('sha256_hash', { length: 64 }),
    externalReference: varchar('external_reference', { length: 100 }),
    delayJustification: text('delay_justification'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_incident_submissions_due')
      .using('btree', table.dueAt.asc().nullsLast().op('timestamptz_ops'))
      .where(sql`(submitted_at IS NULL)`),
    foreignKey({
      columns: [table.incidentId, table.organizationId],
      foreignColumns: [securityIncidents.id, securityIncidents.organizationId],
      name: 'incident_submissions_incident_id_organization_id_fkey',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'incident_submissions_organization_id_fkey',
    }),
    foreignKey({
      columns: [table.submittedBy],
      foreignColumns: [users.id],
      name: 'incident_submissions_submitted_by_fkey',
    }),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'incident_submissions_regime_check',
      sql`(regime)::text = ANY ((ARRAY['NIS2'::character varying, 'GDPR'::character varying, 'DORA'::character varying])::text[])`,
    ),
    check(
      'incident_submissions_stage_check',
      sql`(stage)::text = ANY ((ARRAY['EARLY_WARNING'::character varying, 'NOTIFICATION'::character varying, 'INTERMEDIATE_REPORT'::character varying, 'PROGRESS_REPORT'::character varying, 'END_OF_IMPACT'::character varying, 'FINAL_REPORT'::character varying, 'SA_NOTIFICATION'::character varying, 'SA_SUPPLEMENT'::character varying, 'DATA_SUBJECT_COMMUNICATION'::character varying, 'DORA_INITIAL'::character varying, 'DORA_INTERMEDIATE'::character varying, 'DORA_FINAL'::character varying])::text[])`,
    ),
  ],
);

export const evidenceCollectors = pgTable(
  'evidence_collectors',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    targetControlId: uuid('target_control_id').notNull(),
    name: varchar({ length: 150 }).notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    validityDays: integer('validity_days').default(30).notNull(),
    lastReceivedAt: timestamp('last_received_at', { withTimezone: true, mode: 'string' }),
    isActive: boolean('is_active').default(true).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' })
      .default(sql`(now() + '365 days'::interval)`)
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
    tokenPrefix: varchar('token_prefix', { length: 12 }),
    receivedCount: integer('received_count').default(0).notNull(),
  },
  (table) => [
    index('idx_evidence_collectors_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'evidence_collectors_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'evidence_collectors_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.targetControlId],
      foreignColumns: [frameworkControls.id],
      name: 'evidence_collectors_target_control_id_fkey',
    }).onDelete('cascade'),
    unique('evidence_collectors_token_hash_key').on(table.tokenHash),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const evidences = pgTable(
  'evidences',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    title: varchar({ length: 255 }).notNull(),
    sourceType: varchar('source_type', { length: 20 }).default('MANUAL_UPLOAD').notNull(),
    filePath: text('file_path').notNull(),
    mimeType: varchar('mime_type', { length: 100 }).notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }).notNull(),
    sha256Hash: char('sha256_hash', { length: 64 }).notNull(),
    status: varchar({ length: 20 }).default('VALID').notNull(),
    validFrom: date('valid_from')
      .default(sql`CURRENT_DATE`)
      .notNull(),
    validUntil: date('valid_until'),
    uploadedBy: uuid('uploaded_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    description: text(),
    originalFilename: varchar('original_filename', { length: 255 }),
    collectorId: uuid('collector_id'),
    rejectionReason: text('rejection_reason'),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true, mode: 'string' }),
  },
  (table) => [
    index('idx_evidences_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('text_ops'),
      table.status.asc().nullsLast().op('text_ops'),
      table.createdAt.desc().nullsFirst().op('text_ops'),
    ),
    index('idx_evidences_valid_until')
      .using('btree', table.validUntil.asc().nullsLast().op('date_ops'))
      .where(
        sql`((status)::text = ANY ((ARRAY['VALID'::character varying, 'EXPIRING_SOON'::character varying])::text[]))`,
      ),
    foreignKey({
      columns: [table.collectorId],
      foreignColumns: [evidenceCollectors.id],
      name: 'evidences_collector_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'evidences_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.uploadedBy],
      foreignColumns: [users.id],
      name: 'evidences_uploaded_by_fkey',
    }),
    unique('evidences_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'evidences_source_type_check',
      sql`(source_type)::text = ANY ((ARRAY['MANUAL_UPLOAD'::character varying, 'API_WEBHOOK'::character varying, 'SYSTEM_GENERATED'::character varying])::text[])`,
    ),
    check(
      'evidences_status_check',
      sql`(status)::text = ANY ((ARRAY['VALID'::character varying, 'EXPIRING_SOON'::character varying, 'EXPIRED'::character varying, 'REJECTED'::character varying])::text[])`,
    ),
  ],
);

export const processingActivities = pgTable(
  'processing_activities',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    name: varchar({ length: 255 }).notNull(),
    role: varchar({ length: 20 }).notNull(),
    purposes: text().notNull(),
    lawfulBasis: varchar('lawful_basis', { length: 30 }).notNull(),
    dataSubjectCategories: text('data_subject_categories').array().notNull(),
    personalDataCategories: text('personal_data_categories').array().notNull(),
    specialCategories: boolean('special_categories').default(false).notNull(),
    recipients: text().array(),
    internationalTransfers: jsonb('international_transfers'),
    retentionPeriod: text('retention_period').notNull(),
    securityMeasuresSummary: text('security_measures_summary'),
    businessProcessId: uuid('business_process_id'),
    ownerUserId: uuid('owner_user_id'),
    dpiaRequired: boolean('dpia_required'),
    nextReviewDate: date('next_review_date'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    dpiaScreening: jsonb('dpia_screening').default({}).notNull(),
    dataSource: text('data_source'),
  },
  (table) => [
    index('idx_processing_activities_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.businessProcessId],
      foreignColumns: [businessProcesses.id],
      name: 'processing_activities_business_process_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'processing_activities_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
      name: 'processing_activities_owner_user_id_fkey',
    }).onDelete('set null'),
    unique('processing_activities_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'processing_activities_lawful_basis_check',
      sql`(lawful_basis)::text = ANY ((ARRAY['CONSENT'::character varying, 'CONTRACT'::character varying, 'LEGAL_OBLIGATION'::character varying, 'VITAL_INTERESTS'::character varying, 'PUBLIC_TASK'::character varying, 'LEGITIMATE_INTERESTS'::character varying])::text[])`,
    ),
    check(
      'processing_activities_role_check',
      sql`(role)::text = ANY ((ARRAY['CONTROLLER'::character varying, 'JOINT_CONTROLLER'::character varying, 'PROCESSOR'::character varying])::text[])`,
    ),
  ],
);

export const dpias = pgTable(
  'dpias',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    processingActivityId: uuid('processing_activity_id').notNull(),
    necessityAssessment: text('necessity_assessment').notNull(),
    risksToRights: jsonb('risks_to_rights').notNull(),
    mitigationMeasures: text('mitigation_measures').notNull(),
    residualRisk: varchar('residual_risk', { length: 20 }).notNull(),
    dpoOpinion: text('dpo_opinion'),
    priorConsultationRequired: boolean('prior_consultation_required').default(false).notNull(),
    status: varchar({ length: 20 }).default('DRAFT').notNull(),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
    nextReviewDate: date('next_review_date'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    title: varchar({ length: 255 }),
    dpoOpinionAt: timestamp('dpo_opinion_at', { withTimezone: true, mode: 'string' }),
    createdBy: uuid('created_by'),
  },
  (table) => [
    foreignKey({
      columns: [table.approvedBy],
      foreignColumns: [users.id],
      name: 'dpias_approved_by_fkey',
    }),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'dpias_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'dpias_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.processingActivityId],
      foreignColumns: [processingActivities.id],
      name: 'dpias_processing_activity_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'dpias_residual_risk_check',
      sql`(residual_risk)::text = ANY ((ARRAY['LOW'::character varying, 'MEDIUM'::character varying, 'HIGH'::character varying])::text[])`,
    ),
    check(
      'dpias_status_check',
      sql`(status)::text = ANY ((ARRAY['DRAFT'::character varying, 'IN_REVIEW'::character varying, 'APPROVED'::character varying, 'REQUIRES_REVIEW'::character varying])::text[])`,
    ),
  ],
);

export const audits = pgTable(
  'audits',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    title: varchar({ length: 255 }).notNull(),
    auditType: varchar('audit_type', { length: 30 }).notNull(),
    frameworkId: uuid('framework_id').notNull(),
    leadAuditorId: uuid('lead_auditor_id'),
    auditFirm: varchar('audit_firm', { length: 255 }),
    scheduledDate: date('scheduled_date').notNull(),
    periodStart: date('period_start'),
    periodEnd: date('period_end'),
    opinion: varchar({ length: 20 }),
    status: varchar({ length: 20 }).default('PLANNED').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    scope: text(),
    createdBy: uuid('created_by'),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
    conclusion: text(),
  },
  (table) => [
    index('idx_audits_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('date_ops'),
      table.scheduledDate.desc().nullsFirst().op('date_ops'),
    ),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'audits_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.frameworkId],
      foreignColumns: [frameworks.id],
      name: 'audits_framework_id_fkey',
    }),
    foreignKey({
      columns: [table.leadAuditorId],
      foreignColumns: [users.id],
      name: 'audits_lead_auditor_id_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'audits_organization_id_fkey',
    }).onDelete('cascade'),
    unique('audits_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'audits_audit_type_check',
      sql`(audit_type)::text = ANY ((ARRAY['INTERNAL_GROUP'::character varying, 'INTERNAL_LOCAL'::character varying, 'EXTERNAL_CERTIFICATION'::character varying, 'SOC2_TYPE_I'::character varying, 'SOC2_TYPE_II'::character varying, 'REGULATORY_INSPECTION'::character varying])::text[])`,
    ),
    check(
      'audits_check',
      sql`((audit_type)::text <> 'SOC2_TYPE_II'::text) OR ((period_start IS NOT NULL) AND (period_end > period_start))`,
    ),
    check(
      'audits_opinion_check',
      sql`(opinion)::text = ANY ((ARRAY['UNQUALIFIED'::character varying, 'QUALIFIED'::character varying, 'ADVERSE'::character varying, 'DISCLAIMER'::character varying])::text[])`,
    ),
    check(
      'audits_status_check',
      sql`(status)::text = ANY ((ARRAY['PLANNED'::character varying, 'IN_PROGRESS'::character varying, 'COMPLETED'::character varying])::text[])`,
    ),
  ],
);

export const dataSubjectRequests = pgTable(
  'data_subject_requests',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    requestType: varchar('request_type', { length: 30 }).notNull(),
    requesterReference: varchar('requester_reference', { length: 255 }).notNull(),
    requesterDetailsEnc: bytea('requester_details_enc'),
    receivedAt: timestamp('received_at', { withTimezone: true, mode: 'string' }).notNull(),
    identityVerifiedAt: timestamp('identity_verified_at', { withTimezone: true, mode: 'string' }),
    dueAt: timestamp('due_at', { withTimezone: true, mode: 'string' }).notNull(),
    extendedDueAt: timestamp('extended_due_at', { withTimezone: true, mode: 'string' }),
    extensionReason: text('extension_reason'),
    status: varchar({ length: 20 }).default('RECEIVED').notNull(),
    responseSummary: text('response_summary'),
    assigneeId: uuid('assignee_id'),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_dsr_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('text_ops'),
      table.status.asc().nullsLast().op('text_ops'),
    ),
    foreignKey({
      columns: [table.assigneeId],
      foreignColumns: [users.id],
      name: 'data_subject_requests_assignee_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'data_subject_requests_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'data_subject_requests_request_type_check',
      sql`(request_type)::text = ANY ((ARRAY['ACCESS'::character varying, 'RECTIFICATION'::character varying, 'ERASURE'::character varying, 'RESTRICTION'::character varying, 'PORTABILITY'::character varying, 'OBJECTION'::character varying, 'AUTOMATED_DECISION'::character varying])::text[])`,
    ),
    check(
      'data_subject_requests_status_check',
      sql`(status)::text = ANY ((ARRAY['RECEIVED'::character varying, 'VERIFYING'::character varying, 'IN_PROGRESS'::character varying, 'COMPLETED'::character varying, 'REJECTED'::character varying])::text[])`,
    ),
  ],
);

export const auditRequests = pgTable(
  'audit_requests',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    auditId: uuid('audit_id').notNull(),
    organizationControlId: uuid('organization_control_id'),
    description: text().notNull(),
    assigneeId: uuid('assignee_id'),
    dueDate: date('due_date'),
    status: varchar({ length: 20 }).default('OPEN').notNull(),
    evidenceIds: uuid('evidence_ids').array().default(['']).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'string' }),
    submittedBy: uuid('submitted_by'),
    submissionNote: text('submission_note'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'string' }),
    reviewedBy: uuid('reviewed_by'),
    reviewComment: text('review_comment'),
  },
  (table) => [
    index('idx_audit_requests_assignee')
      .using('btree', table.assigneeId.asc().nullsLast().op('uuid_ops'))
      .where(
        sql`((status)::text = ANY ((ARRAY['OPEN'::character varying, 'RETURNED'::character varying])::text[]))`,
      ),
    index('idx_audit_requests_audit').using(
      'btree',
      table.auditId.asc().nullsLast().op('text_ops'),
      table.status.asc().nullsLast().op('text_ops'),
    ),
    foreignKey({
      columns: [table.assigneeId],
      foreignColumns: [users.id],
      name: 'audit_requests_assignee_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId, table.auditId],
      foreignColumns: [audits.id, audits.organizationId],
      name: 'audit_requests_audit_id_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationControlId],
      foreignColumns: [organizationControls.id],
      name: 'audit_requests_organization_control_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'audit_requests_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.reviewedBy],
      foreignColumns: [users.id],
      name: 'audit_requests_reviewed_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.submittedBy],
      foreignColumns: [users.id],
      name: 'audit_requests_submitted_by_fkey',
    }).onDelete('set null'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'audit_requests_status_check',
      sql`(status)::text = ANY ((ARRAY['OPEN'::character varying, 'SUBMITTED'::character varying, 'ACCEPTED'::character varying, 'RETURNED'::character varying])::text[])`,
    ),
  ],
);

export const frameworkControls = pgTable(
  'framework_controls',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    frameworkId: uuid('framework_id').notNull(),
    parentControlId: uuid('parent_control_id'),
    controlCode: varchar('control_code', { length: 50 }).notNull(),
    domain: varchar({ length: 255 }).notNull(),
    title: varchar({ length: 500 }).notNull(),
    description: text().notNull(),
    tscCategory: varchar('tsc_category', { length: 30 }),
    regulatoryWeight: integer('regulatory_weight').default(50).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    ownControl: boolean('own_control').default(false).notNull(),
  },
  (table) => [
    index('idx_framework_controls_parent').using(
      'btree',
      table.parentControlId.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.frameworkId],
      foreignColumns: [frameworks.id],
      name: 'framework_controls_framework_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.parentControlId],
      foreignColumns: [table.id],
      name: 'framework_controls_parent_control_id_fkey',
    }).onDelete('cascade'),
    unique('framework_controls_framework_id_control_code_key').on(table.controlCode, table.frameworkId),
    check(
      'framework_controls_regulatory_weight_check',
      sql`(regulatory_weight >= 1) AND (regulatory_weight <= 100)`,
    ),
    check(
      'framework_controls_tsc_category_check',
      sql`(tsc_category)::text = ANY ((ARRAY['SECURITY'::character varying, 'AVAILABILITY'::character varying, 'PROCESSING_INTEGRITY'::character varying, 'CONFIDENTIALITY'::character varying, 'PRIVACY'::character varying])::text[])`,
    ),
  ],
);

export const organizationFrameworks = pgTable(
  'organization_frameworks',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    frameworkId: uuid('framework_id').notNull(),
    scopeStatement: text('scope_statement'),
    soc2Categories: varchar('soc2_categories', { length: 30 }).array(),
    targetScore: numeric('target_score', { precision: 5, scale: 2 }).default('85').notNull(),
    targetDate: date('target_date'),
    certificationStatus: varchar('certification_status', { length: 30 }).default('NOT_STARTED').notNull(),
    certifiedUntil: date('certified_until'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    scopeOrigin: varchar('scope_origin', { length: 30 }).default('LOCAL').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.frameworkId],
      foreignColumns: [frameworks.id],
      name: 'organization_frameworks_framework_id_fkey',
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'organization_frameworks_organization_id_fkey',
    }).onDelete('cascade'),
    unique('organization_frameworks_organization_id_framework_id_key').on(
      table.frameworkId,
      table.organizationId,
    ),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'organization_frameworks_certification_status_check',
      sql`(certification_status)::text = ANY ((ARRAY['NOT_STARTED'::character varying, 'READINESS'::character varying, 'AUDIT_SCHEDULED'::character varying, 'CERTIFIED'::character varying, 'ATTESTED'::character varying, 'EXPIRED'::character varying, 'NOT_APPLICABLE'::character varying])::text[])`,
    ),
    check(
      'organization_frameworks_scope_origin_check',
      sql`(scope_origin)::text = ANY ((ARRAY['MANDATORY_GROUP'::character varying, 'RECOMMENDED_GROUP'::character varying, 'LOCAL'::character varying])::text[])`,
    ),
  ],
);

export const risks = pgTable(
  'risks',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    assetId: uuid('asset_id'),
    title: varchar({ length: 255 }).notNull(),
    threatDescription: text('threat_description'),
    inherentLikelihood: integer('inherent_likelihood').notNull(),
    inherentImpact: integer('inherent_impact').notNull(),
    residualLikelihood: integer('residual_likelihood'),
    residualImpact: integer('residual_impact'),
    treatmentStrategy: varchar('treatment_strategy', { length: 30 }),
    acceptedBy: uuid('accepted_by'),
    acceptedAt: timestamp('accepted_at', { withTimezone: true, mode: 'string' }),
    holdingApprovedBy: uuid('holding_approved_by'),
    status: varchar({ length: 30 }).default('OPEN').notNull(),
    ownerUserId: uuid('owner_user_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    treatmentPlan: text('treatment_plan'),
    acceptanceJustification: text('acceptance_justification'),
  },
  (table) => [
    index('idx_risks_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('text_ops'),
      table.status.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.acceptedBy],
      foreignColumns: [users.id],
      name: 'risks_accepted_by_fkey',
    }),
    foreignKey({
      columns: [table.assetId],
      foreignColumns: [assets.id],
      name: 'risks_asset_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.holdingApprovedBy],
      foreignColumns: [users.id],
      name: 'risks_holding_approved_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'risks_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
      name: 'risks_owner_user_id_fkey',
    }).onDelete('set null'),
    unique('risks_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('risks_inherent_impact_check', sql`(inherent_impact >= 1) AND (inherent_impact <= 5)`),
    check('risks_inherent_likelihood_check', sql`(inherent_likelihood >= 1) AND (inherent_likelihood <= 5)`),
    check('risks_residual_impact_check', sql`(residual_impact >= 1) AND (residual_impact <= 5)`),
    check('risks_residual_likelihood_check', sql`(residual_likelihood >= 1) AND (residual_likelihood <= 5)`),
    check(
      'risks_status_check',
      sql`(status)::text = ANY ((ARRAY['OPEN'::character varying, 'IN_TREATMENT'::character varying, 'ACCEPTED'::character varying, 'CLOSED'::character varying])::text[])`,
    ),
    check(
      'risks_treatment_strategy_check',
      sql`(treatment_strategy)::text = ANY ((ARRAY['MITIGATE'::character varying, 'ACCEPT'::character varying, 'TRANSFER'::character varying, 'AVOID'::character varying])::text[])`,
    ),
  ],
);

export const userOrganizationRoles = pgTable(
  'user_organization_roles',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    role: varchar({ length: 50 }).notNull(),
    inheritToChildren: boolean('inherit_to_children').default(false).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_uor_org').using('btree', table.organizationId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'user_organization_roles_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'user_organization_roles_user_id_fkey',
    }).onDelete('cascade'),
    unique('user_organization_roles_user_id_organization_id_role_key').on(
      table.organizationId,
      table.role,
      table.userId,
    ),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'user_organization_roles_role_check',
      sql`(role)::text = ANY ((ARRAY['HOLDING_ADMIN'::character varying, 'HOLDING_CISO'::character varying, 'HOLDING_BOARD_MEMBER'::character varying, 'HOLDING_AUDITOR'::character varying, 'SUBSIDIARY_ADMIN'::character varying, 'SUBSIDIARY_CISO'::character varying, 'ENTITY_BOARD_MEMBER'::character varying, 'CONTROL_OWNER'::character varying, 'INCIDENT_RESPONDER'::character varying, 'DPO'::character varying, 'ENTITY_AUDITOR'::character varying])::text[])`,
    ),
  ],
);

export const remediationTasks = pgTable(
  'remediation_tasks',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    controlId: uuid('control_id'),
    riskId: uuid('risk_id'),
    title: varchar({ length: 255 }).notNull(),
    actionPlan: text('action_plan').notNull(),
    priorityScore: numeric('priority_score', { precision: 5, scale: 2 }).notNull(),
    wave: varchar({ length: 20 }).notNull(),
    severity: varchar({ length: 10 }).default('MEDIUM').notNull(),
    recurrence: varchar({ length: 20 }),
    securityFindingId: uuid('security_finding_id'),
    status: varchar({ length: 30 }).default('TODO').notNull(),
    assigneeId: uuid('assignee_id'),
    dueDate: date('due_date'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    assessmentId: uuid('assessment_id'),
    currentMaturity: integer('current_maturity'),
    targetMaturity: integer('target_maturity'),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
  },
  (table) => [
    index('idx_remediation_tasks_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('uuid_ops'),
      table.wave.asc().nullsLast().op('text_ops'),
      table.status.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.securityFindingId],
      foreignColumns: [securityFindings.id],
      name: 'fk_task_finding',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId, table.assessmentId],
      foreignColumns: [maturityAssessments.id, maturityAssessments.organizationId],
      name: 'remediation_tasks_assessment_fk',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.assigneeId],
      foreignColumns: [users.id],
      name: 'remediation_tasks_assignee_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.controlId],
      foreignColumns: [frameworkControls.id],
      name: 'remediation_tasks_control_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'remediation_tasks_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.riskId],
      foreignColumns: [risks.id],
      name: 'remediation_tasks_risk_id_fkey',
    }).onDelete('set null'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'remediation_tasks_current_maturity_check',
      sql`(current_maturity >= 0) AND (current_maturity <= 5)`,
    ),
    check(
      'remediation_tasks_recurrence_check',
      sql`(recurrence)::text = ANY ((ARRAY['WEEKLY'::character varying, 'MONTHLY'::character varying, 'QUARTERLY'::character varying, 'SEMIANNUAL'::character varying, 'ANNUAL'::character varying])::text[])`,
    ),
    check(
      'remediation_tasks_severity_check',
      sql`(severity)::text = ANY ((ARRAY['CRITICAL'::character varying, 'HIGH'::character varying, 'MEDIUM'::character varying, 'LOW'::character varying])::text[])`,
    ),
    check(
      'remediation_tasks_status_check',
      sql`(status)::text = ANY ((ARRAY['TODO'::character varying, 'IN_PROGRESS'::character varying, 'BLOCKED'::character varying, 'DONE'::character varying])::text[])`,
    ),
    check('remediation_tasks_target_maturity_check', sql`(target_maturity >= 0) AND (target_maturity <= 5)`),
    check(
      'remediation_tasks_wave_check',
      sql`(wave)::text = ANY ((ARRAY['WAVE_1_30D'::character varying, 'WAVE_2_90D'::character varying, 'WAVE_3_180D'::character varying])::text[])`,
    ),
  ],
);

export const soaSnapshots = pgTable(
  'soa_snapshots',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    versionLabel: varchar('version_label', { length: 20 }).notNull(),
    snapshotData: jsonb('snapshot_data').notNull(),
    approvedBy: uuid('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'string' }),
    sha256Hash: char('sha256_hash', { length: 64 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.approvedBy],
      foreignColumns: [users.id],
      name: 'soa_snapshots_approved_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'soa_snapshots_organization_id_fkey',
    }).onDelete('cascade'),
    unique('soa_snapshots_version_unique').on(table.organizationId, table.versionLabel),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const incidentTimelineEntries = pgTable(
  'incident_timeline_entries',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    incidentId: uuid('incident_id').notNull(),
    entryType: varchar('entry_type', { length: 30 }).notNull(),
    content: text().notNull(),
    metadata: jsonb(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'incident_timeline_entries_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId, table.incidentId],
      foreignColumns: [securityIncidents.id, securityIncidents.organizationId],
      name: 'incident_timeline_entries_incident_id_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'incident_timeline_entries_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'incident_timeline_entries_entry_type_check',
      sql`(entry_type)::text = ANY ((ARRAY['NOTE'::character varying, 'CONTAINMENT'::character varying, 'IOC'::character varying, 'REGULATORY_SUBMISSION'::character varying, 'STATUS_CHANGE'::character varying])::text[])`,
    ),
  ],
);

export const vendorAssessments = pgTable(
  'vendor_assessments',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    vendorId: uuid('vendor_id').notNull(),
    questionnaireName: varchar('questionnaire_name', { length: 255 }).notNull(),
    responses: jsonb().notNull(),
    calculatedScore: numeric('calculated_score', { precision: 5, scale: 2 }),
    reviewedBy: uuid('reviewed_by'),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'vendor_assessments_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.reviewedBy],
      foreignColumns: [users.id],
      name: 'vendor_assessments_reviewed_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId, table.vendorId],
      foreignColumns: [vendors.id, vendors.organizationId],
      name: 'vendor_assessments_vendor_id_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('group_shared_read', {
      as: 'permissive',
      for: 'select',
      to: ['public'],
      using: sql`((organization_id = ANY (app_ancestor_org_ids())) AND (EXISTS ( SELECT 1
   FROM vendors v
  WHERE ((v.id = vendor_assessments.vendor_id) AND v.is_group_shared))))`,
    }),
    pgPolicy('tenant_isolation', { as: 'permissive', for: 'all', to: ['public'] }),
  ],
);

export const complianceSnapshots = pgTable(
  'compliance_snapshots',
  {
    id: bigserial({ mode: 'bigint' }).primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    frameworkId: uuid('framework_id').notNull(),
    domain: varchar({ length: 255 }),
    snapshotDate: date('snapshot_date').notNull(),
    score: numeric({ precision: 5, scale: 2 }).notNull(),
    controlsTotal: integer('controls_total').notNull(),
    controlsImplemented: integer('controls_implemented').notNull(),
    controlsInProgress: integer('controls_in_progress').notNull(),
    controlsNeedsReview: integer('controls_needs_review').notNull(),
    controlsNotStarted: integer('controls_not_started').notNull(),
    controlsNotApplicable: integer('controls_not_applicable').notNull(),
    mappingVersion: varchar('mapping_version', { length: 20 }),
  },
  (table) => [
    index('idx_compliance_snapshots_lookup').using(
      'btree',
      table.frameworkId.asc().nullsLast().op('date_ops'),
      table.snapshotDate.asc().nullsLast().op('date_ops'),
      table.organizationId.asc().nullsLast().op('date_ops'),
    ),
    uniqueIndex('uq_compliance_snapshots_day').using(
      'btree',
      sql`organization_id`,
      sql`framework_id`,
      sql`COALESCE(domain, ''::character varying)`,
      sql`snapshot_date`,
    ),
    foreignKey({
      columns: [table.frameworkId],
      foreignColumns: [frameworks.id],
      name: 'compliance_snapshots_framework_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'compliance_snapshots_organization_id_fkey',
    }).onDelete('cascade'),
    unique('compliance_snapshots_organization_id_framework_id_domain_sn_key').on(
      table.domain,
      table.frameworkId,
      table.organizationId,
      table.snapshotDate,
    ),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const securityRatings = pgTable(
  'security_ratings',
  {
    id: bigserial({ mode: 'bigint' }).primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    vendorId: uuid('vendor_id'),
    factor: varchar({ length: 20 }).notNull(),
    ratingDate: date('rating_date').notNull(),
    score: integer().notNull(),
    grade: char({ length: 1 }).notNull(),
    openFindings: integer('open_findings').default(0).notNull(),
  },
  (table) => [
    uniqueIndex('uq_security_ratings').using(
      'btree',
      sql`organization_id`,
      sql`COALESCE(vendor_id, '00000000-0000-0000-0000-000000000000'::uui`,
      sql`factor`,
      sql`rating_date`,
    ),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'security_ratings_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: 'security_ratings_vendor_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'security_ratings_factor_check',
      sql`(factor)::text = ANY ((ARRAY['OVERALL'::character varying, 'DARK_WEB'::character varying, 'DNS'::character varying, 'SSL_TLS'::character varying, 'NETWORK'::character varying, 'WEB_APP'::character varying])::text[])`,
    ),
    check(
      'security_ratings_grade_check',
      sql`grade = ANY (ARRAY['A'::bpchar, 'B'::bpchar, 'C'::bpchar, 'D'::bpchar, 'E'::bpchar])`,
    ),
    check('security_ratings_score_check', sql`(score >= 0) AND (score <= 850)`),
  ],
);

export const industryBenchmarks = pgTable(
  'industry_benchmarks',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    sector: varchar({ length: 100 }).notNull(),
    metric: varchar({ length: 50 }).notNull(),
    value: numeric({ precision: 10, scale: 2 }).notNull(),
    sourceName: varchar('source_name', { length: 255 }).notNull(),
    sourceYear: integer('source_year').notNull(),
  },
  (table) => [
    unique('industry_benchmarks_sector_metric_source_year_key').on(
      table.metric,
      table.sector,
      table.sourceYear,
    ),
    check(
      'industry_benchmarks_metric_check',
      sql`(metric)::text = ANY ((ARRAY['RANSOMWARE_SUSCEPTIBILITY'::character varying, 'SECURITY_RATING'::character varying, 'COMPLIANCE_SCORE'::character varying])::text[])`,
    ),
  ],
);

export const assets = pgTable(
  'assets',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    businessProcessId: uuid('business_process_id'),
    name: varchar({ length: 255 }).notNull(),
    assetType: varchar('asset_type', { length: 50 }).notNull(),
    confidentiality: integer().default(3).notNull(),
    integrity: integer().default(3).notNull(),
    availability: integer().default(3).notNull(),
    ownerUserId: uuid('owner_user_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.businessProcessId],
      foreignColumns: [businessProcesses.id],
      name: 'assets_business_process_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'assets_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
      name: 'assets_owner_user_id_fkey',
    }).onDelete('set null'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('assets_availability_check', sql`(availability >= 1) AND (availability <= 5)`),
    check('assets_confidentiality_check', sql`(confidentiality >= 1) AND (confidentiality <= 5)`),
    check('assets_integrity_check', sql`(integrity >= 1) AND (integrity <= 5)`),
  ],
);

export const kpiMeasurements = pgTable(
  'kpi_measurements',
  {
    id: bigserial({ mode: 'bigint' }).primaryKey().notNull(),
    kpiId: uuid('kpi_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    measuredOn: date('measured_on').notNull(),
    value: numeric({ precision: 12, scale: 2 }).notNull(),
  },
  (table) => [
    index('idx_kpi_measurements_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('date_ops'),
      table.kpiId.asc().nullsLast().op('uuid_ops'),
      table.measuredOn.desc().nullsFirst().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.kpiId],
      foreignColumns: [kpiDefinitions.id],
      name: 'kpi_measurements_kpi_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'kpi_measurements_organization_id_fkey',
    }).onDelete('cascade'),
    unique('kpi_measurements_kpi_id_organization_id_measured_on_key').on(
      table.kpiId,
      table.measuredOn,
      table.organizationId,
    ),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const nis2ScopingAssessments = pgTable(
  'nis2_scoping_assessments',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    annex: varchar({ length: 10 }),
    sector: varchar({ length: 100 }),
    subsector: varchar({ length: 100 }),
    entityType: varchar('entity_type', { length: 100 }),
    employees: integer(),
    annualTurnoverEur: numeric('annual_turnover_eur', { precision: 15, scale: 2 }),
    balanceSheetEur: numeric('balance_sheet_eur', { precision: 15, scale: 2 }),
    sizeIndependentBasis: varchar('size_independent_basis', { length: 100 }),
    result: varchar({ length: 30 }).notNull(),
    rationale: text().notNull(),
    authorityQualification: varchar('authority_qualification', { length: 30 }),
    authorityDecisionAt: date('authority_decision_at'),
    decidedBy: uuid('decided_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    sizeCategory: varchar('size_category', { length: 10 }),
    groupEffect: boolean('group_effect').default(true).notNull(),
    independenceJustification: text('independence_justification'),
    inputs: jsonb().default({}).notNull(),
  },
  (table) => [
    index('idx_nis2_scoping_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('timestamptz_ops'),
      table.createdAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    foreignKey({
      columns: [table.decidedBy],
      foreignColumns: [users.id],
      name: 'fk_scoping_decided_by',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'nis2_scoping_assessments_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'nis2_scoping_assessments_annex_check',
      sql`(annex)::text = ANY ((ARRAY['ANNEX_I'::character varying, 'ANNEX_II'::character varying, 'NONE'::character varying])::text[])`,
    ),
    check(
      'nis2_scoping_assessments_authority_qualification_check',
      sql`(authority_qualification)::text = ANY ((ARRAY['ESSENTIAL'::character varying, 'IMPORTANT'::character varying, 'OUT_OF_SCOPE'::character varying])::text[])`,
    ),
    check(
      'nis2_scoping_assessments_result_check',
      sql`(result)::text = ANY ((ARRAY['ESSENTIAL'::character varying, 'IMPORTANT'::character varying, 'OUT_OF_SCOPE'::character varying])::text[])`,
    ),
    check(
      'nis2_scoping_assessments_size_category_check',
      sql`(size_category)::text = ANY ((ARRAY['SMALL'::character varying, 'MEDIUM'::character varying, 'LARGE'::character varying])::text[])`,
    ),
  ],
);

export const trainingRecords = pgTable(
  'training_records',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    userId: uuid('user_id').notNull(),
    courseName: varchar('course_name', { length: 255 }).notNull(),
    audience: varchar({ length: 20 }).notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
    validUntil: date('valid_until'),
    certificateEvidenceId: uuid('certificate_evidence_id'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    createdBy: uuid('created_by'),
  },
  (table) => [
    index('idx_training_records_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('text_ops'),
      table.audience.asc().nullsLast().op('text_ops'),
    ),
    foreignKey({
      columns: [table.certificateEvidenceId],
      foreignColumns: [evidences.id],
      name: 'fk_training_certificate',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'training_records_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'training_records_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'training_records_user_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'training_records_audience_check',
      sql`(audience)::text = ANY ((ARRAY['BOARD'::character varying, 'STAFF'::character varying, 'PRIVILEGED_IT'::character varying, 'DEVELOPERS'::character varying])::text[])`,
    ),
  ],
);

export const auditFindings = pgTable(
  'audit_findings',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    auditId: uuid('audit_id').notNull(),
    controlId: uuid('control_id'),
    findingType: varchar('finding_type', { length: 30 }).notNull(),
    description: text().notNull(),
    rootCause: text('root_cause'),
    correctiveAction: text('corrective_action'),
    ownerUserId: uuid('owner_user_id'),
    dueDate: date('due_date'),
    status: varchar({ length: 20 }).default('OPEN').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    organizationControlId: uuid('organization_control_id'),
    capaSubmittedAt: timestamp('capa_submitted_at', { withTimezone: true, mode: 'string' }),
    verifiedBy: uuid('verified_by'),
    verifiedAt: timestamp('verified_at', { withTimezone: true, mode: 'string' }),
    verificationNotes: text('verification_notes'),
    createdBy: uuid('created_by'),
  },
  (table) => [
    index('idx_audit_findings_audit').using(
      'btree',
      table.auditId.asc().nullsLast().op('text_ops'),
      table.status.asc().nullsLast().op('text_ops'),
    ),
    foreignKey({
      columns: [table.organizationId, table.auditId],
      foreignColumns: [audits.id, audits.organizationId],
      name: 'audit_findings_audit_id_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.controlId],
      foreignColumns: [frameworkControls.id],
      name: 'audit_findings_control_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'audit_findings_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationControlId],
      foreignColumns: [organizationControls.id],
      name: 'audit_findings_organization_control_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'audit_findings_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
      name: 'audit_findings_owner_user_id_fkey',
    }),
    foreignKey({
      columns: [table.verifiedBy],
      foreignColumns: [users.id],
      name: 'audit_findings_verified_by_fkey',
    }).onDelete('set null'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'audit_findings_finding_type_check',
      sql`(finding_type)::text = ANY ((ARRAY['MAJOR_NC'::character varying, 'MINOR_NC'::character varying, 'OBSERVATION'::character varying, 'OFI'::character varying])::text[])`,
    ),
    check(
      'audit_findings_status_check',
      sql`(status)::text = ANY ((ARRAY['OPEN'::character varying, 'CAPA_SUBMITTED'::character varying, 'VERIFIED_CLOSED'::character varying])::text[])`,
    ),
  ],
);

export const vendorAssuranceReports = pgTable(
  'vendor_assurance_reports',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    vendorId: uuid('vendor_id').notNull(),
    reportType: varchar('report_type', { length: 30 }).notNull(),
    issuer: varchar({ length: 255 }),
    periodStart: date('period_start'),
    periodEnd: date('period_end'),
    validUntil: date('valid_until'),
    opinion: varchar({ length: 20 }),
    exceptionsNoted: text('exceptions_noted'),
    cuecs: jsonb().default([]).notNull(),
    reviewedBy: uuid('reviewed_by'),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_vendor_assurance_vendor').using('btree', table.vendorId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'vendor_assurance_reports_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.reviewedBy],
      foreignColumns: [users.id],
      name: 'vendor_assurance_reports_reviewed_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId, table.vendorId],
      foreignColumns: [vendors.id, vendors.organizationId],
      name: 'vendor_assurance_reports_vendor_id_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('group_shared_read', {
      as: 'permissive',
      for: 'select',
      to: ['public'],
      using: sql`((organization_id = ANY (app_ancestor_org_ids())) AND (EXISTS ( SELECT 1
   FROM vendors v
  WHERE ((v.id = vendor_assurance_reports.vendor_id) AND v.is_group_shared))))`,
    }),
    pgPolicy('tenant_isolation', { as: 'permissive', for: 'all', to: ['public'] }),
    check(
      'vendor_assurance_reports_opinion_check',
      sql`(opinion)::text = ANY ((ARRAY['UNQUALIFIED'::character varying, 'QUALIFIED'::character varying, 'ADVERSE'::character varying, 'DISCLAIMER'::character varying, 'NOT_APPLICABLE'::character varying])::text[])`,
    ),
    check(
      'vendor_assurance_reports_report_type_check',
      sql`(report_type)::text = ANY ((ARRAY['SOC2_TYPE_I'::character varying, 'SOC2_TYPE_II'::character varying, 'ISO27001_CERTIFICATE'::character varying, 'ISO27701_CERTIFICATE'::character varying, 'PENTEST'::character varying, 'OTHER'::character varying])::text[])`,
    ),
  ],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial({ mode: 'bigint' }).primaryKey().notNull(),
    organizationId: uuid('organization_id'),
    userId: uuid('user_id'),
    action: varchar({ length: 50 }).notNull(),
    entityType: varchar('entity_type', { length: 100 }).notNull(),
    entityId: varchar('entity_id', { length: 100 }).notNull(),
    payloadDiff: jsonb('payload_diff'),
    ipAddress: inet('ip_address'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_audit_logs_org_date').using(
      'btree',
      table.organizationId.asc().nullsLast().op('timestamptz_ops'),
      table.createdAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    pgPolicy('audit_insert', {
      as: 'permissive',
      for: 'insert',
      to: ['public'],
      withCheck: sql`((organization_id IS NULL) OR (organization_id = ANY (app_org_ids())))`,
    }),
    pgPolicy('audit_select', { as: 'permissive', for: 'select', to: ['public'] }),
  ],
);

export const reportDefinitions = pgTable(
  'report_definitions',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    templateCode: varchar('template_code', { length: 50 }).notNull(),
    name: varchar({ length: 255 }).notNull(),
    parameters: jsonb().default({}).notNull(),
    outputFormat: varchar('output_format', { length: 10 }).default('PDF').notNull(),
    scheduleCron: varchar('schedule_cron', { length: 50 }),
    recipients: uuid().array().default(['']).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    nextRunAt: timestamp('next_run_at', { withTimezone: true, mode: 'string' }),
    lastRunAt: timestamp('last_run_at', { withTimezone: true, mode: 'string' }),
    isActive: boolean('is_active').default(true).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_report_definitions_due')
      .using('btree', table.nextRunAt.asc().nullsLast().op('timestamptz_ops'))
      .where(sql`(is_active AND (schedule_cron IS NOT NULL))`),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'report_definitions_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'report_definitions_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'chk_report_definitions_schedule',
      sql`(schedule_cron IS NULL) OR ((schedule_cron)::text = ANY ((ARRAY['WEEKLY'::character varying, 'MONTHLY'::character varying, 'QUARTERLY'::character varying, 'ANNUAL'::character varying])::text[]))`,
    ),
    check(
      'chk_report_definitions_template',
      sql`(template_code)::text = ANY ((ARRAY['BOARD_QUARTERLY'::character varying, 'FRAMEWORK_STATUS'::character varying, 'GROUP_CONSOLIDATED'::character varying, 'NIS2_ANNUAL'::character varying, 'SOC2_READINESS'::character varying, 'ROPA_EXPORT'::character varying, 'PRIVACY_STATUS'::character varying, 'MANAGEMENT_REVIEW'::character varying, 'VENDOR_RISK'::character varying, 'EXTERNAL_RATING'::character varying, 'RANSOMWARE_SUSCEPTIBILITY'::character varying, 'DASHBOARD_SNAPSHOT'::character varying])::text[])`,
    ),
    check(
      'report_definitions_output_format_check',
      sql`(output_format)::text = ANY ((ARRAY['PDF'::character varying, 'XLSX'::character varying, 'CSV'::character varying, 'PPTX'::character varying, 'JSON'::character varying])::text[])`,
    ),
  ],
);

export const reportRuns = pgTable(
  'report_runs',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    reportDefinitionId: uuid('report_definition_id'),
    organizationId: uuid('organization_id').notNull(),
    status: varchar({ length: 20 }).default('QUEUED').notNull(),
    filePath: text('file_path'),
    sha256Hash: char('sha256_hash', { length: 64 }),
    dataAsOf: timestamp('data_as_of', { withTimezone: true, mode: 'string' }),
    requestedBy: uuid('requested_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true, mode: 'string' }),
    reportType: varchar('report_type', { length: 30 }).default('REPORT').notNull(),
    parameters: jsonb().default({}).notNull(),
    // You can use { mode: "bigint" } if numbers are exceeding js number limitations
    fileSizeBytes: bigint('file_size_bytes', { mode: 'number' }),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }),
    error: text(),
    templateCode: varchar('template_code', { length: 50 }),
    outputFormat: varchar('output_format', { length: 10 }),
    title: varchar({ length: 255 }),
    recipients: uuid().array().default(['']).notNull(),
  },
  (table) => [
    index('idx_report_runs_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('timestamptz_ops'),
      table.createdAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    index('idx_report_runs_queued')
      .using('btree', table.createdAt.asc().nullsLast().op('timestamptz_ops'))
      .where(sql`((status)::text = 'QUEUED'::text)`),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'report_runs_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.reportDefinitionId],
      foreignColumns: [reportDefinitions.id],
      name: 'report_runs_report_definition_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.requestedBy],
      foreignColumns: [users.id],
      name: 'report_runs_requested_by_fkey',
    }),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'report_runs_report_type_check',
      sql`(report_type)::text = ANY ((ARRAY['REPORT'::character varying, 'AUDIT_PACK'::character varying])::text[])`,
    ),
    check(
      'report_runs_status_check',
      sql`(status)::text = ANY ((ARRAY['QUEUED'::character varying, 'RUNNING'::character varying, 'COMPLETED'::character varying, 'FAILED'::character varying])::text[])`,
    ),
  ],
);

export const findingConnectors = pgTable(
  'finding_connectors',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    name: varchar({ length: 150 }).notNull(),
    sourceCode: varchar('source_code', { length: 50 }).notNull(),
    defaultFactor: varchar('default_factor', { length: 20 }),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    tokenPrefix: varchar('token_prefix', { length: 16 }).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' })
      .default(sql`(now() + '365 days'::interval)`)
      .notNull(),
    lastReceivedAt: timestamp('last_received_at', { withTimezone: true, mode: 'string' }),
    receivedCount: integer('received_count').default(0).notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'finding_connectors_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'finding_connectors_organization_id_fkey',
    }).onDelete('cascade'),
    unique('finding_connectors_token_hash_key').on(table.tokenHash),
    unique('finding_connectors_organization_id_source_code_key').on(table.organizationId, table.sourceCode),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'finding_connectors_default_factor_check',
      sql`(default_factor)::text = ANY ((ARRAY['DARK_WEB'::character varying, 'DNS'::character varying, 'SSL_TLS'::character varying, 'NETWORK'::character varying, 'WEB_APP'::character varying])::text[])`,
    ),
    check(
      'finding_connectors_source_code_check',
      sql`((source_code)::text ~ '^[A-Z0-9_]{2,50}$'::text) AND ((source_code)::text <> 'INTERNAL_PASSIVE'::text)`,
    ),
  ],
);

export const securityFindings = pgTable(
  'security_findings',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    externalAssetId: uuid('external_asset_id'),
    factor: varchar({ length: 20 }).notNull(),
    severity: varchar({ length: 15 }).notNull(),
    source: varchar({ length: 50 }).notNull(),
    checkCode: varchar('check_code', { length: 100 }).notNull(),
    title: varchar({ length: 255 }).notNull(),
    details: jsonb(),
    recommendation: text(),
    controlId: uuid('control_id'),
    status: varchar({ length: 20 }).default('OPEN').notNull(),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    resolvedAt: timestamp('resolved_at', { withTimezone: true, mode: 'string' }),
    vendorId: uuid('vendor_id'),
    fingerprint: varchar({ length: 200 }).default('').notNull(),
    statusReason: text('status_reason'),
    statusChangedBy: uuid('status_changed_by'),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true, mode: 'string' }),
    connectorId: uuid('connector_id'),
  },
  (table) => [
    index('idx_security_findings_open')
      .using(
        'btree',
        table.organizationId.asc().nullsLast().op('text_ops'),
        table.factor.asc().nullsLast().op('text_ops'),
        table.severity.asc().nullsLast().op('uuid_ops'),
      )
      .where(sql`((status)::text = 'OPEN'::text)`),
    index('idx_security_findings_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('uuid_ops'),
      table.status.asc().nullsLast().op('uuid_ops'),
      table.severity.asc().nullsLast().op('text_ops'),
    ),
    uniqueIndex('uq_security_findings_identity').using(
      'btree',
      sql`organization_id`,
      sql`COALESCE(external_asset_id, '00000000-0000-0000-0000-0000000000`,
      sql`source`,
      sql`check_code`,
      sql`fingerprint`,
    ),
    foreignKey({
      columns: [table.connectorId],
      foreignColumns: [findingConnectors.id],
      name: 'fk_security_findings_connector',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.controlId],
      foreignColumns: [frameworkControls.id],
      name: 'security_findings_control_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.externalAssetId],
      foreignColumns: [externalAssets.id],
      name: 'security_findings_external_asset_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'security_findings_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.statusChangedBy],
      foreignColumns: [users.id],
      name: 'security_findings_status_changed_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: 'security_findings_vendor_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'security_findings_factor_check',
      sql`(factor)::text = ANY ((ARRAY['DARK_WEB'::character varying, 'DNS'::character varying, 'SSL_TLS'::character varying, 'NETWORK'::character varying, 'WEB_APP'::character varying])::text[])`,
    ),
    check(
      'security_findings_severity_check',
      sql`(severity)::text = ANY ((ARRAY['CRITICAL'::character varying, 'HIGH'::character varying, 'MEDIUM'::character varying, 'LOW'::character varying, 'INFORMATIONAL'::character varying])::text[])`,
    ),
    check(
      'security_findings_status_check',
      sql`(status)::text = ANY ((ARRAY['OPEN'::character varying, 'ACCEPTED'::character varying, 'RESOLVED'::character varying, 'FALSE_POSITIVE'::character varying])::text[])`,
    ),
  ],
);

export const externalAssets = pgTable(
  'external_assets',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    vendorId: uuid('vendor_id'),
    assetType: varchar('asset_type', { length: 20 }).notNull(),
    value: varchar({ length: 255 }).notNull(),
    ownershipVerifiedAt: timestamp('ownership_verified_at', { withTimezone: true, mode: 'string' }),
    activeScanAuthorized: boolean('active_scan_authorized').default(false).notNull(),
    authorizationEvidenceId: uuid('authorization_evidence_id'),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    verificationToken: varchar('verification_token', { length: 64 }),
    lastScanAt: timestamp('last_scan_at', { withTimezone: true, mode: 'string' }),
    lastScanError: text('last_scan_error'),
    notes: text(),
    createdBy: uuid('created_by'),
  },
  (table) => [
    index('idx_external_assets_scan')
      .using('btree', table.lastScanAt.asc().nullsFirst().op('timestamptz_ops'))
      .where(sql`is_active`),
    uniqueIndex('uq_external_assets_value').using(
      'btree',
      sql`organization_id`,
      sql`COALESCE(vendor_id, '00000000-0000-0000-0000-000000000000'::uui`,
      sql`lower((value)::text)`,
    ),
    foreignKey({
      columns: [table.authorizationEvidenceId],
      foreignColumns: [evidences.id],
      name: 'external_assets_authorization_evidence_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'external_assets_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'external_assets_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: 'external_assets_vendor_id_fkey',
    }).onDelete('cascade'),
    unique('external_assets_organization_id_vendor_id_value_key').on(
      table.organizationId,
      table.value,
      table.vendorId,
    ),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'external_assets_asset_type_check',
      sql`(asset_type)::text = ANY ((ARRAY['DOMAIN'::character varying, 'SUBDOMAIN'::character varying, 'IP'::character varying, 'WEB_APP'::character varying])::text[])`,
    ),
  ],
);

export const aiRequests = pgTable(
  'ai_requests',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    kind: varchar({ length: 20 }).notNull(),
    policyId: uuid('policy_id').notNull(),
    policyVersionId: uuid('policy_version_id'),
    input: jsonb().default({}).notNull(),
    status: varchar({ length: 10 }).default('QUEUED').notNull(),
    resultMarkdown: text('result_markdown'),
    resultJson: jsonb('result_json'),
    model: varchar({ length: 200 }),
    reasoningEffort: varchar('reasoning_effort', { length: 10 }),
    promptTokens: integer('prompt_tokens'),
    completionTokens: integer('completion_tokens'),
    costUsd: numeric('cost_usd', { precision: 12, scale: 6 }),
    error: text(),
    appliedVersionId: uuid('applied_version_id'),
    requestedBy: uuid('requested_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    startedAt: timestamp('started_at', { withTimezone: true, mode: 'string' }),
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'string' }),
    templateId: uuid('template_id'),
    autoApply: boolean('auto_apply').default(false).notNull(),
  },
  (table) => [
    index('idx_ai_requests_policy').using(
      'btree',
      table.policyId.asc().nullsLast().op('timestamptz_ops'),
      table.createdAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    index('idx_ai_requests_queue')
      .using('btree', table.createdAt.asc().nullsLast().op('timestamptz_ops'))
      .where(sql`((status)::text = 'QUEUED'::text)`),
    foreignKey({
      columns: [table.appliedVersionId],
      foreignColumns: [policyVersions.id],
      name: 'ai_requests_applied_version_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'ai_requests_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId, table.policyId],
      foreignColumns: [policies.id, policies.organizationId],
      name: 'ai_requests_policy_id_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.policyVersionId],
      foreignColumns: [policyVersions.id],
      name: 'ai_requests_policy_version_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.requestedBy],
      foreignColumns: [users.id],
      name: 'ai_requests_requested_by_fkey',
    }),
    foreignKey({
      columns: [table.templateId],
      foreignColumns: [policyTemplates.id],
      name: 'ai_requests_template_id_fkey',
    }).onDelete('set null'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'ai_requests_kind_check',
      sql`(kind)::text = ANY ((ARRAY['POLICY_ANALYSIS'::character varying, 'POLICY_DRAFT'::character varying])::text[])`,
    ),
    check(
      'ai_requests_status_check',
      sql`(status)::text = ANY ((ARRAY['QUEUED'::character varying, 'RUNNING'::character varying, 'DONE'::character varying, 'FAILED'::character varying])::text[])`,
    ),
  ],
);

export const riskQuantifications = pgTable(
  'risk_quantifications',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    riskId: uuid('risk_id'),
    scenario: varchar({ length: 50 }).notNull(),
    businessProcessId: uuid('business_process_id'),
    assumptions: jsonb().notNull(),
    lossMinEur: numeric('loss_min_eur', { precision: 15, scale: 2 }),
    lossLikelyEur: numeric('loss_likely_eur', { precision: 15, scale: 2 }),
    lossMaxEur: numeric('loss_max_eur', { precision: 15, scale: 2 }),
    lossP10Eur: numeric('loss_p10_eur', { precision: 15, scale: 2 }),
    lossP50Eur: numeric('loss_p50_eur', { precision: 15, scale: 2 }),
    lossP90Eur: numeric('loss_p90_eur', { precision: 15, scale: 2 }),
    dailyRevenueLossEur: numeric('daily_revenue_loss_eur', { precision: 15, scale: 2 }),
    reputationalLossEur: numeric('reputational_loss_eur', { precision: 15, scale: 2 }),
    regulatoryFineCapEur: numeric('regulatory_fine_cap_eur', { precision: 15, scale: 2 }),
    ransomwareSusceptibility: numeric('ransomware_susceptibility', { precision: 5, scale: 2 }),
    calculatedAt: timestamp('calculated_at', { withTimezone: true, mode: 'string' }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    title: varchar({ length: 255 }).notNull(),
    simulation: jsonb(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_risk_quant_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('timestamptz_ops'),
      table.createdAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    foreignKey({
      columns: [table.businessProcessId],
      foreignColumns: [businessProcesses.id],
      name: 'risk_quantifications_business_process_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'risk_quantifications_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'risk_quantifications_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.riskId],
      foreignColumns: [risks.id],
      name: 'risk_quantifications_risk_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'chk_risk_quant_order',
      sql`(loss_min_eur IS NULL) OR ((loss_min_eur <= loss_likely_eur) AND (loss_likely_eur <= loss_max_eur))`,
    ),
    check(
      'chk_risk_quant_scenario',
      sql`(scenario)::text = ANY ((ARRAY['RANSOMWARE'::character varying, 'PROCESS_OUTAGE'::character varying, 'DATA_BREACH'::character varying, 'OTHER'::character varying])::text[])`,
    ),
    check(
      'risk_quantifications_ransomware_susceptibility_check',
      sql`(ransomware_susceptibility >= (0)::numeric) AND (ransomware_susceptibility <= (100)::numeric)`,
    ),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: bigserial({ mode: 'bigint' }).primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    organizationId: uuid('organization_id'),
    category: varchar({ length: 30 }).notNull(),
    title: varchar({ length: 255 }).notNull(),
    link: varchar({ length: 500 }),
    channel: varchar({ length: 10 }).default('IN_APP').notNull(),
    readAt: timestamp('read_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_notifications_user').using(
      'btree',
      table.userId.asc().nullsLast().op('timestamptz_ops'),
      table.createdAt.desc().nullsFirst().op('timestamptz_ops'),
    ),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'notifications_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'notifications_user_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('notifications_owner', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(user_id = app_user_id())`,
      withCheck: sql`(user_id = app_user_id())`,
    }),
    check(
      'notifications_category_check',
      sql`(category)::text = ANY ((ARRAY['DEADLINE'::character varying, 'INCIDENT'::character varying, 'APPROVAL'::character varying, 'EVIDENCE_EXPIRY'::character varying, 'REPORT_READY'::character varying, 'ASSIGNMENT'::character varying, 'SECURITY'::character varying])::text[])`,
    ),
    check(
      'notifications_channel_check',
      sql`(channel)::text = ANY ((ARRAY['IN_APP'::character varying, 'EMAIL'::character varying])::text[])`,
    ),
  ],
);

export const frameworkControlMeasures = pgTable(
  'framework_control_measures',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    controlId: uuid('control_id').notNull(),
    level: varchar({ length: 20 }).notNull(),
    measure: text().notNull(),
    verification: text().notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
  },
  (table) => [
    index('idx_framework_control_measures_level').using(
      'btree',
      table.level.asc().nullsLast().op('text_ops'),
    ),
    foreignKey({
      columns: [table.controlId],
      foreignColumns: [frameworkControls.id],
      name: 'framework_control_measures_control_id_fkey',
    }).onDelete('cascade'),
    unique('framework_control_measures_control_id_level_key').on(table.controlId, table.level),
    check(
      'framework_control_measures_level_check',
      sql`(level)::text = ANY ((ARRAY['BASICO'::character varying, 'SUBSTANCIAL'::character varying, 'ELEVADO'::character varying])::text[])`,
    ),
  ],
);

export const kpiDefinitions = pgTable(
  'kpi_definitions',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id'),
    code: varchar({ length: 50 }).notNull(),
    name: varchar({ length: 255 }).notNull(),
    kind: varchar({ length: 5 }).notNull(),
    queryKey: varchar('query_key', { length: 100 }).notNull(),
    unit: varchar({ length: 20 }).notNull(),
    greenThreshold: numeric('green_threshold', { precision: 10, scale: 2 }),
    redThreshold: numeric('red_threshold', { precision: 10, scale: 2 }),
    higherIsBetter: boolean('higher_is_better').default(true).notNull(),
    description: text(),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_kpi_definitions_platform')
      .using('btree', table.code.asc().nullsLast().op('text_ops'))
      .where(sql`(organization_id IS NULL)`),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'kpi_definitions_organization_id_fkey',
    }).onDelete('cascade'),
    unique('kpi_definitions_organization_id_code_key').on(table.code, table.organizationId),
    pgPolicy('kpi_def_write', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    pgPolicy('kpi_def_read', { as: 'permissive', for: 'select', to: ['public'] }),
    check(
      'kpi_definitions_kind_check',
      sql`(kind)::text = ANY ((ARRAY['KPI'::character varying, 'KRI'::character varying])::text[])`,
    ),
  ],
);

export const securityIncidents = pgTable(
  'security_incidents',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    title: varchar({ length: 255 }).notNull(),
    description: text().notNull(),
    severity: varchar({ length: 20 }).notNull(),
    significanceCriteria: jsonb('significance_criteria').default({}).notNull(),
    isNis2Significant: boolean('is_nis2_significant').default(false).notNull(),
    isPersonalDataBreach: boolean('is_personal_data_breach').default(false).notNull(),
    gdprRiskLevel: varchar('gdpr_risk_level', { length: 20 }),
    detectedAt: timestamp('detected_at', { withTimezone: true, mode: 'string' }).notNull(),
    awareAt: timestamp('aware_at', { withTimezone: true, mode: 'string' }),
    impactEndedAt: timestamp('impact_ended_at', { withTimezone: true, mode: 'string' }),
    earlyWarningDueAt: timestamp('early_warning_due_at', { withTimezone: true, mode: 'string' }),
    earlyWarningSubmittedAt: timestamp('early_warning_submitted_at', { withTimezone: true, mode: 'string' }),
    notificationDueAt: timestamp('notification_due_at', { withTimezone: true, mode: 'string' }),
    notificationSubmittedAt: timestamp('notification_submitted_at', { withTimezone: true, mode: 'string' }),
    finalReportDueAt: timestamp('final_report_due_at', { withTimezone: true, mode: 'string' }),
    finalReportSubmittedAt: timestamp('final_report_submitted_at', { withTimezone: true, mode: 'string' }),
    status: varchar({ length: 30 }).default('OPEN').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    gdprRole: varchar('gdpr_role', { length: 20 }).default('CONTROLLER').notNull(),
    maliciousSuspected: boolean('malicious_suspected'),
    crossBorderImpact: boolean('cross_border_impact'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true, mode: 'string' }),
    triagedAt: timestamp('triaged_at', { withTimezone: true, mode: 'string' }),
    isDoraMajor: boolean('is_dora_major').default(false).notNull(),
    doraClassifiedAt: timestamp('dora_classified_at', { withTimezone: true, mode: 'string' }),
    doraCriteria: jsonb('dora_criteria').default({}).notNull(),
    affectedUsers: integer('affected_users'),
    geographicScope: text('geographic_scope'),
    recoveryEstimate: text('recovery_estimate'),
    weeklyReportsRequestedAt: timestamp('weekly_reports_requested_at', {
      withTimezone: true,
      mode: 'string',
    }),
  },
  (table) => [
    index('idx_security_incidents_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('text_ops'),
      table.status.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'security_incidents_created_by_fkey',
    }),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'security_incidents_organization_id_fkey',
    }).onDelete('cascade'),
    unique('security_incidents_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('security_incidents_affected_users_check', sql`(affected_users IS NULL) OR (affected_users >= 0)`),
    check('security_incidents_dora_classified_check', sql`is_dora_major = (dora_classified_at IS NOT NULL)`),
    check(
      'security_incidents_gdpr_risk_level_check',
      sql`(gdpr_risk_level)::text = ANY ((ARRAY['UNLIKELY'::character varying, 'RISK'::character varying, 'HIGH_RISK'::character varying])::text[])`,
    ),
    check(
      'security_incidents_gdpr_role_check',
      sql`(gdpr_role)::text = ANY ((ARRAY['CONTROLLER'::character varying, 'PROCESSOR'::character varying])::text[])`,
    ),
    check(
      'security_incidents_severity_check',
      sql`(severity)::text = ANY ((ARRAY['LOW'::character varying, 'MEDIUM'::character varying, 'HIGH'::character varying, 'CRITICAL'::character varying])::text[])`,
    ),
    check(
      'security_incidents_status_check',
      sql`(status)::text = ANY ((ARRAY['OPEN'::character varying, 'CONTAINED'::character varying, 'RESOLVED'::character varying, 'CLOSED'::character varying])::text[])`,
    ),
  ],
);

export const vendors = pgTable(
  'vendors',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    name: varchar({ length: 255 }).notNull(),
    serviceCategory: varchar('service_category', { length: 100 }).notNull(),
    isGroupShared: boolean('is_group_shared').default(false).notNull(),
    tier: varchar({ length: 30 }).notNull(),
    inherentRiskScore: integer('inherent_risk_score').notNull(),
    residualRiskScore: integer('residual_risk_score'),
    hasIso27001: boolean('has_iso27001').default(false).notNull(),
    hasSoc2: boolean('has_soc2').default(false).notNull(),
    contractClausesStatus: jsonb('contract_clauses_status').default({}).notNull(),
    nextReviewDate: date('next_review_date'),
    status: varchar({ length: 30 }).default('ACTIVE').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    dataAccessLevel: integer('data_access_level').default(1).notNull(),
    operationalDependency: integer('operational_dependency').default(1).notNull(),
    networkAccess: integer('network_access').default(1).notNull(),
    businessProcessId: uuid('business_process_id'),
    processesPersonalData: boolean('processes_personal_data').default(false).notNull(),
    contactEmail: varchar('contact_email', { length: 255 }),
    ownerUserId: uuid('owner_user_id'),
    doraIctProvider: boolean('dora_ict_provider').default(false).notNull(),
    doraServiceType: varchar('dora_service_type', { length: 40 }),
    doraSupportsCriticalFunction: boolean('dora_supports_critical_function').default(false).notNull(),
    doraSupportedFunction: varchar('dora_supported_function', { length: 255 }),
    doraProviderLei: varchar('dora_provider_lei', { length: 20 }),
    doraProviderCountry: char('dora_provider_country', { length: 2 }),
    doraDataLocation: varchar('dora_data_location', { length: 255 }),
    doraContractReference: varchar('dora_contract_reference', { length: 100 }),
    doraContractStart: date('dora_contract_start'),
    doraContractEnd: date('dora_contract_end'),
    doraIntragroup: boolean('dora_intragroup').default(false).notNull(),
    doraSubstitutability: varchar('dora_substitutability', { length: 20 }),
    doraExitPlanTestedAt: date('dora_exit_plan_tested_at'),
  },
  (table) => [
    index('idx_vendors_dora')
      .using('btree', table.organizationId.asc().nullsLast().op('uuid_ops'))
      .where(sql`dora_ict_provider`),
    index('idx_vendors_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('uuid_ops'),
      table.tier.asc().nullsLast().op('text_ops'),
    ),
    foreignKey({
      columns: [table.businessProcessId],
      foreignColumns: [businessProcesses.id],
      name: 'vendors_business_process_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'vendors_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.ownerUserId],
      foreignColumns: [users.id],
      name: 'vendors_owner_user_id_fkey',
    }).onDelete('set null'),
    unique('vendors_id_organization_id_key').on(table.id, table.organizationId),
    pgPolicy('group_shared_read', {
      as: 'permissive',
      for: 'select',
      to: ['public'],
      using: sql`(is_group_shared AND (organization_id = ANY (app_ancestor_org_ids())))`,
    }),
    pgPolicy('tenant_isolation', { as: 'permissive', for: 'all', to: ['public'] }),
    check('vendors_data_access_level_check', sql`(data_access_level >= 1) AND (data_access_level <= 5)`),
    check(
      'vendors_dora_contract_dates_check',
      sql`(dora_contract_end IS NULL) OR (dora_contract_start IS NULL) OR (dora_contract_end >= dora_contract_start)`,
    ),
    check(
      'vendors_dora_provider_country_check',
      sql`(dora_provider_country IS NULL) OR (dora_provider_country ~ '^[A-Z]{2}$'::text)`,
    ),
    check(
      'vendors_dora_provider_lei_check',
      sql`(dora_provider_lei IS NULL) OR ((dora_provider_lei)::text ~ '^[A-Z0-9]{18}[0-9]{2}$'::text)`,
    ),
    check(
      'vendors_dora_service_type_check',
      sql`(dora_service_type IS NULL) OR ((dora_service_type)::text = ANY ((ARRAY['CLOUD_IAAS'::character varying, 'CLOUD_PAAS'::character varying, 'CLOUD_SAAS'::character varying, 'DATA_CENTRE_HOSTING'::character varying, 'SOFTWARE_LICENCE'::character varying, 'NETWORK_TELECOM'::character varying, 'SECURITY_SERVICES'::character varying, 'PAYMENT_PROCESSING'::character varying, 'DATA_ANALYTICS'::character varying, 'MANAGED_SERVICES'::character varying, 'OTHER'::character varying])::text[]))`,
    ),
    check(
      'vendors_dora_substitutability_check',
      sql`(dora_substitutability IS NULL) OR ((dora_substitutability)::text = ANY ((ARRAY['EASY'::character varying, 'DIFFICULT'::character varying, 'IMPOSSIBLE'::character varying])::text[]))`,
    ),
    check(
      'vendors_inherent_risk_score_check',
      sql`(inherent_risk_score >= 1) AND (inherent_risk_score <= 25)`,
    ),
    check('vendors_network_access_check', sql`(network_access >= 1) AND (network_access <= 5)`),
    check(
      'vendors_operational_dependency_check',
      sql`(operational_dependency >= 1) AND (operational_dependency <= 5)`,
    ),
    check(
      'vendors_residual_risk_score_check',
      sql`(residual_risk_score >= 1) AND (residual_risk_score <= 25)`,
    ),
    check(
      'vendors_status_check',
      sql`(status)::text = ANY ((ARRAY['ONBOARDING'::character varying, 'ACTIVE'::character varying, 'UNDER_REVIEW'::character varying, 'OFFBOARDED'::character varying])::text[])`,
    ),
    check(
      'vendors_tier_check',
      sql`(tier)::text = ANY ((ARRAY['TIER_1_CRITICAL'::character varying, 'TIER_2_HIGH'::character varying, 'TIER_3_STANDARD'::character varying])::text[])`,
    ),
  ],
);

export const publicEntityMeasures = pgTable(
  'public_entity_measures',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    frameworkId: uuid('framework_id').notNull(),
    grp: varchar({ length: 1 }).notNull(),
    code: varchar({ length: 30 }).notNull(),
    area: text().notNull(),
    measure: text().notNull(),
    verification: text().notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.frameworkId],
      foreignColumns: [frameworks.id],
      name: 'public_entity_measures_framework_id_fkey',
    }).onDelete('cascade'),
    unique('public_entity_measures_framework_id_grp_code_key').on(table.code, table.frameworkId, table.grp),
    check(
      'public_entity_measures_grp_check',
      sql`(grp)::text = ANY ((ARRAY['A'::character varying, 'B'::character varying])::text[])`,
    ),
  ],
);

export const vendorSubcontractors = pgTable(
  'vendor_subcontractors',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    vendorId: uuid('vendor_id').notNull(),
    name: varchar({ length: 255 }).notNull(),
    serviceDescription: varchar('service_description', { length: 500 }).notNull(),
    country: char({ length: 2 }),
    lei: varchar({ length: 20 }),
    supportsCriticalFunction: boolean('supports_critical_function').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_vendor_subcontractors_vendor').using('btree', table.vendorId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'vendor_subcontractors_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId, table.vendorId],
      foreignColumns: [vendors.id, vendors.organizationId],
      name: 'vendor_subcontractors_vendor_id_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('vendor_subcontractors_country_check', sql`(country IS NULL) OR (country ~ '^[A-Z]{2}$'::text)`),
    check(
      'vendor_subcontractors_lei_check',
      sql`(lei IS NULL) OR ((lei)::text ~ '^[A-Z0-9]{18}[0-9]{2}$'::text)`,
    ),
  ],
);

export const resilienceTests = pgTable(
  'resilience_tests',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    title: varchar({ length: 255 }).notNull(),
    testType: varchar('test_type', { length: 40 }).notNull(),
    scope: text(),
    coversCriticalFunction: boolean('covers_critical_function').default(false).notNull(),
    status: varchar({ length: 20 }).default('PLANNED').notNull(),
    scheduledDate: date('scheduled_date').notNull(),
    executedDate: date('executed_date'),
    testerKind: varchar('tester_kind', { length: 10 }).notNull(),
    testerName: varchar('tester_name', { length: 255 }),
    independent: boolean().default(true).notNull(),
    findingsTotal: integer('findings_total').default(0).notNull(),
    findingsOpen: integer('findings_open').default(0).notNull(),
    summary: text(),
    remediationPlan: text('remediation_plan'),
    evidenceId: uuid('evidence_id'),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_resilience_tests_org').using(
      'btree',
      table.organizationId.asc().nullsLast().op('date_ops'),
      table.scheduledDate.asc().nullsLast().op('date_ops'),
    ),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'resilience_tests_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId, table.evidenceId],
      foreignColumns: [evidences.id, evidences.organizationId],
      name: 'resilience_tests_evidence_id_organization_id_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'resilience_tests_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('resilience_tests_check', sql`findings_open <= findings_total`),
    check(
      'resilience_tests_check1',
      sql`((status)::text <> 'COMPLETED'::text) OR (executed_date IS NOT NULL)`,
    ),
    check('resilience_tests_findings_open_check', sql`findings_open >= 0`),
    check('resilience_tests_findings_total_check', sql`findings_total >= 0`),
    check(
      'resilience_tests_status_check',
      sql`(status)::text = ANY ((ARRAY['PLANNED'::character varying, 'IN_PROGRESS'::character varying, 'COMPLETED'::character varying, 'CANCELLED'::character varying])::text[])`,
    ),
    check(
      'resilience_tests_test_type_check',
      sql`(test_type)::text = ANY ((ARRAY['VULNERABILITY_ASSESSMENT'::character varying, 'NETWORK_SECURITY'::character varying, 'GAP_ANALYSIS'::character varying, 'SOURCE_CODE_REVIEW'::character varying, 'SCENARIO_BASED'::character varying, 'PERFORMANCE'::character varying, 'PENETRATION'::character varying, 'TLPT'::character varying, 'OTHER'::character varying])::text[])`,
    ),
    check(
      'resilience_tests_tester_kind_check',
      sql`(tester_kind)::text = ANY ((ARRAY['INTERNAL'::character varying, 'EXTERNAL'::character varying])::text[])`,
    ),
  ],
);

export const rjcAnnualReports = pgTable(
  'rjc_annual_reports',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    year: integer().notNull(),
    status: varchar({ length: 20 }).default('DRAFT').notNull(),
    activitiesSummary: text('activities_summary'),
    recommendations: text(),
    problemsMeasures: text('problems_measures'),
    otherInfo: text('other_info'),
    snapshot: jsonb().default({}).notNull(),
    snapshotAt: timestamp('snapshot_at', { withTimezone: true, mode: 'string' }),
    signedBy: uuid('signed_by'),
    signedAt: timestamp('signed_at', { withTimezone: true, mode: 'string' }),
    submittedAt: timestamp('submitted_at', { withTimezone: true, mode: 'string' }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'rjc_annual_reports_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'rjc_annual_reports_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.signedBy],
      foreignColumns: [users.id],
      name: 'rjc_annual_reports_signed_by_fkey',
    }).onDelete('set null'),
    unique('rjc_annual_reports_organization_id_year_key').on(table.organizationId, table.year),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('rjc_annual_reports_check', sql`((status)::text = 'DRAFT'::text) OR (signed_at IS NOT NULL)`),
    check(
      'rjc_annual_reports_check1',
      sql`((status)::text <> 'SUBMITTED'::text) OR (submitted_at IS NOT NULL)`,
    ),
    check(
      'rjc_annual_reports_status_check',
      sql`(status)::text = ANY ((ARRAY['DRAFT'::character varying, 'SIGNED'::character varying, 'SUBMITTED'::character varying])::text[])`,
    ),
    check('rjc_annual_reports_year_check', sql`(year >= 2024) AND (year <= 2100)`),
  ],
);

export const infoSharingAgreements = pgTable(
  'info_sharing_agreements',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    organizationId: uuid('organization_id').notNull(),
    name: varchar({ length: 255 }).notNull(),
    counterparties: text(),
    purpose: text(),
    tlp: varchar({ length: 10 }).default('AMBER').notNull(),
    joinedAt: date('joined_at').notNull(),
    withdrawnAt: date('withdrawn_at'),
    notifiedAt: date('notified_at'),
    withdrawalNotifiedAt: date('withdrawal_notified_at'),
    notes: text(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_info_sharing_org').using('btree', table.organizationId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'info_sharing_agreements_created_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'info_sharing_agreements_organization_id_fkey',
    }).onDelete('cascade'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('info_sharing_agreements_check', sql`(withdrawn_at IS NULL) OR (withdrawn_at >= joined_at)`),
    check(
      'info_sharing_agreements_check1',
      sql`(withdrawal_notified_at IS NULL) OR (withdrawn_at IS NOT NULL)`,
    ),
    check(
      'info_sharing_agreements_tlp_check',
      sql`(tlp)::text = ANY ((ARRAY['CLEAR'::character varying, 'GREEN'::character varying, 'AMBER'::character varying, 'AMBER_STRICT'::character varying, 'RED'::character varying])::text[])`,
    ),
  ],
);

export const incidentDelayNotices = pgTable(
  'incident_delay_notices',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    incidentId: uuid('incident_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    regime: varchar({ length: 10 }).notNull(),
    stage: varchar({ length: 30 }).notNull(),
    recipient: varchar({ length: 255 }).notNull(),
    dueAt: timestamp('due_at', { withTimezone: true, mode: 'string' }).notNull(),
    informedAt: timestamp('informed_at', { withTimezone: true, mode: 'string' }).notNull(),
    reason: text().notNull(),
    externalReference: varchar('external_reference', { length: 100 }),
    expectedSubmissionAt: timestamp('expected_submission_at', { withTimezone: true, mode: 'string' }),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_delay_notices_incident').using('btree', table.incidentId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.createdBy],
      foreignColumns: [users.id],
      name: 'incident_delay_notices_created_by_fkey',
    }),
    foreignKey({
      columns: [table.incidentId],
      foreignColumns: [securityIncidents.id],
      name: 'incident_delay_notices_incident_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'incident_delay_notices_organization_id_fkey',
    }).onDelete('restrict'),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check('incident_delay_notices_reason_check', sql`length(btrim(reason)) >= 3`),
    check('incident_delay_notices_regime_check', sql`(regime)::text = 'DORA'::text`),
  ],
);

export const trustedDevices = pgTable(
  'trusted_devices',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    userId: uuid('user_id').notNull(),
    tokenHash: char('token_hash', { length: 64 }).notNull(),
    userAgent: text('user_agent'),
    ipAddress: inet('ip_address'),
    expiresAt: timestamp('expires_at', { withTimezone: true, mode: 'string' }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true, mode: 'string' }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true, mode: 'string' }),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_trusted_devices_user')
      .using('btree', table.userId.asc().nullsLast().op('uuid_ops'))
      .where(sql`(revoked_at IS NULL)`),
    foreignKey({
      columns: [table.userId],
      foreignColumns: [users.id],
      name: 'trusted_devices_user_id_fkey',
    }).onDelete('cascade'),
    unique('trusted_devices_token_hash_key').on(table.tokenHash),
  ],
);

export const platformAiSettings = pgTable(
  'platform_ai_settings',
  {
    id: smallint().primaryKey().notNull(),
    enabled: boolean().default(false).notNull(),
    apiKeyEnc: bytea('api_key_enc'),
    apiKeyLast4: varchar('api_key_last4', { length: 4 }),
    model: varchar({ length: 200 }),
    reasoningEnabled: boolean('reasoning_enabled').default(false).notNull(),
    reasoningEffort: varchar('reasoning_effort', { length: 10 }).default('medium').notNull(),
    maxOutputTokens: integer('max_output_tokens').default(8000).notNull(),
    temperature: numeric({ precision: 3, scale: 2 }),
    updatedBy: uuid('updated_by'),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.updatedBy],
      foreignColumns: [users.id],
      name: 'platform_ai_settings_updated_by_fkey',
    }),
    check('platform_ai_settings_id_check', sql`id = 1`),
    check(
      'platform_ai_settings_max_output_tokens_check',
      sql`(max_output_tokens >= 256) AND (max_output_tokens <= 128000)`,
    ),
    check(
      'platform_ai_settings_reasoning_effort_check',
      sql`(reasoning_effort)::text = ANY ((ARRAY['minimal'::character varying, 'low'::character varying, 'medium'::character varying, 'high'::character varying])::text[])`,
    ),
    check(
      'platform_ai_settings_temperature_check',
      sql`(temperature >= (0)::numeric) AND (temperature <= (2)::numeric)`,
    ),
  ],
);

export const policyTemplates = pgTable(
  'policy_templates',
  {
    id: uuid().defaultRandom().primaryKey().notNull(),
    code: varchar({ length: 30 }).notNull(),
    domain: varchar({ length: 200 }).notNull(),
    domainOrder: integer('domain_order').default(0).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    name: varchar({ length: 255 }).notNull(),
    scopeDescription: text('scope_description').notNull(),
    coveredControls: text('covered_controls').array().default(['']).notNull(),
    generationPrompt: text('generation_prompt').notNull(),
    reviewCycleMonths: integer('review_cycle_months').default(12).notNull(),
    suggestedScope: varchar('suggested_scope', { length: 30 }).default('LOCAL').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    updatedBy: uuid('updated_by'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.updatedBy],
      foreignColumns: [users.id],
      name: 'policy_templates_updated_by_fkey',
    }).onDelete('set null'),
    unique('policy_templates_code_key').on(table.code),
    check(
      'policy_templates_review_cycle_months_check',
      sql`(review_cycle_months >= 1) AND (review_cycle_months <= 60)`,
    ),
    check(
      'policy_templates_suggested_scope_check',
      sql`(suggested_scope)::text = ANY ((ARRAY['MANDATORY_GROUP'::character varying, 'RECOMMENDED_GROUP'::character varying, 'LOCAL'::character varying])::text[])`,
    ),
  ],
);

export const policyTemplateControls = pgTable(
  'policy_template_controls',
  {
    templateId: uuid('template_id').notNull(),
    controlId: uuid('control_id').notNull(),
  },
  (table) => [
    index('idx_policy_template_controls_control').using(
      'btree',
      table.controlId.asc().nullsLast().op('uuid_ops'),
    ),
    foreignKey({
      columns: [table.controlId],
      foreignColumns: [frameworkControls.id],
      name: 'policy_template_controls_control_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.templateId],
      foreignColumns: [policyTemplates.id],
      name: 'policy_template_controls_template_id_fkey',
    }).onDelete('cascade'),
    primaryKey({ columns: [table.controlId, table.templateId], name: 'policy_template_controls_pkey' }),
  ],
);

export const controlEvidences = pgTable(
  'control_evidences',
  {
    organizationId: uuid('organization_id').notNull(),
    organizationControlId: uuid('organization_control_id').notNull(),
    evidenceId: uuid('evidence_id').notNull(),
  },
  (table) => [
    index('idx_control_evidences_evidence').using('btree', table.evidenceId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.organizationId, table.evidenceId],
      foreignColumns: [evidences.id, evidences.organizationId],
      name: 'control_evidences_evidence_id_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId, table.organizationControlId],
      foreignColumns: [organizationControls.id, organizationControls.organizationId],
      name: 'control_evidences_organization_control_id_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'control_evidences_organization_id_fkey',
    }).onDelete('cascade'),
    primaryKey({ columns: [table.evidenceId, table.organizationControlId], name: 'control_evidences_pkey' }),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const processingActivityControls = pgTable(
  'processing_activity_controls',
  {
    organizationId: uuid('organization_id').notNull(),
    processingActivityId: uuid('processing_activity_id').notNull(),
    organizationControlId: uuid('organization_control_id').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.organizationControlId],
      foreignColumns: [organizationControls.id, organizationControls.organizationId],
      name: 'processing_activity_controls_organization_control_id_organ_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'processing_activity_controls_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId, table.processingActivityId],
      foreignColumns: [processingActivities.id, processingActivities.organizationId],
      name: 'processing_activity_controls_processing_activity_id_organi_fkey',
    }).onDelete('cascade'),
    primaryKey({
      columns: [table.organizationControlId, table.processingActivityId],
      name: 'processing_activity_controls_pkey',
    }),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const riskControlLinks = pgTable(
  'risk_control_links',
  {
    organizationId: uuid('organization_id').notNull(),
    riskId: uuid('risk_id').notNull(),
    organizationControlId: uuid('organization_control_id').notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId, table.organizationControlId],
      foreignColumns: [organizationControls.id, organizationControls.organizationId],
      name: 'risk_control_links_organization_control_id_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'risk_control_links_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId, table.riskId],
      foreignColumns: [risks.id, risks.organizationId],
      name: 'risk_control_links_risk_id_organization_id_fkey',
    }).onDelete('cascade'),
    primaryKey({ columns: [table.organizationControlId, table.riskId], name: 'risk_control_links_pkey' }),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const processingActivityVendors = pgTable(
  'processing_activity_vendors',
  {
    organizationId: uuid('organization_id').notNull(),
    processingActivityId: uuid('processing_activity_id').notNull(),
    vendorId: uuid('vendor_id').notNull(),
    dpaSigned: boolean('dpa_signed').default(false).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'processing_activity_vendors_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId, table.processingActivityId],
      foreignColumns: [processingActivities.id, processingActivities.organizationId],
      name: 'processing_activity_vendors_processing_activity_id_organiz_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.vendorId],
      foreignColumns: [vendors.id],
      name: 'processing_activity_vendors_vendor_id_fkey',
    }).onDelete('cascade'),
    primaryKey({
      columns: [table.processingActivityId, table.vendorId],
      name: 'processing_activity_vendors_pkey',
    }),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
  ],
);

export const policyControls = pgTable(
  'policy_controls',
  {
    policyId: uuid('policy_id').notNull(),
    organizationId: uuid('organization_id').notNull(),
    controlId: uuid('control_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_policy_controls_control').using('btree', table.controlId.asc().nullsLast().op('uuid_ops')),
    index('idx_policy_controls_org').using('btree', table.organizationId.asc().nullsLast().op('uuid_ops')),
    foreignKey({
      columns: [table.controlId],
      foreignColumns: [frameworkControls.id],
      name: 'policy_controls_control_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'policy_controls_organization_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.policyId, table.organizationId],
      foreignColumns: [policies.id, policies.organizationId],
      name: 'policy_controls_policy_id_organization_id_fkey',
    }).onDelete('cascade'),
    primaryKey({ columns: [table.controlId, table.policyId], name: 'policy_controls_pkey' }),
    pgPolicy('group_shared_read', {
      as: 'permissive',
      for: 'select',
      to: ['public'],
      using: sql`((organization_id = ANY (app_ancestor_org_ids())) AND (EXISTS ( SELECT 1
   FROM policies p
  WHERE ((p.id = policy_controls.policy_id) AND ((p.scope)::text = ANY ((ARRAY['MANDATORY_GROUP'::character varying, 'RECOMMENDED_GROUP'::character varying])::text[]))))))`,
    }),
    pgPolicy('tenant_isolation', { as: 'permissive', for: 'all', to: ['public'] }),
  ],
);

export const controlMappings = pgTable(
  'control_mappings',
  {
    sourceControlId: uuid('source_control_id').notNull(),
    targetControlId: uuid('target_control_id').notNull(),
    mappingVersion: varchar('mapping_version', { length: 20 }).default('1.0').notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    mappingStrength: varchar('mapping_strength', { length: 20 }).notNull(),
    rationale: text(),
  },
  (table) => [
    index('idx_control_mappings_source_active')
      .using('btree', table.sourceControlId.asc().nullsLast().op('uuid_ops'))
      .where(sql`is_active`),
    index('idx_control_mappings_target')
      .using('btree', table.targetControlId.asc().nullsLast().op('uuid_ops'))
      .where(sql`is_active`),
    foreignKey({
      columns: [table.sourceControlId],
      foreignColumns: [frameworkControls.id],
      name: 'control_mappings_source_control_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.targetControlId],
      foreignColumns: [frameworkControls.id],
      name: 'control_mappings_target_control_id_fkey',
    }).onDelete('cascade'),
    primaryKey({
      columns: [table.mappingVersion, table.sourceControlId, table.targetControlId],
      name: 'control_mappings_pkey',
    }),
    check(
      'control_mappings_mapping_strength_check',
      sql`(mapping_strength)::text = ANY ((ARRAY['FULL'::character varying, 'PARTIAL'::character varying, 'RELATED'::character varying])::text[])`,
    ),
  ],
);

export const organizationMeasureChecks = pgTable(
  'organization_measure_checks',
  {
    organizationId: uuid('organization_id').notNull(),
    measureId: uuid('measure_id').notNull(),
    status: varchar({ length: 20 }).default('NOT_ASSESSED').notNull(),
    notes: text(),
    assessedBy: uuid('assessed_by'),
    assessedAt: timestamp('assessed_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.assessedBy],
      foreignColumns: [users.id],
      name: 'organization_measure_checks_assessed_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.measureId],
      foreignColumns: [frameworkControlMeasures.id],
      name: 'organization_measure_checks_measure_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'organization_measure_checks_organization_id_fkey',
    }).onDelete('cascade'),
    primaryKey({
      columns: [table.measureId, table.organizationId],
      name: 'organization_measure_checks_pkey',
    }),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'organization_measure_checks_status_check',
      sql`(status)::text = ANY ((ARRAY['NOT_ASSESSED'::character varying, 'MET'::character varying, 'PARTIAL'::character varying, 'NOT_MET'::character varying])::text[])`,
    ),
  ],
);

export const organizationPublicMeasureChecks = pgTable(
  'organization_public_measure_checks',
  {
    organizationId: uuid('organization_id').notNull(),
    measureId: uuid('measure_id').notNull(),
    status: varchar({ length: 20 }).default('NOT_ASSESSED').notNull(),
    notes: text(),
    assessedBy: uuid('assessed_by'),
    assessedAt: timestamp('assessed_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.assessedBy],
      foreignColumns: [users.id],
      name: 'organization_public_measure_checks_assessed_by_fkey',
    }).onDelete('set null'),
    foreignKey({
      columns: [table.measureId],
      foreignColumns: [publicEntityMeasures.id],
      name: 'organization_public_measure_checks_measure_id_fkey',
    }).onDelete('cascade'),
    foreignKey({
      columns: [table.organizationId],
      foreignColumns: [organizations.id],
      name: 'organization_public_measure_checks_organization_id_fkey',
    }).onDelete('cascade'),
    primaryKey({
      columns: [table.measureId, table.organizationId],
      name: 'organization_public_measure_checks_pkey',
    }),
    pgPolicy('tenant_isolation', {
      as: 'permissive',
      for: 'all',
      to: ['public'],
      using: sql`(organization_id = ANY (app_org_ids()))`,
      withCheck: sql`(organization_id = ANY (app_org_ids()))`,
    }),
    check(
      'organization_public_measure_checks_status_check',
      sql`(status)::text = ANY ((ARRAY['NOT_ASSESSED'::character varying, 'MET'::character varying, 'PARTIAL'::character varying, 'NOT_MET'::character varying])::text[])`,
    ),
  ],
);
