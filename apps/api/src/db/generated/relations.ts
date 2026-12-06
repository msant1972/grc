import { relations } from 'drizzle-orm/relations';
import {
  organizations,
  nis2ScopingAssessments,
  users,
  userSessions,
  assessmentResponses,
  frameworkControls,
  maturityAssessments,
  businessProcesses,
  frameworks,
  organizationControls,
  controlExceptions,
  risks,
  policies,
  controlTests,
  audits,
  managementReviews,
  evidences,
  policyVersions,
  policyAcknowledgments,
  policyLocalAddenda,
  securityIncidents,
  securityObjectives,
  evidenceCollectors,
  incidentSubmissions,
  auditRequests,
  dataSubjectRequests,
  dpias,
  processingActivities,
  userOrganizationRoles,
  organizationFrameworks,
  remediationTasks,
  securityFindings,
  assets,
  soaSnapshots,
  trainingRecords,
  incidentTimelineEntries,
  vendorAssessments,
  vendors,
  auditFindings,
  complianceSnapshots,
  externalAssets,
  riskQuantifications,
  securityRatings,
  notifications,
  kpiDefinitions,
  kpiMeasurements,
  reportDefinitions,
  reportRuns,
  controlEvidences,
  processingActivityControls,
  riskControlLinks,
  processingActivityVendors,
  controlMappings,
} from './schema';

export const nis2ScopingAssessmentsRelations = relations(nis2ScopingAssessments, ({ one }) => ({
  organization: one(organizations, {
    fields: [nis2ScopingAssessments.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [nis2ScopingAssessments.decidedBy],
    references: [users.id],
  }),
}));

export const organizationsRelations = relations(organizations, ({ one, many }) => ({
  nis2ScopingAssessments: many(nis2ScopingAssessments),
  organization: one(organizations, {
    fields: [organizations.parentId],
    references: [organizations.id],
    relationName: 'organizations_parentId_organizations_id',
  }),
  organizations: many(organizations, {
    relationName: 'organizations_parentId_organizations_id',
  }),
  user: one(users, {
    fields: [organizations.cyberOfficerUserId],
    references: [users.id],
  }),
  assessmentResponses: many(assessmentResponses),
  businessProcesses: many(businessProcesses),
  maturityAssessments: many(maturityAssessments),
  organizationControls: many(organizationControls),
  controlExceptions: many(controlExceptions),
  controlTests: many(controlTests),
  policies: many(policies),
  managementReviews: many(managementReviews),
  policyAcknowledgments: many(policyAcknowledgments),
  policyLocalAddenda: many(policyLocalAddenda),
  policyVersions: many(policyVersions),
  securityIncidents: many(securityIncidents),
  securityObjectives: many(securityObjectives),
  evidenceCollectors: many(evidenceCollectors),
  evidences: many(evidences),
  incidentSubmissions: many(incidentSubmissions),
  auditRequests: many(auditRequests),
  audits: many(audits),
  dataSubjectRequests: many(dataSubjectRequests),
  dpias: many(dpias),
  processingActivities: many(processingActivities),
  userOrganizationRoles: many(userOrganizationRoles),
  organizationFrameworks: many(organizationFrameworks),
  remediationTasks: many(remediationTasks),
  risks: many(risks),
  soaSnapshots: many(soaSnapshots),
  trainingRecords: many(trainingRecords),
  incidentTimelineEntries: many(incidentTimelineEntries),
  vendorAssessments: many(vendorAssessments),
  vendors: many(vendors),
  auditFindings: many(auditFindings),
  complianceSnapshots: many(complianceSnapshots),
  externalAssets: many(externalAssets),
  riskQuantifications: many(riskQuantifications),
  securityFindings: many(securityFindings),
  securityRatings: many(securityRatings),
  notifications: many(notifications),
  kpiDefinitions: many(kpiDefinitions),
  assets: many(assets),
  kpiMeasurements: many(kpiMeasurements),
  reportDefinitions: many(reportDefinitions),
  reportRuns: many(reportRuns),
  controlEvidences: many(controlEvidences),
  processingActivityControls: many(processingActivityControls),
  riskControlLinks: many(riskControlLinks),
  processingActivityVendors: many(processingActivityVendors),
}));

export const usersRelations = relations(users, ({ many }) => ({
  nis2ScopingAssessments: many(nis2ScopingAssessments),
  organizations: many(organizations),
  userSessions: many(userSessions),
  businessProcesses: many(businessProcesses),
  maturityAssessments: many(maturityAssessments),
  organizationControls: many(organizationControls),
  controlExceptions_requestedBy: many(controlExceptions, {
    relationName: 'controlExceptions_requestedBy_users_id',
  }),
  controlExceptions_approvedBy: many(controlExceptions, {
    relationName: 'controlExceptions_approvedBy_users_id',
  }),
  controlTests: many(controlTests),
  managementReviews: many(managementReviews),
  policyAcknowledgments: many(policyAcknowledgments),
  policyLocalAddenda: many(policyLocalAddenda),
  policyVersions_approvedBy: many(policyVersions, {
    relationName: 'policyVersions_approvedBy_users_id',
  }),
  policyVersions_createdBy: many(policyVersions, {
    relationName: 'policyVersions_createdBy_users_id',
  }),
  securityIncidents: many(securityIncidents),
  securityObjectives: many(securityObjectives),
  evidences: many(evidences),
  incidentSubmissions: many(incidentSubmissions),
  auditRequests: many(auditRequests),
  audits: many(audits),
  dataSubjectRequests: many(dataSubjectRequests),
  dpias: many(dpias),
  processingActivities: many(processingActivities),
  userOrganizationRoles: many(userOrganizationRoles),
  remediationTasks: many(remediationTasks),
  risks_acceptedBy: many(risks, {
    relationName: 'risks_acceptedBy_users_id',
  }),
  risks_holdingApprovedBy: many(risks, {
    relationName: 'risks_holdingApprovedBy_users_id',
  }),
  risks_ownerUserId: many(risks, {
    relationName: 'risks_ownerUserId_users_id',
  }),
  soaSnapshots: many(soaSnapshots),
  trainingRecords: many(trainingRecords),
  incidentTimelineEntries: many(incidentTimelineEntries),
  vendorAssessments: many(vendorAssessments),
  auditFindings: many(auditFindings),
  riskQuantifications: many(riskQuantifications),
  notifications: many(notifications),
  assets: many(assets),
  reportDefinitions: many(reportDefinitions),
  reportRuns: many(reportRuns),
}));

export const userSessionsRelations = relations(userSessions, ({ one, many }) => ({
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id],
  }),
  userSession: one(userSessions, {
    fields: [userSessions.replacedBy],
    references: [userSessions.id],
    relationName: 'userSessions_replacedBy_userSessions_id',
  }),
  userSessions: many(userSessions, {
    relationName: 'userSessions_replacedBy_userSessions_id',
  }),
}));

export const assessmentResponsesRelations = relations(assessmentResponses, ({ one }) => ({
  organization: one(organizations, {
    fields: [assessmentResponses.organizationId],
    references: [organizations.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [assessmentResponses.controlId],
    references: [frameworkControls.id],
  }),
  maturityAssessment: one(maturityAssessments, {
    fields: [assessmentResponses.organizationId],
    references: [maturityAssessments.id],
  }),
}));

export const frameworkControlsRelations = relations(frameworkControls, ({ one, many }) => ({
  assessmentResponses: many(assessmentResponses),
  organizationControls: many(organizationControls),
  evidenceCollectors: many(evidenceCollectors),
  framework: one(frameworks, {
    fields: [frameworkControls.frameworkId],
    references: [frameworks.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [frameworkControls.parentControlId],
    references: [frameworkControls.id],
    relationName: 'frameworkControls_parentControlId_frameworkControls_id',
  }),
  frameworkControls: many(frameworkControls, {
    relationName: 'frameworkControls_parentControlId_frameworkControls_id',
  }),
  remediationTasks: many(remediationTasks),
  auditFindings: many(auditFindings),
  securityFindings: many(securityFindings),
  controlMappings_sourceControlId: many(controlMappings, {
    relationName: 'controlMappings_sourceControlId_frameworkControls_id',
  }),
  controlMappings_targetControlId: many(controlMappings, {
    relationName: 'controlMappings_targetControlId_frameworkControls_id',
  }),
}));

export const maturityAssessmentsRelations = relations(maturityAssessments, ({ one, many }) => ({
  assessmentResponses: many(assessmentResponses),
  user: one(users, {
    fields: [maturityAssessments.createdBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [maturityAssessments.organizationId],
    references: [organizations.id],
  }),
  framework: one(frameworks, {
    fields: [maturityAssessments.frameworkId],
    references: [frameworks.id],
  }),
}));

export const businessProcessesRelations = relations(businessProcesses, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [businessProcesses.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [businessProcesses.ownerUserId],
    references: [users.id],
  }),
  processingActivities: many(processingActivities),
  riskQuantifications: many(riskQuantifications),
  assets: many(assets),
}));

export const frameworksRelations = relations(frameworks, ({ many }) => ({
  maturityAssessments: many(maturityAssessments),
  audits: many(audits),
  frameworkControls: many(frameworkControls),
  organizationFrameworks: many(organizationFrameworks),
  complianceSnapshots: many(complianceSnapshots),
}));

export const organizationControlsRelations = relations(organizationControls, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [organizationControls.organizationId],
    references: [organizations.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [organizationControls.controlId],
    references: [frameworkControls.id],
  }),
  user: one(users, {
    fields: [organizationControls.ownerUserId],
    references: [users.id],
  }),
  controlExceptions: many(controlExceptions),
  controlTests: many(controlTests),
  auditRequests: many(auditRequests),
  controlEvidences: many(controlEvidences),
  processingActivityControls: many(processingActivityControls),
  riskControlLinks: many(riskControlLinks),
}));

export const controlExceptionsRelations = relations(controlExceptions, ({ one }) => ({
  organization: one(organizations, {
    fields: [controlExceptions.organizationId],
    references: [organizations.id],
  }),
  organizationControl: one(organizationControls, {
    fields: [controlExceptions.organizationControlId],
    references: [organizationControls.id],
  }),
  risk: one(risks, {
    fields: [controlExceptions.riskId],
    references: [risks.id],
  }),
  user_requestedBy: one(users, {
    fields: [controlExceptions.requestedBy],
    references: [users.id],
    relationName: 'controlExceptions_requestedBy_users_id',
  }),
  user_approvedBy: one(users, {
    fields: [controlExceptions.approvedBy],
    references: [users.id],
    relationName: 'controlExceptions_approvedBy_users_id',
  }),
  policy: one(policies, {
    fields: [controlExceptions.policyId],
    references: [policies.id],
  }),
}));

export const risksRelations = relations(risks, ({ one, many }) => ({
  controlExceptions: many(controlExceptions),
  remediationTasks: many(remediationTasks),
  organization: one(organizations, {
    fields: [risks.organizationId],
    references: [organizations.id],
  }),
  asset: one(assets, {
    fields: [risks.assetId],
    references: [assets.id],
  }),
  user_acceptedBy: one(users, {
    fields: [risks.acceptedBy],
    references: [users.id],
    relationName: 'risks_acceptedBy_users_id',
  }),
  user_holdingApprovedBy: one(users, {
    fields: [risks.holdingApprovedBy],
    references: [users.id],
    relationName: 'risks_holdingApprovedBy_users_id',
  }),
  user_ownerUserId: one(users, {
    fields: [risks.ownerUserId],
    references: [users.id],
    relationName: 'risks_ownerUserId_users_id',
  }),
  riskQuantifications: many(riskQuantifications),
  riskControlLinks: many(riskControlLinks),
}));

export const policiesRelations = relations(policies, ({ one, many }) => ({
  controlExceptions: many(controlExceptions),
  organization: one(organizations, {
    fields: [policies.organizationId],
    references: [organizations.id],
  }),
  policyVersions: many(policyVersions),
}));

export const controlTestsRelations = relations(controlTests, ({ one }) => ({
  organization: one(organizations, {
    fields: [controlTests.organizationId],
    references: [organizations.id],
  }),
  organizationControl: one(organizationControls, {
    fields: [controlTests.organizationControlId],
    references: [organizationControls.id],
  }),
  user: one(users, {
    fields: [controlTests.testedBy],
    references: [users.id],
  }),
  audit: one(audits, {
    fields: [controlTests.auditId],
    references: [audits.id],
  }),
}));

export const auditsRelations = relations(audits, ({ one, many }) => ({
  controlTests: many(controlTests),
  auditRequests: many(auditRequests),
  organization: one(organizations, {
    fields: [audits.organizationId],
    references: [organizations.id],
  }),
  framework: one(frameworks, {
    fields: [audits.frameworkId],
    references: [frameworks.id],
  }),
  user: one(users, {
    fields: [audits.leadAuditorId],
    references: [users.id],
  }),
  auditFindings: many(auditFindings),
}));

export const managementReviewsRelations = relations(managementReviews, ({ one }) => ({
  organization: one(organizations, {
    fields: [managementReviews.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [managementReviews.approvedBy],
    references: [users.id],
  }),
  evidence: one(evidences, {
    fields: [managementReviews.minutesEvidenceId],
    references: [evidences.id],
  }),
}));

export const evidencesRelations = relations(evidences, ({ one, many }) => ({
  managementReviews: many(managementReviews),
  organization: one(organizations, {
    fields: [evidences.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [evidences.uploadedBy],
    references: [users.id],
  }),
  trainingRecords: many(trainingRecords),
  externalAssets: many(externalAssets),
  controlEvidences: many(controlEvidences),
}));

export const policyAcknowledgmentsRelations = relations(policyAcknowledgments, ({ one }) => ({
  policyVersion: one(policyVersions, {
    fields: [policyAcknowledgments.policyVersionId],
    references: [policyVersions.id],
  }),
  organization: one(organizations, {
    fields: [policyAcknowledgments.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [policyAcknowledgments.userId],
    references: [users.id],
  }),
}));

export const policyVersionsRelations = relations(policyVersions, ({ one, many }) => ({
  policyAcknowledgments: many(policyAcknowledgments),
  policyLocalAddenda: many(policyLocalAddenda),
  organization: one(organizations, {
    fields: [policyVersions.organizationId],
    references: [organizations.id],
  }),
  user_approvedBy: one(users, {
    fields: [policyVersions.approvedBy],
    references: [users.id],
    relationName: 'policyVersions_approvedBy_users_id',
  }),
  user_createdBy: one(users, {
    fields: [policyVersions.createdBy],
    references: [users.id],
    relationName: 'policyVersions_createdBy_users_id',
  }),
  policy: one(policies, {
    fields: [policyVersions.organizationId],
    references: [policies.id],
  }),
}));

export const policyLocalAddendaRelations = relations(policyLocalAddenda, ({ one }) => ({
  policyVersion: one(policyVersions, {
    fields: [policyLocalAddenda.policyVersionId],
    references: [policyVersions.id],
  }),
  organization: one(organizations, {
    fields: [policyLocalAddenda.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [policyLocalAddenda.approvedBy],
    references: [users.id],
  }),
}));

export const securityIncidentsRelations = relations(securityIncidents, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [securityIncidents.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [securityIncidents.createdBy],
    references: [users.id],
  }),
  incidentSubmissions: many(incidentSubmissions),
  incidentTimelineEntries: many(incidentTimelineEntries),
}));

export const securityObjectivesRelations = relations(securityObjectives, ({ one }) => ({
  organization: one(organizations, {
    fields: [securityObjectives.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [securityObjectives.ownerUserId],
    references: [users.id],
  }),
}));

export const evidenceCollectorsRelations = relations(evidenceCollectors, ({ one }) => ({
  organization: one(organizations, {
    fields: [evidenceCollectors.organizationId],
    references: [organizations.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [evidenceCollectors.targetControlId],
    references: [frameworkControls.id],
  }),
}));

export const incidentSubmissionsRelations = relations(incidentSubmissions, ({ one }) => ({
  organization: one(organizations, {
    fields: [incidentSubmissions.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [incidentSubmissions.submittedBy],
    references: [users.id],
  }),
  securityIncident: one(securityIncidents, {
    fields: [incidentSubmissions.incidentId],
    references: [securityIncidents.id],
  }),
}));

export const auditRequestsRelations = relations(auditRequests, ({ one }) => ({
  organization: one(organizations, {
    fields: [auditRequests.organizationId],
    references: [organizations.id],
  }),
  organizationControl: one(organizationControls, {
    fields: [auditRequests.organizationControlId],
    references: [organizationControls.id],
  }),
  user: one(users, {
    fields: [auditRequests.assigneeId],
    references: [users.id],
  }),
  audit: one(audits, {
    fields: [auditRequests.organizationId],
    references: [audits.id],
  }),
}));

export const dataSubjectRequestsRelations = relations(dataSubjectRequests, ({ one }) => ({
  organization: one(organizations, {
    fields: [dataSubjectRequests.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [dataSubjectRequests.assigneeId],
    references: [users.id],
  }),
}));

export const dpiasRelations = relations(dpias, ({ one }) => ({
  organization: one(organizations, {
    fields: [dpias.organizationId],
    references: [organizations.id],
  }),
  processingActivity: one(processingActivities, {
    fields: [dpias.processingActivityId],
    references: [processingActivities.id],
  }),
  user: one(users, {
    fields: [dpias.approvedBy],
    references: [users.id],
  }),
}));

export const processingActivitiesRelations = relations(processingActivities, ({ one, many }) => ({
  dpias: many(dpias),
  organization: one(organizations, {
    fields: [processingActivities.organizationId],
    references: [organizations.id],
  }),
  businessProcess: one(businessProcesses, {
    fields: [processingActivities.businessProcessId],
    references: [businessProcesses.id],
  }),
  user: one(users, {
    fields: [processingActivities.ownerUserId],
    references: [users.id],
  }),
  processingActivityControls: many(processingActivityControls),
  processingActivityVendors: many(processingActivityVendors),
}));

export const userOrganizationRolesRelations = relations(userOrganizationRoles, ({ one }) => ({
  user: one(users, {
    fields: [userOrganizationRoles.userId],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [userOrganizationRoles.organizationId],
    references: [organizations.id],
  }),
}));

export const organizationFrameworksRelations = relations(organizationFrameworks, ({ one }) => ({
  organization: one(organizations, {
    fields: [organizationFrameworks.organizationId],
    references: [organizations.id],
  }),
  framework: one(frameworks, {
    fields: [organizationFrameworks.frameworkId],
    references: [frameworks.id],
  }),
}));

export const remediationTasksRelations = relations(remediationTasks, ({ one }) => ({
  organization: one(organizations, {
    fields: [remediationTasks.organizationId],
    references: [organizations.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [remediationTasks.controlId],
    references: [frameworkControls.id],
  }),
  risk: one(risks, {
    fields: [remediationTasks.riskId],
    references: [risks.id],
  }),
  user: one(users, {
    fields: [remediationTasks.assigneeId],
    references: [users.id],
  }),
  securityFinding: one(securityFindings, {
    fields: [remediationTasks.securityFindingId],
    references: [securityFindings.id],
  }),
}));

export const securityFindingsRelations = relations(securityFindings, ({ one, many }) => ({
  remediationTasks: many(remediationTasks),
  organization: one(organizations, {
    fields: [securityFindings.organizationId],
    references: [organizations.id],
  }),
  externalAsset: one(externalAssets, {
    fields: [securityFindings.externalAssetId],
    references: [externalAssets.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [securityFindings.controlId],
    references: [frameworkControls.id],
  }),
}));

export const assetsRelations = relations(assets, ({ one, many }) => ({
  risks: many(risks),
  organization: one(organizations, {
    fields: [assets.organizationId],
    references: [organizations.id],
  }),
  businessProcess: one(businessProcesses, {
    fields: [assets.businessProcessId],
    references: [businessProcesses.id],
  }),
  user: one(users, {
    fields: [assets.ownerUserId],
    references: [users.id],
  }),
}));

export const soaSnapshotsRelations = relations(soaSnapshots, ({ one }) => ({
  organization: one(organizations, {
    fields: [soaSnapshots.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [soaSnapshots.approvedBy],
    references: [users.id],
  }),
}));

export const trainingRecordsRelations = relations(trainingRecords, ({ one }) => ({
  organization: one(organizations, {
    fields: [trainingRecords.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [trainingRecords.userId],
    references: [users.id],
  }),
  evidence: one(evidences, {
    fields: [trainingRecords.certificateEvidenceId],
    references: [evidences.id],
  }),
}));

export const incidentTimelineEntriesRelations = relations(incidentTimelineEntries, ({ one }) => ({
  organization: one(organizations, {
    fields: [incidentTimelineEntries.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [incidentTimelineEntries.createdBy],
    references: [users.id],
  }),
  securityIncident: one(securityIncidents, {
    fields: [incidentTimelineEntries.organizationId],
    references: [securityIncidents.id],
  }),
}));

export const vendorAssessmentsRelations = relations(vendorAssessments, ({ one }) => ({
  organization: one(organizations, {
    fields: [vendorAssessments.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [vendorAssessments.reviewedBy],
    references: [users.id],
  }),
  vendor: one(vendors, {
    fields: [vendorAssessments.organizationId],
    references: [vendors.id],
  }),
}));

export const vendorsRelations = relations(vendors, ({ one, many }) => ({
  vendorAssessments: many(vendorAssessments),
  organization: one(organizations, {
    fields: [vendors.organizationId],
    references: [organizations.id],
  }),
  externalAssets: many(externalAssets),
  securityRatings: many(securityRatings),
  processingActivityVendors: many(processingActivityVendors),
}));

export const auditFindingsRelations = relations(auditFindings, ({ one }) => ({
  organization: one(organizations, {
    fields: [auditFindings.organizationId],
    references: [organizations.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [auditFindings.controlId],
    references: [frameworkControls.id],
  }),
  user: one(users, {
    fields: [auditFindings.ownerUserId],
    references: [users.id],
  }),
  audit: one(audits, {
    fields: [auditFindings.organizationId],
    references: [audits.id],
  }),
}));

export const complianceSnapshotsRelations = relations(complianceSnapshots, ({ one }) => ({
  organization: one(organizations, {
    fields: [complianceSnapshots.organizationId],
    references: [organizations.id],
  }),
  framework: one(frameworks, {
    fields: [complianceSnapshots.frameworkId],
    references: [frameworks.id],
  }),
}));

export const externalAssetsRelations = relations(externalAssets, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [externalAssets.organizationId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [externalAssets.vendorId],
    references: [vendors.id],
  }),
  evidence: one(evidences, {
    fields: [externalAssets.authorizationEvidenceId],
    references: [evidences.id],
  }),
  securityFindings: many(securityFindings),
}));

export const riskQuantificationsRelations = relations(riskQuantifications, ({ one }) => ({
  organization: one(organizations, {
    fields: [riskQuantifications.organizationId],
    references: [organizations.id],
  }),
  risk: one(risks, {
    fields: [riskQuantifications.riskId],
    references: [risks.id],
  }),
  businessProcess: one(businessProcesses, {
    fields: [riskQuantifications.businessProcessId],
    references: [businessProcesses.id],
  }),
  user: one(users, {
    fields: [riskQuantifications.createdBy],
    references: [users.id],
  }),
}));

export const securityRatingsRelations = relations(securityRatings, ({ one }) => ({
  organization: one(organizations, {
    fields: [securityRatings.organizationId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [securityRatings.vendorId],
    references: [vendors.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [notifications.organizationId],
    references: [organizations.id],
  }),
}));

export const kpiDefinitionsRelations = relations(kpiDefinitions, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [kpiDefinitions.organizationId],
    references: [organizations.id],
  }),
  kpiMeasurements: many(kpiMeasurements),
}));

export const kpiMeasurementsRelations = relations(kpiMeasurements, ({ one }) => ({
  kpiDefinition: one(kpiDefinitions, {
    fields: [kpiMeasurements.kpiId],
    references: [kpiDefinitions.id],
  }),
  organization: one(organizations, {
    fields: [kpiMeasurements.organizationId],
    references: [organizations.id],
  }),
}));

export const reportDefinitionsRelations = relations(reportDefinitions, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [reportDefinitions.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [reportDefinitions.createdBy],
    references: [users.id],
  }),
  reportRuns: many(reportRuns),
}));

export const reportRunsRelations = relations(reportRuns, ({ one }) => ({
  reportDefinition: one(reportDefinitions, {
    fields: [reportRuns.reportDefinitionId],
    references: [reportDefinitions.id],
  }),
  organization: one(organizations, {
    fields: [reportRuns.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [reportRuns.requestedBy],
    references: [users.id],
  }),
}));

export const controlEvidencesRelations = relations(controlEvidences, ({ one }) => ({
  organization: one(organizations, {
    fields: [controlEvidences.organizationId],
    references: [organizations.id],
  }),
  organizationControl: one(organizationControls, {
    fields: [controlEvidences.organizationId],
    references: [organizationControls.id],
  }),
  evidence: one(evidences, {
    fields: [controlEvidences.organizationId],
    references: [evidences.id],
  }),
}));

export const processingActivityControlsRelations = relations(processingActivityControls, ({ one }) => ({
  organization: one(organizations, {
    fields: [processingActivityControls.organizationId],
    references: [organizations.id],
  }),
  processingActivity: one(processingActivities, {
    fields: [processingActivityControls.organizationId],
    references: [processingActivities.id],
  }),
  organizationControl: one(organizationControls, {
    fields: [processingActivityControls.organizationId],
    references: [organizationControls.id],
  }),
}));

export const riskControlLinksRelations = relations(riskControlLinks, ({ one }) => ({
  risk: one(risks, {
    fields: [riskControlLinks.organizationId],
    references: [risks.id],
  }),
  organization: one(organizations, {
    fields: [riskControlLinks.organizationId],
    references: [organizations.id],
  }),
  organizationControl: one(organizationControls, {
    fields: [riskControlLinks.organizationId],
    references: [organizationControls.id],
  }),
}));

export const processingActivityVendorsRelations = relations(processingActivityVendors, ({ one }) => ({
  organization: one(organizations, {
    fields: [processingActivityVendors.organizationId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [processingActivityVendors.vendorId],
    references: [vendors.id],
  }),
  processingActivity: one(processingActivities, {
    fields: [processingActivityVendors.organizationId],
    references: [processingActivities.id],
  }),
}));

export const controlMappingsRelations = relations(controlMappings, ({ one }) => ({
  frameworkControl_sourceControlId: one(frameworkControls, {
    fields: [controlMappings.sourceControlId],
    references: [frameworkControls.id],
    relationName: 'controlMappings_sourceControlId_frameworkControls_id',
  }),
  frameworkControl_targetControlId: one(frameworkControls, {
    fields: [controlMappings.targetControlId],
    references: [frameworkControls.id],
    relationName: 'controlMappings_targetControlId_frameworkControls_id',
  }),
}));
