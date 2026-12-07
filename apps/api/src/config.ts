import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('127.0.0.1'),
  PORT: z.coerce.number().int().default(3000),
  /** Ligação da aplicação (role vciso_app, sujeito a RLS). */
  DATABASE_URL: z.string().url(),
  /** Ligação para migrations (role vciso_owner). Só necessária em db:migrate e nos testes. */
  DATABASE_OWNER_URL: z.string().url().optional(),
  DB_POOL_MAX: z.coerce.number().int().default(10),
  JWT_SECRET: z.string().min(32),
  JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().default(900),
  REFRESH_TTL_DAYS: z.coerce.number().int().default(14),
  TRUSTED_DEVICE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  /** Ficheiro (0600) com a chave AES-256 de 32 bytes em base64 para cifrar segredos MFA. */
  MFA_KEY_FILE: z.string(),
  MFA_ISSUER: z.string().default('vCISO GRC'),
  /** Origem pública do frontend, usada na verificação de Origin (CSRF). */
  APP_ORIGIN: z.string().url().default('http://127.0.0.1:5173'),
  /** Em dev sobre http, os cookies não podem ser Secure. */
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  LOGIN_MAX_FAILED: z.coerce.number().int().default(5),
  LOGIN_LOCK_MINUTES: z.coerce.number().int().default(15),
  /** Raiz do armazenamento de ficheiros (evidências e relatórios). Produção: /opt/vciso-platform/storage. */
  STORAGE_DIR: z.string().default('storage'),
  /** Tamanho máximo de uma evidência (bytes). */
  EVIDENCE_MAX_BYTES: z.coerce
    .number()
    .int()
    .default(50 * 1024 * 1024),
});

export type AppConfig = z.infer<typeof EnvSchema>;

let cached: AppConfig | undefined;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  if (!cached) {
    const parsed = EnvSchema.safeParse(env);
    if (!parsed.success) {
      throw new Error(`Configuração inválida:\n${z.prettifyError(parsed.error)}`);
    }
    cached = parsed.data;
  }
  return cached;
}

export function resetConfigForTests(): void {
  cached = undefined;
}
