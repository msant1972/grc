import { Client } from 'pg';
import { ORG_NAMES, USERS, type UserKey } from './fixtures';

/** Executa consultas como vciso_system (BYPASSRLS) — só para preparar/verificar dados nos testes. */
export async function asSystem<T>(fn: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: process.env.TEST_DATABASE_OWNER_URL });
  await db.connect();
  try {
    await db.query('SET ROLE vciso_system');
    return await fn(db);
  } finally {
    await db.end();
  }
}

/** Ligação como vciso_app (sujeita a RLS), para testes SQL diretos. */
export async function asApp<T>(fn: (db: Client) => Promise<T>): Promise<T> {
  const db = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await db.connect();
  try {
    return await fn(db);
  } finally {
    await db.end();
  }
}

export interface FixtureIds {
  org: Record<keyof typeof ORG_NAMES, string>;
  user: Record<UserKey, string>;
}

let cached: FixtureIds | undefined;

export async function fixtureIds(): Promise<FixtureIds> {
  if (cached) return cached;
  cached = await asSystem(async (db) => {
    const org = {} as FixtureIds['org'];
    for (const [k, name] of Object.entries(ORG_NAMES)) {
      const r = await db.query<{ id: string }>('SELECT id FROM organizations WHERE name = $1', [name]);
      org[k as keyof typeof ORG_NAMES] = r.rows[0]!.id;
    }
    const user = {} as FixtureIds['user'];
    for (const [k, u] of Object.entries(USERS)) {
      const r = await db.query<{ id: string }>('SELECT id FROM users WHERE email = $1', [u.email]);
      user[k as UserKey] = r.rows[0]!.id;
    }
    return { org, user };
  });
  return cached;
}
