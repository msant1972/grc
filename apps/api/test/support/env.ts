import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Carrega apps/api/.env e aponta a aplicação para a base de testes. */
export function loadTestEnv(): void {
  const envFile = join(__dirname, '..', '..', '.env');
  if (existsSync(envFile)) process.loadEnvFile(envFile);
  if (!process.env.TEST_DATABASE_URL || !process.env.TEST_DATABASE_OWNER_URL) {
    throw new Error('TEST_DATABASE_URL e TEST_DATABASE_OWNER_URL são obrigatórios (ver .env.example)');
  }
  process.env.NODE_ENV = 'test';
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
  process.env.DATABASE_OWNER_URL = process.env.TEST_DATABASE_OWNER_URL;
  process.env.COOKIE_SECURE = 'false';
  process.env.APP_ORIGIN = 'http://localhost:5173';
  process.env.LOGIN_MAX_FAILED = '5';
  process.env.STORAGE_DIR = join(tmpdir(), 'vciso-test-storage');
}

loadTestEnv();
