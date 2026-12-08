import type { NestExpressApplication } from '@nestjs/platform-express';
import { generate } from 'otplib';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/modules/auth/password';
import { createTestApp } from './support/app';
import { asSystem } from './support/db';

const ORIGIN = 'http://localhost:5173';
const PW = 'Auth-Test-Password-99';
let app: NestExpressApplication;

beforeAll(async () => {
  app = await createTestApp();
});
afterAll(async () => {
  await app?.close();
});

let seq = 0;
/** Utilizador novo por teste (o anti-replay TOTP impede reutilizar o mesmo código no mesmo passo). */
async function newUser(): Promise<string> {
  const email = `auth${Date.now()}${seq++}@test.local`;
  const hash = await hashPassword(PW);
  await asSystem((db) =>
    db.query(`INSERT INTO users (email, password_hash, full_name) VALUES ($1, $2, 'Auth Test')`, [
      email,
      hash,
    ]),
  );
  return email;
}

function cookieValue(res: request.Response, name: string): string | undefined {
  const set = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const c = set.find((s) => s.startsWith(`${name}=`));
  return c?.split(';')[0]!.slice(name.length + 1);
}

/** Login completo com inscrição MFA. Devolve tokens, cookies e o segredo TOTP. */
async function fullLogin(email: string) {
  const agent = request.agent(app.getHttpServer());
  const login = await agent.post('/api/v1/auth/login').send({ email, password: PW }).expect(200);
  expect(login.body.status).toBe('MFA_ENROLLMENT_REQUIRED');
  const enroll = await agent
    .post('/api/v1/auth/mfa/enroll')
    .send({ mfaToken: login.body.mfaToken })
    .expect(200);
  expect(enroll.body.otpauthUrl).toMatch(/^otpauth:\/\/totp\//);
  const code = await generate({ secret: enroll.body.secret });
  const verify = await agent
    .post('/api/v1/auth/mfa/verify')
    .send({ mfaToken: login.body.mfaToken, code })
    .expect(200);
  return {
    agent,
    secret: enroll.body.secret as string,
    accessToken: verify.body.accessToken as string,
    refresh: cookieValue(verify, 'vciso_rt')!,
    csrf: cookieValue(verify, 'vciso_csrf')!,
    res: verify,
  };
}

describe('Autenticação', () => {
  it('rejeita credenciais erradas e utilizadores inexistentes com a mesma mensagem', async () => {
    const email = await newUser();
    const a = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'errada-errada' })
      .expect(401);
    const b = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: 'ninguem@test.local', password: 'x' })
      .expect(401);
    expect(a.body.message).toBe(b.body.message);
  });

  it('bloqueia a conta após 5 falhas consecutivas', async () => {
    const email = await newUser();
    for (let i = 0; i < 5; i++) {
      await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ email, password: 'errada-errada' })
        .expect(401);
    }
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PW })
      .expect(401);
    expect(res.body.message).toMatch(/bloqueada/);
  });

  it('não emite sessão sem MFA e exige inscrição no primeiro login', async () => {
    const email = await newUser();
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PW })
      .expect(200);
    expect(login.body).toEqual({ status: 'MFA_ENROLLMENT_REQUIRED', mfaToken: expect.any(String) });
    expect(login.headers['set-cookie']).toBeUndefined();
    // O token MFA não serve como access token
    await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('authorization', `Bearer ${login.body.mfaToken}`)
      .expect(401);
  });

  it('fluxo completo: inscrição MFA, cookies seguros, /me e segredo cifrado na base', async () => {
    const email = await newUser();
    const s = await fullLogin(email);
    const setCookie = ([] as string[]).concat(s.res.headers['set-cookie'] ?? []);
    const rt = setCookie.find((c) => c.startsWith('vciso_rt='))!;
    expect(rt).toMatch(/HttpOnly/i);
    expect(rt).toMatch(/SameSite=Strict/i);
    expect(rt).toMatch(/Path=\/api\/v1\/auth/);
    expect(s.res.body.accessToken).toBeTruthy();
    expect(s.res.body).not.toHaveProperty('refreshToken');

    const me = await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('authorization', `Bearer ${s.accessToken}`)
      .expect(200);
    expect(me.body.user.email).toBe(email);

    const row = await asSystem(
      async (db) =>
        (await db.query(`SELECT mfa_enabled, mfa_secret_enc FROM users WHERE email = $1`, [email])).rows[0],
    );
    expect(row.mfa_enabled).toBe(true);
    expect(Buffer.from(row.mfa_secret_enc).toString('utf8')).not.toContain(s.secret);
  });

  it('um código TOTP já usado é rejeitado (anti-replay)', async () => {
    const email = await newUser();
    const s = await fullLogin(email);
    const login = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: PW })
      .expect(200);
    expect(login.body.status).toBe('MFA_REQUIRED');
    const sameCode = await generate({ secret: s.secret });
    await request(app.getHttpServer())
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: login.body.mfaToken, code: sameCode })
      .expect(401);
  });

  it('refresh exige CSRF (double-submit) e origem permitida', async () => {
    const s = await fullLogin(await newUser());
    const cookies = `vciso_rt=${s.refresh}; vciso_csrf=${s.csrf}`;
    await request(app.getHttpServer()).post('/api/v1/auth/refresh').set('cookie', cookies).expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('cookie', cookies)
      .set('x-csrf-token', 'outro')
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('cookie', cookies)
      .set('x-csrf-token', s.csrf)
      .set('origin', 'https://atacante.example')
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('cookie', cookies)
      .set('x-csrf-token', s.csrf)
      .set('origin', ORIGIN)
      .expect(200);
  });

  it('rotação do refresh token e revogação total ao detetar reutilização', async () => {
    const s = await fullLogin(await newUser());
    const r1 = await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('cookie', `vciso_rt=${s.refresh}; vciso_csrf=${s.csrf}`)
      .set('x-csrf-token', s.csrf)
      .expect(200);
    const rt2 = cookieValue(r1, 'vciso_rt')!;
    const csrf2 = cookieValue(r1, 'vciso_csrf')!;
    expect(rt2).not.toBe(s.refresh);

    // Reutilizar o token antigo => revoga todas as sessões
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('cookie', `vciso_rt=${s.refresh}; vciso_csrf=${s.csrf}`)
      .set('x-csrf-token', s.csrf)
      .expect(401);
    // ...incluindo a sessão nova (legítima ou do atacante)
    await request(app.getHttpServer())
      .post('/api/v1/auth/refresh')
      .set('cookie', `vciso_rt=${rt2}; vciso_csrf=${csrf2}`)
      .set('x-csrf-token', csrf2)
      .expect(401);
    const access2 = r1.body.accessToken as string;
    await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('authorization', `Bearer ${access2}`)
      .expect(401);
  });

  it('logout revoga a sessão e invalida o access token de imediato', async () => {
    const s = await fullLogin(await newUser());
    await request(app.getHttpServer())
      .post('/api/v1/auth/logout')
      .set('cookie', `vciso_rt=${s.refresh}; vciso_csrf=${s.csrf}`)
      .set('x-csrf-token', s.csrf)
      .expect(204);
    await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('authorization', `Bearer ${s.accessToken}`)
      .expect(401);
  });

  it('rejeita tokens adulterados, expirados ou sem Bearer', async () => {
    const s = await fullLogin(await newUser());
    const [h, p, sig] = s.accessToken.split('.');
    const forged = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(p!, 'base64url').toString()), sa: true }),
    ).toString('base64url');
    await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('authorization', `Bearer ${h}.${forged}.${sig}`)
      .expect(401);
    await request(app.getHttpServer()).get('/api/v1/me').expect(401);

    const { JwtService } = await import('@nestjs/jwt');
    const expired = app
      .get(JwtService)
      .sign({ sub: 'x', typ: 'access', sid: 'x', sa: false, mfa_at: 0, email: 'x' }, { expiresIn: -10 });
    await request(app.getHttpServer())
      .get('/api/v1/me')
      .set('authorization', `Bearer ${expired}`)
      .expect(401);
  });

  it('step-up MFA emite um novo access token com mfa_at atualizado', async () => {
    const s = await fullLogin(await newUser());
    // Novo passo TOTP: espera pela próxima janela de 30 s para não colidir com o anti-replay.
    const wait = 30_000 - (Date.now() % 30_000) + 500;
    await new Promise((r) => setTimeout(r, wait));
    const code = await generate({ secret: s.secret });
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/step-up')
      .set('authorization', `Bearer ${s.accessToken}`)
      .send({ code })
      .expect(200);
    const claims = JSON.parse(Buffer.from(res.body.accessToken.split('.')[1], 'base64url').toString());
    expect(Math.floor(Date.now() / 1000) - claims.mfa_at).toBeLessThan(5);
  }, 45_000);

  it('recordar dispositivo: dispensa o código durante 7 dias, mas não a palavra-passe nem o step-up', async () => {
    const email = await newUser();
    const f = await fullLogin(email);
    // Novo login em outro "browser" (código TOTP seguinte) com rememberDevice.
    const a = request.agent(app.getHttpServer());
    const l1 = await a.post('/api/v1/auth/login').send({ email, password: PW }).expect(200);
    expect(l1.body.status).toBe('MFA_REQUIRED');
    await asSystem((db) => db.query(`UPDATE users SET mfa_last_used_step = NULL WHERE email = $1`, [email]));
    const code = await generate({ secret: f.secret });
    const v = await a
      .post('/api/v1/auth/mfa/verify')
      .send({ mfaToken: l1.body.mfaToken, code, rememberDevice: true })
      .expect(200);
    const setCookie = ([] as string[])
      .concat(v.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith('vciso_td_'))!;
    const cookieName = setCookie.split('=')[0]!;
    const device = cookieValue(v, cookieName);
    expect(device).toBeTruthy();
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/Max-Age|Expires/i);

    // Com o cookie: sessão direta, sem código.
    const l2 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Cookie', `${cookieName}=${device}`)
      .send({ email, password: PW })
      .expect(200);
    expect(l2.body.status).toBe('AUTHENTICATED');
    expect(l2.body.accessToken).toBeTruthy();
    expect(cookieValue(l2, 'vciso_rt')).toBeTruthy();
    // ...mas a palavra-passe continua a ser exigida.
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Cookie', `${cookieName}=${device}`)
      .send({ email, password: 'errada-errada' })
      .expect(401);
    // O cookie de outro utilizador não serve.
    const other = await newUser();
    const o = await fullLogin(other);
    const l3 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Cookie', `${cookieName}=${device}`)
      .send({ email: other, password: PW })
      .expect(200);
    expect(l3.body.status).toBe('MFA_REQUIRED');
    // Trocar de utilizador no mesmo browser: o segundo utilizador também confia no dispositivo (cookie próprio)
    // e o primeiro continua a entrar sem código.
    const lo = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: other, password: PW })
      .expect(200);
    await asSystem((db) => db.query(`UPDATE users SET mfa_last_used_step = NULL WHERE email = $1`, [other]));
    const f2 = {
      res: await request(app.getHttpServer())
        .post('/api/v1/auth/mfa/verify')
        .send({
          mfaToken: lo.body.mfaToken,
          code: await generate({ secret: o.secret }),
          rememberDevice: true,
        })
        .expect(200),
    };
    const otherCookie = ([] as string[])
      .concat(f2.res.headers['set-cookie'] ?? [])
      .find((c) => c.startsWith('vciso_td_'))!;
    const otherName = otherCookie.split('=')[0]!;
    expect(otherName).not.toBe(cookieName);
    const both = `${cookieName}=${device}; ${otherName}=${cookieValue(f2.res, otherName)}`;
    for (const em of [email, other]) {
      const r = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Cookie', both)
        .send({ email: em, password: PW })
        .expect(200);
      expect(r.body.status).toBe('AUTHENTICATED');
    }
    // Expirado ou revogado: volta a pedir código.
    await asSystem((db) =>
      db.query(
        `UPDATE trusted_devices SET expires_at = now() - interval '1 minute' WHERE user_id = (SELECT id FROM users WHERE email = $1)`,
        [email],
      ),
    );
    const l4 = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .set('Cookie', `${cookieName}=${device}`)
      .send({ email, password: PW })
      .expect(200);
    expect(l4.body.status).toBe('MFA_REQUIRED');
  });

  it('sem rememberDevice não é criado dispositivo de confiança', async () => {
    const email = await newUser();
    const f = await fullLogin(email);
    expect(JSON.stringify(f.res.headers['set-cookie'] ?? [])).not.toContain('vciso_td');
  });

  it('eventos de autenticação ficam no trilho de auditoria sem dados sensíveis', async () => {
    const email = await newUser();
    await fullLogin(email);
    const rows = await asSystem(
      async (db) =>
        (
          await db.query(
            `SELECT a.action, a.payload_diff::text AS p FROM audit_logs a JOIN users u ON u.id = a.user_id WHERE u.email = $1 ORDER BY a.id`,
            [email],
          )
        ).rows,
    );
    expect(rows.map((r) => r.action)).toContain('AUTH_MFA_ENROLLED');
    expect(JSON.stringify(rows)).not.toMatch(/password|secret/i);
  });
});
