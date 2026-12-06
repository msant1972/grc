import { applyDecorators, SetMetadata } from '@nestjs/common';
import type { AccessMode, Action } from '../../modules/rbac/permissions';

export const PERMISSION = 'permission';
export const PLATFORM_ADMIN = 'platformAdmin';
export const FRESH_MFA = 'freshMfa';
export const REQUIRE_TENANT = 'requireTenant';

export interface PermissionMeta {
  action: Action;
  mode: AccessMode;
}

/** Exige contexto de organização e a permissão da matriz 3.4 (leitura ou escrita). */
export const RequirePermission = (action: Action, mode: AccessMode = 'write') =>
  applyDecorators(SetMetadata(REQUIRE_TENANT, true), SetMetadata(PERMISSION, { action, mode } satisfies PermissionMeta));

/** Exige contexto de organização (X-Organization-Id ou :orgId) sem permissão específica. */
export const RequireTenant = () => SetMetadata(REQUIRE_TENANT, true);

/** Rota de plataforma: apenas PLATFORM_SUPER_ADMIN. */
export const PlatformAdmin = () => SetMetadata(PLATFORM_ADMIN, true);

/** Exige verificação MFA recente (step-up) — aprovações, publicação da SoA, submissões regulatórias. */
export const RequireFreshMfa = (maxAgeSeconds = 300) => SetMetadata(FRESH_MFA, maxAgeSeconds);
