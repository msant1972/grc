import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { RequireFreshMfa, RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import {
  AddendumSchema,
  CampaignSchema,
  ContactsSchema,
  ObjectiveSchema,
  PolicySchema,
  ReviewSchema,
  TrainingSchema,
  UpdateObjectiveSchema,
  UpdatePolicySchema,
  UpdateReviewSchema,
  UpdateTrainingSchema,
  VersionSchema,
} from './governance.schemas';
import { GovernanceService } from './governance.service';

type I<T extends z.ZodType> = z.infer<T>;

/**
 * Governação (secção 4.4). A leitura está aberta a qualquer papel na entidade (as políticas são para todos);
 * as permissões de escrita dependem do âmbito da política e são verificadas no serviço.
 */
@RequireTenant()
@Controller('organizations/:orgId')
export class GovernanceController {
  constructor(private readonly gov: GovernanceService) {}

  // --- Políticas ---
  @Get('policies')
  policies(@Param('orgId', UuidPipe) orgId: string) {
    return this.gov.listPolicies(orgId);
  }

  @Post('policies')
  createPolicy(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(PolicySchema)) b: I<typeof PolicySchema>,
  ) {
    return this.gov.createPolicy(orgId, b);
  }

  @Get('policies/:id')
  policy(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.gov.getPolicy(orgId, id);
  }

  @Delete('policies/:id')
  deletePolicy(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.gov.deletePolicy(orgId, id);
  }

  @Patch('policies/:id')
  updatePolicy(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdatePolicySchema)) b: I<typeof UpdatePolicySchema>,
  ) {
    return this.gov.updatePolicy(orgId, id, b);
  }

  @Post('policies/:id/versions')
  createVersion(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(VersionSchema)) b: I<typeof VersionSchema>,
  ) {
    return this.gov.createVersion(orgId, id, b);
  }

  @Put('policy-versions/:vid')
  updateVersion(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('vid', UuidPipe) vid: string,
    @Body(new ZodPipe(VersionSchema)) b: I<typeof VersionSchema>,
  ) {
    return this.gov.updateVersion(orgId, vid, b);
  }

  @Post('policy-versions/:vid/submit')
  submitVersion(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.transitionVersion(orgId, vid, 'submit');
  }

  @Post('policy-versions/:vid/return')
  returnVersion(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.transitionVersion(orgId, vid, 'return');
  }

  @RequireFreshMfa()
  @Post('policy-versions/:vid/approve')
  approveVersion(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.transitionVersion(orgId, vid, 'approve');
  }

  @Post('policy-versions/:vid/publish')
  publishVersion(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.transitionVersion(orgId, vid, 'publish');
  }

  @Put('policy-versions/:vid/addendum')
  putAddendum(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('vid', UuidPipe) vid: string,
    @Body(new ZodPipe(AddendumSchema)) b: I<typeof AddendumSchema>,
  ) {
    return this.gov.putAddendum(orgId, vid, b);
  }

  @Post('policy-versions/:vid/addendum/submit')
  submitAddendum(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.transitionAddendum(orgId, vid, 'submit');
  }

  @Post('policy-versions/:vid/addendum/return')
  returnAddendum(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.transitionAddendum(orgId, vid, 'return');
  }

  @RequireFreshMfa()
  @Post('policy-versions/:vid/addendum/approve')
  approveAddendum(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.transitionAddendum(orgId, vid, 'approve');
  }

  @Post('policy-versions/:vid/addendum/publish')
  publishAddendum(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.transitionAddendum(orgId, vid, 'publish');
  }

  @Post('policy-versions/:vid/campaign')
  campaign(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('vid', UuidPipe) vid: string,
    @Body(new ZodPipe(CampaignSchema)) b: I<typeof CampaignSchema>,
  ) {
    return this.gov.campaign(orgId, vid, b);
  }

  @Post('policy-versions/:vid/acknowledge')
  acknowledge(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.acknowledge(orgId, vid);
  }

  @Get('policy-versions/:vid/acknowledgments')
  acknowledgments(@Param('orgId', UuidPipe) orgId: string, @Param('vid', UuidPipe) vid: string) {
    return this.gov.acknowledgments(orgId, vid);
  }

  @Get('policy-acknowledgments/mine')
  myAcks(@Param('orgId', UuidPipe) orgId: string) {
    return this.gov.myPendingAcknowledgments(orgId);
  }

  // --- Formação ---
  @Get('training')
  training(@Param('orgId', UuidPipe) orgId: string) {
    return this.gov.training(orgId);
  }

  @Post('training')
  createTraining(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(TrainingSchema)) b: I<typeof TrainingSchema>,
  ) {
    return this.gov.createTraining(orgId, b);
  }

  @Patch('training/:id')
  updateTraining(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateTrainingSchema)) b: I<typeof UpdateTrainingSchema>,
  ) {
    return this.gov.updateTraining(orgId, id, b);
  }

  @Delete('training/:id')
  @HttpCode(204)
  deleteTraining(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.gov.deleteTraining(orgId, id);
  }

  // --- Revisão pela direção ---
  @Get('management-reviews')
  reviews(@Param('orgId', UuidPipe) orgId: string) {
    return this.gov.reviews(orgId);
  }

  @Get('management-reviews/agenda')
  agenda(@Param('orgId', UuidPipe) orgId: string) {
    return this.gov.agenda(orgId);
  }

  @Post('management-reviews')
  createReview(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ReviewSchema)) b: I<typeof ReviewSchema>,
  ) {
    return this.gov.createReview(orgId, b);
  }

  @Patch('management-reviews/:id')
  updateReview(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateReviewSchema)) b: I<typeof UpdateReviewSchema>,
  ) {
    return this.gov.updateReview(orgId, id, b);
  }

  @RequireFreshMfa()
  @Post('management-reviews/:id/approve')
  approveReview(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.gov.approveReview(orgId, id);
  }

  // --- Objetivos ---
  @Get('objectives')
  objectives(@Param('orgId', UuidPipe) orgId: string) {
    return this.gov.objectives(orgId);
  }

  @Post('objectives')
  createObjective(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ObjectiveSchema)) b: I<typeof ObjectiveSchema>,
  ) {
    return this.gov.createObjective(orgId, b);
  }

  @Patch('objectives/:id')
  updateObjective(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('id', UuidPipe) id: string,
    @Body(new ZodPipe(UpdateObjectiveSchema)) b: I<typeof UpdateObjectiveSchema>,
  ) {
    return this.gov.updateObjective(orgId, id, b);
  }

  @Delete('objectives/:id')
  @HttpCode(204)
  deleteObjective(@Param('orgId', UuidPipe) orgId: string, @Param('id', UuidPipe) id: string) {
    return this.gov.deleteObjective(orgId, id);
  }

  @Get('people')
  people(@Param('orgId', UuidPipe) orgId: string) {
    return this.gov.people(orgId);
  }

  // --- Contactos ---
  @Get('governance/contacts')
  contacts(@Param('orgId', UuidPipe) orgId: string) {
    return this.gov.contacts(orgId);
  }

  @Put('governance/contacts')
  updateContacts(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ContactsSchema)) b: I<typeof ContactsSchema>,
  ) {
    return this.gov.updateContacts(orgId, b);
  }
}
