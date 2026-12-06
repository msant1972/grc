import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { TenantContext } from '../../common/context/request-context';
import { ROOT_DB } from '../../db/db.module';
import type { Db } from '../../db/types';
import { isRole, type Role } from './roles';

export interface AccessibleOrg {
  id: string;
  parentId: string | null;
  name: string;
  orgType: string;
  nis2Classification: string | null;
  path: string;
}

/** Resolução de papéis e alcance através das funções SECURITY DEFINER (antes de existir contexto RLS). */
@Injectable()
export class RbacService {
  constructor(@Inject(ROOT_DB) private readonly db: Db) {}

  async resolveTenant(userId: string, orgId: string): Promise<TenantContext | null> {
    const res = await this.db.execute<{
      org_ids: string[] | null;
      ancestor_org_ids: string[];
      roles: string[];
      subtree_roles: string[];
      inherited_roles: string[];
    }>(
      sql`SELECT org_ids, ancestor_org_ids, roles, subtree_roles, inherited_roles FROM auth_org_context(${userId}::uuid, ${orgId}::uuid)`,
    );
    const row = res.rows[0];
    if (!row?.org_ids?.length) return null;
    return {
      activeOrgId: orgId,
      orgIds: row.org_ids,
      ancestorOrgIds: row.ancestor_org_ids,
      roles: row.roles.filter(isRole) as Role[],
      subtreeRoles: row.subtree_roles.filter(isRole) as Role[],
      inheritedRoles: row.inherited_roles.filter(isRole) as Role[],
    };
  }

  async accessibleOrgs(userId: string): Promise<AccessibleOrg[]> {
    const res = await this.db.execute<{
      id: string;
      parent_id: string | null;
      name: string;
      org_type: string;
      nis2_classification: string | null;
      path: string;
    }>(
      sql`SELECT id, parent_id, name, org_type, nis2_classification, path::text AS path FROM auth_accessible_orgs(${userId}::uuid)`,
    );
    return res.rows.map((r) => ({
      id: r.id,
      parentId: r.parent_id,
      name: r.name,
      orgType: r.org_type,
      nis2Classification: r.nis2_classification,
      path: r.path,
    }));
  }
}
