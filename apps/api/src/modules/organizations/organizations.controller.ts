import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import type { z } from 'zod';
import { RequirePermission, RequireTenant } from '../../common/decorators/permissions.decorator';
import { UuidPipe } from '../../common/pipes/uuid-param.pipe';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AddMemberSchema, CreateChildSchema, ProfileSchema, UpdateOrgSchema } from './organizations.schemas';
import { OrganizationsService } from './organizations.service';

/** Estrutura societária e utilizadores de uma organização (o TenantGuard valida :orgId). */
@Controller('organizations/:orgId')
export class OrganizationsController {
  constructor(private readonly orgs: OrganizationsService) {}

  @RequireTenant() // qualquer papel na organização
  @Get()
  get(@Param('orgId', UuidPipe) orgId: string) {
    return this.orgs.get(orgId);
  }

  @RequireTenant()
  @Get('tree')
  tree(@Param('orgId', UuidPipe) orgId: string) {
    return this.orgs.tree(orgId);
  }

  @RequirePermission('org.manage', 'write')
  @Post('children')
  createChild(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(CreateChildSchema)) body: z.infer<typeof CreateChildSchema>,
  ) {
    return this.orgs.createChild(orgId, body);
  }

  @RequirePermission('risks.edit', 'write')
  @Put('profile')
  updateProfile(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(ProfileSchema)) body: z.infer<typeof ProfileSchema>,
  ) {
    return this.orgs.updateProfile(orgId, body.profileDescription);
  }

  @RequirePermission('org.manage', 'write')
  @Patch()
  update(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(UpdateOrgSchema)) body: z.infer<typeof UpdateOrgSchema>,
  ) {
    return this.orgs.update(orgId, body);
  }

  @RequirePermission('org.manage', 'write')
  @Delete()
  @HttpCode(204)
  remove(@Param('orgId', UuidPipe) orgId: string) {
    return this.orgs.remove(orgId);
  }

  @RequirePermission('users.manage', 'write')
  @Get('members')
  members(@Param('orgId', UuidPipe) orgId: string) {
    return this.orgs.listMembers(orgId);
  }

  @RequirePermission('users.manage', 'write')
  @Post('members')
  addMember(
    @Param('orgId', UuidPipe) orgId: string,
    @Body(new ZodPipe(AddMemberSchema)) body: z.infer<typeof AddMemberSchema>,
  ) {
    return this.orgs.addMember(orgId, body);
  }

  @RequirePermission('users.manage', 'write')
  @Delete('members/:assignmentId')
  @HttpCode(204)
  removeMember(
    @Param('orgId', UuidPipe) orgId: string,
    @Param('assignmentId', UuidPipe) assignmentId: string,
  ) {
    return this.orgs.removeMember(orgId, assignmentId);
  }
}
