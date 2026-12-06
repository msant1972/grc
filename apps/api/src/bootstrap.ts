import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';

/** Configuração partilhada entre main.ts e os testes e2e. */
export function configureApp(app: NestExpressApplication): void {
  // Confiar apenas no proxy local, para que o IP registado seja o do cliente (secção 8.2).
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');
  app.use(cookieParser());
  app.setGlobalPrefix('api/v1');
}
