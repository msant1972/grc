# Plataforma GRC & vCISO

Plataforma multi-tenant hierárquica (Holding → subsidiárias) para ISO/IEC 27001:2022, NIS2, SOC 2 e RGPD.
Especificação: [docs/vciso3.md](docs/vciso3.md). Estado e decisões de implementação: [docs/implementacao.md](docs/implementacao.md).
Produção (instalação, atualização, backups): [docs/operacao.md](docs/operacao.md).

## Estado

| Fase | Conteúdo | Estado |
| :--- | :--- | :--- |
| 1 | Base de dados, multi-tenancy (RLS), RBAC hierárquico, autenticação com MFA | ✅ Concluída |
| 2 | Design system e shell da aplicação | ✅ Concluída |
| 3 | Motor multi-referencial (ISO 27001 pivô, NIS2, SOC 2, RGPD), âmbito por entidade e matriz de rastreabilidade | ✅ Concluída |
| 4 | Motor vCISO (enquadramento NIS2, diagnóstico CMMI, plano em 3 vagas), BIA, riscos 5×5, exceções e SoA | ✅ Concluída |
| 5 | Governação (políticas, adendas, formação, revisão 9.3), sala de crise NIS2/RGPD, privacidade (RoPA, AIPD, pedidos de titulares) e TPRM | ✅ Concluída |
| 6 | Cofre de evidências (SHA-256, coletores via webhook), auditorias internas/externas, PBC, constatações e CAPA, testes de controlo, SOC 2 Tipo II, pacote de auditoria | ✅ Concluída |
| 7 | Snapshots diários, KPIs/KRIs, relatórios agendados (PDF/CSV/JSON), heatmaps, superfície de ataque com rating 0–850, quantificação Monte Carlo e dashboards executivos | ✅ Concluída |
| 8 | Deploy bare-metal: Nginx com TLS, PM2 (API em cluster + worker), tuning PostgreSQL, releases com rollback, backups cifrados (restic) com teste de reposição | ✅ Concluída |

## Estrutura

```
apps/api   NestJS 11 + Drizzle (PostgreSQL), prefixo /api/v1
  db/migrations/   SQL — fonte de verdade do esquema (aplicado por ordem, imutável)
  db/catalog/      Catálogo normativo em JSON: referenciais, mapeamentos versionados para o pivô ISO 27001 e questionário vCISO
  src/db/generated Schema Drizzle gerado por introspeção (pnpm db:pull)
  src/jobs/        Tarefas do worker (pg-boss): expiração das exceções e lembretes (formação, fornecedores, pedidos de titulares, revisões)
  test/            Vitest: RLS, imutabilidade, autenticação, RBAC, IDOR em todas as rotas
apps/web   React 19 + Vite + Tailwind v4: login com MFA, shell (OrgSwitcher, banner de crise, sidebar RBAC, tema), estrutura societária
deploy/    Produção: setup-ubuntu.sh, deploy.sh, Nginx, tuning PostgreSQL, backups (ver docs/operacao.md)
  db/      Bootstrap dos roles e bases PostgreSQL
ecosystem.config.cjs  PM2 (vciso-api ×2 cluster, vciso-worker ×1 fork)
```

## Desenvolvimento

Pré-requisitos: Ubuntu 26.04, PostgreSQL 18 (repositório Ubuntu), Node.js 24, pnpm (corepack), `oathtool`.

```bash
pnpm install
# Uma vez: roles vciso_owner / vciso_app / vciso_system e bases vciso_dev / vciso_test (ver o cabeçalho do ficheiro)
sudo -u postgres psql -v owner_pw=... -v app_pw=... -v dbs='vciso_dev vciso_test' -f deploy/db/bootstrap.sql
cp apps/api/.env.example apps/api/.env   # preencher palavras-passe e segredos (chmod 600)
pnpm db:migrate && pnpm db:seed           # seed: catálogo + super-admin; árvore de demonstração só em development
pnpm db:catalog                           # (re)importa só o catálogo normativo (db/catalog/*.json)
pnpm dev:api                              # API em http://127.0.0.1:3000/api/v1
pnpm dev:web                              # Frontend em http://127.0.0.1:5173
pnpm test                                 # Recria vciso_test do zero e corre todos os testes
```

A chave de cifra dos segredos MFA fica fora da base e do repositório (`MFA_KEY_FILE`, permissões 0600):
`umask 077; openssl rand -base64 32 > ~/.config/vciso/mfa.key`.

## Fluxo de autenticação (API)

1. `POST /auth/login {email, password}` → `{status: MFA_ENROLLMENT_REQUIRED | MFA_REQUIRED, mfaToken}`
2. (primeiro login) `POST /auth/mfa/enroll {mfaToken}` → `{secret, otpauthUrl}` para a app autenticadora
3. `POST /auth/mfa/verify {mfaToken, code}` → `{accessToken}` (15 min, só em memória) + cookies `vciso_rt` (HttpOnly) e `vciso_csrf`
4. `POST /auth/refresh` com o cabeçalho `X-CSRF-Token` = cookie `vciso_csrf` → novo access token (rotação do refresh)
5. Pedidos de tenant: `Authorization: Bearer …` e `X-Organization-Id: <uuid>` (ou `:orgId` no URL)
