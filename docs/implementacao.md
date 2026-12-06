# Implementação — decisões e diferenças face à especificação

Registo das decisões tomadas durante a implementação de `docs/vciso3.md`.

## Ambiente

| Especificação | Implementação | Motivo |
| :--- | :--- | :--- |
| Ubuntu Server 24.04 LTS | Ubuntu 26.04.1 LTS | Sistema instalado no servidor. |
| PostgreSQL 16+ | PostgreSQL 18 (repositório Ubuntu) | Cumpre "16+"; atualizações de segurança pela distribuição. |
| 6 vCPU / 8 GB dedicados | 8 cores / 14 GB, partilhados com o ambiente de trabalho | A máquina é desenvolvimento e produção. O tuning (secção 8.3) e o PM2 são revistos na Fase 8. |
| Prisma ou Drizzle | Drizzle | SQL-first: ltree, RLS, triggers e roles ficam em SQL. |

## Fase 1

### Esquema
- **O SQL é a fonte de verdade.** As migrations em `apps/api/db/migrations` partem do SQL da secção 7 (já validado
  num PostgreSQL). O schema TypeScript do Drizzle é **gerado** por introspeção (`pnpm db:pull`), em vez de escrito à mão,
  para não haver divergência nos CHECKs, triggers e políticas.
- **`organization_id` desnormalizado** nas tabelas filhas (opção prevista na secção 7.14): `assessment_responses`,
  `risk_control_links`, `policy_versions`, `incident_timeline_entries`, `vendor_assessments`, `control_evidences`,
  `processing_activity_vendors`, `processing_activity_controls`, `audit_requests`, `audit_findings`.
  A consistência é garantida por **FKs compostas** `(parent_id, organization_id)` → `UNIQUE (id, organization_id)` no pai.
  `processing_activity_vendors.vendor_id` mantém uma FK simples, porque o fornecedor pode ser partilhado pela Holding.
- **`users`**: colunas adicionais `failed_login_count`, `locked_until` (bloqueio após 5 falhas, 15 min),
  `mfa_last_used_step` (anti-replay TOTP) e `password_changed_at`; índice único em `lower(email)`.
- **`user_sessions.replaced_by`**: cadeia de rotação do refresh token.

### Roles PostgreSQL
- `vciso_owner` — dono do esquema; corre as migrations.
- `vciso_app` — aplicação; sem BYPASSRLS, não é dono de nada; só INSERT/SELECT em `audit_logs` e `soa_snapshots`;
  só leitura no catálogo normativo.
- **`vciso_system`** (novo, não previsto na especificação) — NOLOGIN + BYPASSRLS. É necessário porque, com
  `FORCE ROW LEVEL SECURITY`, até o dono das tabelas fica sujeito à RLS. É o dono das funções `SECURITY DEFINER`
  `auth_org_context` / `auth_accessible_orgs`, que o guard chama **antes** de existir contexto RLS, e é usado pelo seed
  através de `SET ROLE` a partir de `vciso_owner`. A aplicação nunca é membro deste role (há um teste que o verifica).

### RLS
- Política `tenant_isolation` em todas as tabelas com `organization_id` (49 tabelas). Há um teste que falha se uma
  tabela nova com `organization_id` ficar sem RLS forçada.
- Exceções: `organizations` (a própria linha é o tenant; ascendentes legíveis, criação de raízes só pelo super-admin),
  `audit_logs` (inserção também sem organização, para eventos de login), `notifications` (por `user_id`) e
  `kpi_definitions` (catálogo global com `organization_id` NULL).
- Leitura partilhada pelas descendentes: `policies` e `policy_versions` de grupo (só versões `PUBLISHED`/`ARCHIVED`),
  `vendors.is_group_shared` e as respetivas `vendor_assessments`.
- Alcance (`app.org_ids`): papéis com `inherit_to_children` dão a sub-árvore da organização ativa; os restantes só a
  própria organização.

### Autenticação e RBAC
- MFA TOTP obrigatório (otplib 13). O segredo é cifrado com AES-256-GCM (AAD = id do utilizador) e a chave fica num
  ficheiro 0600 fora da base de dados.
- Access JWT HS256 de 15 min; a sessão é verificada em cada pedido, por isso o logout tem efeito imediato.
- O refresh token é opaco, em cookie `HttpOnly; SameSite=Strict; Path=/api/v1/auth`, com rotação. A reutilização de
  um token rodado revoga todas as sessões do utilizador. CSRF por double-submit (`vciso_csrf` + `X-CSRF-Token`) e
  verificação de `Origin`.
- Step-up MFA (`POST /auth/step-up`) e o decorator `@RequireFreshMfa()` ficam prontos para as aprovações das fases
  seguintes.
- A matriz 3.4 está codificada em `apps/api/src/modules/rbac/permissions.ts` (19 ações × 11 papéis).
- "Apenas filhas" (`SUBSIDIARY_ADMIN`): pode criar filhas da sua entidade e editar as filhas, mas não a própria
  entidade (migration 0005: `auth_org_context` devolve os papéis herdados).
- O super-admin só tem acesso às rotas `/platform/*` (criar Holdings e nomear o primeiro `HOLDING_ADMIN`); não acede
  aos dados dos tenants.

### Testes (`pnpm test`)
- RLS em SQL direto, imutabilidade (`audit_logs`, `policy_versions`, `soa_snapshots`), autenticação ponta a ponta,
  RBAC e matriz de permissões.
- **IDOR**: percorre todas as rotas registadas no Nest e confirma 403/404 para utilizadores da sub-empresa A contra B
  e contra a Holding. Foi validado com uma mutação: com um guard defeituoso, a suite falha.

## Fase 2 — Design system e shell

### Frontend (`apps/web`)
- React 19, Vite 8, Tailwind v4 (tokens da secção 5.1 em `src/styles/globals.css`, modo claro e escuro),
  TanStack Query, zustand, primitivas Radix, lucide-react, Inter e JetBrains Mono (self-hosted via @fontsource).
- O access token fica só em memória. Ao carregar a página faz-se um refresh pelo cookie `vciso_rt`, e há um retry
  automático em caso de 401 (single-flight).
- Login em três passos: credenciais → inscrição MFA (QR e chave manual) → código TOTP.
- Shell:
  - Topbar com OrgSwitcher (árvore com pesquisa) e o selo de contexto ("Vista Consolidada de Grupo (N Entidades)" ou
    "Contexto Local … [NIS2: …]").
  - Paleta de comandos `Ctrl+K`.
  - Menu do utilizador com o tema (claro, escuro ou sistema), guardado em `users.ui_theme`.
- Sidebar com as 4 secções da especificação, filtrada pela matriz `GET /me/permissions`: um item sem permissão fica
  oculto e um item só de leitura mostra um ícone de olho.
- Banner de crise: barra vermelha com uma contagem decrescente do prazo regulatório mais próximo.
- Páginas implementadas: dashboard (boas-vindas, próximos passos e escala de desempenho), Estrutura Societária
  (árvore, detalhe, membros, criar entidade e atribuir papéis, respeitando as regras da tabela 3.3) e Plataforma
  (super-admin: holdings e primeiro administrador).
- Os restantes itens da navegação mostram uma página "em construção" que indica a fase em que chegam.

### API
- `PATCH /me/preferences {uiTheme}`.
- `GET /organizations/:orgId/incidents/active-deadlines`: submissões regulatórias por entregar dos incidentes
  significativos ou violações em aberto, que alimentam o banner de crise. Devolve uma lista vazia aos papéis sem
  acesso a incidentes.
- `APP_ORIGIN` passa a `http://127.0.0.1:5173` por omissão. É a origem do Vite, que encaminha `/api` para a API, o que
  mantém os cookies SameSite=Strict na mesma origem.

### Verificação
- `pnpm test`: 44 testes, incluindo `shell-api.e2e.spec.ts`. As novas rotas ficam cobertas automaticamente pela
  suite IDOR.
- Percurso no browser com Playwright (login com MFA, troca de entidade, estrutura, pesquisa, modo escuro, banner de
  crise e vista de um CISO local), sem erros na consola.

## Fase 3 — Motor multi-referencial e matriz

### Catálogo (`apps/api/db/catalog`)
- Um ficheiro JSON por referencial e um por mapeamento. O formato é validado com zod e com regras semânticas: códigos
  únicos, grupos existentes, um só pivô, mapeamentos apenas para o pivô e para códigos que existem. Novos referenciais
  (DORA, ISO 22301, ISO 27701, QNRCS…) entram acrescentando ficheiros.
- Conteúdo:
  - **ISO/IEC 27001:2022** (pivô): 25 requisitos das cláusulas 4–10, incluindo a Emenda 1:2024 nas cláusulas 4.1 e
    4.2, e os 93 controlos do Anexo A (37/8/14/34).
  - **NIS2**: Art. 20.º, Art. 21.º (n.º 1, alíneas a) a j) do n.º 2, n.os 3 e 4) e Art. 23.º (incluindo os prazos
    de 24 h, 72 h e um mês).
  - **SOC 2 TSC**: CC1–CC9 (33 critérios), A1, C1, PI1 e P1–P8 (18).
  - **RGPD**: Art. 5.º–10.º, 12.º–22.º, 24.º–39.º e 44.º–49.º, mais quatro normas da Lei n.º 58/2019.
- As descrições são **resumos próprios** em português. Não reproduzem o texto da ISO nem da AICPA, que têm direitos de
  autor; cada referencial indica que deve ser consultado o texto oficial.
- Os grupos (cláusulas, temas do Anexo A, artigos e categorias TSC) são guardados como `framework_controls` sem pai.
  Os requisitos avaliáveis são as folhas.
- `own_control` (migration 0006) marca os requisitos instanciados diretamente em `organization_controls`: o pivô, os
  requisitos assinalados no ficheiro (ex.: prazos NIS2, privacidade SOC 2) e, automaticamente, os que não têm
  mapeamento ativo.
- **Os mapeamentos v1.0 são da plataforma** e não uma tabela oficial. Devem ser revistos por um especialista antes de
  uso em produção. A importação (`pnpm db:catalog`, também chamada pelo `db:seed`) é idempotente: deixa ativa a versão
  do ficheiro e inativa as restantes do mesmo par de referenciais.
- Os requisitos nunca são apagados por uma reimportação, porque os `organization_controls` dependem deles.

### Motor de cumprimento (`apps/api/src/modules/frameworks/scoring.ts`)
- Funções puras com as fórmulas da secção 4.1.
  - Pontuação por estado: IMPLEMENTED 100, NEEDS_REVIEW 50, IN_PROGRESS 25, NOT_STARTED 0.
  - Pesos dos mapeamentos: FULL 1,0, PARTIAL 0,5, RELATED 0,25. O controlo próprio tem peso 1,0.
  - Os controlos não aplicáveis saem do denominador.
  - Um domínio é a média dos seus requisitos ponderada por `regulatory_weight`; o referencial é a média dos domínios.
- Um controlo IMPLEMENTED só vale 100 com uma evidência VALID ou EXPIRING_SOON que não tenha expirado. Sem ela, o
  cálculo trata-o como NEEDS_REVIEW, e um PATCH para IMPLEMENTED sem evidência é gravado como NEEDS_REVIEW.
- A degradação automática quando uma evidência expira (worker) chega na Fase 6. Até lá, o cálculo já reflete a
  expiração em tempo real.
- O roll-up da Holding é a média simples das entidades da sub-árvore que têm o referencial em âmbito. A especificação
  não define os pesos.
- O evento `control.status_updated` ainda não é emitido, porque não há consumidores. A alteração fica no trilho de
  auditoria (`CONTROL_STATUS_UPDATED`).

### API
- Catálogo, a que qualquer utilizador autenticado acede:
  - `GET /frameworks`
  - `GET /frameworks/:code/controls`
  - `GET /frameworks/:code/mappings?target=&version=`
- Âmbito por entidade (`frameworks.scope`):
  - `GET|POST /organizations/:orgId/frameworks` e `PATCH|DELETE /organizations/:orgId/frameworks/:code`.
  - Ao ativar um referencial são instanciados os controlos próprios e os controlos ISO alvo dos mapeamentos. Os
    controlos ISO que já existem são reutilizados.
  - O RGPD é ativado automaticamente em cada entidade nova e a NIS2 quando a classificação é ESSENTIAL ou IMPORTANT.
- `POST /organizations/:orgId/controls/cascade`:
  - Exige alcance GROUP.
  - Impõe (`MANDATORY_GROUP`) ou recomenda um referencial a toda a sub-árvore, sem nunca baixar a precedência da
    origem.
  - Um referencial imposto não pode ser retirado por quem só tem alcance local.
- `GET /organizations/:orgId/compliance?framework=` devolve a pontuação global, por domínio e por requisito, com os
  termos de cada um (base da matriz).
  - A leitura do cumprimento é permitida a quem lê `frameworks.scope` ou `heatmaps.entity.view`, para que o
    CONTROL_OWNER veja a matriz.
- `GET /organizations/:orgId/compliance/rollup?framework=` exige `dashboards.group.view`.
- Atualização de controlos:
  - `PATCH /organizations/:orgId/controls/:controlId` e `GET …/controls/assignable-owners`.
  - A especificação não atribui uma linha da matriz 3.4 aos controlos; usa-se a linha «Editar Riscos e Ativos
    Locais» (`risks.edit`).
  - O CONTROL_OWNER («Atribuídos») só atualiza os controlos de que é responsável e não os reatribui.
  - O responsável tem de ter um papel na entidade.

### Frontend
- «Referenciais & Matriz» tem três separadores:
  - Âmbito: cartões com a pontuação, o marcador da meta e o estado de certificação; ativação, edição e propagação ao
    grupo.
  - Matriz de rastreabilidade: requisitos à esquerda e controlos ISO à direita. Passar o rato sobre um requisito
    ilumina os controlos que o suportam, com o peso. Na vista do pivô aparece o inverso: os requisitos de NIS2, SOC 2
    e RGPD que cada controlo suporta. Há filtro «Apenas lacunas» e um painel lateral do controlo.
  - Consolidado do grupo: roll-up em árvore.
- O cliente `api()` deixa de enviar `X-Organization-Id` às rotas `/organizations/:orgId`. Corrige um 400 intermitente
  do banner de crise durante a troca de entidade, quando uma query antiga chegava com o cabeçalho da entidade nova.

### Verificação
- `pnpm test`: 72 testes, incluindo:
  - testes unitários do motor e do catálogo (93 controlos, NIS2 a)–j), 33 critérios CC);
  - testes e2e do âmbito, da propagação, do roll-up, da regra da evidência e do CONTROL_OWNER.
- A suite IDOR inclui agora um controlo real de B.
- Percurso no browser com Playwright (Holding e TechLogística, matriz NIS2/ISO/SOC 2, painel do controlo, modo
  escuro) sem erros de consola nem de rede.

## Pontos em aberto
- Domínio público e certificado TLS (Fase 8).
- Destino externo dos backups cifrados (secção 10).
- ESLint não foi configurado na Fase 1 (apenas Prettier e `tsc` em modo strict).
- Revisão dos mapeamentos v1.0 (NIS2/SOC 2/RGPD → ISO 27001) por um especialista de conformidade.
- O bundle do frontend passou os 600 kB: dividir por rota (lazy) quando entrarem os gráficos da Fase 7.
