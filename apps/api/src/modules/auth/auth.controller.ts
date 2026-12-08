import {
  Body,
  Controller,
  ForbiddenException,
  HttpCode,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { loadConfig } from '../../config';
import { RequestContext } from '../../common/context/request-context';
import { Public } from '../../common/decorators/public.decorator';
import { ZodPipe } from '../../common/pipes/zod.pipe';
import { AuthService, type SessionTokens } from './auth.service';
import { opaqueToken } from './tokens';

export const REFRESH_COOKIE = 'vciso_rt';
export const DEVICE_COOKIE = 'vciso_td';
export const CSRF_COOKIE = 'vciso_csrf';
export const CSRF_HEADER = 'x-csrf-token';
const REFRESH_PATH = '/api/v1/auth';

const LoginSchema = z.object({ email: z.email().max(255), password: z.string().min(1).max(1024) });
const MfaTokenSchema = z.object({ mfaToken: z.string().min(1) });
const MfaVerifySchema = z.object({
  mfaToken: z.string().min(1),
  code: z.string().regex(/^\d{6}$/),
  rememberDevice: z.boolean().optional(),
});
const StepUpSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

@Controller('auth')
export class AuthController {
  private readonly config = loadConfig();

  constructor(
    private readonly auth: AuthService,
    private readonly ctx: RequestContext,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(LoginSchema)) body: z.infer<typeof LoginSchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    // Um cookie por utilizador: quem troca de conta no mesmo browser não perde a confiança das outras.
    // O cookie antigo (sem utilizador) continua a ser aceite como alternativa.
    const device = (userId: string) =>
      (req.cookies?.[`${DEVICE_COOKIE}_${userId}`] ?? req.cookies?.[DEVICE_COOKIE]) as string | undefined;
    const r = await this.auth.login(body.email, body.password, this.client(req), device);
    return 'accessToken' in r ? { status: 'AUTHENTICATED', ...this.issue(res, r) } : r;
  }

  @Public()
  @Post('mfa/enroll')
  @HttpCode(200)
  enroll(@Body(new ZodPipe(MfaTokenSchema)) body: z.infer<typeof MfaTokenSchema>) {
    return this.auth.enrollMfa(body.mfaToken);
  }

  @Public()
  @Post('mfa/verify')
  @HttpCode(200)
  async verify(
    @Body(new ZodPipe(MfaVerifySchema)) body: z.infer<typeof MfaVerifySchema>,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const session = await this.auth.verifyMfa(
      body.mfaToken,
      body.code,
      this.client(req),
      body.rememberDevice,
    );
    if (session.deviceToken) {
      res.cookie(`${DEVICE_COOKIE}_${session.deviceUserId}`, session.deviceToken, {
        httpOnly: true,
        secure: this.config.COOKIE_SECURE,
        sameSite: 'strict',
        path: REFRESH_PATH,
        expires: session.deviceExpiresAt,
      });
    }
    return this.issue(res, session);
  }

  /** Refresh: cookie HttpOnly + proteção CSRF (double-submit + Origin). */
  @Public()
  @Post('refresh')
  @HttpCode(200)
  async refresh(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.checkCsrf(req);
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!token) throw new UnauthorizedException('Sessão inexistente');
    try {
      const session = await this.auth.refresh(token, this.client(req));
      return this.issue(res, session);
    } catch (err) {
      this.clearCookies(res);
      throw err;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.checkCsrf(req);
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE] as string | undefined, this.client(req));
    this.clearCookies(res);
  }

  /** Nova verificação MFA para ações sensíveis; devolve um access token com mfa_at atualizado. */
  @Post('step-up')
  @HttpCode(200)
  async stepUp(@Body(new ZodPipe(StepUpSchema)) body: z.infer<typeof StepUpSchema>, @Req() req: Request) {
    const access = await this.auth.stepUp(this.ctx.user.id, this.ctx.sessionId, body.code, this.client(req));
    return { accessToken: access.token, expiresIn: access.expiresIn };
  }

  private issue(res: Response, session: SessionTokens) {
    const secure = this.config.COOKIE_SECURE;
    res.cookie(REFRESH_COOKIE, session.refreshToken, {
      httpOnly: true,
      secure,
      sameSite: 'strict',
      path: REFRESH_PATH,
      expires: session.refreshExpiresAt,
    });
    // Cookie CSRF legível pelo frontend, que o devolve no cabeçalho X-CSRF-Token.
    res.cookie(CSRF_COOKIE, opaqueToken(), {
      httpOnly: false,
      secure,
      sameSite: 'strict',
      path: '/',
      expires: session.refreshExpiresAt,
    });
    // O access token vai no corpo e o frontend guarda-o apenas em memória (nunca em localStorage).
    return { accessToken: session.accessToken, expiresIn: session.expiresIn, user: session.user };
  }

  private clearCookies(res: Response) {
    res.clearCookie(REFRESH_COOKIE, { path: REFRESH_PATH });
    res.clearCookie(CSRF_COOKIE, { path: '/' });
  }

  private checkCsrf(req: Request) {
    const origin = req.headers.origin;
    if (origin && origin !== this.config.APP_ORIGIN) throw new ForbiddenException('Origem não permitida');
    const cookie = req.cookies?.[CSRF_COOKIE] as string | undefined;
    const header = req.headers[CSRF_HEADER];
    if (!cookie || typeof header !== 'string' || header !== cookie)
      throw new ForbiddenException('Token CSRF inválido');
  }

  private client(req: Request) {
    return { ip: req.ip, userAgent: req.headers['user-agent'] };
  }
}
