import { ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { loadConfig } from '../../config';
import { ROOT_DB } from '../../db/db.module';
import { auditLogs, trustedDevices, userSessions, users } from '../../db/generated/schema';
import type { Db } from '../../db/types';
import { MfaCrypto } from './mfa-crypto';
import { getDummyHash, verifyPassword } from './password';
import { opaqueToken, sha256Hex, TokenService } from './tokens';
import { newTotpSecret, totpUri, verifyTotp } from './totp';

export const MFA_CRYPTO = Symbol('MFA_CRYPTO');

export type LoginResult =
  | { status: 'MFA_REQUIRED' | 'MFA_ENROLLMENT_REQUIRED'; mfaToken: string }
  | (SessionTokens & { sessionId: string; trustedDevice: true });

export interface SessionTokens {
  accessToken: string;
  expiresIn: number;
  refreshToken: string;
  refreshExpiresAt: Date;
  user: { id: string; email: string; fullName: string; isSuperAdmin: boolean };
}

interface ClientInfo {
  ip?: string;
  userAgent?: string;
}

const GENERIC_LOGIN_ERROR = 'Credenciais inválidas';

/**
 * Autenticação: Argon2id + MFA TOTP obrigatório + JWT curto + refresh token opaco com rotação (secção 10).
 * Usa a ligação base (users e user_sessions são globais, sem RLS).
 */
@Injectable()
export class AuthService {
  private readonly config = loadConfig();

  constructor(
    @Inject(ROOT_DB) private readonly db: Db,
    @Inject(MFA_CRYPTO) private readonly crypto: MfaCrypto,
    private readonly tokens: TokenService,
  ) {}

  async login(
    email: string,
    password: string,
    client: ClientInfo,
    deviceTokenFor?: (userId: string) => string | undefined,
  ): Promise<LoginResult> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(sql`lower(${users.email})`, email.toLowerCase()))
      .limit(1);

    if (!user) {
      await verifyPassword(await getDummyHash(), password); // tempo constante
      await this.audit(
        null,
        'AUTH_LOGIN_FAILED',
        'user',
        email.toLowerCase(),
        { reason: 'unknown_user' },
        client,
      );
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }
    if (user.lockedUntil && new Date(user.lockedUntil) > new Date()) {
      await this.audit(user.id, 'AUTH_LOGIN_LOCKED', 'user', user.id, {}, client);
      throw new UnauthorizedException('Conta temporariamente bloqueada. Tente mais tarde.');
    }
    const ok = await verifyPassword(user.passwordHash, password);
    if (!ok || !user.isActive) {
      await this.registerFailure(user.id, user.failedLoginCount);
      await this.audit(
        user.id,
        'AUTH_LOGIN_FAILED',
        'user',
        user.id,
        { reason: ok ? 'inactive' : 'bad_password' },
        client,
      );
      throw new UnauthorizedException(GENERIC_LOGIN_ERROR);
    }
    // Dispositivo de confiança (7 dias): dispensa o código, mas não a palavra-passe. A sessão nasce com
    // mfa_at = 0, pelo que as ações sensíveis (step-up) continuam a exigir um código novo.
    const deviceToken = deviceTokenFor?.(user.id);
    if (user.mfaEnabled && deviceToken && (await this.useTrustedDevice(user.id, deviceToken))) {
      await this.db
        .update(users)
        .set({ failedLoginCount: 0, lockedUntil: null })
        .where(eq(users.id, user.id));
      await this.audit(user.id, 'AUTH_LOGIN', 'user', user.id, { trustedDevice: true }, client);
      return { ...(await this.createSession(user, client, 0)), trustedDevice: true };
    }
    // A palavra-passe está correta mas a sessão só é criada após o segundo fator.
    return user.mfaEnabled
      ? { status: 'MFA_REQUIRED', mfaToken: this.tokens.signMfa(user.id, 'mfa_pending') }
      : { status: 'MFA_ENROLLMENT_REQUIRED', mfaToken: this.tokens.signMfa(user.id, 'mfa_enroll') };
  }

  /** Inscrição MFA: gera um segredo novo (substitui o pendente) e devolve-o para a app autenticadora. */
  async enrollMfa(mfaToken: string): Promise<{ secret: string; otpauthUrl: string }> {
    const claims = this.tokens.verifyMfa(mfaToken);
    if (claims.typ !== 'mfa_enroll') throw new ForbiddenException('MFA já inscrito');
    const [user] = await this.db.select().from(users).where(eq(users.id, claims.sub)).limit(1);
    if (!user || !user.isActive || user.mfaEnabled) throw new UnauthorizedException();
    const secret = newTotpSecret();
    await this.db
      .update(users)
      .set({ mfaSecretEnc: this.crypto.encrypt(secret, user.id), mfaLastUsedStep: null })
      .where(and(eq(users.id, user.id), eq(users.mfaEnabled, false)));
    return { secret, otpauthUrl: totpUri(this.config.MFA_ISSUER, user.email, secret) };
  }

  /** Verifica o código TOTP (inscrição ou login) e cria a sessão. */
  async verifyMfa(
    mfaToken: string,
    code: string,
    client: ClientInfo,
    remember = false,
  ): Promise<
    SessionTokens & { sessionId: string; deviceToken?: string; deviceExpiresAt?: Date; deviceUserId?: string }
  > {
    const claims = this.tokens.verifyMfa(mfaToken);
    const [user] = await this.db.select().from(users).where(eq(users.id, claims.sub)).limit(1);
    if (!user || !user.isActive || !user.mfaSecretEnc) throw new UnauthorizedException();
    if (claims.typ === 'mfa_pending' && !user.mfaEnabled) throw new UnauthorizedException();

    const step = await this.checkTotp(user, code);
    if (step === null) {
      await this.registerFailure(user.id, user.failedLoginCount);
      await this.audit(user.id, 'AUTH_MFA_FAILED', 'user', user.id, {}, client);
      throw new UnauthorizedException('Código MFA inválido');
    }

    await this.db
      .update(users)
      .set({ mfaEnabled: true, mfaLastUsedStep: step, failedLoginCount: 0, lockedUntil: null })
      .where(eq(users.id, user.id));
    await this.audit(
      user.id,
      claims.typ === 'mfa_enroll' ? 'AUTH_MFA_ENROLLED' : 'AUTH_LOGIN',
      'user',
      user.id,
      {},
      client,
    );

    const session = await this.createSession(user, client, Math.floor(Date.now() / 1000));
    if (!remember) return session;
    const device = await this.trustDevice(user.id, client);
    return { ...session, ...device };
  }

  /** Regista o dispositivo atual como de confiança durante TRUSTED_DEVICE_DAYS. */
  private async trustDevice(userId: string, client: ClientInfo) {
    const deviceToken = opaqueToken();
    const deviceExpiresAt = new Date(Date.now() + this.config.TRUSTED_DEVICE_DAYS * 86_400_000);
    await this.db.insert(trustedDevices).values({
      userId,
      tokenHash: sha256Hex(deviceToken),
      userAgent: client.userAgent?.slice(0, 500) ?? null,
      ipAddress: client.ip ?? null,
      expiresAt: deviceExpiresAt.toISOString(),
    });
    await this.audit(userId, 'AUTH_DEVICE_TRUSTED', 'user', userId, {}, client);
    return { deviceToken, deviceExpiresAt, deviceUserId: userId };
  }

  private async useTrustedDevice(userId: string, token: string): Promise<boolean> {
    const rows = await this.db
      .update(trustedDevices)
      .set({ lastUsedAt: sql`now()` })
      .where(
        and(
          eq(trustedDevices.tokenHash, sha256Hex(token)),
          eq(trustedDevices.userId, userId),
          isNull(trustedDevices.revokedAt),
          sql`${trustedDevices.expiresAt} > now()`,
        ),
      )
      .returning({ id: trustedDevices.id });
    return rows.length > 0;
  }

  /** Revoga todos os dispositivos de confiança (p.ex. após reposição do MFA). */
  async revokeTrustedDevices(userId: string) {
    await this.db
      .update(trustedDevices)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(trustedDevices.userId, userId), isNull(trustedDevices.revokedAt)));
  }

  /** Step-up: nova verificação MFA para ações sensíveis (aprovações, SoA, submissões regulatórias). */
  async stepUp(userId: string, sessionId: string, code: string, client: ClientInfo) {
    const [user] = await this.db.select().from(users).where(eq(users.id, userId)).limit(1);
    if (!user || !user.isActive || !user.mfaEnabled || !user.mfaSecretEnc) throw new UnauthorizedException();
    const step = await this.checkTotp(user, code);
    if (step === null) {
      await this.audit(user.id, 'AUTH_STEP_UP_FAILED', 'user', user.id, {}, client);
      throw new UnauthorizedException('Código MFA inválido');
    }
    await this.db.update(users).set({ mfaLastUsedStep: step }).where(eq(users.id, user.id));
    await this.audit(user.id, 'AUTH_STEP_UP', 'user', user.id, {}, client);
    return this.tokens.signAccess({
      sub: user.id,
      email: user.email,
      sa: user.isSuperAdmin,
      mfa_at: Math.floor(Date.now() / 1000),
      sid: sessionId,
    });
  }

  /**
   * Rotação do refresh token. Um token já rodado/revogado que volte a ser apresentado indica roubo:
   * revogam-se todas as sessões do utilizador.
   */
  async refresh(refreshToken: string, client: ClientInfo): Promise<SessionTokens & { sessionId: string }> {
    const hash = sha256Hex(refreshToken);
    const outcome = await this.db.transaction(async (tx) => {
      const [session] = await tx
        .select()
        .from(userSessions)
        .where(eq(userSessions.refreshTokenHash, hash))
        .for('update')
        .limit(1);
      if (!session) return { error: 'Sessão inválida' } as const;

      if (session.revokedAt) {
        // Reutilização: revoga tudo e faz COMMIT (a exceção só é lançada fora da transação).
        await tx
          .update(userSessions)
          .set({ revokedAt: sql`now()` })
          .where(and(eq(userSessions.userId, session.userId), isNull(userSessions.revokedAt)));
        await this.audit(
          session.userId,
          'AUTH_REFRESH_REUSE_DETECTED',
          'user_session',
          session.id,
          {},
          client,
          tx,
        );
        return { error: 'Sessão revogada' } as const;
      }
      if (new Date(session.expiresAt) <= new Date()) return { error: 'Sessão expirada' } as const;

      const [user] = await tx.select().from(users).where(eq(users.id, session.userId)).limit(1);
      if (!user || !user.isActive) return { error: 'Sessão inválida' } as const;

      const next = await this.createSession(user, client, 0, tx);
      await tx
        .update(userSessions)
        .set({ revokedAt: sql`now()`, replacedBy: next.sessionId })
        .where(eq(userSessions.id, session.id));
      return { tokens: next } as const;
    });
    if ('error' in outcome) throw new UnauthorizedException(outcome.error);
    return outcome.tokens;
  }

  async logout(refreshToken: string | undefined, client: ClientInfo): Promise<void> {
    if (!refreshToken) return;
    const [s] = await this.db
      .update(userSessions)
      .set({ revokedAt: sql`now()` })
      .where(and(eq(userSessions.refreshTokenHash, sha256Hex(refreshToken)), isNull(userSessions.revokedAt)))
      .returning({ id: userSessions.id, userId: userSessions.userId });
    if (s) await this.audit(s.userId, 'AUTH_LOGOUT', 'user_session', s.id, {}, client);
  }

  /** A sessão do access token continua válida? (logout/revogação têm efeito imediato) */
  async isSessionActive(sessionId: string): Promise<boolean> {
    const [s] = await this.db
      .select({ id: userSessions.id, revokedAt: userSessions.revokedAt, replacedBy: userSessions.replacedBy })
      .from(userSessions)
      .where(eq(userSessions.id, sessionId))
      .limit(1);
    // Uma sessão rodada (replaced_by) mantém válidos os access tokens já emitidos até expirarem (15 min).
    return !!s && (!s.revokedAt || !!s.replacedBy);
  }

  private async checkTotp(user: typeof users.$inferSelect, code: string): Promise<number | null> {
    const secret = this.crypto.decrypt(user.mfaSecretEnc!, user.id);
    return verifyTotp(secret, code, user.mfaLastUsedStep ?? null);
  }

  private async createSession(
    user: typeof users.$inferSelect,
    client: ClientInfo,
    mfaAt: number,
    tx: Pick<Db, 'insert'> = this.db,
  ): Promise<SessionTokens & { sessionId: string }> {
    const refreshToken = opaqueToken();
    const refreshExpiresAt = new Date(Date.now() + this.config.REFRESH_TTL_DAYS * 86_400_000);
    const [session] = await tx
      .insert(userSessions)
      .values({
        userId: user.id,
        refreshTokenHash: sha256Hex(refreshToken),
        userAgent: client.userAgent?.slice(0, 500) ?? null,
        ipAddress: client.ip ?? null,
        expiresAt: refreshExpiresAt.toISOString(),
      })
      .returning({ id: userSessions.id });
    const access = this.tokens.signAccess({
      sub: user.id,
      email: user.email,
      sa: user.isSuperAdmin,
      mfa_at: mfaAt,
      sid: session!.id,
    });
    return {
      sessionId: session!.id,
      accessToken: access.token,
      expiresIn: access.expiresIn,
      refreshToken,
      refreshExpiresAt,
      user: { id: user.id, email: user.email, fullName: user.fullName, isSuperAdmin: user.isSuperAdmin },
    };
  }

  private async registerFailure(userId: string, current: number) {
    const count = current + 1;
    const lock = count >= this.config.LOGIN_MAX_FAILED;
    await this.db
      .update(users)
      .set({
        failedLoginCount: lock ? 0 : count,
        lockedUntil: lock
          ? new Date(Date.now() + this.config.LOGIN_LOCK_MINUTES * 60_000).toISOString()
          : undefined,
      })
      .where(eq(users.id, userId));
  }

  /** Eventos de autenticação no trilho imutável (sem organização: permitido pela política audit_insert). */
  private async audit(
    userId: string | null,
    action: string,
    entityType: string,
    entityId: string,
    details: Record<string, unknown>,
    client: ClientInfo,
    db: Pick<Db, 'insert'> = this.db,
  ) {
    await db.insert(auditLogs).values({
      organizationId: null,
      userId,
      action,
      entityType,
      entityId,
      payloadDiff: Object.keys(details).length ? details : null,
      ipAddress: client.ip ?? null,
    });
  }
}
