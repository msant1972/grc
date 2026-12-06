import { Body, Controller, Get, Inject, Patch } from '@nestjs/common';
import { z } from 'zod';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { eq } from 'drizzle-orm';
import { RequestContext } from '../../common/context/request-context';
import { RequireTenant } from '../../common/decorators/permissions.decorator';
import { ROOT_DB } from '../../db/db.module';
import { users } from '../../db/generated/schema';
import type { Db } from '../../db/types';
import { effectivePermissions } from './permissions';
import { RbacService } from './rbac.service';

const PreferencesSchema = z.object({ uiTheme: z.enum(['LIGHT', 'DARK', 'SYSTEM']) }).strict();

@Controller('me')
export class MeController {
  constructor(
    private readonly ctx: RequestContext,
    private readonly rbac: RbacService,
    @Inject(ROOT_DB) private readonly db: Db,
  ) {}

  /** Perfil e organizações acessíveis (para o seletor de entidade). */
  @Get()
  async me() {
    const [u] = await this.db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        uiTheme: users.uiTheme,
        isSuperAdmin: users.isSuperAdmin,
      })
      .from(users)
      .where(eq(users.id, this.ctx.user.id));
    return { user: u, organizations: await this.rbac.accessibleOrgs(this.ctx.user.id) };
  }

  /** Preferências do utilizador (tema Light/Dark/System). */
  @Patch('preferences')
  async preferences(@Body(new ZodPipe(PreferencesSchema)) body: z.infer<typeof PreferencesSchema>) {
    const [u] = await this.db
      .update(users)
      .set({ uiTheme: body.uiTheme })
      .where(eq(users.id, this.ctx.user.id))
      .returning({ uiTheme: users.uiTheme });
    return u;
  }

  /** Papéis e permissões efetivas na organização ativa (X-Organization-Id). */
  @RequireTenant()
  @Get('permissions')
  permissions() {
    const t = this.ctx.tenant;
    return {
      organizationId: t.activeOrgId,
      roles: t.roles,
      subtreeRoles: t.subtreeRoles,
      permissions: effectivePermissions(t.roles),
    };
  }
}
