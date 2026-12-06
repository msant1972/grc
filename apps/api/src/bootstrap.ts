import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';

/** Configuração partilhada entre main.ts e os testes e2e. */
export function configureApp(app: NestExpressApplication): void {
  // Confiar apenas no proxy local, para que o IP registado seja o do cliente (secção 8.2).
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.use(cookieParser());
  // Respostas da API: sem deteção de tipo pelo navegador (downloads de evidências) e sem cache de dados sensíveis.
  app.use((_req: unknown, res: { setHeader(k: string, v: string): void }, next: () => void) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.setGlobalPrefix('api/v1');
}
