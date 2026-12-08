# Implementação — decisões e diferenças face à especificação

Registo das decisões tomadas durante a implementação de `docs/vciso3.md`.

## Ambiente

| Especificação | Implementação | Motivo |
| :--- | :--- | :--- |
| Ubuntu Server 24.04 LTS | Ubuntu 26.04.1 LTS | Sistema instalado no servidor. |
| PostgreSQL 16+ | PostgreSQL 18 (repositório Ubuntu) | Cumpre "16+"; atualizações de segurança pela distribuição. |
| 6 vCPU / 8 GB dedicados | 8 cores / 14 GB, partilhados com o ambiente de trabalho | A máquina é desenvolvimento e produção. Tuning e PM2 revistos na Fase 8. |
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
- **Dispositivos de confiança (migração 0022, `trusted_devices`)**: ao verificar o MFA, a opção "Recordar este dispositivo durante 7 dias" (`rememberDevice`, `TRUSTED_DEVICE_DAYS`, por omissão 7) emite o cookie HttpOnly `vciso_td_<id do utilizador>` (um por utilizador, para que quem troca de conta no mesmo browser não perca a confiança das outras; o antigo `vciso_td` continua a ser aceite; só o SHA-256 fica na base de dados). Enquanto for válido, o login pede apenas a palavra-passe (`status: AUTHENTICATED`). A sessão nasce sem `mfa_at`, pelo que o step-up e as ações sensíveis continuam a exigir um código novo. O cookie expira ao fim dos dias configurados e a ativação e utilização ficam no trilho de auditoria (`AUTH_DEVICE_TRUSTED`, `AUTH_LOGIN` com `trustedDevice`).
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

## Fase 4 — Motor vCISO, BIA, riscos e SoA

### Base de dados (`0007_vciso_core.sql`)
- `organizations` ganha os dados próprios de dimensão (`employees`, `annual_turnover_eur`, `balance_sheet_eur`).
- `nis2_scoping_assessments` guarda versões imutáveis: o trigger `protect_nis2_scoping` impede DELETE e só deixa
  registar uma vez a qualificação da autoridade (`authority_qualification`/`authority_decision_at`).
- `nis2_group_figures(org)` (SECURITY DEFINER, dono `vciso_system`) devolve só os totais da árvore desde a raiz: o efeito de
  grupo funciona sem que um CISO local veja os dados das entidades irmãs.
- O diagnóstico guarda as respostas do questionário. As tarefas de remediação ligam-se ao diagnóstico
  (`ON DELETE SET NULL (assessment_id)`) e registam a maturidade atual e o alvo.
- Os riscos ganham o plano de tratamento e a fundamentação da aceitação. As exceções ganham as notas da decisão. Os
  snapshots da SoA têm `UNIQUE(organization_id, version_label)`.

### Enquadramento NIS2 (`vciso/nis2-scoping.ts`)
- Dimensão (Rec. 2003/361/CE):
  - pequena: < 50 efetivos e (volume ≤ 10 M€ ou balanço ≤ 10 M€);
  - média: < 250 efetivos e (volume ≤ 50 M€ ou balanço ≤ 43 M€);
  - grande: o resto.
- Classificação (Art. 2.º e 3.º):
  - Anexo I e grande → essencial;
  - Anexo I ou II, média ou grande → importante;
  - pequena ou fora dos anexos → fora do âmbito;
  - os critérios independentes da dimensão (QTSP, TLD, DNS, administração pública central, entidade crítica, designação
    pelo Estado-Membro, rede pública de comunicações, prestador único) prevalecem.
- O **efeito de grupo** é o comportamento por omissão. Desligá-lo exige uma justificação de independência
  (≥ 20 caracteres, considerando 16).
- A qualificação da autoridade prevalece sobre o resultado calculado.
- Correr o enquadramento exige «Gerir âmbito» (escrita). O resultado atualiza `nis2_classification` e ativa a NIS2.

### Diagnóstico e plano de remediação (`vciso/assessments.service.ts`, `vciso/roadmap.ts`)
- Os itens do diagnóstico são os controlos que o referencial instancia (no pivô, os 118 requisitos).
- Questionário (`db/catalog/questionnaires/iso27001.json`):
  - 24 perguntas em linguagem de negócio;
  - cobre cada código ISO exatamente uma vez;
  - a resposta a uma pergunta pré-preenche os controlos dessa pergunta, e a resposta por controlo prevalece.
- Ao concluir, o estado de implementação é pré-preenchido:
  - 0 → NOT_STARTED;
  - 1–2 → IN_PROGRESS;
  - ≥ 3 → NEEDS_REVIEW, ou IMPLEMENTED só com evidência válida;
  - um controlo já efetivamente implementado nunca desce de estado.
- PriorityScore = W_reg×0,40 + W_risco×0,35 + (lacuna/5×100)×0,25, com:
  - W_reg = o maior entre o peso do controlo e os pesos dos requisitos em âmbito que o mapeiam FULL/PARTIAL;
  - W_risco = o maior risco não fechado ligado ao controlo (residual, ou inerente), /25×100.
- Severidade: ≥ 75 crítica, ≥ 50 alta, ≥ 25 média.
- Vagas (critério da plataforma; a especificação só define o propósito de cada uma):
  - vaga 1: prioridade ≥ 50, ou governação (cláusulas, A.5, A.6) a 1 nível do alvo;
  - vaga 2: prioridade ≥ 40, ou controlos A.8 com lacuna ≥ 2;
  - vaga 3: o resto;
  - prazos de 30, 90 e 180 dias.
- Regenerar o plano substitui as tarefas TODO e preserva as que já estão em curso. O responsável por omissão é o
  responsável do controlo.
- Tarefas: com alcance ASSIGNED (CONTROL_OWNER), um utilizador só altera o estado das suas próprias tarefas.

### BIA, ativos e riscos (`risks/`)
- Matriz de impacto: 4 dimensões × janelas de 1 h, 4 h, 24 h, 72 h e 7 dias, com impacto 1–5 que não pode diminuir no
  tempo.
- MTPD = primeira janela com impacto ≥ 4 (168 h se nenhuma o atinge).
- RTO sugerido = 75 % do MTPD, nunca acima dele; RPO por omissão = RTO.
- Criticidade do processo: MTPD ≤ 4 h crítica, ≤ 24 h alta, ≤ 72 h média.
- Ativos: criticidade = máx(C, I, D). O processo e o responsável são validados dentro da entidade.
- Inventário em Excel (`assets-excel.service.ts`, biblioteca `exceljs`):
  - `GET /organizations/:orgId/assets/export` (`risks.edit` leitura): folha «Ativos» (Nome, Tipo, Processo de negócio,
    C, I, D, Responsável por email, Criticidade e Riscos calculados) e folha «Listas» com os tipos, processos e
    responsáveis válidos, usados como listas de validação nas células; auditado como `ASSET_EXPORT`;
  - `POST /organizations/:orgId/assets/import` (multipart `file`, .xlsx até 5 MB e 2000 linhas; só quem gere ativos):
    o ficheiro exportado serve de modelo; o tipo aceita o código ou a etiqueta em português; o processo é procurado
    pelo nome e o responsável pelo email (tem de ter papel ativo na entidade);
  - os ativos com o mesmo nome (sem distinguir maiúsculas nem acentos) são atualizados e os restantes criados; nada é
    removido; tudo ou nada: se alguma linha tiver erros, nada é aplicado e a resposta lista os erros por linha;
  - cada criação e alteração fica auditada (`ASSET_CREATED` / `ASSET_UPDATED`, com `source: 'excel'`);
  - na página Ativos & BIA → Inventário de ativos, botões «Exportar Excel» e «Importar Excel».
- Riscos:
  - níveis P×I: 1–4 baixo, 5–9 médio, 10–16 alto, 17–25 crítico;
  - heatmap 5×5 inerente/residual;
  - ligação a `organization_controls` da própria entidade.
- Aceitação do risco:
  - só o proprietário do risco a pode fazer (6.1.3 f);
  - acima do `risk_appetite_threshold` da entidade, fica pendente até ser aprovada por um HOLDING_CISO;
  - reavaliar P/I ou mudar a estratégia de um risco aceite revoga a aceitação.

### Exceções
- Pedidas com alcance REQUEST ou superior; o prazo é de no máximo 12 meses e cada controlo tem no máximo uma exceção ativa.
- Aprovadas com alcance LOCAL ou GROUP, com segregação (quem pede não aprova). Os controlos MANDATORY_GROUP exigem
  aprovação de grupo.
- O worker (`src/jobs/exceptions-expiry.ts`, pg-boss) corre diariamente às 00:15 (Europe/Lisbon) e ao arrancar,
  como `vciso_system`:
  - expira as exceções vencidas e notifica o requerente e o aprovador;
  - avisa uma vez, 14 dias antes da expiração.

### Declaração de Aplicabilidade
- Lista os 93 controlos do Anexo A.
- Exclusões:
  - exigem justificação (≥ 20 caracteres);
  - são bloqueadas (409) nos controlos que um requisito NIS2 em âmbito mapeia FULL/PARTIAL;
  - num controlo MANDATORY_GROUP só são permitidas com alcance de grupo.
- Publicação:
  - exige «Aprovar Políticas/SoA locais» e MFA recente (`@RequireFreshMfa`, 5 min);
  - cria um snapshot `vN` com SHA-256 sobre JSON canónico (chaves ordenadas);
  - a integridade é verificada ao ler e a exportação inclui o hash. Exportação em CSV (`;`, BOM UTF-8) e JSON; a
    exportação em PDF fica para a Fase 7.

### Frontend
- Step-up MFA global: o `api()` deteta o 401 `MFA_STEP_UP_REQUIRED`, abre o `StepUpDialog` (`POST /auth/step-up`) e
  repete o pedido. Esse 401 não provoca refresh da sessão.
- Páginas novas:
  - `/vciso`: enquadramento NIS2 com histórico, diagnóstico com questionário e grelha, e plano em 3 vagas;
  - `/assets`: BIA com matriz editável e MTPD/RTO calculados ao vivo, e inventário de ativos;
  - `/risks`: heatmap 5×5 clicável que filtra o registo, e painel com aceitação e controlos;
  - `/risk-quantification`: exceções (a quantificação fica para a Fase 7);
  - `/soa`;
  - `/tasks`.
- O seed de desenvolvimento cria dimensões, 2 processos de BIA, 3 ativos e 5 riscos na TechLogística.

### Verificação
- `pnpm test`: 108 testes, incluindo:
  - testes unitários de NIS2, das vagas, da BIA, dos níveis de risco e do hash canónico;
  - um e2e de cada fluxo;
  - a suite IDOR, agora com recursos reais de B e corpos válidos por rota.
- Os ficheiros de teste correm por ordem alfabética (sequencer determinístico).
- Percurso Playwright do CISO da TechLogística, do enquadramento à publicação da SoA, incluindo o diálogo de step-up.
  Os únicos erros de consola registados foram o 401 do step-up, que é esperado.

## Fase 5 — Governação, incidentes, privacidade e TPRM

### Base de dados (`0008_governance_incidents_privacy_tprm.sql`)
- Políticas: `policy_versions` ganha o resumo das alterações e a data de publicação; as adendas locais ganham autor e
  publicação; `policy_acknowledgments` regista quando foi pedida a tomada de conhecimento.
- Incidentes: papel RGPD (responsável/subcontratante), suspeita de ato malicioso, impacto transfronteiriço, datas de
  resolução e triagem. O trigger `protect_incident_submissions` torna as comunicações submetidas imutáveis e impede a
  sua remoção; as pendentes podem ser reagendadas ou removidas.
- `app_notify_roles(org, papéis, ascendentes, categoria, título, link)` (SECURITY DEFINER, dono `vciso_system`): notifica
  por papel sem dar à aplicação leitura das atribuições de outras organizações. Só aceita organizações do contexto e
  exclui o próprio utilizador.
- Privacidade: respostas à triagem de AIPD (`dpia_screening`), origem dos dados, título e data do parecer do DPO.
- Fornecedores: três dimensões de classificação (1–5), processo de negócio, tratamento de dados pessoais, responsável;
  tabela nova `vendor_assurance_reports` (SOC 2 I/II, ISO 27001/27701, testes de intrusão) com CUEC, partilhada com a
  sub-árvore quando o fornecedor é partilhado.
- `organizations.vendor_notification_hours` (12 h por omissão): prazo de notificação exigido aos fornecedores.

### Incidentes (`incidents/deadlines.ts`, funções puras)
- NIS2 (só entidades essenciais/importantes e incidentes significativos, Art. 23.º, n.º 3 — basta um critério):
  - alerta precoce 24 h e notificação 72 h após a tomada de conhecimento (24 h para prestadores de serviços de confiança,
    detetados pelo critério QTSP/NON_QUALIFIED_TSP do último enquadramento);
  - perfil PT (DL n.º 125/2025, arts. 41.º a 44.º, verificado): comunicação do fim do impacto 24 h depois do fim do
    impacto; relatório final 30 dias úteis após essa comunicação (feriados nacionais com Páscoa calculada); incidente
    resolvido em ≤ 2 h só exige a comunicação do fim do impacto;
  - perfil EU: relatório final 1 mês após a notificação ou, havendo relatório de progresso, 1 mês após a resolução.
- RGPD (responsável pelo tratamento, risco diferente de «improvável»): notificação à CNPD em 72 h, com justificação
  obrigatória se tardia; risco elevado → comunicação aos titulares sem prazo fixo. Como subcontratante não há
  notificação própria à CNPD.
- A cada alteração (triagem, estado, submissão) o plano é recalculado: comunicações novas são criadas, as pendentes
  reagendadas e as que deixaram de se aplicar removidas. Os campos de prazo em cache do incidente são atualizados.
- Permissões: reportar basta alcance REPORT; a triagem NIS2 exige gerir incidentes, a triagem RGPD exige gerir violações
  de dados; cada submissão exige a permissão do respetivo regime e MFA recente.
- Submissões: payload com hash SHA-256 (JSON canónico), referência externa, entrada na linha temporal. O relatório final
  só é aceite depois da comunicação de que depende.
- Escalonamento (uma vez, registado na linha temporal): incidente crítico ou significativo → CISO/Admin da Holding,
  CISO e equipa de resposta; violação de dados → DPO.
- Dossiê regulatório JSON com hash do conteúdo; a lista aceita `scope=subtree` para a consolidação na Holding.

### Governação (`governance/`)
- Políticas: rascunho → revisão → aprovação (MFA recente, SHA-256 sobre o conteúdo, IP, aprovador) → publicação (arquiva
  a anterior e marca a próxima revisão). Uma única versão em curso por política; versões aprovadas imutáveis (trigger).
- Âmbito de grupo (obrigatória/recomendada) só na Holding: redigir com permissões de grupo, aprovar com
  `policies.group.approve` (administrador, CISO ou órgão de direção da Holding), publicar com `policies.group.publish`.
- As subsidiárias veem as políticas de grupo publicadas (RLS `group_shared_read`) e podem acrescentar uma adenda local
  por versão, com o mesmo ciclo de aprovação local.
- Campanhas de tomada de conhecimento para os membros da entidade (ou só o órgão de direção), com notificação.
- Formação: cobertura global e do órgão de direção (NIS2 Art. 20.º, n.º 2), estados válida/a expirar/expirada.
- Revisão pela direção (9.3): agenda pré-preenchida desde a última revisão aprovada (incidentes, NCs, objetivos,
  formação, riscos acima do apetite, exceções, políticas publicadas ou com revisão em atraso); aprovação exige as
  decisões (9.3.3) e torna a revisão imutável. Participantes podem incluir papéis herdados da Holding
  (verificados com `auth_org_context`).
- Objetivos (6.2) e pontos de contacto (responsável de cibersegurança, ponto de contacto permanente).

### Privacidade (`privacy/`)
- RoPA (Art. 30.º) só editável pelo DPO; exportação CSV com BOM e neutralização de fórmulas.
- Triagem de AIPD: obrigatória com um caso do Art. 35.º, n.º 3, ou ≥ 2 dos 9 critérios WP248 (ou categorias especiais).
- AIPD: parecer do DPO obrigatório antes da aprovação (direção/CISO, MFA recente); risco residual elevado → consulta
  prévia à CNPD; uma alteração material da atividade passa a AIPD aprovada para «a rever».
- Pedidos de titulares: dados identificativos cifrados com AES-256-GCM (AAD = id do pedido), decifrados só na consulta
  individual (registada na auditoria); prazo de 1 mês, prorrogação única de +1/+2 meses fundamentada dentro do
  primeiro mês; concluir exige identidade verificada e resposta registada.

### Fornecedores (`vendors/vendor-tiering.ts`, funções puras)
- Classe: crítico se alguma dimensão = 5 ou soma ≥ 12; elevado se soma ≥ 8; normal no resto. Revisão a cada 6, 12 ou
  24 meses.
- Risco inerente = dimensão máxima × média arredondada; residual = max(1, round(inerente × (1 − 0,6 × pontuação/100))).
- Questionário base de 9 domínios ponderados (Sim/Parcial/Não/N/A).
- Cláusulas contratuais exigidas por classe (notificação de incidentes dentro do prazo da organização, auditoria,
  subcontratação, saída, continuidade, divulgação de vulnerabilidades, DPA do Art. 28.º quando há dados pessoais).
- Relatórios de garantia atualizam `has_iso27001`/`has_soc2`; SOC 2 Tipo II exige período.
- Só a Holding partilha fornecedores com o grupo; nas subsidiárias são só de leitura. CONTROL_OWNER (alcance
  «Atribuídos») gere apenas os fornecedores de que é responsável.

### Worker
- `src/jobs/governance-reminders.ts`, diário às 07:30 e ao arrancar: formação a expirar (30 dias), relatórios de
  garantia a expirar (60 dias) ou expirados, revisões de fornecedores em atraso, pedidos de titulares a vencer (5 dias),
  revisão de políticas (30 dias). Idempotente: o link do aviso inclui a data relevante.

### Frontend
- `/incidents`: sala de crise com cartões e contadores HH:MM:SS ao vivo (verde > 12 h, amarelo < 12 h, vermelho < 3 h),
  painel do incidente com comunicações, triagem NIS2/RGPD, submissão selada e linha temporal.
- `/policies`: biblioteca com políticas herdadas, aprovação com MFA, adendas locais e tomada de conhecimento.
- `/governance`: formação, revisão pela direção, objetivos e pontos de contacto.
- `/privacy`: RoPA, AIPD e pedidos de titulares. `/vendors`: inventário, cláusulas, avaliação e relatórios de garantia.
- Novo endpoint `GET /organizations/:orgId/people` (membros ativos) para escolher responsáveis.
- O seed de desenvolvimento acrescenta um DPO e uma administradora na TechLogística, políticas de grupo e locais, um
  incidente de ransomware com prazos a decorrer, atividades de tratamento, uma AIPD, um pedido de titular e fornecedores.

### Verificação
- `pnpm test`: 143 testes, incluindo:
  - testes unitários dos prazos (Páscoa, feriados, dias úteis, perfis PT/EU, RGPD), da triagem de AIPD e da
    classificação de fornecedores;
  - um e2e por módulo (incidentes, políticas, governação, privacidade, fornecedores, lembretes);
  - a suite IDOR, alargada aos recursos de B da Fase 5 e com um DPO entre os atacantes.
- Nota: no Zod 4 os `.default()` aplicam-se dentro de `.partial()`; os esquemas de PATCH usam `patchOf()`
  (`common/util/zod.ts`) para não repor valores por omissão.
- Percurso Playwright do CISO da TechLogística: sala de crise, submissão do alerta precoce, violação de dados, política
  aprovada e publicada, revisão pela direção, privacidade e avaliação de fornecedor, sem erros de consola.

## Fase 6 — Evidências e auditorias

### Base de dados (`0009_evidence_audits.sql`)
- Evidências: descrição, nome original, coletor de origem, motivo de rejeição, data da última mudança de estado.
- Coletores: autor, prefixo do token (o token `vce_…` só é mostrado uma vez; guarda-se o SHA-256), contador de receções.
- `organization_controls.control_frequency` (DAILY…ANNUAL) para a análise de cobertura do período.
- Auditorias: âmbito, autor, conclusão; pedidos PBC com submissão e revisão; constatações com controlo, CAPA e
  verificação; testes de controlo com amostra, exceções e conclusão; `report_runs` com tipo, parâmetros, tamanho e erro.
- Funções SECURITY DEFINER `app_collector_resolve`, `app_collector_ingest` (webhook sem contexto de tenant) e
  `app_notify_users`.
- **Correção de ACLs**: os `REVOKE … FROM PUBLIC`/`GRANT EXECUTE` das migrations 0005–0008 corriam depois da mudança de
  dono para `vciso_system` e não tinham efeito (as funções estavam executáveis por PUBLIC). A 0009 refaz-os como
  `vciso_system`.
- Desvio à especificação: `control_tests.test_type` passa a `VARCHAR(30)` (`OPERATING_EFFECTIVENESS` tem 23 caracteres).

### Cofre de evidências (`evidence/`, `common/storage/`)
- Ficheiros em `STORAGE_DIR/{evidence|reports}/{org}/{AAAA}/{MM}/{uuid}.{ext}` (escrita atómica, 0640, proteção contra
  path traversal), validação por magic bytes e extensão, limite `EVIDENCE_MAX_BYTES` (50 MB).
- SHA-256 no carregamento, deteção de duplicados, verificação de integridade a pedido (notifica os CISOs se divergir),
  descarga registada na auditoria. Cabeçalhos globais `nosniff` e `no-store`.
- Estados VALID / EXPIRING_SOON (15 dias) / EXPIRED / REJECTED; rejeitar exige gerir auditorias; não se remove uma
  evidência usada em PBC ou amostras de testes.
- Coletores automáticos: `POST /integrations/webhooks/evidence` com `Authorization: Bearer vce_…`.
- Controlos efetivos de um referencial = controlos próprios + controlos ISO pivô mapeados pelos seus requisitos
  (SOC 2 e NIS2 reutilizam os controlos ISO).

### Auditorias (`audits/`)
- `audit-logic.ts` (funções puras): períodos esperados por frequência (dias úteis, semanas ISO, meses…), cobertura do
  período, amostra recomendada, resultado sugerido, prazos CAPA (NC maior 90 dias, menor 180).
- Auditorias internas/externas/certificação/SOC 2 com transições de estado validadas; SOC 2 Tipo II exige janela de
  3–12 meses; concluir exige PBC fechados e, no SOC 2, a opinião.
- PBC: submissão pelo responsável ou CISO (rejeita evidências expiradas/rejeitadas), revisão só por auditor, nunca da
  própria submissão. Constatações: NC maior degrada o controlo; CAPA e verificação pelo auditor.
- Testes de controlo com independência (o responsável não testa o próprio controlo), imutáveis depois de concluídos;
  FAILED degrada o controlo. Cobertura SOC 2 por critério.
- Registo de auditoria consultável e exportável em CSV (neutralização de fórmulas).
- Pacote de auditoria (ZIP, gerado pelo worker): sumário executivo, SoA, riscos, políticas, evidências por controlo com
  índice, PBC/constatações/testes e `manifest_integridade.json` com o SHA-256 de cada ficheiro; o SHA-256 do ZIP fica
  no pedido e o requerente é notificado.

### Worker
- `evidence-expiry` diário às 00:30 e ao arrancar: estados de validade, degradação de controlos sem evidência válida,
  avisos de PBC/CAPA em atraso e de coletores sem receções.
- `report-runs-sweep` a cada minuto e `LISTEN report_runs` (a API faz `pg_notify`); reclama pedidos com
  `FOR UPDATE SKIP LOCKED` e repõe os que ficaram presos.

### Frontend
- `/evidence` (cofre, carregamento, coletores), `/audits` (auditorias, PBC, constatações, testes, cobertura, programa,
  pacote), `/audit-log`.
- O seed acrescenta o auditor da TechLogística, ficheiros reais, uma auditoria interna ISO em curso, uma SOC 2 Tipo II
  e uma de certificação planeadas.

### Verificação
- `pnpm test`: 170 testes (9 unitários da lógica de auditoria, 18 e2e da Fase 6, IDOR alargado com o auditor).
- Percurso Playwright: carregamento, PBC submetido e revisto, constatação, teste, pacote gerado e descarregado; o ZIP
  confere com o manifesto (0 problemas de integridade).
- `.gitignore`: `storage/` passou a `/storage/` e `apps/api/storage/` (o padrão antigo ignorava `src/common/storage`).

## Fase 7 — Reporting, heatmaps, exposição e dashboards

### Base de dados (`0010_reporting_exposure.sql`)
- `organizations.loss_tolerance_eur` (tolerância a perdas, herdada do ascendente mais próximo) e `compliance_target`
  (meta mínima, 85 % por omissão); `remediation_tasks.completed_at` mantido por trigger (para o burn-up).
- Ativos externos com token de verificação, último scan/erro, notas e unicidade por organização/fornecedor/valor.
- `security_findings`: fornecedor, `fingerprint`, motivo e autor da mudança de estado, conector; identidade única por
  (organização, ativo, origem, verificação, fingerprint) para upsert idempotente.
- Nova tabela `finding_connectors` (desvio: a especificação não a tem) com token `vcf_…` mostrado uma vez (guarda-se o
  SHA-256) e funções SECURITY DEFINER `app_finding_connector_resolve`/`app_finding_connector_ingest`.
- `risk_quantifications`: título, simulação (semente, histograma, tetos de coima); `compliance_snapshots` único por dia.
- Catálogo de 15 KPIs/KRIs da plataforma (`kpi_definitions` com `organization_id` NULL) e modelos de relatório com
  CHECK de 12 códigos e agendamento por predefinição.

### Motor de indicadores (`reporting/engine.ts`, `reporting/indicators.ts`)
- Partilhado pela API e pelo worker: cumprimento por referencial/domínio, rating externo, exposição a riscos acima do
  apetite, suscetibilidade a ransomware e 18 métricas (`QUERY_KEYS`) — os KPIs referem uma métrica, nunca SQL livre.
- Postura (C10) = (0,5 × cumprimento + 0,3 × rating/8,5 + 0,2 × (100 − % riscos acima do apetite)) / 10, renormalizada
  quando falta uma componente.
- `dailySnapshots` (worker, 03:00 e ao arrancar): `compliance_snapshots` global e por domínio, `kpi_measurements` e
  `security_ratings` (organização e fornecedores com ativos verificados), upsert idempotente no dia.

### Superfície de ataque (`exposure/`)
- Só verificações **passivas** (DNS SPF/DMARC, subdomínio órfão, certificado/TLS, cabeçalhos HTTP) e só depois de
  provado o controlo do domínio por registo TXT `_vciso-challenge.<host>` = `vciso-verify=<token>`. Endereços IP exigem
  a autorização escrita registada como evidência e só recebem resultados de conectores.
- Rating 0–850 por fator (Web 25 %, Rede 25 %, SSL/TLS 20 %, DNS 15 %, Dark Web 15 %), penalizações por severidade
  (150/75/25/5/0) e notas A–E nas fronteiras 700/600/400/200. Os pesos são um critério da plataforma.
- Scan diário às 02:00 e a pedido (`pg_notify exposure_scan`): cria, resolve automaticamente o que deixou de ser visto e
  reabre o que reaparece; notifica os CISOs de novos críticos/altos.
- Problemas: aceitar o risco ou marcar falso positivo exige justificação; responsáveis de controlo só tratam os dos
  seus controlos; tarefa de remediação a partir de um problema (prazo por severidade).
- Webhook `POST /integrations/webhooks/findings` (`Authorization: Bearer vcf_…`, até 500 por pedido): autentica antes
  de validar o corpo (401 antes de 400).

### Quantificação financeira (`risks/quant.ts`, funções puras)
- Monte Carlo com 10 000 iterações e distribuições PERT (gamma de Marsaglia–Tsang) por componente: interrupção
  (volume de negócios/365 × % dependente × dias; dias da BIA: mín. = RTO, provável = MTPD, máx. = 2 × MTPD), resposta e
  reputação. Semente guardada: a mesma entrada reproduz o mesmo resultado.
- Tetos de coima NIS2 (essencial 10 M€/2 %, importante 7 M€/1,4 %) e RGPD (20 M€/4 %) — informativos, nunca somados.
- Suscetibilidade a ransomware: 85 % de 7 controlos-chave ISO com pesos (critério da plataforma) + 15 % de exposição
  externa; comparação com `industry_benchmarks` (o seed usa um valor de **demonstração**, identificado como tal).
- Desvio: a simulação corre no pedido da API (≈ 20 ms), não no worker.

### Relatórios (`reporting/report-builder.ts`, `report-doc.ts`, `jobs/report-runs.ts`)
- 12 modelos (administração trimestral, estado de referencial, consolidado do grupo, base NIS2 anual, prontidão SOC 2,
  RoPA, privacidade, revisão pela direção 9.3.2, fornecedores, rating externo, ransomware e instantâneo do dashboard),
  cada um com a permissão de leitura exigida para pedir, receber ou descarregar.
- Formatos PDF (pdfkit), CSV (tabela principal, neutralização de fórmulas) e JSON. Desvio: sem XLSX/PPTX.
- Agendamento por predefinição (semanal/mensal/trimestral/anual, gerado às 06:00) em vez de cron livre; a definição é
  desativada se o autor perder a permissão; os destinatários sem permissão para o modelo não recebem.
- Execuções guardadas em `storage/reports` com SHA-256; notificação "relatório pronto" ao requerente e destinatários.
- C17 "Descarregar Relatório": PDF gerado no servidor a partir dos mesmos dados do dashboard (desvio: não é uma captura
  de ecrã do browser).

### Frontend
- ECharts 6 (renderizador SVG, importação modular) numa biblioteca `components/charts/` com C1–C17: gauge de 5 segmentos
  (percentagem e rating), cartão de programa com evolução mensal, banner, cartões de KPI, rating por fator, barras por
  severidade, contadores, impacto financeiro, comparação setorial, postura, lista por referencial, vista do atacante,
  gauge de cenário, radar atual vs. alvo, tarefas, progresso por severidade e botão de relatório.
- Cores das séries (referenciais/vagas): ordem categórica validada para daltonismo e contraste nos dois temas
  (`--series-1..4`). Desvio: as cores por referencial da secção 6.1 (#1D4ED8/#4F46E5/#0891B2/#7C3AED) não passam a
  separação mínima entre azul e índigo; os níveis de desempenho mantêm `--level-*`.
- Dashboard executivo com vista de entidade (6.2) e consolidada (6.1: comparação por subsidiária com clique para a
  entidade, treemap, radar NIS2 Art. 21.º, governação Art. 20.º); `/heatmaps` (5 vistas, histórico "à data de", filtro
  NIS2), `/exposure`, `/reports` (KPIs com tendência, modelos, execuções, metas) e quantificação em
  `/risk-quantification`. Os heatmaps são tabelas HTML com o valor em cada célula (acessíveis e clicáveis) em vez da
  série `heatmap` do ECharts.
- Sino de notificações no topo; todas as rotas com carregamento diferido (o ECharts só é descarregado ao abrir um
  gráfico).
- O seed acrescenta ativos verificados da TechLogística com problemas e um conector, ~8 meses de histórico sintético
  (snapshots, KPIs e ratings derivados da fotografia atual com uma progressão gradual), tolerância da Holding,
  quantificação de ransomware e 3 relatórios agendados.

### Verificação
- `pnpm test`: 201 testes (18 unitários da Fase 7 — rating, Monte Carlo, suscetibilidade, postura, agendamento — e 13
  e2e com DNS/TLS/HTTP simulados; IDOR alargado às novas rotas).
- Todos os modelos gerados em PDF/CSV e revistos; percurso Playwright pelos dashboards (claro e escuro), heatmaps,
  exposição, quantificação, relatórios e descarga do C17, sem erros de consola.

## Fase 8 — Deploy bare-metal

Produção em `https://grc.graus.pt` nesta máquina, com certificado autoassinado. Procedimentos em
[operacao.md](operacao.md).

### Ficheiros
- `deploy/setup-ubuntu.sh`: provisionamento idempotente (pacotes, utilizador `vciso`, segredos, PostgreSQL,
  TLS, Nginx, serviço PM2, timers de backup). Não toca no `ufw`.
- `deploy/deploy.sh`: releases a partir de um commit git, build como `vciso`, migrations e seed, troca atómica
  do symlink `current`, `pm2 reload` com verificação de saúde e `--rollback`.
- `ecosystem.config.cjs`, `deploy/nginx-vciso.conf`, `deploy/nginx-proxy-params.conf`,
  `deploy/nginx-security-headers.conf`, `deploy/postgres-tuning.conf` e `deploy/logrotate-vciso`.
- `deploy/backup/`: backup diário e teste de reposição mensal (scripts e timers systemd).

### Diferenças face à especificação
| Especificação | Implementação | Motivo |
| :--- | :--- | :--- |
| API em `127.0.0.1:3000` | `127.0.0.1:3100` | A API de desenvolvimento já usa a 3000 nesta máquina. |
| Certbot / Let's Encrypt | Certificado autoassinado (ECDSA P-256, 825 dias) | Pedido para `grc.graus.pt`. O bloco ACME fica pronto para migrar (ver operacao.md). |
| `/opt/vciso-platform/apps/...` | `/opt/vciso-platform/current/apps/...` (releases + symlink) | Atualização atómica e rollback. `storage/` fica fora das releases. |
| Segredos no `env` do PM2 | `node --env-file=/etc/vciso/vciso.env` | Os segredos não ficam no `dump.pm2`. |
| `cron` às 03:00 UTC | Timer systemd `OnCalendar=03:00 UTC` (`Persistent=true`) | Fuso explícito (o servidor está em Europe/Lisbon), recupera execuções falhadas e regista no journal. |
| Tuning para 8 GB dedicados | `shared_buffers` 2 GB, `effective_cache_size` 6 GB, 8 workers | 14 GB partilhados com o ambiente de trabalho e a base de desenvolvimento. |
| Cabeçalhos no `server` | Snippet incluído no `server` e em cada `location` com `add_header` | No Nginx, um `add_header` numa location anula os herdados. Também `default_server` com 444 e `ssl_reject_handshake`, COOP e `object-src 'none'`. |
| Destino externo dos backups | Repositório restic local; `OFFSITE_REPOSITORY` em `/etc/vciso/backup.env` | Destino ainda por definir. O script já faz `restic copy` quando estiver configurado. |

### Notas
- Os roles PostgreSQL são do cluster, por isso `vciso_prod` usa os mesmos `vciso_owner`/`vciso_app` (e as
  mesmas palavras-passe) que a base de desenvolvimento. Num servidor dedicado o setup gera palavras-passe novas.
- `pg_dump` corre como `postgres`: com `FORCE ROW LEVEL SECURITY`, o dono das tabelas não vê as linhas sem
  contexto de tenant.
- Não há dados de demonstração em produção: o seed só cria o catálogo e o super-admin `admin@grc.graus.pt`, com o
  2FA por configurar no primeiro login.

### Verificação
- `ss -ltnp`: só o Nginx em 80/443; a API em `127.0.0.1:3100`; o PostgreSQL em `127.0.0.1:5432`.
- Cabeçalhos de segurança e de cache verificados com `curl` (HTML `no-cache`, assets `immutable`); HTTP→HTTPS 301;
  pedidos por IP recusados.
- Playwright contra `https://grc.graus.pt`: login, inscrição MFA, refresh após recarregar (cookies `Secure`,
  `HttpOnly`, `SameSite=Strict`), sem erros de consola nem de CSP.
- Backup e teste de reposição executados (resultado OK); rollback testado.

## Fase 9 — QNRCS e DORA

Referenciais adicionados ao motor multi-referencial (Fase 3): **QNRCS** (Regulamento n.º 756/2026, CNCS) e **DORA**
(Regulamento (UE) 2022/2554). O NIST CSF 2.0 e o CIS v8.1 ficaram de fora por decisão do utilizador. O texto de
ambos está transcrito em `docs/qnrcs.md` e `docs/dora.md` (transcrições de trabalho, não substituem o texto publicado).

### Catálogo e dados (`0011`, `0012`)
- `frameworks/qnrcs.json`: 6 objetivos (no prefixo do código), 22 categorias (grupos) e 107 controlos do Anexo I.
  `mappings/qnrcs-iso27001.json` deriva-se das referências ISO/IEC 27001/27002 do próprio Anexo I: controlos da 27002
  = `PARTIAL`, cláusulas da 27001 = `RELATED`. Os 25 controlos sem referência ISO ficam como controlos próprios
  (`own_control`). Os mapeamentos são indicativos e a validar por um especialista.
- `measures/qnrcs.json` → `framework_control_measures`: medidas mínimas cumulativas do Anexo III (43 Básico,
  59 Substancial, 51 Elevado), com o critério de verificação. O importador aceita ficheiros `measures/*.json` de
  qualquer referencial.
- **O nível de conformidade não é calculado**: o Anexo II depende de matrizes setoriais publicadas à parte pelo CNCS.
  Regista-se o nível notificado (`organizations.qnrcs_level`, data, referência e pontuação 0–1200; art. 9.º, n.º 5).
  Registar o nível ativa o QNRCS na entidade.
- `organization_measure_checks` (RLS): estado de cada medida por entidade (`NOT_ASSESSED`/`MET`/`PARTIAL`/`NOT_MET`).
  A evidência do critério de verificação é a já ligada ao controlo da entidade (cofre de evidências).
- Módulo `qnrcs`: `GET /organizations/:id/qnrcs` (objetivos, categorias, medidas do nível, resumo) e
  `PUT .../qnrcs/measures/:measureId`. Página «QNRCS» no frontend.

### DORA
- `0011`: `organizations.dora_entity_type` (`FINANCIAL_ENTITY` | `ICT_THIRD_PARTY_PROVIDER`) é uma **declaração
  manual** na edição da entidade; ativa o referencial DORA. Sem inferência a partir do setor.
- `frameworks/dora.json`: 59 requisitos resumidos dos arts. 5.º a 16.º, 17.º a 19.º, 24.º a 28.º, 30.º e 45.º, com
  mapeamento indicativo para o pivô ISO. Não cobre o quadro de superintendência dos prestadores críticos (arts. 31.º a 44.º).
- **Incidentes (`0013`, `incidents/deadlines.ts`)**: regime `DORA` com as etapas `DORA_INITIAL`, `DORA_INTERMEDIATE`
  (repetível) e `DORA_FINAL`. A classificação como incidente severo (`is_dora_major`, `dora_classified_at`) só é
  permitida a entidades financeiras. Quando se aplica, **substitui as comunicações NIS2** (o DORA é ato setorial,
  art. 1.º, n.º 2) e convive com o RGPD. Prazos implementados: notificação inicial 4 h após a classificação e no
  máximo 24 h após o conhecimento; intercalar 72 h após a inicial; final 1 mês após o último intercalar.
  **Estes prazos vêm das normas técnicas do art. 20.º (Reg. Delegado (UE) 2025/301), que não estão no regulamento
  transcrito: confirmar antes de produção.** O destinatário é genérico («Autoridade competente (DORA)»).
- **Terceiros TIC (`0014`)**: campos do registo de informação nos fornecedores (função suportada, LEI, país,
  localização dos dados, contrato, substituibilidade, teste da saída), subcontratados (`vendor_subcontractors`, RLS) e
  15 cláusulas do art. 30.º em `contract_clauses_status` (9 do n.º 2; 6 adicionais do n.º 3 para funções críticas).
  Apoiar uma função crítica torna o fornecedor `TIER_1_CRITICAL`. `GET .../vendors/dora/register` (e `.csv`) devolve o
  registo, o indicador de concentração (partilha do maior prestador nas funções críticas, funções difíceis de substituir)
  e as lacunas. **A exportação é simplificada para gestão interna; não é o formato do ITS (xBRL-CSV) para a autoridade.**
- **Testes (`0015`)**: `resilience_tests` (RLS), programa anual (cobertura das funções críticas, art. 24.º, n.º 6) e
  TLPT de três em três anos (art. 26.º). Partilha de informações (art. 45.º): fora de âmbito.

### Worker
- Lembretes diários novos: testes de resiliência por realizar (30 dias), TLPT a vencer (180 dias) e revisão anual das
  medidas QNRCS (um ano após a última verificação ou a notificação do nível). Estes lembretes não citam artigos do
  Regime Jurídico da Cibersegurança porque o respetivo texto não está no repositório.

### Verificação
- Testes: catálogo (107 controlos, 43/59/51 medidas, DORA), `qnrcs.e2e`, prazos DORA (unitários), incidentes DORA
  (e2e), `dora.e2e` (fornecedores, registo, CSV), `resilience.e2e` e lembretes; o teste IDOR cobre as rotas novas.
- O `GET /frameworks` passa a listar 6 referenciais; os heatmaps «Referencial × Entidade» e «Cobertura» passam a ter 6 linhas/colunas.

### Fase 10 — RJC (DL n.º 125/2025)

Módulo `rjc` (`/organizations/:orgId/rjc`, permissão `incidents.manage`), migração `0018_rjc.sql`:

- **Responsável de cibersegurança e ponto de contacto** (arts. 31.º e 32.º): datas de comunicação à autoridade (`cyber_officer_notified_at`, `contact_point_notified_at`) editáveis em Governação → Pontos de contacto; mudar o responsável limpa a comunicação anterior.
- **Relatório anual** (art. 30.º): um por ano (`rjc_annual_reports`), com estatística trimestral e análise dos incidentes significativos gerada a partir dos incidentes; texto livre para as restantes alíneas; estados RASCUNHO → ASSINADO (só o responsável designado) → SUBMETIDO; texto imutável depois de assinado; exportação em Markdown. Prazo: último dia útil de janeiro (obrigatório para entidades essenciais, a pedido para as importantes).
- **Acordos de partilha de informações** (art. 24.º; DORA art. 45.º): registo com TLP, datas de adesão/retirada e das notificações à autoridade (n.º 6).
- **Lembretes** (worker): responsável/ponto de contacto por designar ou comunicar (mensal), acordos por notificar, relatório anual em janeiro.
- **Art. 44.º** (migração `0019_incident_art44.sql`): a triagem do incidente regista utilizadores afetados, zona afetada, estimativa de recuperação e a data em que a autoridade pediu relatórios semanais (`security_incidents.affected_users`, `geographic_scope`, `recovery_estimate`, `weekly_reports_requested_at`). No perfil PT o pedido gera o prazo do relatório intercalar semanal (n.º 3: 7 dias após o pedido e, depois, após o último intercalar, até ao relatório final); os dados alimentam o relatório anual.
- **Catálogo**: novos requisitos DORA 18.1 e 20.1 e RGPD art. 29; alvos promovidos a FULL (A.8.24, A.8.11, A.8.7, A.8.13, A.8.20, A.8.16); ao fim desta fase o catálogo tem 6 referenciais, 408 requisitos e 1186 mapeamentos.
- **ESLint**: `pnpm lint` (configuração plana em `eslint.config.mjs`, regras recomendadas de `typescript-eslint`).
- **Verificação**: 251 testes (`rjc.e2e`, prazos semanais e regra de fins de semana DORA em `phase5-logic`; o teste IDOR cobre as rotas novas).
- **DORA — fins de semana e feriados** (migração `0020_dora_systemic.sql`, Reg. Delegado (UE) 2025/301, art. 5.º, n.º 5; texto em `docs/dora.md`): a organização declara em Estrutura se é instituição de crédito significativa, contraparte central ou operador de plataforma de negociação (`organizations.dora_no_weekend_derogation`). Para as restantes entidades financeiras, se o incidente ocorrer ou o prazo da notificação inicial/relatório intercalar terminar num fim de semana ou feriado, o prazo passa para as 12h00 do dia útil seguinte (hora de Lisboa; nunca antecipa o prazo normal). O relatório final cujo termo caia num dia não útil passa para o fim do dia útil seguinte (Reg. (CEE, Euratom) n.º 1182/71). Feriados: os nacionais portugueses (`holidaysPT`); feriados de outras jurisdições não são considerados.
- **Não modelado**: registo DORA em xBRL-CSV (falta a especificação ITS) e o envio do aviso de atraso à autoridade, que é feito fora da plataforma.
- **Aviso de atraso (art. 5.º, n.º 4)**: `POST /organizations/:orgId/incidents/:id/delay-notices` (migração 0021, tabela imutável `incident_delay_notices`) regista que a autoridade foi informada do atraso de uma etapa DORA ainda não submetida (motivo, data do aviso, referência externa, submissão prevista). Fica na cronologia, na auditoria e na lista de comunicações; assinala se o aviso foi dado após o prazo.

Também em `docs/`: `iso27001-2022.md` (texto da norma) e os mapeamentos `mapeamento_iso_27001_2022_para_*.md` (RGPD, DORA, SOC 2, QNRCS, NIS2).

### Validação do catálogo contra os mapeamentos ISO 27001

Validados os referenciais e as matrizes (`apps/api/db/catalog`) contra `docs/iso27001-2022.md` e `docs/mapeamento_iso_27001_2022_para_*.md`:

- ISO/IEC 27001:2022: os 93 controlos do Anexo A e as cláusulas 4–10 (incluindo 6.3) coincidem com o texto da norma; não existe cláusula 10.3 (os mapeamentos RGPD/DORA/SOC 2 citam-na por engano).
- Todos os alvos dos mapeamentos existem no catálogo ISO.
- Acrescentados 96 alvos em falta (PARTIAL/RELATED) em SOC 2 (29), NIS2 (19), RGPD (45+) e DORA (3+6), e novos requisitos mapeados (DORA 12.4, 19.1–19.3, 26.2, 28.5; RGPD arts. 6–8, 10, 12, 15–22, 45–49).
- QNRCS: validado contra `docs/mapeamento_iso_iec_27001_2022_qnrcs.md`. O documento usa categorias simplificadas (GR.1–RC.3, capacidades 1.1–5.3) que não coincidem com os códigos oficiais do catálogo (GR.CO, GR.GR, …, RC.CO); a comparação fez-se por correspondência de função (por exemplo GR.1 Contexto ↔ GR.CO, RS.2 Comunicações ↔ RS.NC) e acrescentaram-se 51 alvos em falta (PARTIAL/RELATED), incluindo requisitos que estavam sem mapeamento (GR.SP, RC.PR-2 a 6, ID.GA-9, RS.GI-2, RS.MI-1, RS.AI-2/3). Divergências do documento mantidas fora da matriz: agrupa DE/RS/RC por categorias que o QNRCS oficial não tem (RC.2 «Melhorias» ≈ ID.MC) e associa A.5.5/A.5.6 a «Ambiente de Negócio». Os arts. 18 e 20 do DORA e o art. 29 do RGPD passaram a existir no catálogo; o art. 27 do DORA e o art. 29 do DORA estão cobertos pelos requisitos 26.2 e 28.5.

### Módulo AI (OpenRouter) — análise e geração de políticas (migração 0023)
- **Configuração global** (Plataforma → AI, só `PLATFORM_SUPER_ADMIN`; `GET/PUT /platform/ai`, `GET /platform/ai/models`,
  `POST /platform/ai/test`): ativo, API Key, modelo (lista pública do OpenRouter, com preço e indicação de suporte de
  raciocínio), thinking ligado/desligado, nível de esforço (`minimal`/`low`/`medium`/`high`), máximo de tokens de saída e
  temperatura. A chave é cifrada com AES-256-GCM (a mesma chave de `MFA_KEY_FILE`, `aad = platform-ai`), nunca é devolvida
  (só `hasKey` e os últimos 4 caracteres) e não entra na auditoria. Thinking desligado envia `reasoning.enabled=false`;
  ligado envia `reasoning.effort`.
- **Global para todas as entidades**: depois de configurada e ativa, qualquer entidade pode usar a IA (sem ativação por
  Holding). Os pedidos e a aplicação dos rascunhos ficam na auditoria (`AI_POLICY_ANALYSIS`, `AI_POLICY_DRAFT`,
  `AI_DRAFT_APPLIED`).
- **Assíncrono**: `POST /organizations/:orgId/policies/:id/ai/analyze|draft` cria um `ai_requests` (RLS) em fila e faz
  `pg_notify('ai_requests')`; o **worker** (cadeia própria, para não bloquear os relatórios) chama o OpenRouter, guarda o
  resultado, os tokens e o custo e repõe em fila os pedidos presos há mais de 10 minutos. O frontend faz polling.
  Só quem pode redigir a política usa a IA; um pedido igual em curso devolve 409.
- **Análise**: JSON validado (pontuação de cobertura, lacunas por requisito e gravidade, incoerências, texto sugerido).
  **Geração**: Markdown em pt-PT; `POST …/ai/requests/:rid/apply` cria a versão DRAFT (ou atualiza o rascunho existente)
  com «Gerado com IA»: continua a exigir revisão e aprovação humanas.
- **Geração no editor de versões**: o diálogo «Nova versão»/«Editar» tem o cartão *Gerar texto com IA* (template
  opcional, por omissão o da política, e instruções). Usa `POST …/ai/draft` com `templateId`; quando há template, o
  rascunho usa o prompt dele. O texto gerado entra no editor (não cria versão): o utilizador revê e grava o rascunho.
  Quando um pedido em curso termina, o painel da política atualiza-se sozinho.
- **Dados enviados a terceiros**: texto da política, nome/setor da organização, requisitos dos referenciais escolhidos
  (por omissão, os adotados pela entidade; máx. 400) e instruções do utilizador. O texto da política é delimitado e tratado
  como dados (mitigação de injeção de instruções).

### Políticas: leitura em Markdown e aprovação pelo administrador do Grupo

- **Eliminar política** (`DELETE /organizations/:orgId/policies/:id`, botão no painel da política): só quem pode redigir a política, só políticas da própria entidade e só se nenhuma versão foi aprovada, publicada ou arquivada (409 caso contrário, porque as versões aprovadas são imutáveis por trigger). Fica auditado (`POLICY_DELETE`); as versões, confirmações, adendas, pedidos de IA e ligações a controlos saem por cascata. Para retirar uma política já aprovada ver `docs/operacao.md` («Retirar uma política aprovada»).
- **Quem não pode aprovar** vê «Aguarda aprovação de quem tem essa permissão» nas versões em revisão; para editar uma versão em revisão, devolve-se primeiro a rascunho.

- As versões das políticas, as adendas e os resultados da IA são apresentados com o Markdown renderizado (`components/Markdown.tsx`, `react-markdown` + GFM, sem HTML em bruto), com leitura em ecrã completo; o editor de versões tem um separador «Pré-visualizar».
- `policies.local.approve` passou a `FULL` para o `HOLDING_ADMIN` (aprova, devolve e, com `risks.edit`, publica políticas locais e a SoA), tal como já aprovava e publicava as de grupo.

### Templates de políticas (migração 0024)

- **Catálogo global** `policy_templates` (43 políticas, 9 domínios; seed em `apps/api/db/catalog/policy-templates/templates.json`, importado por `pnpm db:catalog` só quando o código ainda não existe, para nunca apagar edições). Cada template tem nome, domínio, âmbito, pontos a cobrir, controlos por referencial (`policy_template_controls`), prompt de geração, ciclo de revisão e âmbito sugerido. Só o super-admin edita (Plataforma → *Templates de Políticas*, `/platform/policy-templates`).
- **Âmbito e proporcionalidade na geração**: os pedidos com template só enviam os controlos do template dos referenciais em âmbito na entidade (sem referenciais adotados, os da ISO 27001). A todos os rascunhos é acrescentado o bloco «REGRAS DE REDAÇÃO» (`draftRules` em `prompts.ts`): citar só os referenciais em âmbito, proporcionalidade pela dimensão (micro < 10, pequena < 50, média < 250 colaboradores; no máximo 5 a 6 indicadores) e assinalar divergências entre a ficha e o perfil com [A COMPLETAR].
- **Prompt**: variáveis `{{organizacao}}`, `{{perfil}}` (cartão *Perfil da entidade*), `{{ficha}}` (setor, colaboradores, faturação, NIS2, DORA, perfil regulatório), `{{requisitos}}` (controlos do template) e `{{texto_existente}}`.
- **Nova política** (Políticas & Aprovações): *A partir de template* (`POST /organizations/:orgId/policies/from-template`; cria a política, copia os controlos e, se a IA estiver ativa, o worker gera a versão 1.0 em rascunho), *Carregar ficheiro* (`POST …/policies/import`, MD/DOCX/PDF até 10 MB; o PDF só preserva texto) ou *Em branco*.
- **Ligação a controlos**: `policy_controls` (política ↔ requisito do catálogo; `GET|PUT …/policies/:id/controls`). `GET …/controls/:controlId/links` devolve as políticas (incluindo as de grupo herdadas) e as evidências ligadas ao controlo, mostradas no painel do controlo.
- **Perfil da entidade**: `organizations.profile_description` (≤4000), editável em Estrutura Societária (`PUT /organizations/:orgId/profile`, permissão `risks.edit`).

### Logs de IA e resumo de custos (migração 0025)

- **`ai_call_logs`**: uma linha por chamada HTTP ao LLM (worker de políticas e teste de ligação), com sucesso ou erro: empresa e Holding (nomes gravados no momento da chamada), tipo, política/template, quem pediu, provider (campo `provider` do OpenRouter), modelo pedido e usado, thinking e esforço, tokens (entrada, saída, raciocínio), custo, latência, estado HTTP, prompt (`request_messages`), resposta e texto do raciocínio. Sem chaves estrangeiras: é um registo histórico. O histórico de `ai_requests` foi copiado na migração (sem prompt, provider nem raciocínio, que não eram guardados).
- **Privacidade**: o prompt e a resposta contêm texto de políticas e o perfil da entidade; só o `PLATFORM_SUPER_ADMIN` lê (RLS `app_is_super_admin()`), em modo de leitura e só nesta tabela. É uma exceção deliberada à regra de que o super-admin não atua dentro dos tenants. O worker apaga o conteúdo (prompt, resposta, raciocínio) ao fim de 12 meses; os metadados e os custos ficam.
- **Raciocínio**: com o thinking ligado o pedido já não usa `reasoning.exclude`, para que o texto venha na resposta (o custo é o mesmo).
- **API** (`@PlatformAdmin()`): `GET /platform/ai/logs` (filtros e paginação), `GET /platform/ai/logs/:id` (detalhe), `GET /platform/ai/costs?month=YYYY-MM` (totais do mês atual, do anterior e desde 1 de janeiro; custo por empresa e pedidos por dia do mês escolhido; fuso Europe/Lisbon).
- **Web**: Plataforma → AI tem os separadores *Configuração*, *IA Logs* (tabela com filtros e painel de detalhe) e *Resumo Custos* (gráfico circular por empresa, histograma diário e três totais).
- A tabela está excluída do schema gerado (`scripts/postpull.mjs`), porque o schema completo excedia o limite de instanciação de tipos do TypeScript (TS2589); é acedida por SQL.

### Matriz de referenciais e RJC (ajustes de interface)

- **Matriz** (Referenciais → Matriz, vista do pivô): o painel *Implementar uma vez, cumprir muitas* mantém o último requisito sob o rato, para se poder mover o rato para o painel; um requisito fixado com clique tem prioridade. O painel do controlo mostra a descrição do requisito (o DTO de `GET …/compliance` inclui `description` em cada controlo).
- **RJC**: os cartões *Responsável de cibersegurança* e *Ponto de contacto permanente* têm o botão *Designar*/*Alterar*, que abre Formação & Revisão pela Direção → *Pontos de contacto* (`/governance?tab=contacts`), onde se definem (permissão de gestão do SGSI local).

### Cartão «Referenciais de cumprimento»

- **Estrutura Societária**: ao selecionar uma entidade há um cartão com um interruptor por referencial (`PUT /organizations/:orgId/frameworks/:code/active`, `{ active }`, idempotente). Todos os referenciais são opcionais (incluindo a ISO 27001); `MANDATORY_FRAMEWORKS` (`frameworks.service.ts`) está vazio e é o ponto onde se declararia um referencial obrigatório, que a API recusaria retirar e a interface mostraria bloqueado. Só quem tem o escopo `GROUP` de `frameworks.scope` (administrador e CISO do Grupo) liga e desliga; os restantes veem o estado em leitura. Um referencial ligado por quem tem escopo de grupo fica `MANDATORY_GROUP` (a entidade não o retira sozinha). Desligar mantém controlos e histórico.
- O interceptor de auditoria trunca `action` a 50 caracteres (`audit_logs.action` é VARCHAR(50)), para rotas com nomes longos.

## Pontos em aberto desta fase
- Prazos DORA verificados contra o art. 5.º do Reg. Delegado (UE) 2025/301, incluindo a regra de fins de semana e feriados. O destinatário é a autoridade declarada pela entidade (`organizations.dora_authority`: BdP, ASF ou CMVM, migração 0017); sem declaração, mantém-se «Autoridade competente (DORA)». O âmbito de cada autoridade não é validado pela plataforma.
- Análise do risco residual (art. 29.º do DL n.º 125/2025): a periodicidade depende de regulamentação do CNCS e não está modelada.
- Anexo IV do QNRCS (entidades públicas relevantes, Grupos A e B): implementado (migração 0016). A qualificação A/B é declarada em `organizations.qnrcs_public_group`; o catálogo (`db/catalog/public-measures/qnrcs.json`, 18 medidas B e 40 no A, que acumula o B) fica em `public_entity_measures` e a verificação por entidade em `organization_public_measure_checks` (RLS). As linhas do anexo que juntam duas medidas (T.MA/H-PF no B, H.EC/H-PF no A) foram separadas e a segunda `T.PPT` do Grupo A tem o código `T.PPT-2`. Não há mapeamento destas medidas para a ISO 27001 nem ligação a controlos.
- Validação dos mapeamentos QNRCS/DORA → ISO 27001 por um especialista.

## Pontos em aberto
- Destino externo dos backups cifrados (`OFFSITE_REPOSITORY`) e cópia de `mfa.key`/`restic.pass` para um cofre
  fora do servidor.
- DNS de `grc.graus.pt` e, se o servidor ficar acessível da Internet, certificado de uma CA (Let's Encrypt).
- Revisão dos mapeamentos v1.0 (NIS2/SOC 2/RGPD → ISO 27001) por um especialista de conformidade.
- Perfil PT dos prazos NIS2: verificado contra os arts. 41.º a 44.º do DL n.º 125/2025 (`docs/dl125-2025.md`); falta apenas a regulamentação do CNCS.
- Critérios próprios da plataforma **validados pelo cliente (2026-12-07)**: limiares das vagas do plano de remediação,
  pesos do questionário de fornecedores, redução máxima de 60 % do risco residual, pesos do rating externo e dos
  controlos-chave de ransomware e benchmark de demonstração.
