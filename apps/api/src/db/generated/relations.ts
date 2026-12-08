import { relations } from 'drizzle-orm/relations';
import {
  users,
  organizations,
  userSessions,
  maturityAssessments,
  frameworks,
  frameworkControls,
  organizationControls,
  assessmentResponses,
  businessProcesses,
  controlExceptions,
  risks,
  policies,
  policyTemplates,
  controlTests,
  audits,
  policyVersions,
  policyLocalAddenda,
  policyAcknowledgments,
  evidences,
  managementReviews,
  securityObjectives,
  securityIncidents,
  incidentSubmissions,
  evidenceCollectors,
  processingActivities,
  dpias,
  dataSubjectRequests,
  auditRequests,
  organizationFrameworks,
  assets,
  userOrganizationRoles,
  securityFindings,
  remediationTasks,
  soaSnapshots,
  incidentTimelineEntries,
  vendorAssessments,
  vendors,
  complianceSnapshots,
  securityRatings,
  kpiDefinitions,
  kpiMeasurements,
  nis2ScopingAssessments,
  trainingRecords,
  auditFindings,
  vendorAssuranceReports,
  reportDefinitions,
  reportRuns,
  findingConnectors,
  externalAssets,
  aiRequests,
  riskQuantifications,
  notifications,
  frameworkControlMeasures,
  publicEntityMeasures,
  vendorSubcontractors,
  resilienceTests,
  rjcAnnualReports,
  infoSharingAgreements,
  incidentDelayNotices,
  trustedDevices,
  platformAiSettings,
  policyTemplateControls,
  controlEvidences,
  processingActivityControls,
  riskControlLinks,
  processingActivityVendors,
  policyControls,
  controlMappings,
  organizationMeasureChecks,
  organizationPublicMeasureChecks,
} from './schema';

export const organizationsRelations = relations(organizations, ({ one, many }) => ({
  user: one(users, {
    fields: [organizations.cyberOfficerUserId],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [organizations.parentId],
    references: [organizations.id],
    relationName: 'organizations_parentId_organizations_id',
  }),
  organizations: many(organizations, {
    relationName: 'organizations_parentId_organizations_id',
  }),
  maturityAssessments: many(maturityAssessments),
  organizationControls: many(organizationControls),
  assessmentResponses: many(assessmentResponses),
  businessProcesses: many(businessProcesses),
  controlExceptions: many(controlExceptions),
  policies: many(policies),
  controlTests: many(controlTests),
  policyVersions: many(policyVersions),
  policyLocalAddenda: many(policyLocalAddenda),
  policyAcknowledgments: many(policyAcknowledgments),
  managementReviews: many(managementReviews),
  securityObjectives: many(securityObjectives),
  incidentSubmissions: many(incidentSubmissions),
  evidenceCollectors: many(evidenceCollectors),
  evidences: many(evidences),
  processingActivities: many(processingActivities),
  dpias: many(dpias),
  audits: many(audits),
  dataSubjectRequests: many(dataSubjectRequests),
  auditRequests: many(auditRequests),
  organizationFrameworks: many(organizationFrameworks),
  risks: many(risks),
  userOrganizationRoles: many(userOrganizationRoles),
  remediationTasks: many(remediationTasks),
  soaSnapshots: many(soaSnapshots),
  incidentTimelineEntries: many(incidentTimelineEntries),
  vendorAssessments: many(vendorAssessments),
  complianceSnapshots: many(complianceSnapshots),
  securityRatings: many(securityRatings),
  assets: many(assets),
  kpiMeasurements: many(kpiMeasurements),
  nis2ScopingAssessments: many(nis2ScopingAssessments),
  trainingRecords: many(trainingRecords),
  auditFindings: many(auditFindings),
  vendorAssuranceReports: many(vendorAssuranceReports),
  reportDefinitions: many(reportDefinitions),
  reportRuns: many(reportRuns),
  findingConnectors: many(findingConnectors),
  securityFindings: many(securityFindings),
  externalAssets: many(externalAssets),
  aiRequests: many(aiRequests),
  riskQuantifications: many(riskQuantifications),
  notifications: many(notifications),
  kpiDefinitions: many(kpiDefinitions),
  securityIncidents: many(securityIncidents),
  vendors: many(vendors),
  vendorSubcontractors: many(vendorSubcontractors),
  resilienceTests: many(resilienceTests),
  rjcAnnualReports: many(rjcAnnualReports),
  infoSharingAgreements: many(infoSharingAgreements),
  incidentDelayNotices: many(incidentDelayNotices),
  controlEvidences: many(controlEvidences),
  processingActivityControls: many(processingActivityControls),
  riskControlLinks: many(riskControlLinks),
  processingActivityVendors: many(processingActivityVendors),
  policyControls: many(policyControls),
  organizationMeasureChecks: many(organizationMeasureChecks),
  organizationPublicMeasureChecks: many(organizationPublicMeasureChecks),
}));

export const usersRelations = relations(users, ({ many }) => ({
  organizations: many(organizations),
  userSessions: many(userSessions),
  maturityAssessments: many(maturityAssessments),
  organizationControls: many(organizationControls),
  businessProcesses: many(businessProcesses),
  controlExceptions_approvedBy: many(controlExceptions, {
    relationName: 'controlExceptions_approvedBy_users_id',
  }),
  controlExceptions_requestedBy: many(controlExceptions, {
    relationName: 'controlExceptions_requestedBy_users_id',
  }),
  controlTests_createdBy: many(controlTests, {
    relationName: 'controlTests_createdBy_users_id',
  }),
  controlTests_testedBy: many(controlTests, {
    relationName: 'controlTests_testedBy_users_id',
  }),
  policyVersions_approvedBy: many(policyVersions, {
    relationName: 'policyVersions_approvedBy_users_id',
  }),
  policyVersions_createdBy: many(policyVersions, {
    relationName: 'policyVersions_createdBy_users_id',
  }),
  policyLocalAddenda_approvedBy: many(policyLocalAddenda, {
    relationName: 'policyLocalAddenda_approvedBy_users_id',
  }),
  policyLocalAddenda_createdBy: many(policyLocalAddenda, {
    relationName: 'policyLocalAddenda_createdBy_users_id',
  }),
  policyAcknowledgments: many(policyAcknowledgments),
  managementReviews_approvedBy: many(managementReviews, {
    relationName: 'managementReviews_approvedBy_users_id',
  }),
  managementReviews_createdBy: many(managementReviews, {
    relationName: 'managementReviews_createdBy_users_id',
  }),
  securityObjectives: many(securityObjectives),
  incidentSubmissions: many(incidentSubmissions),
  evidenceCollectors: many(evidenceCollectors),
  evidences: many(evidences),
  processingActivities: many(processingActivities),
  dpias_approvedBy: many(dpias, {
    relationName: 'dpias_approvedBy_users_id',
  }),
  dpias_createdBy: many(dpias, {
    relationName: 'dpias_createdBy_users_id',
  }),
  audits_createdBy: many(audits, {
    relationName: 'audits_createdBy_users_id',
  }),
  audits_leadAuditorId: many(audits, {
    relationName: 'audits_leadAuditorId_users_id',
  }),
  dataSubjectRequests: many(dataSubjectRequests),
  auditRequests_assigneeId: many(auditRequests, {
    relationName: 'auditRequests_assigneeId_users_id',
  }),
  auditRequests_reviewedBy: many(auditRequests, {
    relationName: 'auditRequests_reviewedBy_users_id',
  }),
  auditRequests_submittedBy: many(auditRequests, {
    relationName: 'auditRequests_submittedBy_users_id',
  }),
  risks_acceptedBy: many(risks, {
    relationName: 'risks_acceptedBy_users_id',
  }),
  risks_holdingApprovedBy: many(risks, {
    relationName: 'risks_holdingApprovedBy_users_id',
  }),
  risks_ownerUserId: many(risks, {
    relationName: 'risks_ownerUserId_users_id',
  }),
  userOrganizationRoles: many(userOrganizationRoles),
  remediationTasks: many(remediationTasks),
  soaSnapshots: many(soaSnapshots),
  incidentTimelineEntries: many(incidentTimelineEntries),
  vendorAssessments: many(vendorAssessments),
  assets: many(assets),
  nis2ScopingAssessments: many(nis2ScopingAssessments),
  trainingRecords_createdBy: many(trainingRecords, {
    relationName: 'trainingRecords_createdBy_users_id',
  }),
  trainingRecords_userId: many(trainingRecords, {
    relationName: 'trainingRecords_userId_users_id',
  }),
  auditFindings_createdBy: many(auditFindings, {
    relationName: 'auditFindings_createdBy_users_id',
  }),
  auditFindings_ownerUserId: many(auditFindings, {
    relationName: 'auditFindings_ownerUserId_users_id',
  }),
  auditFindings_verifiedBy: many(auditFindings, {
    relationName: 'auditFindings_verifiedBy_users_id',
  }),
  vendorAssuranceReports: many(vendorAssuranceReports),
  reportDefinitions: many(reportDefinitions),
  reportRuns: many(reportRuns),
  findingConnectors: many(findingConnectors),
  securityFindings: many(securityFindings),
  externalAssets: many(externalAssets),
  aiRequests: many(aiRequests),
  riskQuantifications: many(riskQuantifications),
  notifications: many(notifications),
  securityIncidents: many(securityIncidents),
  vendors: many(vendors),
  resilienceTests: many(resilienceTests),
  rjcAnnualReports_createdBy: many(rjcAnnualReports, {
    relationName: 'rjcAnnualReports_createdBy_users_id',
  }),
  rjcAnnualReports_signedBy: many(rjcAnnualReports, {
    relationName: 'rjcAnnualReports_signedBy_users_id',
  }),
  infoSharingAgreements: many(infoSharingAgreements),
  incidentDelayNotices: many(incidentDelayNotices),
  trustedDevices: many(trustedDevices),
  platformAiSettings: many(platformAiSettings),
  policyTemplates: many(policyTemplates),
  organizationMeasureChecks: many(organizationMeasureChecks),
  organizationPublicMeasureChecks: many(organizationPublicMeasureChecks),
}));

export const userSessionsRelations = relations(userSessions, ({ one, many }) => ({
  userSession: one(userSessions, {
    fields: [userSessions.replacedBy],
    references: [userSessions.id],
    relationName: 'userSessions_replacedBy_userSessions_id',
  }),
  userSessions: many(userSessions, {
    relationName: 'userSessions_replacedBy_userSessions_id',
  }),
  user: one(users, {
    fields: [userSessions.userId],
    references: [users.id],
  }),
}));

export const maturityAssessmentsRelations = relations(maturityAssessments, ({ one, many }) => ({
  user: one(users, {
    fields: [maturityAssessments.createdBy],
    references: [users.id],
  }),
  framework: one(frameworks, {
    fields: [maturityAssessments.frameworkId],
    references: [frameworks.id],
  }),
  organization: one(organizations, {
    fields: [maturityAssessments.organizationId],
    references: [organizations.id],
  }),
  assessmentResponses: many(assessmentResponses),
  remediationTasks: many(remediationTasks),
}));

export const frameworksRelations = relations(frameworks, ({ many }) => ({
  maturityAssessments: many(maturityAssessments),
  audits: many(audits),
  frameworkControls: many(frameworkControls),
  organizationFrameworks: many(organizationFrameworks),
  complianceSnapshots: many(complianceSnapshots),
  publicEntityMeasures: many(publicEntityMeasures),
}));

export const organizationControlsRelations = relations(organizationControls, ({ one, many }) => ({
  frameworkControl: one(frameworkControls, {
    fields: [organizationControls.controlId],
    references: [frameworkControls.id],
  }),
  organization: one(organizations, {
    fields: [organizationControls.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [organizationControls.ownerUserId],
    references: [users.id],
  }),
  controlExceptions: many(controlExceptions),
  controlTests: many(controlTests),
  auditRequests: many(auditRequests),
  auditFindings: many(auditFindings),
  controlEvidences: many(controlEvidences),
  processingActivityControls: many(processingActivityControls),
  riskControlLinks: many(riskControlLinks),
}));

export const frameworkControlsRelations = relations(frameworkControls, ({ one, many }) => ({
  organizationControls: many(organizationControls),
  assessmentResponses: many(assessmentResponses),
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
  frameworkControlMeasures: many(frameworkControlMeasures),
  policyTemplateControls: many(policyTemplateControls),
  policyControls: many(policyControls),
  controlMappings_sourceControlId: many(controlMappings, {
    relationName: 'controlMappings_sourceControlId_frameworkControls_id',
  }),
  controlMappings_targetControlId: many(controlMappings, {
    relationName: 'controlMappings_targetControlId_frameworkControls_id',
  }),
}));

export const assessmentResponsesRelations = relations(assessmentResponses, ({ one }) => ({
  maturityAssessment: one(maturityAssessments, {
    fields: [assessmentResponses.organizationId],
    references: [maturityAssessments.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [assessmentResponses.controlId],
    references: [frameworkControls.id],
  }),
  organization: one(organizations, {
    fields: [assessmentResponses.organizationId],
    references: [organizations.id],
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
  assets: many(assets),
  riskQuantifications: many(riskQuantifications),
  vendors: many(vendors),
}));

export const controlExceptionsRelations = relations(controlExceptions, ({ one }) => ({
  user_approvedBy: one(users, {
    fields: [controlExceptions.approvedBy],
    references: [users.id],
    relationName: 'controlExceptions_approvedBy_users_id',
  }),
  organizationControl: one(organizationControls, {
    fields: [controlExceptions.organizationControlId],
    references: [organizationControls.id],
  }),
  organization: one(organizations, {
    fields: [controlExceptions.organizationId],
    references: [organizations.id],
  }),
  user_requestedBy: one(users, {
    fields: [controlExceptions.requestedBy],
    references: [users.id],
    relationName: 'controlExceptions_requestedBy_users_id',
  }),
  risk: one(risks, {
    fields: [controlExceptions.riskId],
    references: [risks.id],
  }),
  policy: one(policies, {
    fields: [controlExceptions.policyId],
    references: [policies.id],
  }),
}));

export const risksRelations = relations(risks, ({ one, many }) => ({
  controlExceptions: many(controlExceptions),
  user_acceptedBy: one(users, {
    fields: [risks.acceptedBy],
    references: [users.id],
    relationName: 'risks_acceptedBy_users_id',
  }),
  asset: one(assets, {
    fields: [risks.assetId],
    references: [assets.id],
  }),
  user_holdingApprovedBy: one(users, {
    fields: [risks.holdingApprovedBy],
    references: [users.id],
    relationName: 'risks_holdingApprovedBy_users_id',
  }),
  organization: one(organizations, {
    fields: [risks.organizationId],
    references: [organizations.id],
  }),
  user_ownerUserId: one(users, {
    fields: [risks.ownerUserId],
    references: [users.id],
    relationName: 'risks_ownerUserId_users_id',
  }),
  remediationTasks: many(remediationTasks),
  riskQuantifications: many(riskQuantifications),
  riskControlLinks: many(riskControlLinks),
}));

export const policiesRelations = relations(policies, ({ one, many }) => ({
  controlExceptions: many(controlExceptions),
  organization: one(organizations, {
    fields: [policies.organizationId],
    references: [organizations.id],
  }),
  policyTemplate: one(policyTemplates, {
    fields: [policies.templateId],
    references: [policyTemplates.id],
  }),
  policyVersions: many(policyVersions),
  aiRequests: many(aiRequests),
  policyControls: many(policyControls),
}));

export const policyTemplatesRelations = relations(policyTemplates, ({ one, many }) => ({
  policies: many(policies),
  aiRequests: many(aiRequests),
  user: one(users, {
    fields: [policyTemplates.updatedBy],
    references: [users.id],
  }),
  policyTemplateControls: many(policyTemplateControls),
}));

export const controlTestsRelations = relations(controlTests, ({ one }) => ({
  user_createdBy: one(users, {
    fields: [controlTests.createdBy],
    references: [users.id],
    relationName: 'controlTests_createdBy_users_id',
  }),
  organizationControl: one(organizationControls, {
    fields: [controlTests.organizationControlId],
    references: [organizationControls.id],
  }),
  organization: one(organizations, {
    fields: [controlTests.organizationId],
    references: [organizations.id],
  }),
  user_testedBy: one(users, {
    fields: [controlTests.testedBy],
    references: [users.id],
    relationName: 'controlTests_testedBy_users_id',
  }),
  audit: one(audits, {
    fields: [controlTests.auditId],
    references: [audits.id],
  }),
}));

export const auditsRelations = relations(audits, ({ one, many }) => ({
  controlTests: many(controlTests),
  user_createdBy: one(users, {
    fields: [audits.createdBy],
    references: [users.id],
    relationName: 'audits_createdBy_users_id',
  }),
  framework: one(frameworks, {
    fields: [audits.frameworkId],
    references: [frameworks.id],
  }),
  user_leadAuditorId: one(users, {
    fields: [audits.leadAuditorId],
    references: [users.id],
    relationName: 'audits_leadAuditorId_users_id',
  }),
  organization: one(organizations, {
    fields: [audits.organizationId],
    references: [organizations.id],
  }),
  auditRequests: many(auditRequests),
  auditFindings: many(auditFindings),
}));

export const policyVersionsRelations = relations(policyVersions, ({ one, many }) => ({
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
  organization: one(organizations, {
    fields: [policyVersions.organizationId],
    references: [organizations.id],
  }),
  policy: one(policies, {
    fields: [policyVersions.organizationId],
    references: [policies.id],
  }),
  policyLocalAddenda: many(policyLocalAddenda),
  policyAcknowledgments: many(policyAcknowledgments),
  aiRequests_appliedVersionId: many(aiRequests, {
    relationName: 'aiRequests_appliedVersionId_policyVersions_id',
  }),
  aiRequests_policyVersionId: many(aiRequests, {
    relationName: 'aiRequests_policyVersionId_policyVersions_id',
  }),
}));

export const policyLocalAddendaRelations = relations(policyLocalAddenda, ({ one }) => ({
  user_approvedBy: one(users, {
    fields: [policyLocalAddenda.approvedBy],
    references: [users.id],
    relationName: 'policyLocalAddenda_approvedBy_users_id',
  }),
  user_createdBy: one(users, {
    fields: [policyLocalAddenda.createdBy],
    references: [users.id],
    relationName: 'policyLocalAddenda_createdBy_users_id',
  }),
  organization: one(organizations, {
    fields: [policyLocalAddenda.organizationId],
    references: [organizations.id],
  }),
  policyVersion: one(policyVersions, {
    fields: [policyLocalAddenda.policyVersionId],
    references: [policyVersions.id],
  }),
}));

export const policyAcknowledgmentsRelations = relations(policyAcknowledgments, ({ one }) => ({
  organization: one(organizations, {
    fields: [policyAcknowledgments.organizationId],
    references: [organizations.id],
  }),
  policyVersion: one(policyVersions, {
    fields: [policyAcknowledgments.policyVersionId],
    references: [policyVersions.id],
  }),
  user: one(users, {
    fields: [policyAcknowledgments.userId],
    references: [users.id],
  }),
}));

export const managementReviewsRelations = relations(managementReviews, ({ one }) => ({
  evidence: one(evidences, {
    fields: [managementReviews.minutesEvidenceId],
    references: [evidences.id],
  }),
  user_approvedBy: one(users, {
    fields: [managementReviews.approvedBy],
    references: [users.id],
    relationName: 'managementReviews_approvedBy_users_id',
  }),
  user_createdBy: one(users, {
    fields: [managementReviews.createdBy],
    references: [users.id],
    relationName: 'managementReviews_createdBy_users_id',
  }),
  organization: one(organizations, {
    fields: [managementReviews.organizationId],
    references: [organizations.id],
  }),
}));

export const evidencesRelations = relations(evidences, ({ one, many }) => ({
  managementReviews: many(managementReviews),
  evidenceCollector: one(evidenceCollectors, {
    fields: [evidences.collectorId],
    references: [evidenceCollectors.id],
  }),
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
  resilienceTests: many(resilienceTests),
  controlEvidences: many(controlEvidences),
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

export const incidentSubmissionsRelations = relations(incidentSubmissions, ({ one }) => ({
  securityIncident: one(securityIncidents, {
    fields: [incidentSubmissions.incidentId],
    references: [securityIncidents.id],
  }),
  organization: one(organizations, {
    fields: [incidentSubmissions.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [incidentSubmissions.submittedBy],
    references: [users.id],
  }),
}));

export const securityIncidentsRelations = relations(securityIncidents, ({ one, many }) => ({
  incidentSubmissions: many(incidentSubmissions),
  incidentTimelineEntries: many(incidentTimelineEntries),
  user: one(users, {
    fields: [securityIncidents.createdBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [securityIncidents.organizationId],
    references: [organizations.id],
  }),
  incidentDelayNotices: many(incidentDelayNotices),
}));

export const evidenceCollectorsRelations = relations(evidenceCollectors, ({ one, many }) => ({
  user: one(users, {
    fields: [evidenceCollectors.createdBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [evidenceCollectors.organizationId],
    references: [organizations.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [evidenceCollectors.targetControlId],
    references: [frameworkControls.id],
  }),
  evidences: many(evidences),
}));

export const processingActivitiesRelations = relations(processingActivities, ({ one, many }) => ({
  businessProcess: one(businessProcesses, {
    fields: [processingActivities.businessProcessId],
    references: [businessProcesses.id],
  }),
  organization: one(organizations, {
    fields: [processingActivities.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [processingActivities.ownerUserId],
    references: [users.id],
  }),
  dpias: many(dpias),
  processingActivityControls: many(processingActivityControls),
  processingActivityVendors: many(processingActivityVendors),
}));

export const dpiasRelations = relations(dpias, ({ one }) => ({
  user_approvedBy: one(users, {
    fields: [dpias.approvedBy],
    references: [users.id],
    relationName: 'dpias_approvedBy_users_id',
  }),
  user_createdBy: one(users, {
    fields: [dpias.createdBy],
    references: [users.id],
    relationName: 'dpias_createdBy_users_id',
  }),
  organization: one(organizations, {
    fields: [dpias.organizationId],
    references: [organizations.id],
  }),
  processingActivity: one(processingActivities, {
    fields: [dpias.processingActivityId],
    references: [processingActivities.id],
  }),
}));

export const dataSubjectRequestsRelations = relations(dataSubjectRequests, ({ one }) => ({
  user: one(users, {
    fields: [dataSubjectRequests.assigneeId],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [dataSubjectRequests.organizationId],
    references: [organizations.id],
  }),
}));

export const auditRequestsRelations = relations(auditRequests, ({ one }) => ({
  user_assigneeId: one(users, {
    fields: [auditRequests.assigneeId],
    references: [users.id],
    relationName: 'auditRequests_assigneeId_users_id',
  }),
  audit: one(audits, {
    fields: [auditRequests.organizationId],
    references: [audits.id],
  }),
  organizationControl: one(organizationControls, {
    fields: [auditRequests.organizationControlId],
    references: [organizationControls.id],
  }),
  organization: one(organizations, {
    fields: [auditRequests.organizationId],
    references: [organizations.id],
  }),
  user_reviewedBy: one(users, {
    fields: [auditRequests.reviewedBy],
    references: [users.id],
    relationName: 'auditRequests_reviewedBy_users_id',
  }),
  user_submittedBy: one(users, {
    fields: [auditRequests.submittedBy],
    references: [users.id],
    relationName: 'auditRequests_submittedBy_users_id',
  }),
}));

export const organizationFrameworksRelations = relations(organizationFrameworks, ({ one }) => ({
  framework: one(frameworks, {
    fields: [organizationFrameworks.frameworkId],
    references: [frameworks.id],
  }),
  organization: one(organizations, {
    fields: [organizationFrameworks.organizationId],
    references: [organizations.id],
  }),
}));

export const assetsRelations = relations(assets, ({ one, many }) => ({
  risks: many(risks),
  businessProcess: one(businessProcesses, {
    fields: [assets.businessProcessId],
    references: [businessProcesses.id],
  }),
  organization: one(organizations, {
    fields: [assets.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [assets.ownerUserId],
    references: [users.id],
  }),
}));

export const userOrganizationRolesRelations = relations(userOrganizationRoles, ({ one }) => ({
  organization: one(organizations, {
    fields: [userOrganizationRoles.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [userOrganizationRoles.userId],
    references: [users.id],
  }),
}));

export const remediationTasksRelations = relations(remediationTasks, ({ one }) => ({
  securityFinding: one(securityFindings, {
    fields: [remediationTasks.securityFindingId],
    references: [securityFindings.id],
  }),
  maturityAssessment: one(maturityAssessments, {
    fields: [remediationTasks.organizationId],
    references: [maturityAssessments.id],
  }),
  user: one(users, {
    fields: [remediationTasks.assigneeId],
    references: [users.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [remediationTasks.controlId],
    references: [frameworkControls.id],
  }),
  organization: one(organizations, {
    fields: [remediationTasks.organizationId],
    references: [organizations.id],
  }),
  risk: one(risks, {
    fields: [remediationTasks.riskId],
    references: [risks.id],
  }),
}));

export const securityFindingsRelations = relations(securityFindings, ({ one, many }) => ({
  remediationTasks: many(remediationTasks),
  findingConnector: one(findingConnectors, {
    fields: [securityFindings.connectorId],
    references: [findingConnectors.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [securityFindings.controlId],
    references: [frameworkControls.id],
  }),
  externalAsset: one(externalAssets, {
    fields: [securityFindings.externalAssetId],
    references: [externalAssets.id],
  }),
  organization: one(organizations, {
    fields: [securityFindings.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [securityFindings.statusChangedBy],
    references: [users.id],
  }),
  vendor: one(vendors, {
    fields: [securityFindings.vendorId],
    references: [vendors.id],
  }),
}));

export const soaSnapshotsRelations = relations(soaSnapshots, ({ one }) => ({
  user: one(users, {
    fields: [soaSnapshots.approvedBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [soaSnapshots.organizationId],
    references: [organizations.id],
  }),
}));

export const incidentTimelineEntriesRelations = relations(incidentTimelineEntries, ({ one }) => ({
  user: one(users, {
    fields: [incidentTimelineEntries.createdBy],
    references: [users.id],
  }),
  securityIncident: one(securityIncidents, {
    fields: [incidentTimelineEntries.organizationId],
    references: [securityIncidents.id],
  }),
  organization: one(organizations, {
    fields: [incidentTimelineEntries.organizationId],
    references: [organizations.id],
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
  securityRatings: many(securityRatings),
  vendorAssuranceReports: many(vendorAssuranceReports),
  securityFindings: many(securityFindings),
  externalAssets: many(externalAssets),
  businessProcess: one(businessProcesses, {
    fields: [vendors.businessProcessId],
    references: [businessProcesses.id],
  }),
  organization: one(organizations, {
    fields: [vendors.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [vendors.ownerUserId],
    references: [users.id],
  }),
  vendorSubcontractors: many(vendorSubcontractors),
  processingActivityVendors: many(processingActivityVendors),
}));

export const complianceSnapshotsRelations = relations(complianceSnapshots, ({ one }) => ({
  framework: one(frameworks, {
    fields: [complianceSnapshots.frameworkId],
    references: [frameworks.id],
  }),
  organization: one(organizations, {
    fields: [complianceSnapshots.organizationId],
    references: [organizations.id],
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

export const kpiDefinitionsRelations = relations(kpiDefinitions, ({ one, many }) => ({
  kpiMeasurements: many(kpiMeasurements),
  organization: one(organizations, {
    fields: [kpiDefinitions.organizationId],
    references: [organizations.id],
  }),
}));

export const nis2ScopingAssessmentsRelations = relations(nis2ScopingAssessments, ({ one }) => ({
  user: one(users, {
    fields: [nis2ScopingAssessments.decidedBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [nis2ScopingAssessments.organizationId],
    references: [organizations.id],
  }),
}));

export const trainingRecordsRelations = relations(trainingRecords, ({ one }) => ({
  evidence: one(evidences, {
    fields: [trainingRecords.certificateEvidenceId],
    references: [evidences.id],
  }),
  user_createdBy: one(users, {
    fields: [trainingRecords.createdBy],
    references: [users.id],
    relationName: 'trainingRecords_createdBy_users_id',
  }),
  organization: one(organizations, {
    fields: [trainingRecords.organizationId],
    references: [organizations.id],
  }),
  user_userId: one(users, {
    fields: [trainingRecords.userId],
    references: [users.id],
    relationName: 'trainingRecords_userId_users_id',
  }),
}));

export const auditFindingsRelations = relations(auditFindings, ({ one }) => ({
  audit: one(audits, {
    fields: [auditFindings.organizationId],
    references: [audits.id],
  }),
  frameworkControl: one(frameworkControls, {
    fields: [auditFindings.controlId],
    references: [frameworkControls.id],
  }),
  user_createdBy: one(users, {
    fields: [auditFindings.createdBy],
    references: [users.id],
    relationName: 'auditFindings_createdBy_users_id',
  }),
  organizationControl: one(organizationControls, {
    fields: [auditFindings.organizationControlId],
    references: [organizationControls.id],
  }),
  organization: one(organizations, {
    fields: [auditFindings.organizationId],
    references: [organizations.id],
  }),
  user_ownerUserId: one(users, {
    fields: [auditFindings.ownerUserId],
    references: [users.id],
    relationName: 'auditFindings_ownerUserId_users_id',
  }),
  user_verifiedBy: one(users, {
    fields: [auditFindings.verifiedBy],
    references: [users.id],
    relationName: 'auditFindings_verifiedBy_users_id',
  }),
}));

export const vendorAssuranceReportsRelations = relations(vendorAssuranceReports, ({ one }) => ({
  organization: one(organizations, {
    fields: [vendorAssuranceReports.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [vendorAssuranceReports.reviewedBy],
    references: [users.id],
  }),
  vendor: one(vendors, {
    fields: [vendorAssuranceReports.organizationId],
    references: [vendors.id],
  }),
}));

export const reportDefinitionsRelations = relations(reportDefinitions, ({ one, many }) => ({
  user: one(users, {
    fields: [reportDefinitions.createdBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [reportDefinitions.organizationId],
    references: [organizations.id],
  }),
  reportRuns: many(reportRuns),
}));

export const reportRunsRelations = relations(reportRuns, ({ one }) => ({
  organization: one(organizations, {
    fields: [reportRuns.organizationId],
    references: [organizations.id],
  }),
  reportDefinition: one(reportDefinitions, {
    fields: [reportRuns.reportDefinitionId],
    references: [reportDefinitions.id],
  }),
  user: one(users, {
    fields: [reportRuns.requestedBy],
    references: [users.id],
  }),
}));

export const findingConnectorsRelations = relations(findingConnectors, ({ one, many }) => ({
  user: one(users, {
    fields: [findingConnectors.createdBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [findingConnectors.organizationId],
    references: [organizations.id],
  }),
  securityFindings: many(securityFindings),
}));

export const externalAssetsRelations = relations(externalAssets, ({ one, many }) => ({
  securityFindings: many(securityFindings),
  evidence: one(evidences, {
    fields: [externalAssets.authorizationEvidenceId],
    references: [evidences.id],
  }),
  user: one(users, {
    fields: [externalAssets.createdBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [externalAssets.organizationId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [externalAssets.vendorId],
    references: [vendors.id],
  }),
}));

export const aiRequestsRelations = relations(aiRequests, ({ one }) => ({
  policyVersion_appliedVersionId: one(policyVersions, {
    fields: [aiRequests.appliedVersionId],
    references: [policyVersions.id],
    relationName: 'aiRequests_appliedVersionId_policyVersions_id',
  }),
  organization: one(organizations, {
    fields: [aiRequests.organizationId],
    references: [organizations.id],
  }),
  policy: one(policies, {
    fields: [aiRequests.organizationId],
    references: [policies.id],
  }),
  policyVersion_policyVersionId: one(policyVersions, {
    fields: [aiRequests.policyVersionId],
    references: [policyVersions.id],
    relationName: 'aiRequests_policyVersionId_policyVersions_id',
  }),
  user: one(users, {
    fields: [aiRequests.requestedBy],
    references: [users.id],
  }),
  policyTemplate: one(policyTemplates, {
    fields: [aiRequests.templateId],
    references: [policyTemplates.id],
  }),
}));

export const riskQuantificationsRelations = relations(riskQuantifications, ({ one }) => ({
  businessProcess: one(businessProcesses, {
    fields: [riskQuantifications.businessProcessId],
    references: [businessProcesses.id],
  }),
  user: one(users, {
    fields: [riskQuantifications.createdBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [riskQuantifications.organizationId],
    references: [organizations.id],
  }),
  risk: one(risks, {
    fields: [riskQuantifications.riskId],
    references: [risks.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  organization: one(organizations, {
    fields: [notifications.organizationId],
    references: [organizations.id],
  }),
  user: one(users, {
    fields: [notifications.userId],
    references: [users.id],
  }),
}));

export const frameworkControlMeasuresRelations = relations(frameworkControlMeasures, ({ one, many }) => ({
  frameworkControl: one(frameworkControls, {
    fields: [frameworkControlMeasures.controlId],
    references: [frameworkControls.id],
  }),
  organizationMeasureChecks: many(organizationMeasureChecks),
}));

export const publicEntityMeasuresRelations = relations(publicEntityMeasures, ({ one, many }) => ({
  framework: one(frameworks, {
    fields: [publicEntityMeasures.frameworkId],
    references: [frameworks.id],
  }),
  organizationPublicMeasureChecks: many(organizationPublicMeasureChecks),
}));

export const vendorSubcontractorsRelations = relations(vendorSubcontractors, ({ one }) => ({
  organization: one(organizations, {
    fields: [vendorSubcontractors.organizationId],
    references: [organizations.id],
  }),
  vendor: one(vendors, {
    fields: [vendorSubcontractors.organizationId],
    references: [vendors.id],
  }),
}));

export const resilienceTestsRelations = relations(resilienceTests, ({ one }) => ({
  user: one(users, {
    fields: [resilienceTests.createdBy],
    references: [users.id],
  }),
  evidence: one(evidences, {
    fields: [resilienceTests.organizationId],
    references: [evidences.id],
  }),
  organization: one(organizations, {
    fields: [resilienceTests.organizationId],
    references: [organizations.id],
  }),
}));

export const rjcAnnualReportsRelations = relations(rjcAnnualReports, ({ one }) => ({
  user_createdBy: one(users, {
    fields: [rjcAnnualReports.createdBy],
    references: [users.id],
    relationName: 'rjcAnnualReports_createdBy_users_id',
  }),
  organization: one(organizations, {
    fields: [rjcAnnualReports.organizationId],
    references: [organizations.id],
  }),
  user_signedBy: one(users, {
    fields: [rjcAnnualReports.signedBy],
    references: [users.id],
    relationName: 'rjcAnnualReports_signedBy_users_id',
  }),
}));

export const infoSharingAgreementsRelations = relations(infoSharingAgreements, ({ one }) => ({
  user: one(users, {
    fields: [infoSharingAgreements.createdBy],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [infoSharingAgreements.organizationId],
    references: [organizations.id],
  }),
}));

export const incidentDelayNoticesRelations = relations(incidentDelayNotices, ({ one }) => ({
  user: one(users, {
    fields: [incidentDelayNotices.createdBy],
    references: [users.id],
  }),
  securityIncident: one(securityIncidents, {
    fields: [incidentDelayNotices.incidentId],
    references: [securityIncidents.id],
  }),
  organization: one(organizations, {
    fields: [incidentDelayNotices.organizationId],
    references: [organizations.id],
  }),
}));

export const trustedDevicesRelations = relations(trustedDevices, ({ one }) => ({
  user: one(users, {
    fields: [trustedDevices.userId],
    references: [users.id],
  }),
}));

export const platformAiSettingsRelations = relations(platformAiSettings, ({ one }) => ({
  user: one(users, {
    fields: [platformAiSettings.updatedBy],
    references: [users.id],
  }),
}));

export const policyTemplateControlsRelations = relations(policyTemplateControls, ({ one }) => ({
  frameworkControl: one(frameworkControls, {
    fields: [policyTemplateControls.controlId],
    references: [frameworkControls.id],
  }),
  policyTemplate: one(policyTemplates, {
    fields: [policyTemplateControls.templateId],
    references: [policyTemplates.id],
  }),
}));

export const controlEvidencesRelations = relations(controlEvidences, ({ one }) => ({
  evidence: one(evidences, {
    fields: [controlEvidences.organizationId],
    references: [evidences.id],
  }),
  organizationControl: one(organizationControls, {
    fields: [controlEvidences.organizationId],
    references: [organizationControls.id],
  }),
  organization: one(organizations, {
    fields: [controlEvidences.organizationId],
    references: [organizations.id],
  }),
}));

export const processingActivityControlsRelations = relations(processingActivityControls, ({ one }) => ({
  organizationControl: one(organizationControls, {
    fields: [processingActivityControls.organizationId],
    references: [organizationControls.id],
  }),
  organization: one(organizations, {
    fields: [processingActivityControls.organizationId],
    references: [organizations.id],
  }),
  processingActivity: one(processingActivities, {
    fields: [processingActivityControls.organizationId],
    references: [processingActivities.id],
  }),
}));

export const riskControlLinksRelations = relations(riskControlLinks, ({ one }) => ({
  organizationControl: one(organizationControls, {
    fields: [riskControlLinks.organizationId],
    references: [organizationControls.id],
  }),
  organization: one(organizations, {
    fields: [riskControlLinks.organizationId],
    references: [organizations.id],
  }),
  risk: one(risks, {
    fields: [riskControlLinks.organizationId],
    references: [risks.id],
  }),
}));

export const processingActivityVendorsRelations = relations(processingActivityVendors, ({ one }) => ({
  organization: one(organizations, {
    fields: [processingActivityVendors.organizationId],
    references: [organizations.id],
  }),
  processingActivity: one(processingActivities, {
    fields: [processingActivityVendors.organizationId],
    references: [processingActivities.id],
  }),
  vendor: one(vendors, {
    fields: [processingActivityVendors.vendorId],
    references: [vendors.id],
  }),
}));

export const policyControlsRelations = relations(policyControls, ({ one }) => ({
  frameworkControl: one(frameworkControls, {
    fields: [policyControls.controlId],
    references: [frameworkControls.id],
  }),
  organization: one(organizations, {
    fields: [policyControls.organizationId],
    references: [organizations.id],
  }),
  policy: one(policies, {
    fields: [policyControls.policyId],
    references: [policies.id],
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

export const organizationMeasureChecksRelations = relations(organizationMeasureChecks, ({ one }) => ({
  user: one(users, {
    fields: [organizationMeasureChecks.assessedBy],
    references: [users.id],
  }),
  frameworkControlMeasure: one(frameworkControlMeasures, {
    fields: [organizationMeasureChecks.measureId],
    references: [frameworkControlMeasures.id],
  }),
  organization: one(organizations, {
    fields: [organizationMeasureChecks.organizationId],
    references: [organizations.id],
  }),
}));

export const organizationPublicMeasureChecksRelations = relations(
  organizationPublicMeasureChecks,
  ({ one }) => ({
    user: one(users, {
      fields: [organizationPublicMeasureChecks.assessedBy],
      references: [users.id],
    }),
    publicEntityMeasure: one(publicEntityMeasures, {
      fields: [organizationPublicMeasureChecks.measureId],
      references: [publicEntityMeasures.id],
    }),
    organization: one(organizations, {
      fields: [organizationPublicMeasureChecks.organizationId],
      references: [organizations.id],
    }),
  }),
);
