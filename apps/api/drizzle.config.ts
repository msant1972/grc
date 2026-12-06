import { defineConfig } from 'drizzle-kit';

// O SQL em db/migrations é a fonte de verdade; o schema TypeScript é gerado por introspeção (pnpm db:pull).
export default defineConfig({
  dialect: 'postgresql',
  out: './src/db/generated',
  schemaFilter: ['public'],
  dbCredentials: { url: process.env.DATABASE_OWNER_URL! },
  introspect: { casing: 'camel' },
});
