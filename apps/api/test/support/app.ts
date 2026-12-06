import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../src/app.module';
import { configureApp } from '../../src/bootstrap';
import { TokenService } from '../../src/modules/auth/tokens';
import { asSystem, fixtureIds } from './db';
import { USERS, type UserKey } from './fixtures';

export async function createTestApp(): Promise<NestExpressApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule, DiscoveryModule] }).compile();
  const app = moduleRef.createNestApplication<NestExpressApplication>({ logger: ['error'] });
  configureApp(app);
  await app.init();
  return app;
}

/**
 * Access token para um utilizador dos fixtures, com sessão real em user_sessions (o guard verifica-a).
 * Evita o login com TOTP nos testes de RBAC/IDOR; o fluxo de login tem testes próprios.
 */
export async function tokenFor(
  app: INestApplication,
  key: UserKey,
  opts: { mfaAt?: number } = {},
): Promise<string> {
  const ids = await fixtureIds();
  const userId = ids.user[key];
  const sessionId = await asSystem(async (db) => {
    const r = await db.query<{ id: string }>(
      `INSERT INTO user_sessions (user_id, refresh_token_hash, expires_at)
       VALUES ($1, encode(gen_random_bytes(32), 'hex'), now() + interval '1 day') RETURNING id`,
      [userId],
    );
    return r.rows[0]!.id;
  });
  const u = USERS[key];
  return app.get(TokenService).signAccess({
    sub: userId,
    email: u.email,
    sa: 'superAdmin' in u && u.superAdmin,
    mfa_at: opts.mfaAt ?? Math.floor(Date.now() / 1000),
    sid: sessionId,
  }).token;
}
