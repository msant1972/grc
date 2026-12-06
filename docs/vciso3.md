# Especificação de Arquitetura e Requisitos: Plataforma GRC & vCISO Multi-Tenant Hierárquica

## 1. Visão Geral do Projeto

Construir uma aplicação web monolítica modular de **GRC (*Governance, Risk, and Compliance*)** e **vCISO (*Virtual CISO*)** focada na análise, implementação, monitorização contínua e auditoria de múltiplos referenciais com mapeamento cruzado: a norma **ISO/IEC 27001:2022**, a diretiva europeia **NIS2 (Diretiva (UE) 2022/2555)**, incluindo a sua transposição portuguesa (**Decreto-Lei n.º 125/2025, de 4 de dezembro** — Regime Jurídico da Cibersegurança — e regulamentação do **CNCS**), os **SOC 2 *Trust Services Criteria*** (AICPA) e o **RGPD (Regulamento (UE) 2016/679)** com a Lei n.º 58/2019.

A plataforma combina:

* **Rigor regulatório e governação conectada** (inspirado no *Formalize*): rastreabilidade de decisões da administração, gestão de políticas e prazos legais de notificação NIS2 e RGPD.

* **Automação estilo vCISO** (inspirado no *Cynomi*): *gap analysis* guiado, planos de remediação priorizados e geração assistida de documentação (SoA, políticas, planos de tratamento de risco).

* **Visibilidade técnica e cadeia de abastecimento** (inspirado no *Risk Cognizance*): avaliação de risco de terceiros (TPRM), recolha automatizada de evidências e acompanhamento contínuo.

* **Reporting executivo e visual:** relatórios agendáveis, biblioteca de KPIs/KRIs e heatmaps do nível de cumprimento por referencial, domínio e entidade.

A aplicação suporta estruturas empresariais complexas, especificamente o modelo **Holding / Grupo Empresarial** (uma entidade-mãe que detém múltiplas subsidiárias/sub-empresas), permitindo governação consolidada no topo e operação isolada nas subsidiárias, além de funcionar para empresas individuais (*single-tenant* padrão).

## 2. Stack Tecnológica e Arquitetura de Servidor (Bare-Metal Ubuntu)

A aplicação será instalada e executada **diretamente no sistema operativo (sem Docker ou contentores)** num único servidor dedicado **Ubuntu Server 24.04 LTS** (preferencial; 22.04 LTS suportado com o repositório oficial PGDG para o PostgreSQL 16, que não consta dos repositórios base dessa versão) com **6 vCPUs/Cores e 8 GB de RAM**.

* **Frontend:** React 18+ (TypeScript), Vite, TailwindCSS, Shadcn/UI, Lucide Icons, TanStack Query (gestão de estado servidor), Zustand (estado global/contexto de tenant ativo) e Apache ECharts / Recharts (visualização de dados e dashboards). O *build* estático será servido diretamente pelo Nginx para poupar memória e CPU.

* **Backend:** Node.js 24 LTS (o Node.js 20 atingiu o fim de vida em 30/04/2026) com NestJS (TypeScript) — escolhido pela arquitetura nativa baseada em módulos, injeção de dependências, Guards e Interceptors ideais para RBAC e multi-tenancy.

* **Gestor de Processos:** **PM2** (configurado com `systemd` para arranque automático) com dois processos: a API em *cluster mode* (2 instâncias) e um processo *worker* dedicado (1 instância, *fork mode*) para tarefas agendadas e assíncronas, aproveitando os 6 cores sem exceder os 8 GB de RAM.

* **Web Server / Reverse Proxy:** **Nginx** nativo (terminação SSL/TLS com Certbot/Let's Encrypt, compressão Gzip/Brotli, *rate limiting*, entrega dos ficheiros estáticos do frontend React e proxy reverso para a API NestJS).

* **Base de Dados:** **PostgreSQL 16+** instalado nativamente via `apt` (com extensões `ltree` para hierarquias organizacionais eficientes e `pgcrypto` para UUIDs, além de `JSONB` para evidências dinâmicas e respostas a questionários).

* **ORM:** Prisma ou Drizzle ORM (com filtros globais de Tenant e definição do contexto de *Row-Level Security* por transação — ver secção 3.2).

* **Background Jobs:** `pg-boss` (filas e agendamentos persistidos no PostgreSQL, com *locking* que garante uma única execução por tarefa) executado exclusivamente no processo *worker*, evitando serviços extra como Redis ou RabbitMQ. Não usar `@nestjs/schedule` nas instâncias da API: em *cluster mode* cada instância executaria os mesmos `@Cron`.

* **Armazenamento de Evidências:** Sistema de ficheiros local seguro (`/opt/vciso-platform/storage/evidence`) fora da raiz pública web, com permissões restritas ao utilizador do serviço Node.js (`vciso`).

### 2.1. Otimização de Recursos (6 Cores / 8 GB RAM)

Para garantir estabilidade sem *Out-Of-Memory (OOM)* num servidor de 8 GB de RAM:

* **Sistema Operativo & Nginx:** ~1.5 GB a 2.0 GB reservados.

* **PostgreSQL 16 (`/etc/postgresql/16/main/postgresql.conf`):**

  * `shared_buffers = 2GB` (25% da RAM total)

  * `effective_cache_size = 5GB`

  * `work_mem = 16MB`

  * `maintenance_work_mem = 512MB`

  * `max_connections = 100`

* **Node.js / PM2:**

  * Executar **3 processos Node** no total: API com **2 instâncias** em *cluster mode* (`instances: 2`) e **1 *worker*** em *fork mode* (`pg-boss`), deixando 3 cores livres para o PostgreSQL, Nginx e tarefas de I/O.

  * Limite de memória por processo Node: `max_memory_restart: '1G'` no `ecosystem.config.cjs` (3 GB máx total).

## 3. Arquitetura Multi-Tenant Hierárquica e RBAC

### 3.1. Estrutura Organizacional em Árvore

A base de dados suporta uma árvore de organizações utilizando a extensão `ltree` do PostgreSQL (ex.: `holding_root.sub_pt.sub_pt_logistica`):

* **Nó Raiz (`HOLDING`):** Entidade-mãe que detém participações e define a governação global do grupo.

* **Nós Intermédios (`SUB_HOLDING` / `SUBSIDIARY`):** Empresas participadas que têm autonomia operacional, mas respondem perante a Holding.

* **Nós Folha (`SUBSIDIARY` / `BUSINESS_UNIT`):** Empresas operacionais onde são avaliados ativos, riscos, controlos técnicos e incidentes locais.

### 3.2. Regras de Herança e Isolamento

1. **Contexto Ativo (*Tenant Switcher*):** O utilizador autenticado envia um cabeçalho HTTP `X-Organization-Id` em cada pedido. Um *Middleware/Guard* valida se o utilizador tem permissão para atuar naquela organização específica ou se possui uma *role* de Holding com alcance descendente sobre ela.

2. **Isolamento Horizontal Estrito:** Uma sub-empresa **A** nunca pode visualizar dados, riscos, incidentes ou utilizadores da sub-empresa **B** (irmã), nem dados internos exclusivos da Holding.

3. **Herança Vertical (*Top-Down Cascading*):** Políticas globais, templates e controlos criados ao nível da `HOLDING` com `scope = 'MANDATORY_GROUP'` são propagados automaticamente para todas as subsidiárias, permitindo adendas locais sem alterar a definição base do grupo.

4. **Consolidação (*Bottom-Up Roll-up*):** Os *dashboards* da Holding agregam métricas de conformidade (% por referencial em âmbito: ISO 27001, NIS2, SOC 2, RGPD), riscos críticos e incidentes ativos de todas as sub-empresas descendentes.

5. **Segunda Barreira na Base de Dados (*Row-Level Security*):** Além do Guard aplicacional, todas as tabelas com `organization_id` têm RLS ativa (`ENABLE` + `FORCE ROW LEVEL SECURITY`). Em cada pedido, a API abre uma transação e executa `SELECT set_config('app.user_id', …, true)`, `set_config('app.org_ids', …, true)` com a lista de organizações autorizadas calculada pelo Guard e `set_config('app.ancestor_org_ids', …, true)` com as ascendentes da organização ativa (valores locais à transação, seguros com *connection pooling*). As políticas RLS filtram por `organization_id = ANY (current_setting('app.org_ids')::uuid[])` e uma política adicional de leitura (`app.ancestor_org_ids`) expõe às descendentes as linhas de ascendentes marcadas como partilhadas (`policies.scope = 'MANDATORY_GROUP'`/`'RECOMMENDED_GROUP'`, `vendors.is_group_shared = true`). A aplicação liga-se com um *role* `vciso_app` que não é dono das tabelas nem tem `BYPASSRLS`; as *migrations* correm com um *role* distinto (`vciso_owner`). O catálogo normativo (`frameworks`, `framework_controls`, `control_mappings`) é global e fica fora da RLS.

### 3.3. Definição dos Papéis (RBAC Hierárquico)

Cada atribuição (`UserOrganizationRole`) liga um `user_id` a um `organization_id` com um `role` e a flag `inherit_to_children` (booleano):

| Papel (Role) | Âmbito Típico | Propagação | Descrição e Responsabilidades |
| :--- | :--- | :--- | :--- |
| **`PLATFORM_SUPER_ADMIN`** | Global (Sistema) | Global | Gestão técnica da instância, criação de novas Holdings e manutenção do catálogo base de normas. Representado por `users.is_super_admin` (não por `UserOrganizationRole`). |
| **`HOLDING_ADMIN`** | Holding | Descendente (`true`) | Administração total da Holding e de todas as sub-empresas (utilizadores, estrutura societária, configurações). |
| **`HOLDING_CISO`** | Holding | Descendente (`true`) | Define políticas de grupo, mapeamentos normativos, aprova tratamentos de risco transversais e acede à consolidação total. |
| **`HOLDING_BOARD_MEMBER`** | Holding | Descendente (`true`) | Acesso aos dashboards executivos consolidados, revisão de KPIs/KRIs e aprovação formal (com *timestamp* imutável) de políticas de grupo (Art. 20.º NIS2). |
| **`HOLDING_AUDITOR`** | Holding | Descendente (`true`) | Acesso de **leitura integral** (evidências, SoA e logs) em toda a árvore da Holding para auditorias internas ou de grupo. |
| **`SUBSIDIARY_ADMIN`** | Sub-empresa | Local ou Sub-árvore | Gere utilizadores, configurações e estrutura interna apenas da sua sub-empresa. Sem visibilidade sobre empresas irmãs ou Holding. |
| **`SUBSIDIARY_CISO`** | Sub-empresa | Local (`false`) | Gere riscos, ativos, SoA, planos de remediação, fornecedores e incidentes da sua sub-empresa. |
| **`ENTITY_BOARD_MEMBER`** | Sub-empresa | Local (`false`) | Aprova a SoA, políticas locais e planos de tratamento de risco da sua entidade legal (responsabilização legal direta na NIS2). |
| **`CONTROL_OWNER`** | Sub-empresa / Holding | Local (`false`) | Responsável operacional por implementar controlos atribuídos, submeter evidências e executar tarefas de remediação. |
| **`INCIDENT_RESPONDER`** | Sub-empresa / Holding | Local (`false`) | Regista, classifica e gere o ciclo de vida de incidentes de segurança e notificações NIS2 na entidade atribuída. |
| **`DPO`** | Sub-empresa / Holding | Local ou Descendente | Encarregado da proteção de dados (RGPD Art. 37.º a 39.º): gere RoPA, DPIA e pedidos de titulares, emite pareceres e acompanha violações de dados pessoais. Pode ser designado ao nível do grupo. |
| **`ENTITY_AUDITOR`** | Sub-empresa | Local (`false`) | Acesso de **leitura** estritamente limitado à sub-empresa atribuída (para auditores externos de certificação ISO 27001 ou inspeções). |

### 3.4. Matriz de Permissões por Módulo

O `PLATFORM_SUPER_ADMIN` não consta da matriz por não atuar dentro dos tenants.

| Funcionalidade / Ação | `HOLDING_ADMIN` | `HOLDING_CISO` | `HOLDING_BOARD_MEMBER` | `HOLDING_AUDITOR` | `SUBSIDIARY_ADMIN` | `SUBSIDIARY_CISO` | `ENTITY_BOARD_MEMBER` | `CONTROL_OWNER` | `INCIDENT_RESPONDER` | `DPO` | `ENTITY_AUDITOR` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| Criar/Editar Sub-empresas | Sim | Não | Não | Não | Apenas filhas | Não | Não | Não | Não | Não | Não |
| Gerir Utilizadores e RBAC | Grupo | Não | Não | Não | Local | Não | Não | Não | Não | Não | Não |
| Gerir Âmbito de Referenciais | Grupo | Grupo | Leitura | Leitura | Leitura | Local | Leitura | Não | Não | Leitura | Leitura |
| Aprovar Políticas de Grupo | Não | Sim | Sim | Leitura | Não | Não | Não | Não | Não | Não | Não |
| Publicar Políticas de Grupo (já aprovadas) | Sim | Sim | Não | Leitura | Não | Não | Não | Não | Não | Não | Não |
| Aprovar Políticas / SoA Locais | Não | Sim | Leitura | Leitura | Não | Sim | Sim | Não | Não | Não | Leitura |
| Editar Riscos e Ativos Locais | Sim | Sim | Leitura | Leitura | Sim | Sim | Leitura | Atribuídos | Leitura | Leitura | Leitura |
| Aprovar Exceções | Não | Grupo | Leitura | Leitura | Não | Local | Leitura | Pedir | Não | Não | Leitura |
| Submeter Evidências | Sim | Sim | Não | Leitura | Sim | Sim | Não | Sim | Não | Sim | Leitura |
| Gerir Testes de Controlos e Auditorias | Não | Grupo | Leitura | Grupo | Não | Local | Leitura | Atribuídos | Não | Leitura | Local |
| Gerir Incidentes NIS2 | Grupo | Grupo | Leitura | Leitura | Local | Local | Leitura | Reportar | Local | Leitura | Leitura |
| Gerir Violações de Dados (RGPD) | Grupo | Grupo | Leitura | Leitura | Local | Local | Leitura | Reportar | Local | Sim | Leitura |
| Gerir Privacidade (RoPA, DPIA, Pedidos de Titulares) | Não | Leitura | Leitura | Leitura | Não | Leitura | Leitura | Não | Não | Sim | Leitura |
| Ver Dashboard Consolidado e Heatmaps de Grupo | Sim | Sim | Sim | Sim | Apenas sub-árvore | Não | Não | Não | Não | Apenas sub-árvore | Não |
| Gerir Superfície de Ataque (ativos, problemas) | Grupo | Grupo | Leitura | Leitura | Local | Local | Leitura | Atribuídos | Local | Não | Leitura |
| Gerir Quantificação Financeira do Risco | Não | Grupo | Leitura | Leitura | Não | Local | Leitura | Não | Não | Não | Leitura |
| Ver Heatmaps da Entidade | Sim | Sim | Sim | Sim | Sim | Sim | Sim | Leitura | Não | Sim | Sim |
| Gerir e Agendar Relatórios | Grupo | Grupo | Não | Grupo | Local | Local | Não | Não | Não | Local | Local |
| Exportar Pacote de Auditoria | Grupo | Grupo | Não | Grupo | Local | Local | Não | Não | Não | Não | Local |

*Grupo* = toda a sub-árvore da Holding; *Local* = apenas a entidade atribuída; *Atribuídos* = apenas registos de que o utilizador é responsável; *Pedir* = pode submeter pedidos de exceção. Os relatórios recebidos por agendamento respeitam sempre o papel do destinatário.

## 4. Especificação Detalhada dos Módulos Funcionais

Todos os módulos operam dentro do monólito NestJS sob o prefixo `/api/v1`, dentro de `/apps/api/src/modules/`.

### 4.1. `frameworks` — Motor Multi-Referencial e Mapeamento Cruzado (ISO 27001, NIS2, SOC 2, RGPD)

* **Catálogo Base Pré-carregado (*Seed*):**

  * **ISO/IEC 27001:2022** (incluindo a Emenda 1:2024, que acrescenta a consideração das alterações climáticas às cláusulas 4.1 e 4.2): Cláusulas obrigatórias do SGSI (4.1 a 10.2) e os **93 controlos do Anexo A** (`A.5` Organizacionais [37], `A.6` Pessoas [8], `A.7` Físicos [14], `A.8` Tecnológicos [34]). É o **referencial pivô** (`frameworks.is_pivot = true`): os controlos implementados pelas entidades são, por omissão, os do Anexo A.

  * **Diretiva (UE) 2022/2555 (NIS2):** Obrigações de governação (Art. 20.º), medidas de gestão de riscos de cibersegurança (Art. 21.º, n.º 2, alíneas *a* a *j*) e obrigações de notificação de incidentes (Art. 23.º).

  * **SOC 2 (AICPA *Trust Services Criteria* 2017, com os *points of focus* revistos em 2022):** Critérios comuns de Segurança `CC1`–`CC9` (ambiente de controlo, comunicação e informação, avaliação de risco, monitorização, atividades de controlo, acessos lógicos e físicos, operações de sistemas, gestão de alterações, mitigação de risco) e critérios adicionais por categoria: Disponibilidade (`A1`), Confidencialidade (`C1`), Integridade do Processamento (`PI1`) e Privacidade (`P1`–`P8`). A categoria Segurança é sempre incluída; as restantes são escolhidas por entidade em `organization_frameworks.soc2_categories`. A plataforma suporta a preparação (*readiness*) e a recolha de evidências; o relatório SOC 2 é emitido por um auditor independente (CPA).

  * **RGPD (Regulamento (UE) 2016/679) e Lei n.º 58/2019 (execução nacional):** Princípios e licitude (Art. 5.º a 10.º), transparência e direitos dos titulares (Art. 12.º a 22.º), responsabilidade e proteção desde a conceção (Art. 24.º e 25.º), subcontratantes (Art. 28.º), registo das atividades de tratamento (Art. 30.º), segurança do tratamento (Art. 32.º), violações de dados (Art. 33.º e 34.º), AIPD/DPIA e consulta prévia (Art. 35.º e 36.º), encarregado da proteção de dados (Art. 37.º a 39.º) e transferências internacionais (Art. 44.º a 49.º). A autoridade de controlo em Portugal é a **CNPD**.

  * Arquitetura extensível para importação futura de novos referenciais (DORA, ISO 22301, ISO/IEC 27701, Regulamento de Execução (UE) 2024/2690 e medidas mínimas do Regulamento do CNCS / Quadro Nacional de Referência para a Cibersegurança) via JSON.

* **Âmbito de Referenciais por Entidade (`organization_frameworks`):** Cada entidade ativa os referenciais que lhe são aplicáveis, com declaração de âmbito, meta de cumprimento (ex.: `85%`), data-alvo e estado de certificação/atestação (`READINESS`, `AUDIT_SCHEDULED`, `CERTIFIED`, `ATTESTED`, `EXPIRED`). A NIS2 é ativada automaticamente quando o enquadramento devolve `ESSENTIAL` ou `IMPORTANT`; o RGPD é ativado por omissão em todas as entidades que tratem dados pessoais. A Holding pode impor um referencial ao grupo (`MANDATORY_GROUP`).

* **Modelo de Mapeamento (*Hub-and-Spoke*):** Cada requisito de NIS2, SOC 2 e RGPD é mapeado para os controlos ISO do pivô (`control_mappings`, origem = requisito, destino = controlo ISO). Assim, um controlo implementado uma vez conta para todos os referenciais que o mapeiam ("*implementar uma vez, cumprir muitas*"). Os requisitos sem equivalente no Anexo A (ex.: prazos de notificação NIS2, pedidos de titulares RGPD, critérios de Privacidade SOC 2) são instanciados diretamente em `organization_controls` como controlos do próprio referencial.

* **Versionamento do Mapeamento:** Cada mapeamento pertence a uma versão (`control_mappings.mapping_version`); só uma versão está ativa por referencial e os *snapshots* de cumprimento indicam a versão usada no cálculo.

* **Regras de Negócio e Fórmulas de Cálculo:**

  * **Pesos de Mapeamento (`mapping_strength`):** `FULL` (`1.0`), `PARTIAL` (`0.5`), `RELATED` (`0.25`).

  * **Pontuação por Estado (`StatusScore`):**

    * `IMPLEMENTED` (com $\ge 1$ evidência válida e não expirada) = `100%`

    * `NEEDS_REVIEW` = `50%` (controlo declarado implementado sem evidência válida; um controlo `IMPLEMENTED` cuja última evidência expire, ou cujo último teste de eficácia operacional falhe, é degradado automaticamente para este estado, e um controlo marcado `IMPLEMENTED` sem evidência é gravado como `NEEDS_REVIEW`)

    * `IN_PROGRESS` = `25%`

    * `NOT_STARTED` = `0%`

    * `is_applicable = false` (aprovado na SoA) = Excluído do denominador.

  * **Cálculo de Conformidade Cruzada (qualquer referencial $F$):**

    $$
    \text{Score}(\text{Req}_{F}) = \frac{\sum (\text{StatusScore}(\text{Controlo}) \times \text{PesoMapeamento})}{\sum \text{PesoMapeamento}}
    $$

    em que a soma percorre os controlos ISO mapeados para o requisito e, quando existe, o controlo próprio do requisito (peso `1.0`). A pontuação de um domínio é a média dos seus requisitos ponderada por `regulatory_weight`; a do referencial é a média dos domínios.

  * **Cobertura entre Referenciais:** $\text{Cobertura}(F_1 \rightarrow F_2)$ = percentagem dos requisitos de $F_2$ com pelo menos um mapeamento `FULL` ou `PARTIAL` para controlos já `IMPLEMENTED` no âmbito de $F_1$ (usada no heatmap de comparação da secção 4.11).

  * **Consolidação na Holding (*Roll-up*):** Média ponderada das sub-empresas ativas no âmbito de cada referencial, filtrável por `ESSENTIAL` vs. `IMPORTANT` (NIS2) e por estado de certificação.

* **Endpoints Principais:**

  * `GET /frameworks` e `GET /frameworks/:code/controls`

  * `GET /frameworks/:code/mappings?target=ISO27001_2022&version=` (mapeamentos ativos ou de uma versão)

  * `CRUD /organizations/:orgId/frameworks` (âmbito de referenciais da entidade)

  * `GET /organizations/:orgId/compliance?framework=` (devolve pontuação global, por domínio e por requisito)

  * `PATCH /organizations/:orgId/controls/:controlId` (atualiza estado e dispara evento `control.status_updated`)

  * `POST /organizations/:orgId/controls/cascade` (`HOLDING_CISO` — propaga controlos `MANDATORY_GROUP`)

* **Interface (React):** Matriz de rastreabilidade cruzada interativa lado-a-lado (requisitos de qualquer referencial vs. Controlos ISO 27001) com seletor de referencial, barras de progresso em tempo real e filtro rápido `Gaps Only`.

### 4.2. `assessments` — Gap Analysis, Diagnóstico vCISO & BIA

* **Motor de Classificação NIS2 (Art. 2.º e Art. 3.º):**

  * Calcula automaticamente se cada entidade da Holding é `ESSENTIAL`, `IMPORTANT` ou `OUT_OF_SCOPE` cruzando o setor (Anexo I vs. Anexo II), número de colaboradores e volume de negócios/balanço (limiares da Recomendação 2003/361/CE), incluindo as entidades abrangidas independentemente da dimensão (Art. 2.º, n.º 2: prestadores de serviços de confiança, registos de TLD e prestadores de serviços DNS, entre outros) e as regras específicas de qualificação (prestadores qualificados de serviços de confiança, registos de TLD e DNS são essenciais; redes/serviços públicos de comunicações eletrónicas são essenciais apenas a partir de média empresa).

  * **Efeito de Grupo:** Os dados de efetivos e financeiros incluem, nos termos da Recomendação 2003/361/CE, os das empresas parceiras e associadas — numa Holding, uma subsidiária pequena pode ficar abrangida pela dimensão do grupo. O motor usa os dados consolidados da árvore e permite registar a justificação de exceções (grau de independência, considerando 16 da NIS2).

  * Cada execução do enquadramento é gravada como versão imutável em `nis2_scoping_assessments` (dados de entrada, resultado, fundamentação e decisor); `organizations.nis2_classification` reflete a versão mais recente. A qualificação formal é a notificada pela autoridade competente (CNCS), que a plataforma regista quando recebida.

* **Diagnóstico de Maturidade (vCISO) e Priorização:**

  * Avaliação baseada na escala CMMI (`0` a `5`) por controlo, para um referencial escolhido (`maturity_assessments.framework_id`). Os controlos ISO avaliados num diagnóstico reaproveitam-se nos restantes referenciais através do mapeamento.

  * **Questionário Guiado:** Perguntas em linguagem de negócio por domínio, com respostas que pré-preenchem o estado dos controlos e sinalizam evidências esperadas.

  * Algoritmo de priorização para gerar o **Plano de Remediação**:

    $$
    \text{PriorityScore} = (W_{\text{reg}} \times 0.40) + (W_{\text{risco}} \times 0.35) + \left(\frac{\text{MaturidadeAlvo} - \text{MaturidadeAtual}}{5} \times 100 \times 0.25\right)
    $$

    Todas as parcelas estão na escala `0–100`: $W_{\text{reg}}$ = `framework_controls.regulatory_weight`; $W_{\text{risco}}$ = maior risco residual (ou inerente, se ainda não avaliado) associado ao controlo via `risk_control_links`, normalizado como $\frac{\text{Risco}}{25} \times 100$ (`0` se não houver riscos ligados).

  * Agrupamento automático das tarefas geradas em 3 vagas: **Vaga 1 (0–30 dias: Quick Wins & Governação)**, **Vaga 2 (31–90 dias: Controlos Técnicos Core)** e **Vaga 3 (91–180 dias: Maturidade e Auditoria)**.

* **Análise de Impacto no Negócio (BIA — ISO 22301 / NIS2 Art. 21.º(2)(c)):**

  * Avaliação de processos críticos nas dimensões Financeira, Operacional, Regulatória e Reputacional (escala `1–5`) nas janelas `1h`, `4h`, `24h`, `72h`, `7d`.

  * Define automaticamente o **MTPD** (*Maximum Tolerable Period of Disruption*) quando qualquer dimensão atinge nível `4` e sugere $\text{RTO} = 0.75 \times \text{MTPD}$.

* **Endpoints Principais:**

  * `POST /organizations/:orgId/nis2-scoping`

  * `POST /organizations/:orgId/assessments` e `POST /organizations/:orgId/assessments/:id/generate-roadmap`

  * `GET /organizations/:orgId/remediation-tasks`

  * `CRUD /organizations/:orgId/bia/processes`

### 4.3. `risks` — Gestão de Riscos e Declaração de Aplicabilidade (SoA)

* **Avaliação de Ativos e Matriz de Risco (5x5):**

  * Ativos classificados pela Tríade CIA ($C, I, A \in [1..5]$), com $\text{CriticidadeAtivo} = \max(C, I, A)$.

  * $\text{RiscoInerente} = \text{Probabilidade} \times \text{Impacto}$ (`1–4` Baixo, `5–9` Médio, `10–16` Alto, `17–25` Crítico).

  * **Apetite ao Risco do Grupo:** Definido pela Holding (ex.: limite `9`). A aceitação dos riscos residuais é feita pelo responsável do risco (`risks.owner_user_id`, ISO/IEC 27001:2022, 6.1.3 f)); riscos residuais acima do limite exigem plano de mitigação ou aceitação formal excecional, adicionalmente aprovada pelo `HOLDING_CISO`.

* **Quantificação Financeira do Risco (`risk_quantifications`):** Para riscos e cenários selecionados (ex.: ransomware, indisponibilidade de um processo crítico, violação de dados), estimativa da perda em euros com valores mínimo, mais provável e máximo (distribuição PERT, simulação Monte Carlo de 10 000 iterações no *worker*, com P10/P50/P90):

  * **Perda por interrupção:** $\frac{\text{VolumeNegócios}}{365} \times \text{\%ReceitaDependente} \times \text{DiasIndisponibilidade}$, com dias mínimos = RTO, mais prováveis = MTPD e máximos = $2 \times$ MTPD, a partir da BIA. Mostra também a perda diária de receita.

  * **Custos de resposta e recuperação, perda reputacional** (estimativas mín./prov./máx. introduzidas pelo utilizador) e **coimas regulatórias potenciais** (limites máximos da NIS2 — até 10 M€ ou 2% do volume de negócios mundial para entidades essenciais e até 7 M€ ou 1,4% para importantes — e do RGPD — até 20 M€ ou 4%), mostradas como teto, nunca somadas ao valor mais provável.

  * Os pressupostos ficam gravados com o resultado e são visíveis no componente C8.

* **Índice de Suscetibilidade a Ransomware:** Percentagem `0–100` calculada a partir do estado dos controlos mais relevantes (cópias de segurança A.8.13, autenticação forte A.8.5, gestão de vulnerabilidades A.8.8, proteção contra *malware* A.8.7, segmentação de redes A.8.22, sensibilização A.6.3, gestão de acessos privilegiados A.8.2) e dos problemas externos críticos em aberto. A comparação com a média do setor (C9) usa a tabela `industry_benchmarks`, alimentada apenas com fontes publicadas e identificadas (fonte e ano visíveis no componente).

* **Exceções a Controlos e Políticas (`control_exceptions`):** Pedido formal de exceção temporária com justificação, controlos compensatórios, risco associado e data de expiração obrigatória (máx. 12 meses). Aprovação por `SUBSIDIARY_CISO` (ou `HOLDING_CISO` para controlos `MANDATORY_GROUP`); ao expirar, o *worker* reabre o controlo e notifica o responsável.

* **Gerador Dinâmico de SoA (Statement of Applicability):**

  * Lista obrigatoriamente os **93 controlos** do Anexo A da ISO 27001:2022.

  * Para cada controlo regista a justificação de inclusão ou de exclusão e o estado de implementação (ISO/IEC 27001:2022, 6.1.3 d)). Exclusões (`is_applicable = false`) exigem justificação detalhada ($\ge 20$ caracteres) e são bloqueadas se contrariarem requisitos legais obrigatórios da NIS2.

  * Emissão de versões congeladas e imutáveis (`soa_snapshots`) com hash SHA-256 e exportação em PDF/CSV.

* **Endpoints Principais:**

  * `CRUD /organizations/:orgId/assets` e `CRUD /organizations/:orgId/risks`

  * `POST /organizations/:orgId/risks/:riskId/accept`

  * `CRUD /organizations/:orgId/risk-quantifications` e `POST /organizations/:orgId/risk-quantifications/:id/simulate`

  * `CRUD /organizations/:orgId/exceptions` e `POST /organizations/:orgId/exceptions/:id/approve`

  * `GET /organizations/:orgId/soa`, `POST /organizations/:orgId/soa/publish` e `GET /organizations/:orgId/soa/:snapshotId/export`

* **Interface (React):** Mapa de calor interativo (*Heatmap 5x5*) clicável alternando entre Risco Inerente e Risco Residual.

### 4.4. `governance` — Governação, Políticas e Responsabilização da Administração

* **Ciclo de Vida e Assinatura Executiva (NIS2 Art. 20.º):**

  * Máquina de estados: `DRAFT` $\rightarrow$ `IN_REVIEW` $\rightarrow$ `APPROVED` $\rightarrow$ `PUBLISHED` $\rightarrow$ `ARCHIVED`.

  * A aprovação por `HOLDING_CISO`, `HOLDING_BOARD_MEMBER`, `SUBSIDIARY_CISO` ou `ENTITY_BOARD_MEMBER` calcula o `SHA-256` do conteúdo, grava `user_id`, `timestamp` UTC e `IP`, tornando aquela versão imutável (garantido por *trigger* na base de dados: após `APPROVED` apenas a transição de `status` para `PUBLISHED`/`ARCHIVED` é permitida). A aprovação exige reautenticação com MFA no momento da assinatura.

* **Propagação Holding $\rightarrow$ Sub-empresas:**

  * Políticas com `scope = 'MANDATORY_GROUP'` são herdadas automaticamente pelas subsidiárias, que podem anexar uma **Adenda Local** (tabela `policy_local_addenda`, uma por subsidiária e versão da política de grupo) sem alterar o texto base. A adenda segue o mesmo ciclo de aprovação local (`SUBSIDIARY_CISO` / `ENTITY_BOARD_MEMBER`).

* **Responsável de Cibersegurança e Ponto de Contacto Permanente:** Cada entidade abrangida regista o responsável de cibersegurança e o ponto de contacto permanente (24/7) exigidos pelo Decreto-Lei n.º 125/2025 e comunicados ao CNCS (`organizations.cyber_officer_user_id`, `organizations.contact_point`).

* **Campanhas de Leitura, Formação e Sensibilização:**

  * Rastreio individual de tomada de conhecimento de políticas e registo de formações (`training_records`): formação obrigatória dos membros dos órgãos de direção (NIS2 Art. 20.º, n.º 2) e sensibilização de todos os colaboradores (ISO/IEC 27001:2022 A.6.3; NIS2 Art. 21.º, n.º 2, alínea g); SOC 2 CC2.2), com validade, renovação automática de campanhas e taxa de conclusão por entidade.

* **Revisão pela Direção e Objetivos de Segurança (ISO/IEC 27001:2022, 9.3 e 6.2):**

  * Agenda pré-preenchida com as entradas obrigatórias da cláusula 9.3.2 (estado das ações anteriores, alterações internas e externas, desempenho do SGSI, resultados de auditorias, riscos e oportunidades), gerada a partir dos dados da plataforma; registo das decisões (9.3.3) e da ata como evidência.

  * Objetivos de segurança mensuráveis (`security_objectives`) ligados a KPIs da biblioteca de reporting, com responsável, meta e prazo.

* **Endpoints Principais:**

  * `CRUD /organizations/:orgId/policies`

  * `POST /organizations/:orgId/policies/:policyId/versions/:versionId/approve`

  * `PUT /organizations/:orgId/policies/:policyId/versions/:versionId/local-addendum`

  * `POST /organizations/:orgId/policies/:policyId/acknowledgments/campaign`

  * `POST /organizations/:orgId/policies/versions/:versionId/acknowledge`

  * `CRUD /organizations/:orgId/training-records` e `CRUD /organizations/:orgId/management-reviews`

  * `CRUD /organizations/:orgId/objectives`

### 4.5. `incidents` — Gestão e Notificação de Incidentes NIS2

* **Triagem de Significância (NIS2 Art. 23.º, n.º 3):**

  * Avaliação dos 3 critérios do Art. 23.º, n.º 3, cada um verificado se o incidente **causou ou é suscetível de causar** o efeito: (a) perturbação operacional grave dos serviços, (b) perdas financeiras para a entidade, (c) danos materiais ou imateriais consideráveis a outras pessoas singulares ou coletivas. Se $\ge 1$ critério for `true`, ativa `is_nis2_significant = true`. Para as entidades abrangidas pelo Regulamento de Execução (UE) 2024/2690 (DNS, TLD, *cloud*, centros de dados, CDN, serviços geridos e de segurança geridos, mercados em linha, motores de pesquisa, redes sociais e serviços de confiança), aplicam-se os limiares quantitativos desse regulamento. Os prazos só são ativados se a organização estiver classificada como `ESSENTIAL` ou `IMPORTANT`.

* **Temporizadores Legais Automáticos (SLAs NIS2 Art. 23.º, n.º 4):** contados a partir de `aware_at` (momento em que a entidade tomou conhecimento do incidente significativo, que pode ser posterior a `detected_at`).

  1. **Alerta Precoce (*Early Warning*):** `aware_at + 24 horas`, obrigatório para todo o incidente significativo. O alerta indica, se for caso disso, se há suspeita de que o incidente foi causado por atos ilícitos ou maliciosos e se pode ter impacto transfronteiriço — estes elementos são conteúdo do alerta, não condição para o enviar.

  2. **Notificação de Incidente:** `aware_at + 72 horas` (atualização do alerta precoce, avaliação inicial de gravidade e impacto e, se disponíveis, IoCs). Para prestadores de serviços de confiança: `aware_at + 24 horas`.

  3. **Relatório Intercalar:** a pedido do CSIRT/autoridade competente, sem prazo fixo (registado quando solicitado).

  4. **Relatório Final:** `notification_submitted_at + 1 mês` (descrição pormenorizada, gravidade e impacto, tipo de ameaça ou causa raiz provável, medidas de mitigação aplicadas e em curso, impacto transfronteiriço). Se o incidente estiver em curso nessa data, é submetido um **Relatório de Progresso** e o relatório final segue no prazo de 1 mês após a conclusão do tratamento.

  * **Perfil Nacional Configurável:** Os prazos são parametrizados por jurisdição (`regulatory_profile`). O perfil `PT` (Decreto-Lei n.º 125/2025) acrescenta a comunicação do fim do impacto significativo (`+ 24 horas` após o fim do impacto) e conta o relatório final em 30 dias úteis após essa comunicação; se o incidente for resolvido nas 2 horas seguintes à deteção, basta a comunicação do fim do impacto. As submissões em Portugal são feitas na plataforma eletrónica do CNCS. *Os prazos do perfil `PT` devem ser confirmados contra o texto publicado no Diário da República e o Regulamento do CNCS antes de entrar em produção.*

* **Violações de Dados Pessoais (RGPD Art. 33.º e 34.º):** O mesmo incidente pode ativar prazos NIS2 e RGPD em paralelo. Se `is_personal_data_breach = true`, a triagem avalia o risco para os titulares (`gdpr_risk_level`): salvo se for improvável que resulte em risco, notifica-se a CNPD em `aware_at + 72 horas` (`SA_NOTIFICATION`, com justificação obrigatória se tardia e informação complementar por fases — `SA_SUPPLEMENT`); se o risco for elevado, comunica-se aos titulares sem demora injustificada (`DATA_SUBJECT_COMMUNICATION`). Todas as violações, notificadas ou não, ficam no registo interno exigido pelo Art. 33.º, n.º 5. Se a entidade atuar como subcontratante, o prazo é "sem demora injustificada" para o responsável pelo tratamento. O `DPO` é notificado automaticamente.

* **Escalonamento para a Holding:** Incidentes `CRITICAL` ou `is_nis2_significant = true` geram alerta imediato no painel do `HOLDING_CISO` e `HOLDING_ADMIN`.

* **Endpoints Principais:**

  * `POST /organizations/:orgId/incidents` e `PATCH /organizations/:orgId/incidents/:id/triage`

  * `POST /organizations/:orgId/incidents/:id/submissions/:stage` (`EARLY_WARNING`, `NOTIFICATION`, `INTERMEDIATE_REPORT`, `PROGRESS_REPORT`, `END_OF_IMPACT`, `FINAL_REPORT`; registadas em `incident_submissions`)

  * `GET /organizations/:orgId/incidents/:id/regulatory-dossier` (exporta minuta JSON/PDF pronta para o CSIRT nacional / CNCS)

* **Interface (React):** Sala de crise com um contador por prazo ativo (NIS2 e RGPD lado a lado) e contadores decrescentes ao segundo (`HH:MM:SS`) codificado por cores (Verde $> 12\text{h}$, Amarelo $< 12\text{h}$, Vermelho $< 3\text{h}$).

### 4.6. `vendors` — Risco de Terceiros e Cadeia de Abastecimento (TPRM)

* **Classificação de Criticidade (Tiering):**

  * Calculada com base no Acesso a Dados Sensíveis (`1–5`), Dependência Operacional / Processo BIA (`1–5`) e Acesso Direto à Rede (`1–5`): `TIER_1_CRITICAL` (revisão 6 meses), `TIER_2_HIGH` (anual), `TIER_3_STANDARD` (bienal).

* **Partilha de Fornecedores do Grupo:**

  * Fornecedores transversais (`is_group_shared = true`) geridos pela Holding são visíveis nas subsidiárias com a respetiva avaliação e certificações (ISO 27001, SOC 2), evitando duplicação de esforço.

* **Checklist Contratual NIS2 (Art. 21.º(2)(d)):**

  * Verificação obrigatória para `TIER_1` e `TIER_2`: cláusula de notificação de incidentes com prazo compatível com o alerta precoce de 24h (por omissão $\le 12\text{h}$, configurável — o prazo contratual não é fixado pela NIS2), direito de auditoria, requisitos de encriptação e controlo de subcontratantes (*4th parties*).

* **Relatórios de Garantia dos Fornecedores:** Registo e revisão dos relatórios SOC 2 / certificados ISO 27001 dos fornecedores (período coberto, opinião, exceções relevantes, controlos complementares da entidade utilizadora — CUEC — que a própria organização tem de implementar, ligados a `organization_controls`), com alerta de expiração.

* **Subcontratantes RGPD (Art. 28.º):** Fornecedores que tratam dados pessoais são ligados às atividades de tratamento (`processing_activity_vendors`) com estado do acordo de tratamento de dados (DPA) e das transferências internacionais.

* **Endpoints Principais:**

  * `CRUD /organizations/:orgId/vendors`

  * `POST /organizations/:orgId/vendors/:vendorId/assessments` (submissão de questionários de segurança)

### 4.7. `evidence` — Cofre de Evidências e Conectores Automatizados

* **Armazenamento Seguro e Integridade:**

  * Ficheiros gravados fora do *webroot* em `/opt/vciso-platform/storage/evidence/{org_id}/{YYYY}/{MM}/{uuid}.{ext}` (máx. `50 MB`), com validação por *magic bytes* e cálculo imediato de `sha256_hash`.

* **Validade Temporal (*Freshness*):**

  * Tarefa agendada diária (agendamento `pg-boss` executado no processo *worker*) alerta 15 dias antes da expiração (`valid_until`). Quando expirada, marca a evidência como `EXPIRED` e degrada o controlo associado para `NEEDS_REVIEW`.

* **Conectores Automatizados (Webhooks):**

  * Tokens dedicados por controlo (`evidence_collectors`) permitem que sistemas externos (Entra ID, AWS, *scanners* de vulnerabilidades) enviem provas técnicas JSON via webhook, renovando automaticamente a evidência.

* **Endpoints Principais:**

  * `POST /organizations/:orgId/evidences/upload`

  * `GET /organizations/:orgId/evidences/:id/download` (download autenticado via *stream*)

  * `POST /integrations/webhooks/evidence` (autenticado via `Bearer <collector_token>`)

### 4.8. `audit` — Trilho de Auditoria Imutável, Auditorias, Atestações e Testes de Controlos

* **Imutabilidade (`audit_logs`):**

  * Interceptor global NestJS regista o diff JSON (`before` / `after`) de todas as mutações, omitindo campos sensíveis (`password_hash`, `mfa_secret_enc`, `token_hash`). *Triggers* PostgreSQL `BEFORE UPDATE OR DELETE` (por linha) e `BEFORE TRUNCATE` (por instrução) impedem qualquer alteração ou remoção histórica. A tabela não tem chaves estrangeiras (guarda os ids como valores simples), para que a remoção de uma organização ou utilizador não tente alterar registos do trilho; o *role* da aplicação tem apenas `INSERT` e `SELECT` sobre ela.

* **Auditorias e Não Conformidades (CAPA):**

  * Gestão de auditorias por referencial (`INTERNAL_GROUP`, `INTERNAL_LOCAL`, `EXTERNAL_CERTIFICATION`, `SOC2_TYPE_I`, `SOC2_TYPE_II`, `REGULATORY_INSPECTION`) e acompanhamento de constatações (`MAJOR_NC`, `MINOR_NC`, `OBSERVATION`, `OFI`) com análise de causa raiz e ações corretivas (ISO/IEC 27001:2022, 10.2).

  * **Programa de Auditoria Interna (9.2):** Planeamento plurianual que garante que todas as cláusulas e controlos aplicáveis são auditados no ciclo de certificação, com alerta para áreas não cobertas.

* **Testes de Controlos e Janelas SOC 2:**

  * Testes de desenho (*Test of Design*) e de eficácia operacional (*Test of Operating Effectiveness*) por controlo (`control_tests`), com procedimento, frequência do controlo, população, amostra e exceções encontradas.

  * **SOC 2 Type I** avalia o desenho dos controlos numa data de referência; **SOC 2 Type II** avalia a eficácia operacional ao longo de uma janela de observação (`period_start`–`period_end`, tipicamente 3 a 12 meses). Durante a janela, a plataforma verifica que cada controlo recorrente tem evidência para cada ocorrência esperada (ex.: revisão trimestral de acessos = 1 evidência por trimestre) e sinaliza lacunas antes de o auditor as encontrar.

  * **Lista de Pedidos do Auditor (PBC — *Provided by Client*, `audit_requests`):** Pedidos atribuídos a responsáveis, com prazo e ligação às evidências do cofre; o `ENTITY_AUDITOR` externo aceita ou devolve cada entrega.

* **Gerador Assíncrono de Pacotes de Auditoria (Audit Pack ZIP):**

  * Constrói em segundo plano um arquivo `.zip` contendo: Resumo Executivo PDF, SoA (PDF/CSV), Registo de Riscos (CSV), Políticas Aprovadas (PDFs assinados), pastas de Evidências organizadas por código de controlo (`A.5.1/`, `A.8.5/`) e um ficheiro `manifest_integridade.json` com todos os hashes SHA-256.

* **Endpoints Principais:**

  * `GET /organizations/:orgId/audit-logs`

  * `CRUD /organizations/:orgId/audits`, `CRUD /organizations/:orgId/audits/:auditId/requests`

  * `CRUD /organizations/:orgId/control-tests`

  * `POST /organizations/:orgId/reports/audit-pack`

### 4.9. `privacy` — Privacidade e Proteção de Dados (RGPD)

* **Registo das Atividades de Tratamento (RoPA, Art. 30.º):** Inventário por entidade, como responsável ou subcontratante, com finalidades, fundamento de licitude, categorias de titulares e de dados (incluindo categorias especiais), destinatários, transferências internacionais (mecanismo e avaliação de impacto da transferência), prazos de conservação e medidas de segurança ligadas aos controlos ISO. Cada atividade pode ligar-se a um processo da BIA e a ativos, para que os riscos de segurança e de privacidade partilhem o mesmo inventário. Exportação no formato de registo para apresentação à CNPD.

* **Avaliação de Impacto sobre a Proteção de Dados (AIPD/DPIA, Art. 35.º):** Triagem automática a partir da RoPA (critérios do Art. 35.º, n.º 3 e lista de tratamentos sujeitos a AIPD publicada pela CNPD), avaliação da necessidade e proporcionalidade, riscos para os direitos e liberdades dos titulares, medidas de mitigação e parecer do EPD. Se o risco residual continuar elevado, a plataforma assinala a consulta prévia obrigatória à CNPD (Art. 36.º).

* **Pedidos de Titulares (Art. 15.º a 22.º):** Receção, verificação de identidade e resposta a pedidos de acesso, retificação, apagamento, limitação, portabilidade, oposição e decisões automatizadas. Prazo de resposta de **1 mês** a contar da receção, prorrogável por mais **2 meses** com fundamentação comunicada ao titular no primeiro mês (Art. 12.º, n.º 3), com contador e alertas como nos incidentes. Os dados identificativos do requerente são guardados cifrados.

* **Encarregado da Proteção de Dados (Art. 37.º a 39.º):** Papel `DPO` por entidade (ou partilhado pelo grupo), com acesso aos módulos de privacidade, a incidentes com dados pessoais e aos relatórios de privacidade.

* **Endpoints Principais:**

  * `CRUD /organizations/:orgId/processing-activities` e `GET /organizations/:orgId/processing-activities/export`

  * `CRUD /organizations/:orgId/dpias` e `POST /organizations/:orgId/dpias/:id/approve`

  * `CRUD /organizations/:orgId/data-subject-requests`

### 4.10. `reporting` — Relatórios, KPIs/KRIs e Histórico de Cumprimento

* **Histórico de Cumprimento (`compliance_snapshots`):** O *worker* grava diariamente a pontuação de cada entidade por referencial e por domínio, com a contagem de controlos por estado e a versão do mapeamento. Este histórico alimenta tendências, deltas mensais e os heatmaps temporais; os valores do dia corrente são calculados em tempo real.

* **Biblioteca de KPIs/KRIs (`kpi_definitions`):** Catálogo de métricas calculadas pelo backend (sem SQL livre), com limiares verde/vermelho e sentido. Exemplos: pontuação de postura (`POSTURE_SCORE`, componente C10), *rating* externo, % de controlos implementados por referencial, % de evidências válidas, tempo médio de resposta a incidentes, cumprimento dos prazos NIS2/RGPD, nº de riscos acima do apetite, % de fornecedores `TIER_1` avaliados, taxa de conclusão da formação, pedidos de titulares fora de prazo, exceções ativas e não conformidades em atraso.

* **Modelos de Relatório (`report_definitions`):**

  | Modelo (`template_code`) | Destinatário | Conteúdo |
  | :--- | :--- | :--- |
  | `BOARD_QUARTERLY` | Órgãos de direção | Pontuação por referencial e tendência, riscos acima do apetite, incidentes e prazos, decisões pendentes de aprovação, formação da administração. |
  | `FRAMEWORK_STATUS` | CISO / Auditor | Estado de um referencial por domínio e requisito, lacunas, evidências em falta, exceções e plano de remediação. |
  | `GROUP_CONSOLIDATED` | Holding | Comparação entre subsidiárias por referencial, entidades abaixo da meta e evolução mensal. |
  | `NIS2_ANNUAL` | CISO / CNCS | Base para o relatório anual das entidades essenciais previsto na regulamentação do CNCS: medidas implementadas, incidentes e notificações, ativos. |
  | `SOC2_READINESS` | CISO / Auditor | Critérios por categoria TSC, testes de controlos, lacunas de evidência na janela de observação. |
  | `ROPA_EXPORT` / `PRIVACY_STATUS` | DPO | Registo de tratamentos, DPIA, pedidos de titulares e violações de dados. |
  | `MANAGEMENT_REVIEW` | Direção | Entradas da cláusula 9.3.2 pré-preenchidas. |
  | `VENDOR_RISK` | CISO / Compras | Fornecedores por tier, avaliações vencidas, cláusulas contratuais e DPA em falta, *rating* externo dos fornecedores. |
  | `EXTERNAL_RATING` | CISO | *Rating* de segurança externa por fator, problemas por severidade e evolução mensal (secção 6.5). |
  | `RANSOMWARE_SUSCEPTIBILITY` | Órgãos de direção | Impacto financeiro provável, índice de suscetibilidade e comparação com o setor (secção 6.6). |
  | `DASHBOARD_SNAPSHOT` | Qualquer utilizador | PDF da vista de *dashboard* atual com os filtros ativos (botão C17). |

* **Geração e Distribuição:** Relatórios gerados de forma assíncrona pelo *worker* (PDF, XLSX, CSV, PPTX ou JSON), guardados em `/opt/vciso-platform/storage/reports` com hash SHA-256 e data de referência dos dados (`report_runs`). Agendamento opcional (ex.: mensal, trimestral) com envio de ligação aos destinatários, que só veem o relatório se o seu papel RBAC o permitir. Todos os gráficos dos *dashboards* podem ser adicionados a um relatório.

* **Notificações:** Central de notificações *in-app* e por email (SMTP configurável) para prazos, aprovações pendentes, evidências a expirar, atribuições e relatórios prontos, com resumo diário opcional.

* **Endpoints Principais:**

  * `GET /organizations/:orgId/compliance/history?framework=&from=&to=`

  * `GET /organizations/:orgId/kpis` e `CRUD /organizations/:orgId/kpi-definitions`

  * `CRUD /organizations/:orgId/report-definitions`, `POST /organizations/:orgId/report-definitions/:id/run` e `GET /organizations/:orgId/report-runs/:runId/download`

  * `GET /organizations/:orgId/heatmaps/:view` (ver secção 4.11)

  * `GET /me/notifications` e `PATCH /me/notifications/:id/read`

### 4.11. Vistas de Heatmap do Nível de Cumprimento

Todas as vistas usam a **Escala de Desempenho de 5 Níveis** (secção 5.1, tokens `--level-1` a `--level-5` e `--level-na`), sempre com o valor numérico visível na célula e *drill-down* para a lista de controlos/requisitos subjacente. As células abaixo da meta da entidade (por omissão `85%`) recebem um contorno tracejado, para que "nível 5 mas abaixo da meta" (ex.: `82%` com meta `85%`) continue identificável.

1. **Domínio × Entidade (por referencial):** Linhas = domínios do referencial selecionado (ex.: `A.5`–`A.8`, alíneas do Art. 21.º, `CC1`–`CC9`/`A1`/`C1`/`PI1`/`P1`–`P8`, capítulos do RGPD); colunas = entidades da sub-árvore ativa. Identifica de imediato que subsidiária está atrasada em que domínio. Vista principal da Holding.

2. **Controlo × Estado (grelha de requisitos):** Uma célula por controlo/requisito do referencial, agrupada por domínio, colorida pelo `StatusScore` (com padrão tracejado para `NEEDS_REVIEW` e ícone para exceção ativa). Equivale a uma "SoA visual" para uma entidade.

3. **Referencial × Entidade:** Linhas = referenciais em âmbito (ISO 27001, NIS2, SOC 2, RGPD); colunas = entidades. Células fora do âmbito a cinzento. Resumo de uma página para a administração.

4. **Cobertura Referencial × Referencial:** Matriz quadrada em que a célula ($F_1$, $F_2$) mostra $\text{Cobertura}(F_1 \rightarrow F_2)$ — quanto do referencial $F_2$ já está coberto pelos controlos implementados para $F_1$. Apoia a decisão sobre o próximo referencial a perseguir (ex.: "o SGSI ISO já cobre 72% dos critérios SOC 2 de Segurança").

5. **Domínio × Tempo:** Linhas = domínios; colunas = meses (a partir de `compliance_snapshots`). Mostra a evolução e regressões (ex.: evidências expiradas) ao longo do ano.

* **Filtros comuns:** referencial, sub-árvore/entidade, classificação NIS2, categoria TSC, data de referência (vista histórica a partir dos *snapshots*) e "apenas abaixo da meta". Todas as vistas são exportáveis (PNG/SVG/XLSX) e podem ser incluídas em relatórios.

### 4.12. `exposure` — Superfície de Ataque Externa e *Rating* de Segurança

* **Inventário de Ativos Externos (`external_assets`):** Domínios, subdomínios, endereços IP e aplicações web expostos à Internet, registados por entidade (ou por fornecedor) e validados por prova de controlo do domínio (registo DNS TXT) antes de qualquer verificação ativa.

* **Fontes de Problemas (`security_findings`):**

  * **Verificações passivas internas** (executadas pelo *worker*, sem tráfego intrusivo): DNS (SPF, DKIM, DMARC, DNSSEC, *takeover* de subdomínios), SSL/TLS (validade e cadeia do certificado, protocolos e cifras, HSTS) e Aplicação Web (cabeçalhos de segurança, versões expostas, *cookies* sem `Secure`/`HttpOnly`).

  * **Conectores externos** (via webhook, como os `evidence_collectors`): resultados de *scanners* de rede/vulnerabilidades e de serviços de monitorização da *dark web* (credenciais expostas, menções à marca). A plataforma não faz *crawling* da *dark web* nem varrimentos ativos de rede por si.

  * **Fornecedores:** apenas verificações passivas sobre domínios públicos; varrimentos ativos exigem autorização escrita registada no ativo.

* **Cálculo do *Rating* (`security_ratings`, recalculado diariamente):**

  * Por fator (*Dark Web*, DNS, SSL/TLS, Rede, Aplicação Web): $\text{Pontuação} = \max(0,\ 850 - \sum \text{Penalização})$ sobre os problemas em aberto, com penalizações por severidade Crítico `150`, Alto `75`, Médio `25`, Baixo `5`, Informativo `0`.

  * Global: média ponderada dos fatores com ativos (Aplicação Web `25%`, Rede `25%`, SSL/TLS `20%`, DNS `15%`, *Dark Web* `15%`), renormalizada se faltar algum fator.

  * Nota A–E segundo as fronteiras da secção 5.1. Os 5 problemas com maior penalização formam a lista *"Principais Fatores que Afetam o Rating"*.

  * Problemas críticos/altos podem gerar automaticamente `remediation_tasks` e ser ligados a controlos ISO (ex.: certificado expirado → A.8.24) e a riscos.

* **Endpoints Principais:**

  * `CRUD /organizations/:orgId/external-assets` e `POST /organizations/:orgId/external-assets/:id/verify`

  * `GET /organizations/:orgId/security-findings` e `PATCH /organizations/:orgId/security-findings/:id` (aceitar, resolver, falso positivo)

  * `GET /organizations/:orgId/security-ratings?from=&to=`

  * `POST /integrations/webhooks/findings` (autenticado via `Bearer <collector_token>`)

## 5. Design System, Guia Visual e Experiência de Utilizador (UI/UX)

A interface web deve transmitir **confiança executiva, rigor regulatório e clareza operacional**, evitando o aspeto árido de folhas de cálculo tradicionais e privilegiando a visualização imediata de prioridades e riscos.

### 5.1. Sistema de Cores e Tokens Semânticos (Light & Dark Mode)

A plataforma suportará **Modo Claro (Padrão Executivo)** e **Modo Escuro (SOC / Sala de Crise)** através de variáveis CSS (`--bg-surface`, `--text-primary`, etc.) no TailwindCSS.

#### Paleta Base & Superfícies

* **Fundo Principal (`--bg-canvas`):** `#F8FAFC` (Slate 50) em Light Mode | `#0B1120` (Deep Navy) em Dark Mode.

* **Cartões e Painéis (`--bg-surface`):** `#FFFFFF` com borda `#E2E8F0` (Slate 200) | `#111827` (Gray 900) com borda `#1E293B` (Slate 800).

* **Sidebar de Navegação:** `#0F172A` (Slate 900 — alto contraste institucional) com texto `#F1F5F9` e item ativo destacado em `#1E293B` com indicador lateral `#2563EB`.

* **Cor Primária de Ação (`--brand-primary`):** `#1D4ED8` (Royal Blue 700 — hover `#1E40AF`), associada a ações principais, links ativos e progresso.

* **Cor Secundária / Destaque vCISO (`--brand-accent`):** `#4F46E5` (Indigo 600), usada exclusivamente para recomendações inteligentes do motor vCISO, diagnósticos e automações.

#### Paleta Semântica de Conformidade e Risco (Obrigatoriamente Consistente)

| Estado / Severidade | Cor Principal (Hex) | Fundo Suave (Badge) | Utilização na Interface |
| :--- | :--- | :--- | :--- |
| **Conforme / Baixo Risco / SLA OK** | `#059669` (Emerald 600) | `#ECFDF5` | Controlo `IMPLEMENTED` com evidência válida; Risco `1–4`; SLA $> 12\text{h}$. |
| **Em Progresso / Atenção / Risco Médio** | `#D97706` (Amber 600) | `#FFFBEB` | Controlo `IN_PROGRESS` ou `NEEDS_REVIEW`; Risco `5–9`; Evidência a expirar; SLA $< 12\text{h}$. |
| **Risco Alto** | `#EA580C` (Orange 600) | `#FFF7ED` | Risco `10–16`; Fornecedor `TIER_1` sem cláusula contratual. |
| **Não Conforme / Crítico / SLA Urgente** | `#DC2626` (Red 600) | `#FEF2F2` | `NOT_STARTED` crítico; Risco `17–25`; Incidente NIS2 significativo; SLA $< 3\text{h}$ ou expirado. |
| **Não Aplicável / Neutro** | `#64748B` (Slate 500) | `#F1F5F9` | Controlo excluído na SoA (`is_applicable = false`); Entidade `OUT_OF_SCOPE`. |

#### Escala de Desempenho de 5 Níveis (Gauges, Heatmaps e Ratings)

Escala única para todos os indicadores de pontuação (percentagem de cumprimento, pontuação de questionários e *rating* de segurança 0–850). A cor do segmento nunca é o único portador de informação: o valor numérico e, nos *ratings*, a letra são sempre visíveis.

| Nível | Pontuação (%) | *Rating* 0–850 | Nota | Cor do Segmento | Tom de Texto (sobre branco) | Token |
| :--- | :--- | :--- | :---: | :--- | :--- | :--- |
| 5 — Forte | `80–100` | `700–850` | **A** | `#059669` (Emerald 600) | `#047857` | `--level-5` |
| 4 — Bom | `60–79` | `600–699` | **B** | `#84CC16` (Lime 500) | `#4D7C0F` | `--level-4` |
| 3 — Moderado | `40–59` | `400–599` | **C** | `#F59E0B` (Amber 500) | `#B45309` | `--level-3` |
| 2 — Fraco | `20–39` | `200–399` | **D** | `#EA580C` (Orange 600) | `#C2410C` | `--level-2` |
| 1 — Crítico | `0–19` | `0–199` | **E** | `#B91C1C` (Red 700) | `#B91C1C` | `--level-1` |
| Sem dados / N/A | — | — | — | `#CBD5E1` (Slate 300) | `#64748B` | `--level-na` |

A meta da entidade (ex.: `85%`) é sobreposta como marcador (traço no arco do gauge, contorno na célula do heatmap) e não altera as cores da escala.

### 5.2. Tipografia e Hierarquia Visual

* **Fonte Principal (UI):** `Inter` (sans-serif), otimizada para legibilidade em tabelas densas e cartões.

* **Fonte Monoespaçada (Dados Técnicos):** `JetBrains Mono` — obrigatória para **códigos de controlo** (`A.5.1`, `ART21.2.A`), **hashes SHA-256**, **temporizadores NIS2** (`23:45:12`), **identificadores de incidentes** e **valores numéricos em KPIs** (`tabular-nums` ativo para evitar saltos visuais durante contagens decrescentes).

### 5.3. Arquitetura de Layout e Navegação Hierárquica

1. **Topbar Global Fixa (`56px` altura):**

   * **Seletor de Entidade (*Hierarchical Org Switcher*):** Componente central no canto superior esquerdo. Mostra um ícone distintivo para **Holding** (ícone de edifício corporativo/rede) vs. **Subsidiária** (ícone de unidade), com pesquisa rápida e vista em árvore indentada. Ao alternar entre a *Vista Consolidada da Holding* e uma *Sub-empresa*, uma barra de contexto sutil indica o âmbito ativo (ex.: badge azul *"Vista Consolidada de Grupo (6 Entidades)"* vs. badge neutro *"Contexto Local: TechLogística S.A. [NIS2: Essencial]"*).

   * **Banner de Alerta de Crise (Condicional):** Se existir um incidente NIS2 ativo com SLA a decorrer na entidade (ou em qualquer subsidiária, para utilizadores Holding), surge uma faixa fixa no topo em vermelho `#DC2626` com o cronómetro ao vivo e botão direto *"Abrir Sala de Crise"*.

   * **Ações Rápidas:** Pesquisa global (`Cmd+K` / `Ctrl+K` para saltar direto para qualquer controlo ISO, artigo NIS2, critério SOC 2, artigo RGPD, risco ou política), notificações de expiração e menu do perfil/papel RBAC ativo.

2. **Sidebar Lateral Retrátil (`240px` expandida / `64px` colapsada):**

   * Agrupada logicamente em 4 secções:

     * *Visão Geral:* Dashboard Executivo, Heatmaps de Cumprimento, Referenciais & Matriz Normativa (ISO 27001, NIS2, SOC 2, RGPD), Plano vCISO.

     * *Governação & Risco:* Políticas & Aprovações, Formação & Revisão pela Direção, Ativos & BIA, Gestão de Riscos, Quantificação & Exceções, Declaração SoA.

     * *Operações & Cadeia:* Superfície de Ataque & *Rating*, Tarefas, Incidentes & Violações de Dados, Privacidade (RoPA, DPIA, Pedidos de Titulares), Fornecedores (TPRM), Cofre de Evidências.

     * *Auditoria, Relatórios & Grupo:* Auditorias, Testes de Controlos & NCs, Relatórios & KPIs, Trilho de Auditoria, Estrutura Societária (visível apenas para Admins/Holding).

   * Os itens sem permissão no papel RBAC atual são ocultados; itens apenas de leitura exibem um ícone discreto de cadeado/olho.

### 5.4. Guias de Interação e Padrões UX

* **Princípio "Zero Páginas Mortas" (*Drill-Down* Universal):** Todos os gráficos e KPIs são clicáveis. Clicar numa fatia de gráfico, numa célula da matriz de risco ou numa barra de subsidiária filtra automaticamente a listagem correspondente ou abre um **Painel Lateral Deslizante (*Slide-over Drawer* de `540px`–`680px`)** com os detalhes completos, evitando perder o contexto da página atual.

* **Edição Inline e Autosave:** Nas tabelas de *Gap Analysis*, *SoA* e *Checklist de Controlos*, a alteração do estado (`NOT_STARTED` $\rightarrow$ `IN_PROGRESS` $\rightarrow$ `IMPLEMENTED`), responsável ou data limite ocorre diretamente na linha com feedback visual imediato (*Toast* discreto no canto inferior direito).

* **Upload Drag-and-Drop Contextual:** Dentro do *Drawer* de qualquer controlo ISO/NIS2, existe uma zona de *drop* direta para anexar evidências sem sair do ecrã de auditoria, preenchendo automaticamente a ligação `control_evidences`.

* **Estados Vazios Guiados (*Empty States*):** Quando uma nova sub-empresa é criada, os ecrãs vazios apresentam ilustrações limpas e um botão primário de ação guiada (ex.: *"Iniciar Diagnóstico NIS2 & ISO 27001 (15 min)"* ou *"Herdar Políticas Base da Holding"*).

* **Assinatura Executiva com Confirmação Explícita:** Aprovar uma política, publicar uma SoA ou submeter uma notificação NIS2 exige um modal de confirmação mostrando o resumo das alterações, o papel legal do aprovador e o hash SHA-256 gerado.

## 6. Dashboards e Especificação de Gráficos Interativos

A biblioteca de visualização deve ser **Apache ECharts** (ou **Recharts**) configurada com suporte responsivo, *tooltips* ricos e exportação direta para PNG/SVG para relatórios de administração.

### 6.1. Dashboard Consolidado da Holding (*Group Executive View*)

Destinado a `HOLDING_ADMIN`, `HOLDING_CISO`, `HOLDING_BOARD_MEMBER` e `HOLDING_AUDITOR`.

0. **Faixa de Abertura (componentes da secção 6.4):** Cabeçalho com o botão *"Descarregar Relatório"* (C17). Banner de boas-vindas (C3); à esquerda, dois gauges de 5 segmentos (C1) — *Pontuação Global dos Programas* (média ponderada do cumprimento de todos os referenciais em âmbito no grupo) e *Pontuação dos Questionários de Fornecedores* (média de `vendor_assessments.calculated_score` das avaliações concluídas e não vencidas); à direita, dois blocos de cartões de KPI coloridos (C4): *Visão GRC* (Cumprimento Global, Referenciais em Âmbito, Tarefas Pendentes, Constatações Críticas) e *Fornecedores* (Total, Críticos, Questionários em Curso). Por baixo, a grelha "Programas em Curso" (C2) com um cartão por referencial ao nível do grupo e uma fila com a Pontuação de Postura do grupo (C10), a Vista do Atacante consolidada (C12) e o *rating* externo médio das subsidiárias (C5).

1. **Cartões de KPI de Topo (4 Colunas):**

   * *Cumprimento por Referencial do Grupo:* Percentagem ponderada por referencial em âmbito (NIS2, ISO/IEC 27001:2022, SOC 2, RGPD) + delta mensal (ex.: `NIS2 78.4%` `+4.2%`), com seletor de referencial no cartão.

   * *Certificações & Atestações:* Entidades certificadas ISO 27001 / com relatório SOC 2 válido, próximas renovações e nº de controlos em falta para a próxima auditoria.

   * *Exposição a Riscos Críticos:* Total de riscos residuais acima do apetite do grupo em todas as subsidiárias.

   * *Incidentes & Prazos Ativos:* Contagem de incidentes abertos e estado dos prazos legais NIS2 (`24h`/`72h`) e RGPD (`72h` CNPD; pedidos de titulares).

2. **Gráfico Comparativo por Sub-empresa (*Grouped Horizontal Bar Chart*):**

   * **Eixo Y:** Lista das subsidiárias (com badge `ESSENTIAL` ou `IMPORTANT`).

   * **Eixo X:** Percentagem de conformidade (`0%` a `100%`) com uma barra por referencial em âmbito: **ISO 27001** (`#1D4ED8`), **NIS2** (`#4F46E5`), **SOC 2** (`#0891B2`, Cyan 600) e **RGPD** (`#7C3AED`, Violet 600), além de uma linha vertical tracejada indicando a meta mínima definida pela Holding (ex.: `85%`).

   * **Interatividade:** Clicar numa subsidiária navega imediatamente para o dashboard operacional dessa empresa.

3. **Treemap de Exposição de Risco do Grupo (*Hierarchical Treemap*):**

   * Retângulos proporcionais ao volume e severidade de riscos abertos por subsidiária e categoria de ativo, coloridos segundo a escala semântica de risco (Verde $\rightarrow$ Vermelho).

4. **Radar de Maturidade Comparativa (*Multi-Series Radar Chart*):**

   * Compara os 10 domínios do Artigo 21.º da NIS2 (Gestão de Riscos, Resposta a Incidentes, Continuidade de Negócio, Cadeia de Abastecimento, Criptografia, Controlo de Acessos, etc.) mostrando a **Média do Grupo**, a **Subsidiária Líder** e a **Subsidiária com Maior Lacuna**.

5. **Tabela Executiva de Governação (Art. 20.º NIS2):**

   * Estado de aprovação de políticas obrigatórias do grupo e taxa de conclusão da formação de cibersegurança pelos conselhos de administração de cada subsidiária.

### 6.2. Dashboard Operacional da Entidade (*Subsidiary / Single-Entity View*)

Destinado a `SUBSIDIARY_CISO`, `SUBSIDIARY_ADMIN`, `ENTITY_BOARD_MEMBER`, `CONTROL_OWNER` e `DPO`.

**Grelha de abertura (componentes da secção 6.4):** cabeçalho com o título, o seletor de entidade e o botão *"Descarregar Relatório"* (C17). Primeira fila de 4 cartões: Pontuação de Postura (C10), Lista de Cumprimento por Referencial (C11), Vista do Atacante (C12) e Análise de Risco por Cenário (C13). Segunda fila: Perfil de Pontuação (C14, 2 colunas), Tarefas em Aberto (C15) e Progresso de Tarefas por Severidade (C16). Em ecrãs `< 1280px` os cartões passam a 2 colunas e em `< 768px` a 1 coluna.

1. **Banner de Boas-Vindas e Cartões de KPI da Entidade (componentes C3 e C4 da secção 6.4):** Cumprimento Global, Referenciais em Âmbito, Tarefas Pendentes, Constatações Críticas, Pedidos de Titulares em Curso.

   * **Velocímetros de Conformidade por Referencial (componente C1):** Grelha de cartões "Programa em Curso" (componente C2), um por referencial em âmbito (**NIS2**, **ISO 27001:2022**, **SOC 2**, **RGPD**), cada um com gauge de 5 segmentos, linha de evolução mensal e contagem de controlos `IMPLEMENTED`, `IN_PROGRESS`, `NEEDS_REVIEW` e `NOT_STARTED`.

   * **Rating de Segurança Externa da Entidade (componente C5)**, quando existirem ativos externos registados.

2. **Mapa de Calor de Riscos 5x5 (*Interactive Risk Heatmap*):**

   * Matriz `Probabilidade (1–5)` vs. `Impacto (1–5)` com alternador (*Toggle*) no topo: **Risco Inerente** vs. **Risco Residual** (e opção *Overlay* mostrando setas de deslocação entre inerente e residual).

   * Cada célula exibe o número de riscos nesse quadrante; clicar abre o *Drawer* com a lista filtrada.

3. **Gráfico de Barras Empilhadas por Domínio ISO 27001 (`A.5` a `A.8`):**

   * Mostra a distribuição proporcional dos estados de implementação nos 4 domínios do Anexo A, permitindo identificar rapidamente se o atraso é documental (`A.5`) ou técnico (`A.8`).

4. **Progresso do Plano de Remediação vCISO (*Stacked Timeline / Burn-up Chart*):**

   * Evolução semanal das tarefas concluídas nas **3 Vagas (30d / 90d / 180d)** face à linha planeada, com indicador de tarefas atrasadas.

5. **Funil de Cadeia de Abastecimento (TPRM) & Saúde de Evidências (*Donut Charts*):**

   * **Donut 1 (Fornecedores):** Distribuição por criticidade (`TIER_1`, `TIER_2`, `TIER_3`) e percentagem com cláusulas contratuais NIS2 validadas.

   * **Donut 2 (Cofre de Evidências):** Evidências `Válidas` (`#059669`), `A Expirar em 15 dias` (`#D97706`) e `Expiradas` (`#DC2626`).

### 6.3. Vistas Especializadas Interativas

* **Matriz de Rastreabilidade Cruzada (ISO 27001 $\leftrightarrow$ NIS2 / SOC 2 / RGPD):** Diagrama de fluxo (**Sankey Diagram**) ou matriz de ligação interativa onde passar o rato (*hover*) sobre um artigo da NIS2 (ou critério SOC 2 / artigo RGPD) ilumina todos os controlos do Anexo A da ISO 27001 que o suportam e o respetivo peso (`FULL` / `PARTIAL`).

* **Heatmaps de Cumprimento:** As cinco vistas da secção 4.11 (Domínio × Entidade, Controlo × Estado, Referencial × Entidade, Cobertura entre Referenciais e Domínio × Tempo), implementadas com a série `heatmap` do ECharts e a escala de cores `--level-*`.

* **Árvore Organizacional Visual (*Interactive Org Chart*):** Grafo hierárquico interativo da Holding e subsidiárias mostrando em cada nó o tipo de entidade, classificação NIS2, CISO responsável e pontuação de conformidade.

### 6.4. Biblioteca de Componentes Gráficos

Componentes reutilizáveis em `apps/web/src/components/charts/`, todos baseados no ECharts, com a Escala de Desempenho de 5 Níveis (secção 5.1), suporte Light/Dark, *tooltip*, *drill-down* e exportação PNG/SVG.

* **C1 — Gauge Semicircular de 5 Segmentos (`ScoreGauge`):**

  * Arco de 180° dividido em 5 segmentos com as cores `--level-1` a `--level-5` (separados por um traço branco de `2px`), agulha preta a partir do centro e etiqueta flutuante junto ao pivô com o valor (`93.50%`) em `JetBrains Mono`, texto branco sobre fundo `#0F172A`.

  * Por baixo: valor com ícone, no tom de texto do nível (`93.5%`), e legenda com o nome do programa/referencial e data de início (ex.: *"ISO 27001 — 2026-02-12"*). Marcador opcional da meta no arco.

  * Modos: percentagem (`0–100`, segmentos iguais de 20 pontos) e *rating* (`0–850`, segmentos com as fronteiras A–E da secção 5.1). Animação da agulha de `0` até ao valor em `600ms`; respeita `prefers-reduced-motion`.

  * Tamanhos: `lg` (240px, cartões de programa), `md` (180px, faixa de abertura), `sm` (120px, listas e fornecedores).

* **C2 — Cartão "Programa em Curso" (`ProgramCard`):**

  * Um programa é um referencial em âmbito numa entidade (`organization_frameworks`), associado ao diagnóstico ativo. Cabeçalho com nome do programa, referencial e data/hora de criação; gauge C1 (`lg`) com a legenda *"Pontuação 74.62 / 100%"*.

  * Linha de evolução mensal (últimos 8 meses, a partir de `compliance_snapshots`) com eixo Y `0–100` e linha da meta tracejada; ponto final destacado.

  * Rodapé com botão *"Continuar Programa"* (abre o diagnóstico ou o plano de remediação), ícone de histórico e *"Atualizado há 3 meses"* (data da última alteração de estado de um controlo). Programas sem alterações há mais de 90 dias mostram o rodapé no tom `--level-3`.

* **C3 — Banner de Boas-Vindas (`WelcomeBanner`):**

  * Faixa de largura total com fundo `--brand-primary` (texto `#FFFFFF`): saudação conforme a hora local do utilizador (*"Bom dia"* até às 12h, *"Boa tarde"* até às 20h, *"Boa noite"*), nome do utilizador e, à direita, uma frase de sensibilização rotativa (catálogo editável pela Holding).

  * Variante de auditor (para `HOLDING_AUDITOR`/`ENTITY_AUDITOR`): lista compacta de estatísticas (*Agendas em aberto, Tarefas em aberto / em curso / submetidas / a requerer ação / aceites*) a partir de `audit_requests` e `remediation_tasks`. O banner pode ser recolhido e a preferência é guardada por utilizador.

* **C4 — Cartões de KPI Coloridos (`KpiTile`):**

  * Título em `--text-secondary`, valor grande (`28px`, `tabular-nums`) na cor da categoria, fundo suave da mesma cor e *drill-down* para a lista filtrada. Mostram o delta face ao mês anterior quando existe histórico.

  | Cartão | Cálculo | Cor (valor / fundo) |
  | :--- | :--- | :--- |
  | Cumprimento Global | Média ponderada dos referenciais em âmbito | Tom do nível (secção 5.1) / fundo suave do nível |
  | Referenciais em Âmbito | Nº de `organization_frameworks` ativos | `#1D4ED8` / `#EFF6FF` |
  | Tarefas Pendentes | `remediation_tasks` + `audit_requests` em aberto atribuídas ao âmbito | `#B45309` / `#FFFBEB` |
  | Constatações Críticas | `audit_findings` `MAJOR_NC` em aberto + `security_findings` `CRITICAL` em aberto | `#B91C1C` / `#FEF2F2` (`#047857` / `#ECFDF5` se for `0`) |
  | Total de Fornecedores | `vendors` ativos (incluindo partilhados pelo grupo) | `#1D4ED8` / `#EFF6FF` |
  | Fornecedores Críticos | `vendors.tier = 'TIER_1_CRITICAL'` | `#B91C1C` / `#FEF2F2` |
  | Questionários de Fornecedores | `vendor_assessments` em curso | `#047857` / `#ECFDF5` |

* **C5 — *Rating* de Segurança Externa (`SecurityRating`):** Gauge C1 em modo *rating* com o valor `0–850` e a nota A–E num círculo da cor do nível; por baixo, uma fila de cartões por fator (*Dark Web*, DNS, SSL/TLS, Rede, Aplicação Web), cada um com pontuação, nota e *"N problemas encontrados"*. Cálculo na secção 4.12.

* **C6 — Barras Empilhadas por Severidade ao Longo do Tempo (`SeverityTrend`):** Uma barra por mês com os problemas em aberto no fim do mês, empilhados por severidade: Informativo `#64748B`, Baixo `#84CC16`, Médio `#F59E0B`, Alto `#EA580C`, Crítico `#B91C1C`. A mesma componente serve os problemas de segurança externa, as constatações de auditoria e os riscos por nível. Variante por fator (*Dark Web*, DNS, SSL, Rede, Aplicação Web) para a evolução do *rating*, e mini-linhas de tendência por fator (*Finding Insights*) com cor do nível atual.

* **C7 — Contadores por Severidade (`SeverityCounters`):** Fila de 5 cartões (Crítico, Alto, Médio, Baixo, Informativo) com o número de problemas em aberto e uma barra inferior na cor da severidade quando o valor é maior que `0`.

* **C8 — Impacto Financeiro Provável (`FinancialImpact`):** Valor *mais provável* em destaque (ex.: *"607,1 mil €"*, cor `--level-1` se acima do limite de tolerância definido pela Holding), com mínimo e máximo por baixo, perda diária de receita estimada, perda reputacional e coimas regulatórias potenciais (NIS2/RGPD). Cálculo na secção 4.3.

* **C9 — Comparação com a Média do Setor (`BenchmarkBar`):** Barra horizontal com o gradiente dos 5 níveis (do menor ao maior risco), um marcador da média do setor e um marcador da entidade, e a frase *"Está 16% mais suscetível a ransomware do que a média do setor"* (verde se abaixo da média, vermelho se acima). Inclui um gauge circular pequeno com a percentagem de suscetibilidade. Só é mostrado se existir *benchmark* para o setor (`industry_benchmarks`); caso contrário mostra *"Sem dados de referência para o setor"*.

* **C10 — Pontuação de Postura (`PostureScore`):** Número grande `0–10` com uma casa decimal (ex.: `7.6`, `56px`, tom de texto do nível), ícone de tendência, variação mensal (*"+12.4% tendência mensal"*) e botão *"Concluir Avaliação"* quando existe um diagnóstico em curso. Cálculo:

  $$
  \text{Postura} = \frac{0.5 \times \text{Cumprimento}_{\%} + 0.3 \times \frac{\text{Rating}}{8.5} + 0.2 \times (100 - \text{Exposição}_{\%})}{10}
  $$

  em que $\text{Cumprimento}_{\%}$ é a média ponderada dos referenciais em âmbito, $\text{Rating}$ o *rating* externo `0–850` e $\text{Exposição}_{\%}$ a percentagem de riscos residuais acima do apetite. Sem *rating* externo, os pesos restantes são renormalizados. O valor diário é guardado em `kpi_measurements` (KPI `POSTURE_SCORE`) para a tendência.

* **C11 — Lista de Cumprimento por Referencial (`FrameworkProgressList`):** Uma linha por referencial em âmbito com nome, barra de progresso fina (cor do nível) e *"42% concluído"*; lista com *scroll* a partir de 4 referenciais e botão *"Ver Visão Geral"* (abre os heatmaps da secção 4.11).

* **C12 — Donut "Vista do Atacante" (`AttackerViewDonut`):** Donut com os `security_findings` em aberto por severidade (cores de C6) e o total ao centro (*"62 problemas"*), legenda com contagens à esquerda, seletor da fonte (conector ou *scan* interno), data do último *scan* e botão *"Ver Resultados"*.

* **C13 — Gauge de Análise de Risco por Cenário (`RiskScenarioGauge`):** Meio-gauge `0–10` com seletor de cenário (risco do registo, ex.: *"Desfiguração do website"*). Valor = $\text{RiscoResidual} \times 10 / 25$ (ou inerente, se o residual não estiver avaliado), com as faixas e cores da matriz de risco (Baixo `#059669`, Médio `#D97706`, Alto `#EA580C`, Crítico `#DC2626`, secção 5.1) e a etiqueta do nível sob o valor. Nesta componente as cores seguem o risco (mais alto = vermelho), ao contrário da escala de desempenho.

* **C14 — Radar "Perfil de Pontuação" (`ScoreProfileRadar`):** Radar com um eixo por domínio do referencial selecionado (ex.: 30+ categorias ISO/NIS2 agrupadas por tema), série *Atual* (área preenchida `--brand-primary` a 20%) e série *Alvo* (linha tracejada). Alternador `Maturidade (0–5)` (de `assessment_responses` vs. `target_maturity`) / `Cumprimento (%)` (vs. `target_score`), separadores *Todos* / *Abaixo do Alvo* e seletor de referencial.

* **C15 — Lista de Tarefas em Aberto (`OpenTasksList`):** Separadores *Recorrentes* / *Próximas* / *Críticas*; cada linha com ícone de severidade (triângulo na cor de C6), título (máx. 2 linhas), data limite e ícone de calendário. Tarefas em atraso com fundo `#FEF2F2`. Fontes: `remediation_tasks`, `audit_requests` e ocorrências de controlos recorrentes.

* **C16 — Progresso de Tarefas por Severidade (`TaskProgressBySeverity`):** Uma linha por severidade (Crítica, Alta, Média, Baixa) e uma para *Recorrentes*, com barra *"75% concluído"* na cor da severidade, *"22 tarefas em aberto"* e seta para a lista filtrada; rodapé com o total em aberto e *"Ver Tarefas"*.

* **C17 — Botão "Descarregar Relatório" (`DownloadReportButton`):** Botão primário no cabeçalho de todos os *dashboards*. Gera, de forma assíncrona, um PDF da vista atual com os filtros ativos (modelo `DASHBOARD_SNAPSHOT`, registado em `report_runs` com hash) e notifica quando estiver pronto.

### 6.5. Vista de Superfície de Ataque Externa

Destinada a `HOLDING_CISO`, `SUBSIDIARY_CISO` e auditores (leitura); também acessível no detalhe de cada fornecedor (TPRM, modo passivo).

1. **Fila superior:** cartões por fator (C5) com pontuação e nota.
2. **Problemas de Segurança (C6)** por severidade nos últimos 8 meses, com *"Ver detalhes"* para a lista de `security_findings`; à direita, o *rating* global (C5).
3. **Evolução dos *Ratings* por Fator (C6, variante por fator)** e *Finding Insights* com mini-linhas de tendência por fator.
4. **Contadores por Severidade (C7)** e **5 Principais Fatores que Afetam o *Rating*** (os problemas com maior penalização em aberto, com recomendação e ligação ao controlo ISO associado).

### 6.6. Relatório de Suscetibilidade a Ransomware e Impacto Financeiro

Vista e modelo de relatório (`RANSOMWARE_SUSCEPTIBILITY`) destinados à administração: impacto financeiro provável (C8), *rating* de segurança externa (C5), índice de suscetibilidade a ransomware com comparação com a média do setor (C9) e lista dos controlos em falta que mais contribuem para o índice, com o impacto esperado da sua implementação.

## 7. Esquema Completo de Base de Dados (PostgreSQL 16)

```sql
-- Extensões necessárias
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "ltree";

-- ============================================================================
-- 1. HIERARQUIA DE ORGANIZAÇÕES (HOLDING E SUB-EMPRESAS)
-- ============================================================================
CREATE TABLE organizations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    parent_id UUID REFERENCES organizations(id) ON DELETE RESTRICT,
    path ltree NOT NULL, -- Ex: 'holding_root.sub_pt.sub_pt_logistica'
    name VARCHAR(255) NOT NULL,
    tax_id VARCHAR(50),
    org_type VARCHAR(30) NOT NULL CHECK (org_type IN ('HOLDING', 'SUB_HOLDING', 'SUBSIDIARY', 'BUSINESS_UNIT')),
    nis2_classification VARCHAR(30) CHECK (nis2_classification IN ('ESSENTIAL', 'IMPORTANT', 'OUT_OF_SCOPE')),
    sector VARCHAR(100),
    risk_appetite_threshold INT NOT NULL DEFAULT 9,
    regulatory_profile VARCHAR(10) NOT NULL DEFAULT 'PT' CHECK (regulatory_profile IN ('EU', 'PT')), -- Prazos de notificação por jurisdição
    cyber_officer_user_id UUID, -- Responsável de cibersegurança (FK adicionada após a tabela users)
    contact_point JSONB,        -- Ponto de contacto permanente 24/7 comunicado ao CNCS
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_organizations_path ON organizations USING GIST (path);

CREATE TABLE nis2_scoping_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    annex VARCHAR(10) CHECK (annex IN ('ANNEX_I', 'ANNEX_II', 'NONE')),
    sector VARCHAR(100),
    subsector VARCHAR(100),
    entity_type VARCHAR(100),
    employees INT,                       -- Incluindo empresas parceiras/associadas (Rec. 2003/361/CE)
    annual_turnover_eur NUMERIC(15,2),
    balance_sheet_eur NUMERIC(15,2),
    size_independent_basis VARCHAR(100), -- Ex.: 'QTSP', 'TLD', 'DNS', 'SOLE_PROVIDER'
    result VARCHAR(30) NOT NULL CHECK (result IN ('ESSENTIAL', 'IMPORTANT', 'OUT_OF_SCOPE')),
    rationale TEXT NOT NULL,
    authority_qualification VARCHAR(30) CHECK (authority_qualification IN ('ESSENTIAL', 'IMPORTANT', 'OUT_OF_SCOPE')),
    authority_decision_at DATE,
    decided_by UUID,                     -- FK adicionada após a tabela users
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 2. UTILIZADORES E RBAC HIERÁRQUICO
-- ============================================================================
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name VARCHAR(255) NOT NULL,
    mfa_secret_enc BYTEA,              -- Segredo TOTP cifrado na aplicação (AES-256-GCM, chave fora da BD)
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE, -- Inscrição MFA obrigatória no primeiro login
    ui_theme VARCHAR(15) NOT NULL DEFAULT 'SYSTEM' CHECK (ui_theme IN ('LIGHT', 'DARK', 'SYSTEM')),
    is_super_admin BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE organizations
    ADD CONSTRAINT fk_org_cyber_officer FOREIGN KEY (cyber_officer_user_id) REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE nis2_scoping_assessments
    ADD CONSTRAINT fk_scoping_decided_by FOREIGN KEY (decided_by) REFERENCES users(id);

CREATE TABLE user_sessions ( -- Refresh tokens (rotação a cada utilização, revogáveis)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    refresh_token_hash CHAR(64) UNIQUE NOT NULL,
    user_agent TEXT,
    ip_address INET,
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE user_organization_roles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    role VARCHAR(50) NOT NULL CHECK (role IN (
        'HOLDING_ADMIN', 'HOLDING_CISO', 'HOLDING_BOARD_MEMBER', 'HOLDING_AUDITOR',
        'SUBSIDIARY_ADMIN', 'SUBSIDIARY_CISO', 'ENTITY_BOARD_MEMBER', 'CONTROL_OWNER',
        'INCIDENT_RESPONDER', 'DPO', 'ENTITY_AUDITOR')),
    inherit_to_children BOOLEAN NOT NULL DEFAULT FALSE,
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (user_id, organization_id, role)
);

-- ============================================================================
-- 3. FRAMEWORKS, CONTROLOS E MAPEAMENTO CRUZADO
-- ============================================================================
CREATE TABLE frameworks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code VARCHAR(50) UNIQUE NOT NULL, -- Ex: 'ISO27001_2022', 'NIS2', 'SOC2_TSC_2017', 'GDPR'
    name VARCHAR(255) NOT NULL,
    version VARCHAR(50) NOT NULL,
    framework_type VARCHAR(20) NOT NULL CHECK (framework_type IN ('STANDARD', 'REGULATION', 'ATTESTATION')),
    is_pivot BOOLEAN NOT NULL DEFAULT FALSE -- TRUE apenas para ISO27001_2022 (referencial pivô)
);
CREATE UNIQUE INDEX uq_frameworks_single_pivot ON frameworks (is_pivot) WHERE is_pivot;

CREATE TABLE framework_controls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE CASCADE,
    parent_control_id UUID REFERENCES framework_controls(id) ON DELETE CASCADE, -- Ex.: CC6 -> CC6.1
    control_code VARCHAR(50) NOT NULL, -- Ex: 'A.5.1', 'ART21.2.A', 'CC6.1', 'GDPR.ART33'
    domain VARCHAR(255) NOT NULL,      -- Ex: 'A.8', 'ART21', 'CC6', 'CAP_IV'
    title VARCHAR(500) NOT NULL,
    description TEXT NOT NULL,
    tsc_category VARCHAR(30) CHECK (tsc_category IN ('SECURITY', 'AVAILABILITY', 'PROCESSING_INTEGRITY', 'CONFIDENTIALITY', 'PRIVACY')), -- Só SOC 2
    regulatory_weight INT NOT NULL DEFAULT 50 CHECK (regulatory_weight BETWEEN 1 AND 100),
    sort_order INT NOT NULL DEFAULT 0,
    UNIQUE (framework_id, control_code)
);

CREATE TABLE control_mappings (
    source_control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE, -- Requisito (NIS2/SOC 2/RGPD)
    target_control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE, -- Controlo pivô (ISO 27001)
    mapping_version VARCHAR(20) NOT NULL DEFAULT '1.0',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    mapping_strength VARCHAR(20) NOT NULL CHECK (mapping_strength IN ('FULL', 'PARTIAL', 'RELATED')),
    rationale TEXT,
    PRIMARY KEY (source_control_id, target_control_id, mapping_version)
);

-- Referenciais aplicáveis a cada entidade (âmbito, objetivo e estado de certificação/atestação)
CREATE TABLE organization_frameworks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE RESTRICT,
    scope_statement TEXT,
    soc2_categories VARCHAR(30)[],     -- Categorias TSC em âmbito (SECURITY é sempre incluída)
    target_score NUMERIC(5,2) NOT NULL DEFAULT 85,
    target_date DATE,
    certification_status VARCHAR(30) NOT NULL DEFAULT 'NOT_STARTED'
        CHECK (certification_status IN ('NOT_STARTED', 'READINESS', 'AUDIT_SCHEDULED', 'CERTIFIED', 'ATTESTED', 'EXPIRED', 'NOT_APPLICABLE')),
    certified_until DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, framework_id)
);

CREATE TABLE organization_controls (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    scope_origin VARCHAR(30) NOT NULL DEFAULT 'LOCAL' CHECK (scope_origin IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL')),
    is_applicable BOOLEAN NOT NULL DEFAULT TRUE,
    justification TEXT,
    implementation_status VARCHAR(30) NOT NULL DEFAULT 'NOT_STARTED'
        CHECK (implementation_status IN ('NOT_STARTED', 'IN_PROGRESS', 'IMPLEMENTED', 'NEEDS_REVIEW')),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    due_date DATE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, control_id)
);

-- ============================================================================
-- 4. GAP ANALYSIS, MATURIDADE VCISO E BIA
-- ============================================================================
CREATE TABLE maturity_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    framework_id UUID NOT NULL REFERENCES frameworks(id),
    title VARCHAR(255) NOT NULL,
    target_maturity INT NOT NULL DEFAULT 3 CHECK (target_maturity BETWEEN 1 AND 5),
    status VARCHAR(30) NOT NULL DEFAULT 'IN_PROGRESS' CHECK (status IN ('IN_PROGRESS', 'COMPLETED', 'ARCHIVED')),
    created_by UUID REFERENCES users(id),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE assessment_responses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    assessment_id UUID NOT NULL REFERENCES maturity_assessments(id) ON DELETE CASCADE,
    control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    current_maturity INT NOT NULL CHECK (current_maturity BETWEEN 0 AND 5),
    notes TEXT,
    UNIQUE (assessment_id, control_id)
);

CREATE TABLE business_processes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    department VARCHAR(100),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    mtpd_hours INT NOT NULL,
    rto_hours INT NOT NULL,
    rpo_hours INT NOT NULL,
    criticality VARCHAR(20) NOT NULL CHECK (criticality IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    impact_matrix JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 5. ATIVOS, RISCOS, REMEDIAÇÃO E DECLARAÇÃO DE APLICABILIDADE (SOA)
-- ============================================================================
CREATE TABLE assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    business_process_id UUID REFERENCES business_processes(id) ON DELETE SET NULL,
    name VARCHAR(255) NOT NULL,
    asset_type VARCHAR(50) NOT NULL,
    confidentiality INT NOT NULL DEFAULT 3 CHECK (confidentiality BETWEEN 1 AND 5),
    integrity INT NOT NULL DEFAULT 3 CHECK (integrity BETWEEN 1 AND 5),
    availability INT NOT NULL DEFAULT 3 CHECK (availability BETWEEN 1 AND 5),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE risks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    asset_id UUID REFERENCES assets(id) ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    threat_description TEXT,
    inherent_likelihood INT NOT NULL CHECK (inherent_likelihood BETWEEN 1 AND 5),
    inherent_impact INT NOT NULL CHECK (inherent_impact BETWEEN 1 AND 5),
    residual_likelihood INT CHECK (residual_likelihood BETWEEN 1 AND 5),
    residual_impact INT CHECK (residual_impact BETWEEN 1 AND 5),
    treatment_strategy VARCHAR(30) CHECK (treatment_strategy IN ('MITIGATE', 'ACCEPT', 'TRANSFER', 'AVOID')),
    accepted_by UUID REFERENCES users(id),
    accepted_at TIMESTAMPTZ,
    holding_approved_by UUID REFERENCES users(id), -- Aceitação excecional acima do apetite do grupo
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_TREATMENT', 'ACCEPTED', 'CLOSED')),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE risk_control_links (
    risk_id UUID NOT NULL REFERENCES risks(id) ON DELETE CASCADE,
    organization_control_id UUID NOT NULL REFERENCES organization_controls(id) ON DELETE CASCADE,
    PRIMARY KEY (risk_id, organization_control_id)
);

-- Exceções temporárias a controlos ou políticas (com risco associado e prazo)
CREATE TABLE control_exceptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    organization_control_id UUID REFERENCES organization_controls(id) ON DELETE CASCADE,
    policy_id UUID, -- FK adicionada após a tabela policies
    risk_id UUID REFERENCES risks(id) ON DELETE SET NULL,
    justification TEXT NOT NULL,
    compensating_controls TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'APPROVED', 'REJECTED', 'EXPIRED', 'REVOKED')),
    requested_by UUID REFERENCES users(id),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    expires_at DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (organization_control_id IS NOT NULL OR policy_id IS NOT NULL)
);

-- Testes de controlos: desenho (ToD) e eficácia operacional (ToE), incluindo janelas SOC 2 Type II
CREATE TABLE control_tests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    organization_control_id UUID NOT NULL REFERENCES organization_controls(id) ON DELETE CASCADE,
    audit_id UUID, -- FK adicionada após a tabela audits (opcional: teste no âmbito de uma auditoria)
    test_type VARCHAR(20) NOT NULL CHECK (test_type IN ('DESIGN', 'OPERATING_EFFECTIVENESS')),
    test_procedure TEXT NOT NULL,
    control_frequency VARCHAR(20) CHECK (control_frequency IN ('CONTINUOUS', 'DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'ANNUAL', 'AD_HOC')),
    period_start DATE,
    period_end DATE,
    population_size INT,
    sample_size INT,
    exceptions_found INT NOT NULL DEFAULT 0,
    result VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (result IN ('PENDING', 'PASSED', 'PASSED_WITH_EXCEPTIONS', 'FAILED')),
    tested_by UUID REFERENCES users(id),
    tested_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE remediation_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    control_id UUID REFERENCES framework_controls(id) ON DELETE SET NULL,
    risk_id UUID REFERENCES risks(id) ON DELETE SET NULL,
    title VARCHAR(255) NOT NULL,
    action_plan TEXT NOT NULL,
    priority_score NUMERIC(5,2) NOT NULL,
    wave VARCHAR(20) NOT NULL CHECK (wave IN ('WAVE_1_30D', 'WAVE_2_90D', 'WAVE_3_180D')),
    severity VARCHAR(10) NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW')), -- Derivada do priority_score (>=75 / >=50 / >=25 / <25)
    recurrence VARCHAR(20) CHECK (recurrence IN ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'SEMIANNUAL', 'ANNUAL')),  -- NULL = tarefa única
    security_finding_id UUID, -- FK adicionada após a tabela security_findings
    status VARCHAR(30) NOT NULL DEFAULT 'TODO' CHECK (status IN ('TODO', 'IN_PROGRESS', 'BLOCKED', 'DONE')),
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    due_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE soa_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    version_label VARCHAR(20) NOT NULL,
    snapshot_data JSONB NOT NULL,
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    sha256_hash CHAR(64) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 6. GOVERNAÇÃO E POLÍTICAS (SUPERVISÃO DA ADMINISTRAÇÃO NIS2 ART. 20)
-- ============================================================================
CREATE TABLE policies (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    code VARCHAR(50) NOT NULL,
    title VARCHAR(255) NOT NULL,
    scope VARCHAR(30) NOT NULL DEFAULT 'LOCAL' CHECK (scope IN ('MANDATORY_GROUP', 'RECOMMENDED_GROUP', 'LOCAL')),
    review_cycle_months INT NOT NULL DEFAULT 12,
    next_review_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE policy_versions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_id UUID NOT NULL REFERENCES policies(id) ON DELETE CASCADE,
    version_number VARCHAR(20) NOT NULL,
    content_markdown TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
        CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'ARCHIVED')),
    sha256_hash CHAR(64),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    approval_ip INET,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (policy_id, version_number)
);

CREATE TABLE policy_acknowledgments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_version_id UUID NOT NULL REFERENCES policy_versions(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    is_board_member BOOLEAN NOT NULL DEFAULT FALSE,
    acknowledged_at TIMESTAMPTZ,
    UNIQUE (policy_version_id, organization_id, user_id)
);

CREATE TABLE policy_local_addenda (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    policy_version_id UUID NOT NULL REFERENCES policy_versions(id) ON DELETE CASCADE, -- Versão da política de grupo
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,     -- Subsidiária que acrescenta a adenda
    content_markdown TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'PUBLISHED', 'ARCHIVED')),
    sha256_hash CHAR(64),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    approval_ip INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (policy_version_id, organization_id)
);

ALTER TABLE control_exceptions
    ADD CONSTRAINT fk_exception_policy FOREIGN KEY (policy_id) REFERENCES policies(id) ON DELETE CASCADE;

-- Imutabilidade das versões aprovadas: só é permitido avançar o estado (APPROVED -> PUBLISHED -> ARCHIVED)
CREATE OR REPLACE FUNCTION protect_approved_versions()
RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status IN ('APPROVED', 'PUBLISHED', 'ARCHIVED') THEN
        IF TG_OP = 'DELETE' THEN
            RAISE EXCEPTION 'Versões aprovadas não podem ser removidas';
        END IF;
        IF NEW.content_markdown IS DISTINCT FROM OLD.content_markdown
           OR NEW.sha256_hash IS DISTINCT FROM OLD.sha256_hash
           OR NEW.approved_by IS DISTINCT FROM OLD.approved_by
           OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
           OR NOT ((OLD.status = 'APPROVED' AND NEW.status IN ('APPROVED', 'PUBLISHED', 'ARCHIVED'))
                OR (OLD.status = 'PUBLISHED' AND NEW.status IN ('PUBLISHED', 'ARCHIVED'))
                OR (OLD.status = 'ARCHIVED' AND NEW.status = 'ARCHIVED')) THEN
            RAISE EXCEPTION 'Versões aprovadas são imutáveis';
        END IF;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_protect_policy_versions
BEFORE UPDATE OR DELETE ON policy_versions
FOR EACH ROW EXECUTE FUNCTION protect_approved_versions();

CREATE TRIGGER trg_protect_policy_addenda
BEFORE UPDATE OR DELETE ON policy_local_addenda
FOR EACH ROW EXECUTE FUNCTION protect_approved_versions();

-- Formação e sensibilização (órgãos de direção: NIS2 Art. 20.º, n.º 2; colaboradores: ISO A.6.3, NIS2 Art. 21.º, n.º 2, al. g))
CREATE TABLE training_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    course_name VARCHAR(255) NOT NULL,
    audience VARCHAR(20) NOT NULL CHECK (audience IN ('BOARD', 'STAFF', 'PRIVILEGED_IT', 'DEVELOPERS')),
    completed_at TIMESTAMPTZ,
    valid_until DATE,
    certificate_evidence_id UUID, -- FK adicionada após a tabela evidences
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Revisão pela direção (ISO/IEC 27001:2022, 9.3) e objetivos de segurança (6.2)
CREATE TABLE management_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    review_date DATE NOT NULL,
    inputs JSONB NOT NULL,      -- Entradas 9.3.2 (estado de ações, alterações, desempenho, auditorias, riscos, oportunidades)
    decisions TEXT NOT NULL,    -- Saídas 9.3.3 (melhorias e alterações ao SGSI)
    attendees UUID[] NOT NULL,
    minutes_evidence_id UUID,   -- FK adicionada após a tabela evidences
    approved_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE security_objectives (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    kpi_code VARCHAR(50), -- Ligação à biblioteca de KPIs/KRIs do módulo reporting
    target_value NUMERIC(10,2),
    current_value NUMERIC(10,2),
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    due_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'ON_TRACK' CHECK (status IN ('ON_TRACK', 'AT_RISK', 'OFF_TRACK', 'ACHIEVED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 7. INCIDENTES NIS2 E VIOLAÇÕES DE DADOS RGPD (PRAZOS 24H / 72H / 1 MÊS)
-- ============================================================================
CREATE TABLE security_incidents (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    description TEXT NOT NULL,
    severity VARCHAR(20) NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    significance_criteria JSONB NOT NULL DEFAULT '{}',
    is_nis2_significant BOOLEAN NOT NULL DEFAULT FALSE,
    is_personal_data_breach BOOLEAN NOT NULL DEFAULT FALSE, -- Ativa os prazos RGPD (Art. 33.º / 34.º)
    gdpr_risk_level VARCHAR(20) CHECK (gdpr_risk_level IN ('UNLIKELY', 'RISK', 'HIGH_RISK')),
    detected_at TIMESTAMPTZ NOT NULL,
    aware_at TIMESTAMPTZ,      -- Tomada de conhecimento; início da contagem dos prazos legais
    impact_ended_at TIMESTAMPTZ, -- Fim do impacto significativo (perfil PT)
    early_warning_due_at TIMESTAMPTZ,
    early_warning_submitted_at TIMESTAMPTZ,
    notification_due_at TIMESTAMPTZ,
    notification_submitted_at TIMESTAMPTZ,
    final_report_due_at TIMESTAMPTZ,
    final_report_submitted_at TIMESTAMPTZ,
    status VARCHAR(30) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CONTAINED', 'RESOLVED', 'CLOSED')),
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- Os campos *_due_at / *_submitted_at são cache da submissão mais recente de cada etapa NIS2;
-- a fonte de verdade de todas as comunicações regulatórias é incident_submissions.

CREATE TABLE incident_submissions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id UUID NOT NULL REFERENCES security_incidents(id) ON DELETE RESTRICT, -- Registos regulatórios não são apagados em cascata
    organization_id UUID NOT NULL REFERENCES organizations(id),
    regime VARCHAR(10) NOT NULL CHECK (regime IN ('NIS2', 'GDPR')),
    stage VARCHAR(30) NOT NULL CHECK (stage IN (
        'EARLY_WARNING', 'NOTIFICATION', 'INTERMEDIATE_REPORT', 'PROGRESS_REPORT', 'END_OF_IMPACT', 'FINAL_REPORT', -- NIS2
        'SA_NOTIFICATION', 'SA_SUPPLEMENT', 'DATA_SUBJECT_COMMUNICATION')),                                      -- RGPD
    recipient VARCHAR(100) NOT NULL, -- Ex.: 'CNCS', 'CNPD', 'TITULARES'
    due_at TIMESTAMPTZ,
    submitted_at TIMESTAMPTZ,
    submitted_by UUID REFERENCES users(id),
    payload JSONB NOT NULL,
    sha256_hash CHAR(64),
    external_reference VARCHAR(100), -- N.º atribuído pela plataforma do CNCS / CNPD
    delay_justification TEXT,        -- Obrigatória se submitted_at > due_at (RGPD Art. 33.º, n.º 1)
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_incident_submissions_due ON incident_submissions (due_at) WHERE submitted_at IS NULL;

CREATE TABLE incident_timeline_entries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    incident_id UUID NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
    entry_type VARCHAR(30) NOT NULL CHECK (entry_type IN ('NOTE', 'CONTAINMENT', 'IOC', 'REGULATORY_SUBMISSION', 'STATUS_CHANGE')),
    content TEXT NOT NULL,
    metadata JSONB,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 8. CADEIA DE ABASTECIMENTO E FORNECEDORES (TPRM)
-- ============================================================================
CREATE TABLE vendors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    service_category VARCHAR(100) NOT NULL,
    is_group_shared BOOLEAN NOT NULL DEFAULT FALSE,
    tier VARCHAR(30) NOT NULL CHECK (tier IN ('TIER_1_CRITICAL', 'TIER_2_HIGH', 'TIER_3_STANDARD')),
    inherent_risk_score INT NOT NULL CHECK (inherent_risk_score BETWEEN 1 AND 25),
    residual_risk_score INT CHECK (residual_risk_score BETWEEN 1 AND 25),
    has_iso27001 BOOLEAN NOT NULL DEFAULT FALSE,
    has_soc2 BOOLEAN NOT NULL DEFAULT FALSE,
    contract_clauses_status JSONB NOT NULL DEFAULT '{}',
    next_review_date DATE,
    status VARCHAR(30) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ONBOARDING', 'ACTIVE', 'UNDER_REVIEW', 'OFFBOARDED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE vendor_assessments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    questionnaire_name VARCHAR(255) NOT NULL,
    responses JSONB NOT NULL,
    calculated_score NUMERIC(5,2),
    reviewed_by UUID REFERENCES users(id),
    completed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 9. COFRE DE EVIDÊNCIAS E CONECTORES AUTOMATIZADOS
-- ============================================================================
CREATE TABLE evidences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    source_type VARCHAR(20) NOT NULL DEFAULT 'MANUAL_UPLOAD' CHECK (source_type IN ('MANUAL_UPLOAD', 'API_WEBHOOK', 'SYSTEM_GENERATED')),
    file_path TEXT NOT NULL,
    mime_type VARCHAR(100) NOT NULL,
    file_size_bytes BIGINT NOT NULL,
    sha256_hash CHAR(64) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'VALID' CHECK (status IN ('VALID', 'EXPIRING_SOON', 'EXPIRED', 'REJECTED')),
    valid_from DATE NOT NULL DEFAULT CURRENT_DATE,
    valid_until DATE,
    uploaded_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE control_evidences (
    organization_control_id UUID NOT NULL REFERENCES organization_controls(id) ON DELETE CASCADE,
    evidence_id UUID NOT NULL REFERENCES evidences(id) ON DELETE CASCADE,
    PRIMARY KEY (organization_control_id, evidence_id)
);

CREATE TABLE evidence_collectors (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    target_control_id UUID NOT NULL REFERENCES framework_controls(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    token_hash CHAR(64) UNIQUE NOT NULL,
    validity_days INT NOT NULL DEFAULT 30,
    last_received_at TIMESTAMPTZ,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '365 days', -- Rotação obrigatória do token
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE training_records
    ADD CONSTRAINT fk_training_certificate FOREIGN KEY (certificate_evidence_id) REFERENCES evidences(id) ON DELETE SET NULL;
ALTER TABLE management_reviews
    ADD CONSTRAINT fk_review_minutes FOREIGN KEY (minutes_evidence_id) REFERENCES evidences(id) ON DELETE SET NULL;

-- ============================================================================
-- 10. PRIVACIDADE E PROTEÇÃO DE DADOS (RGPD / LEI N.º 58/2019)
-- ============================================================================
CREATE TABLE processing_activities ( -- Registo das Atividades de Tratamento (RoPA, Art. 30.º)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    name VARCHAR(255) NOT NULL,
    role VARCHAR(20) NOT NULL CHECK (role IN ('CONTROLLER', 'JOINT_CONTROLLER', 'PROCESSOR')),
    purposes TEXT NOT NULL,
    lawful_basis VARCHAR(30) NOT NULL CHECK (lawful_basis IN ('CONSENT', 'CONTRACT', 'LEGAL_OBLIGATION', 'VITAL_INTERESTS', 'PUBLIC_TASK', 'LEGITIMATE_INTERESTS')),
    data_subject_categories TEXT[] NOT NULL,
    personal_data_categories TEXT[] NOT NULL,
    special_categories BOOLEAN NOT NULL DEFAULT FALSE, -- Art. 9.º / 10.º
    recipients TEXT[],
    international_transfers JSONB,  -- País, mecanismo (decisão de adequação, SCC, BCR) e TIA
    retention_period TEXT NOT NULL,
    security_measures_summary TEXT, -- Ligação aos controlos ISO via processing_activity_controls
    business_process_id UUID REFERENCES business_processes(id) ON DELETE SET NULL,
    owner_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
    dpia_required BOOLEAN,          -- Resultado da triagem DPIA (Art. 35.º, n.º 3 e lista da CNPD)
    next_review_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE processing_activity_vendors ( -- Subcontratantes (Art. 28.º)
    processing_activity_id UUID NOT NULL REFERENCES processing_activities(id) ON DELETE CASCADE,
    vendor_id UUID NOT NULL REFERENCES vendors(id) ON DELETE CASCADE,
    dpa_signed BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (processing_activity_id, vendor_id)
);

CREATE TABLE processing_activity_controls (
    processing_activity_id UUID NOT NULL REFERENCES processing_activities(id) ON DELETE CASCADE,
    organization_control_id UUID NOT NULL REFERENCES organization_controls(id) ON DELETE CASCADE,
    PRIMARY KEY (processing_activity_id, organization_control_id)
);

CREATE TABLE dpias ( -- Avaliações de Impacto sobre a Proteção de Dados (Art. 35.º)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    processing_activity_id UUID NOT NULL REFERENCES processing_activities(id) ON DELETE CASCADE,
    necessity_assessment TEXT NOT NULL,
    risks_to_rights JSONB NOT NULL,     -- Riscos para os direitos e liberdades (probabilidade x gravidade)
    mitigation_measures TEXT NOT NULL,
    residual_risk VARCHAR(20) NOT NULL CHECK (residual_risk IN ('LOW', 'MEDIUM', 'HIGH')),
    dpo_opinion TEXT,                   -- Parecer do EPD (Art. 35.º, n.º 2)
    prior_consultation_required BOOLEAN NOT NULL DEFAULT FALSE, -- Art. 36.º: risco residual elevado
    status VARCHAR(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'IN_REVIEW', 'APPROVED', 'REQUIRES_REVIEW')),
    approved_by UUID REFERENCES users(id),
    approved_at TIMESTAMPTZ,
    next_review_date DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE data_subject_requests ( -- Pedidos de titulares (Art. 15.º a 22.º; prazo Art. 12.º, n.º 3)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    request_type VARCHAR(30) NOT NULL CHECK (request_type IN ('ACCESS', 'RECTIFICATION', 'ERASURE', 'RESTRICTION', 'PORTABILITY', 'OBJECTION', 'AUTOMATED_DECISION')),
    requester_reference VARCHAR(255) NOT NULL, -- Referência pseudonimizada; dados de identificação ficam cifrados
    requester_details_enc BYTEA,
    received_at TIMESTAMPTZ NOT NULL,
    identity_verified_at TIMESTAMPTZ,
    due_at TIMESTAMPTZ NOT NULL,       -- received_at + 1 mês
    extended_due_at TIMESTAMPTZ,       -- Prorrogação até mais 2 meses, com fundamentação comunicada ao titular
    extension_reason TEXT,
    status VARCHAR(20) NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED', 'VERIFYING', 'IN_PROGRESS', 'COMPLETED', 'REJECTED')),
    response_summary TEXT,
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    closed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 11. AUDITORIAS, ATESTAÇÕES, NÃO CONFORMIDADES E TRILHO IMUTÁVEL
-- ============================================================================
CREATE TABLE audits (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    title VARCHAR(255) NOT NULL,
    audit_type VARCHAR(30) NOT NULL CHECK (audit_type IN ('INTERNAL_GROUP', 'INTERNAL_LOCAL', 'EXTERNAL_CERTIFICATION', 'SOC2_TYPE_I', 'SOC2_TYPE_II', 'REGULATORY_INSPECTION')),
    framework_id UUID NOT NULL REFERENCES frameworks(id),
    lead_auditor_id UUID REFERENCES users(id),
    audit_firm VARCHAR(255),
    scheduled_date DATE NOT NULL,
    period_start DATE, -- SOC 2 Type II: início da janela de observação (Type I: data de referência)
    period_end DATE,
    opinion VARCHAR(20) CHECK (opinion IN ('UNQUALIFIED', 'QUALIFIED', 'ADVERSE', 'DISCLAIMER')), -- Opinião SOC 2
    status VARCHAR(20) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED', 'IN_PROGRESS', 'COMPLETED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (audit_type <> 'SOC2_TYPE_II' OR (period_start IS NOT NULL AND period_end > period_start))
);

ALTER TABLE control_tests
    ADD CONSTRAINT fk_control_test_audit FOREIGN KEY (audit_id) REFERENCES audits(id) ON DELETE SET NULL;

CREATE TABLE audit_requests ( -- Lista de pedidos do auditor (PBC) com ligação às evidências
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
    organization_control_id UUID REFERENCES organization_controls(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    assignee_id UUID REFERENCES users(id) ON DELETE SET NULL,
    due_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SUBMITTED', 'ACCEPTED', 'RETURNED')),
    evidence_ids UUID[] NOT NULL DEFAULT '{}',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_findings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    audit_id UUID NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
    control_id UUID REFERENCES framework_controls(id) ON DELETE SET NULL,
    finding_type VARCHAR(30) NOT NULL CHECK (finding_type IN ('MAJOR_NC', 'MINOR_NC', 'OBSERVATION', 'OFI')),
    description TEXT NOT NULL,
    root_cause TEXT,
    corrective_action TEXT,
    owner_user_id UUID REFERENCES users(id),
    due_date DATE,
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CAPA_SUBMITTED', 'VERIFIED_CLOSED')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID, -- Sem FK: um ON DELETE SET NULL geraria um UPDATE bloqueado pelo trigger de imutabilidade
    user_id UUID,         -- Sem FK, pelo mesmo motivo; o id mantém-se após a remoção do utilizador
    action VARCHAR(50) NOT NULL,
    entity_type VARCHAR(100) NOT NULL,
    entity_id VARCHAR(100) NOT NULL,
    payload_diff JSONB,
    ip_address INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_audit_logs_org_date ON audit_logs (organization_id, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_modification()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION '% is strictly append-only; UPDATE, DELETE and TRUNCATE are forbidden', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_immutable_audit_logs
BEFORE UPDATE OR DELETE ON audit_logs
FOR EACH ROW EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_immutable_audit_logs_truncate -- Os triggers por linha não cobrem TRUNCATE
BEFORE TRUNCATE ON audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION prevent_modification();

CREATE TRIGGER trg_immutable_soa_snapshots -- Snapshots da SoA são congelados após emissão
BEFORE UPDATE OR DELETE ON soa_snapshots
FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- ============================================================================
-- 12. SUPERFÍCIE DE ATAQUE EXTERNA, RATING E QUANTIFICAÇÃO FINANCEIRA
-- ============================================================================
CREATE TABLE external_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    vendor_id UUID REFERENCES vendors(id) ON DELETE CASCADE, -- Preenchido quando o ativo é de um fornecedor
    asset_type VARCHAR(20) NOT NULL CHECK (asset_type IN ('DOMAIN', 'SUBDOMAIN', 'IP', 'WEB_APP')),
    value VARCHAR(255) NOT NULL,
    ownership_verified_at TIMESTAMPTZ,     -- Prova por registo DNS TXT
    active_scan_authorized BOOLEAN NOT NULL DEFAULT FALSE,
    authorization_evidence_id UUID REFERENCES evidences(id) ON DELETE SET NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (organization_id, vendor_id, value)
);

CREATE TABLE security_findings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    external_asset_id UUID REFERENCES external_assets(id) ON DELETE CASCADE,
    factor VARCHAR(20) NOT NULL CHECK (factor IN ('DARK_WEB', 'DNS', 'SSL_TLS', 'NETWORK', 'WEB_APP')),
    severity VARCHAR(15) NOT NULL CHECK (severity IN ('CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFORMATIONAL')),
    source VARCHAR(50) NOT NULL,           -- 'INTERNAL_PASSIVE' ou nome do conector
    check_code VARCHAR(100) NOT NULL,      -- Ex.: 'DMARC_MISSING', 'TLS_CERT_EXPIRED'
    title VARCHAR(255) NOT NULL,
    details JSONB,
    recommendation TEXT,
    control_id UUID REFERENCES framework_controls(id) ON DELETE SET NULL, -- Controlo ISO associado
    status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ACCEPTED', 'RESOLVED', 'FALSE_POSITIVE')),
    first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);
CREATE INDEX idx_security_findings_open ON security_findings (organization_id, factor, severity) WHERE status = 'OPEN';

ALTER TABLE remediation_tasks
    ADD CONSTRAINT fk_task_finding FOREIGN KEY (security_finding_id) REFERENCES security_findings(id) ON DELETE SET NULL;

CREATE TABLE security_ratings ( -- Histórico diário por fator (factor = 'OVERALL' para o global)
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    vendor_id UUID REFERENCES vendors(id) ON DELETE CASCADE,
    factor VARCHAR(20) NOT NULL CHECK (factor IN ('OVERALL', 'DARK_WEB', 'DNS', 'SSL_TLS', 'NETWORK', 'WEB_APP')),
    rating_date DATE NOT NULL,
    score INT NOT NULL CHECK (score BETWEEN 0 AND 850),
    grade CHAR(1) NOT NULL CHECK (grade IN ('A', 'B', 'C', 'D', 'E')),
    open_findings INT NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX uq_security_ratings ON security_ratings (organization_id, COALESCE(vendor_id, '00000000-0000-0000-0000-000000000000'::uuid), factor, rating_date);

CREATE TABLE risk_quantifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    risk_id UUID REFERENCES risks(id) ON DELETE CASCADE,
    scenario VARCHAR(50) NOT NULL,         -- Ex.: 'RANSOMWARE', 'PROCESS_OUTAGE', 'DATA_BREACH'
    business_process_id UUID REFERENCES business_processes(id) ON DELETE SET NULL,
    assumptions JSONB NOT NULL,            -- Volume de negócios, % receita dependente, custos mín./prov./máx.
    loss_min_eur NUMERIC(15,2),
    loss_likely_eur NUMERIC(15,2),
    loss_max_eur NUMERIC(15,2),
    loss_p10_eur NUMERIC(15,2),
    loss_p50_eur NUMERIC(15,2),
    loss_p90_eur NUMERIC(15,2),
    daily_revenue_loss_eur NUMERIC(15,2),
    reputational_loss_eur NUMERIC(15,2),
    regulatory_fine_cap_eur NUMERIC(15,2), -- Teto informativo, não somado
    ransomware_susceptibility NUMERIC(5,2) CHECK (ransomware_susceptibility BETWEEN 0 AND 100),
    calculated_at TIMESTAMPTZ,
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE industry_benchmarks ( -- Catálogo global, apenas fontes publicadas e identificadas
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sector VARCHAR(100) NOT NULL,
    metric VARCHAR(50) NOT NULL CHECK (metric IN ('RANSOMWARE_SUSCEPTIBILITY', 'SECURITY_RATING', 'COMPLIANCE_SCORE')),
    value NUMERIC(10,2) NOT NULL,
    source_name VARCHAR(255) NOT NULL,
    source_year INT NOT NULL,
    UNIQUE (sector, metric, source_year)
);

-- ============================================================================
-- 13. REPORTING, HISTÓRICO DE CUMPRIMENTO E NOTIFICAÇÕES
-- ============================================================================
CREATE TABLE compliance_snapshots ( -- Fotografia diária (worker) que alimenta tendências e heatmaps
    id BIGSERIAL PRIMARY KEY,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    framework_id UUID NOT NULL REFERENCES frameworks(id) ON DELETE CASCADE,
    domain VARCHAR(255),            -- NULL = pontuação global do referencial
    snapshot_date DATE NOT NULL,
    score NUMERIC(5,2) NOT NULL,
    controls_total INT NOT NULL,
    controls_implemented INT NOT NULL,
    controls_in_progress INT NOT NULL,
    controls_needs_review INT NOT NULL,
    controls_not_started INT NOT NULL,
    controls_not_applicable INT NOT NULL,
    mapping_version VARCHAR(20),
    UNIQUE (organization_id, framework_id, domain, snapshot_date)
);
CREATE INDEX idx_compliance_snapshots_lookup ON compliance_snapshots (framework_id, snapshot_date, organization_id);

CREATE TABLE kpi_definitions ( -- Biblioteca de KPIs/KRIs (catálogo global + personalizados por organização)
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE, -- NULL = catálogo da plataforma
    code VARCHAR(50) NOT NULL,
    name VARCHAR(255) NOT NULL,
    kind VARCHAR(5) NOT NULL CHECK (kind IN ('KPI', 'KRI')),
    query_key VARCHAR(100) NOT NULL, -- Métrica calculada no backend (sem SQL livre)
    unit VARCHAR(20) NOT NULL,
    green_threshold NUMERIC(10,2),
    red_threshold NUMERIC(10,2),
    higher_is_better BOOLEAN NOT NULL DEFAULT TRUE,
    UNIQUE (organization_id, code)
);

CREATE TABLE kpi_measurements (
    id BIGSERIAL PRIMARY KEY,
    kpi_id UUID NOT NULL REFERENCES kpi_definitions(id) ON DELETE CASCADE,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    measured_on DATE NOT NULL,
    value NUMERIC(12,2) NOT NULL,
    UNIQUE (kpi_id, organization_id, measured_on)
);

CREATE TABLE report_definitions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    template_code VARCHAR(50) NOT NULL, -- Ex.: 'BOARD_QUARTERLY', 'FRAMEWORK_STATUS', 'NIS2_ANNUAL', 'ROPA_EXPORT', 'DASHBOARD_SNAPSHOT'
    name VARCHAR(255) NOT NULL,
    parameters JSONB NOT NULL DEFAULT '{}', -- Referenciais, entidades, período, secções
    output_format VARCHAR(10) NOT NULL DEFAULT 'PDF' CHECK (output_format IN ('PDF', 'XLSX', 'CSV', 'PPTX', 'JSON')),
    schedule_cron VARCHAR(50),               -- Agendamento pg-boss (NULL = apenas a pedido)
    recipients UUID[] NOT NULL DEFAULT '{}', -- Utilizadores da plataforma (o envio respeita o RBAC de cada um)
    created_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE report_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    report_definition_id UUID REFERENCES report_definitions(id) ON DELETE SET NULL,
    organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
    status VARCHAR(20) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED')),
    file_path TEXT,
    sha256_hash CHAR(64),
    data_as_of TIMESTAMPTZ,
    requested_by UUID REFERENCES users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMPTZ
);

CREATE TABLE notifications (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    organization_id UUID REFERENCES organizations(id) ON DELETE CASCADE,
    category VARCHAR(30) NOT NULL CHECK (category IN ('DEADLINE', 'INCIDENT', 'APPROVAL', 'EVIDENCE_EXPIRY', 'REPORT_READY', 'ASSIGNMENT')),
    title VARCHAR(255) NOT NULL,
    link VARCHAR(500),
    channel VARCHAR(10) NOT NULL DEFAULT 'IN_APP' CHECK (channel IN ('IN_APP', 'EMAIL')),
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- 14. ROW-LEVEL SECURITY (SEGUNDA BARREIRA CONTRA IDOR)
-- ============================================================================
-- Padrão aplicado a TODAS as tabelas com organization_id (exemplo para risks).
-- Tabelas filhas sem organization_id (ex.: assessment_responses, policy_versions, vendor_assessments,
-- control_evidences) recebem a coluna organization_id desnormalizada ou uma política com EXISTS sobre a tabela-mãe.
ALTER TABLE risks ENABLE ROW LEVEL SECURITY;
ALTER TABLE risks FORCE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON risks
    USING (organization_id = ANY (current_setting('app.org_ids', true)::uuid[]))
    WITH CHECK (organization_id = ANY (current_setting('app.org_ids', true)::uuid[]));

-- Recursos partilhados pela Holding (leitura nas descendentes), ex.: vendors
CREATE POLICY group_shared_read ON vendors FOR SELECT
    USING (is_group_shared AND organization_id = ANY (current_setting('app.ancestor_org_ids', true)::uuid[]));

-- Permissões do role aplicacional
-- GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO vciso_app;
-- REVOKE UPDATE, DELETE, TRUNCATE ON audit_logs FROM vciso_app;
```

## 8. Estrutura de Diretórios e Deployment Bare-Metal Ubuntu

A aplicação será instalada em `/opt/vciso-platform` sob um utilizador dedicado de sistema sem privilégios de root (`vciso`).

```text
/opt/vciso-platform/
├── ecosystem.config.cjs            # Configuração PM2 (API 2 instâncias + 1 worker pg-boss, limite 1GB RAM/processo)
├── package.json                    # Monorepo workspaces (npm/pnpm)
├── deploy/
│   ├── setup-ubuntu.sh             # Provisionamento (Node 20, Postgres 16, Nginx, PM2 - sem UFW)
│   ├── nginx-proxy-params.conf     # Cabeçalhos comuns de proxy para a API
│   ├── nginx-vciso.conf            # TLS (Certbot) + Redirect 80→443 + Cabeçalhos de segurança + Rate limiting + Static Frontend
│   └── postgres-tuning.conf        # Ajustes de memória para 8GB RAM
├── storage/
│   ├── evidence/                   # Cofre local de evidências (fora do webroot)
│   └── reports/                    # Relatórios e Audit Packs gerados (fora do webroot)
├── apps/
│   ├── api/                        # Backend NestJS Modular
│   │   ├── prisma/                 # Schema, Migrations e Seeds (ISO 27001 + NIS2)
│   │   └── src/
│   │       ├── common/             # Guards (RBAC), Decorators, Interceptors (Tenant/Audit)
│   │       ├── modules/
│   │       │   ├── auth/
│   │       │   ├── organizations/
│   │       │   ├── rbac/
│   │       │   ├── frameworks/
│   │       │   ├── assessments/
│   │       │   ├── risks/
│   │       │   ├── governance/
│   │       │   ├── incidents/
│   │       │   ├── vendors/
│   │       │   ├── evidence/
│   │       │   ├── privacy/
│   │       │   ├── exposure/
│   │       │   ├── audit/
│   │       │   └── reporting/
│   │       ├── jobs/               # Handlers pg-boss (executados apenas pelo worker)
│   │       ├── main.ts             # Arranque da API
│   │       └── worker.ts           # Arranque do worker pg-boss
│   └── web/                        # Frontend React + Vite (compilado para dist/)
│       └── src/
│           ├── components/         # UI Components + OrgSwitcher + charts/ (biblioteca C1–C17, secção 6.4)
│           ├── hooks/              # Hooks de permissões (usePermission) e API
│           ├── layouts/            # Sidebar adaptativa ao papel RBAC e contexto da empresa
│           ├── styles/             # Design tokens (Light/Dark) e fontes Inter/JetBrains Mono
│           └── features/           # Espelho dos módulos do backend + Dashboards
└── docs/
    └── vciso.md                    # Esta especificação
```

### 8.1. Configuração do PM2 (`ecosystem.config.cjs`)

```javascript
module.exports = {
  apps: [
    {
      name: 'vciso-api',
      script: '/opt/vciso-platform/apps/api/dist/main.js',
      instances: 2, // API sem tarefas agendadas; com o worker, deixa 3 cores livres para PostgreSQL, Nginx e SO
      exec_mode: 'cluster',
      max_memory_restart: '1G', // Proteção rígida contra OOM nos 8 GB RAM
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 3000,
      },
      error_file: '/var/log/vciso/api-error.log',
      out_file: '/var/log/vciso/api-out.log',
      merge_logs: true,
      time: true,
    },
    {
      name: 'vciso-worker',
      script: '/opt/vciso-platform/apps/api/dist/worker.js', // pg-boss: agendamentos, Audit Pack, relatórios, snapshots, expiração de evidências
      instances: 1,
      exec_mode: 'fork', // Instância única: os agendamentos pg-boss executam uma vez por ocorrência
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
      },
      error_file: '/var/log/vciso/worker-error.log',
      out_file: '/var/log/vciso/worker-out.log',
      time: true,
    },
  ],
};
```

### 8.2. Configuração do Nginx (`deploy/nginx-vciso.conf`)

```nginx
# Zonas de rate limiting (contexto http)
limit_req_zone $binary_remote_addr zone=vciso_api:10m rate=20r/s;
limit_req_zone $binary_remote_addr zone=vciso_auth:10m rate=5r/m;

upstream vciso_api_upstream {
    server 127.0.0.1:3000;
    keepalive 32;
}

# HTTP: apenas desafio ACME (Certbot) e redirecionamento para HTTPS
server {
    listen 80;
    listen [::]:80;
    server_name grc.exemplo.pt;

    location /.well-known/acme-challenge/ {
        root /var/www/certbot;
    }

    location / {
        return 301 https://$host$request_uri;
    }
}

server {
    listen 443 ssl http2;      # Nginx 1.24 (Ubuntu 24.04); a partir de 1.25.1 usar 'http2 on;'
    listen [::]:443 ssl http2;
    server_name grc.exemplo.pt;

    ssl_certificate     /etc/letsencrypt/live/grc.exemplo.pt/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/grc.exemplo.pt/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_prefer_server_ciphers off;
    ssl_session_timeout 1d;
    ssl_session_cache shared:VCISO_SSL:10m;
    ssl_session_tickets off;

    server_tokens off;
    client_max_body_size 50M;

    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml;

    # Cabeçalhos de segurança (always = também em respostas de erro)
    add_header Strict-Transport-Security "max-age=63072000; includeSubDomains" always;
    add_header X-Content-Type-Options "nosniff" always;
    add_header X-Frame-Options "DENY" always;
    add_header Referrer-Policy "strict-origin-when-cross-origin" always;
    add_header Permissions-Policy "camera=(), microphone=(), geolocation=()" always;
    add_header Content-Security-Policy "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" always;

    root /opt/vciso-platform/apps/web/dist;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    location /api/v1/auth/ {
        limit_req zone=vciso_auth burst=10 nodelay;
        include /opt/vciso-platform/deploy/nginx-proxy-params.conf;
        proxy_pass http://vciso_api_upstream;
    }

    location /api/ {
        limit_req zone=vciso_api burst=40 nodelay;
        include /opt/vciso-platform/deploy/nginx-proxy-params.conf;
        proxy_pass http://vciso_api_upstream;
    }
}

# deploy/nginx-proxy-params.conf
# proxy_http_version 1.1;
# proxy_set_header Connection "";          # Necessário para o keepalive com o upstream
# proxy_set_header Host $host;
# proxy_set_header X-Real-IP $remote_addr;
# proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
# proxy_set_header X-Forwarded-Proto $scheme;
```

* A API NestJS deve confiar apenas no proxy local (`app.set('trust proxy', 'loopback')`) para que o IP gravado nas aprovações e no `audit_logs` seja o do cliente.

* Os certificados são emitidos com `certbot certonly --webroot -w /var/www/certbot -d grc.exemplo.pt` e renovados pelo *timer* `certbot.timer`, com `--deploy-hook "systemctl reload nginx"`. O domínio `grc.exemplo.pt` é ilustrativo.

* A CSP permite `'unsafe-inline'` apenas em estilos (exigido por bibliotecas de gráficos); rever se o *build* o dispensar.

### 8.3. Parâmetros PostgreSQL 16 (`deploy/postgres-tuning.conf`)

```ini
listen_addresses = 'localhost'
port = 5432
max_connections = 100

shared_buffers = 2GB
effective_cache_size = 5GB
work_mem = 16MB
maintenance_work_mem = 512MB

max_worker_processes = 6
max_parallel_workers_per_gather = 2
max_parallel_workers = 4
random_page_cost = 1.1
effective_io_concurrency = 200

wal_buffers = 16MB
min_wal_size = 1GB
max_wal_size = 4GB
checkpoint_completion_target = 0.9
```

## 9. Roteiro de Implementação para o Agente de IA

O desenvolvimento deve seguir estritamente esta ordem incremental:

1. **Fase 1 (Base de Dados, Multi-Tenancy e RBAC):** Inicializar o monorepo (`apps/api` e `apps/web`), configurar o esquema PostgreSQL 16 com `ltree` e `pgcrypto`, os *roles* `vciso_owner`/`vciso_app`, as políticas de *Row-Level Security*, a autenticação (Argon2id, MFA TOTP obrigatório, JWT de curta duração + *refresh token* rotativo) e o guarda hierárquico RBAC (`Holding -> Sub-empresa`).

2. **Fase 2 (Design System & Shell da Aplicação):** Configurar TailwindCSS, tokens de cor (Light/Dark), fontes `Inter` e `JetBrains Mono`, Topbar com `OrgSwitcher` hierárquico, banner condicional de sala de crise e Sidebar adaptativa ao RBAC.

3. **Fase 3 (Motor Multi-Referencial & Matriz Visual):** Criar os *seeds* completos dos 93 controlos da ISO/IEC 27001:2022 (referencial pivô), dos requisitos da NIS2, dos *Trust Services Criteria* do SOC 2 e dos requisitos do RGPD, com os mapeamentos versionados para o pivô; implementar o âmbito de referenciais por entidade, o motor de *cross-mapping* e a matriz/diagrama de rastreabilidade cruzada.

4. **Fase 4 (Core vCISO, BIA, Riscos & SoA):** Implementar o enquadramento NIS2 (com versões e efeito de grupo), diagnóstico de maturidade com gerador de vagas de remediação, BIA, matriz de riscos 5x5 (*Heatmap* interativo), exceções e o gerador de SoA com snapshots imutáveis.

5. **Fase 5 (Governação, Incidentes, Privacidade & TPRM):** Construir o fluxo de aprovação de políticas e adendas locais (com hash SHA-256 e MFA), formação, revisão pela direção, o módulo de incidentes com prazos NIS2/RGPD por perfil de jurisdição e `incident_submissions`, o módulo de privacidade (RoPA, DPIA, pedidos de titulares) e a gestão de fornecedores (TPRM).

6. **Fase 6 (Evidências, Testes de Controlos & Auditorias):** Desenvolver o cofre de evidências com expiração automática e webhooks, os testes de controlos (ToD/ToE), as janelas SOC 2 Type II, a lista de pedidos do auditor (PBC) e o gerador assíncrono de pacotes ZIP de auditoria.

7. **Fase 7 (Reporting, Heatmaps, Exposição & Dashboards Executivos):** Implementar o *snapshot* diário de cumprimento, a biblioteca de KPIs/KRIs (incluindo a pontuação de postura), os modelos de relatório agendáveis, as vistas de heatmap, a biblioteca de componentes gráficos C1–C17, a superfície de ataque externa com *rating* 0–850, a quantificação financeira do risco e os *dashboards* interativos (Consolidado da Holding, Operacional da Entidade, Superfície de Ataque e Suscetibilidade a Ransomware).

8. **Fase 8 (Scripts Bare-Metal Ubuntu):** Gerar os ficheiros `deploy/setup-ubuntu.sh` (sem `ufw`), `deploy/nginx-vciso.conf`, `deploy/nginx-proxy-params.conf`, `ecosystem.config.cjs`, `deploy/postgres-tuning.conf` e os scripts de backup.

## 10. Requisitos Não-Funcionais Críticos

* **Firewall Desligada (`ufw`):** **Não ativar nem configurar `ufw` no sistema operativo** (garantir que permanece desligada para não conflituar com a firewall de rede externa do *provider*). A firewall externa deve expor apenas `80`/`443` e restringir o SSH a endereços de gestão.

* **Isolamento por Bind Local (`127.0.0.1`):** PostgreSQL (`listen_addresses = 'localhost'`) e API NestJS (`app.listen(3000, '127.0.0.1')`) devem escutar exclusivamente em `127.0.0.1`, expondo externamente apenas o Nginx nas portas `80` (apenas redirecionamento e ACME) e `443`.

* **Prevenção de IDOR (Defesa em Profundidade):** Todas as queries à base de dados devem obrigar a passagem pelo filtro de contexto organizacional validado pelo RBAC hierárquico **e** são sujeitas à *Row-Level Security* do PostgreSQL (secção 3.2), que bloqueia o acesso mesmo que um filtro aplicacional falhe. Testes automáticos devem verificar, para cada endpoint, que um utilizador da sub-empresa A recebe `404`/`403` ao pedir recursos da sub-empresa B.

* **Autenticação e Sessões:** Palavras-passe com Argon2id; MFA (TOTP) obrigatório para todos os utilizadores, com segredo cifrado na aplicação (AES-256-GCM, chave em ficheiro `0600` fora da base de dados e dos backups da BD); reautenticação MFA para aprovações, publicação da SoA e submissões regulatórias. *Access token* JWT com validade de 15 minutos mantido apenas em memória no frontend (nunca em `localStorage`); *refresh token* opaco em *cookie* `HttpOnly`, `Secure`, `SameSite=Strict`, com rotação a cada utilização e revogação em `user_sessions`. Proteção CSRF no endpoint de *refresh*.

* **Verificações Externas Responsáveis:** As verificações da superfície de ataque são passivas por omissão; qualquer varrimento ativo exige prova de controlo do domínio e autorização registada (`external_assets.active_scan_authorized` com evidência), e nunca é feito sobre ativos de fornecedores sem autorização escrita.

* **Segredos:** Credenciais da BD, chave JWT e chave de cifra MFA em `/etc/vciso/vciso.env` (`0600`, dono `vciso`), fora do repositório.

* **Backups Automatizados:** Tarefa `cron` diária (03:00 UTC) executa `pg_dump -Fc vciso_prod` (formato já comprimido) e backup incremental de `/opt/vciso-platform/storage/evidence` e `/opt/vciso-platform/storage/reports`. Os backups são cifrados (ex.: `restic` ou `borg`) e copiados para **um destino fora do servidor** (outro fornecedor ou região), com retenção de 7 diários, 4 semanais e 12 mensais. Um teste de reposição mensal num ambiente isolado é registado como evidência (ISO/IEC 27001:2022 A.8.13; NIS2 Art. 21.º, n.º 2, alínea c)).

## 11. Registo de Alterações (v2 e v3 — 06/12/2026)

### 11.1. Correções

| # | Secção | Problema | Correção |
| :--- | :--- | :--- | :--- |
| 1 | 4.5 | O alerta precoce NIS2 parecia depender de suspeita de ato malicioso e de impacto transfronteiriço. | As 24h aplicam-se a todo o incidente significativo; esses dois elementos passam a ser conteúdo do alerta (Art. 23.º, n.º 4, al. a)). |
| 2 | 4.5 | Critérios de significância incluíam "acesso não autorizado/impacto transfronteiriço", que não constam do Art. 23.º, n.º 3, e ignoravam o impacto potencial. | Três critérios do Art. 23.º, n.º 3 ("causou ou é suscetível de causar"), limiares do Regulamento de Execução (UE) 2024/2690 para as entidades digitais e ativação dos prazos só para entidades `ESSENTIAL`/`IMPORTANT`. |
| 3 | 4.5, 7 | Prazos contados a partir de `detected_at`; relatório final em "30 dias" (a diretiva diz 1 mês); faltavam o relatório intercalar, o prazo de 24h dos prestadores de serviços de confiança e a tabela `incident_submissions` usada pelo endpoint. | Novo `aware_at` como início da contagem, relatório final a 1 mês, etapas intercalar e de progresso, perfil `PT` configurável (DL 125/2025) e tabela `incident_submissions`. |
| 4 | 7 | As FKs `ON DELETE SET NULL` de `audit_logs` geravam um `UPDATE` bloqueado pelo trigger de imutabilidade, impedindo apagar utilizadores/organizações. O trigger também não cobria `TRUNCATE`. | FKs removidas (ids guardados como valores simples), trigger `BEFORE TRUNCATE`, *role* da aplicação só com `INSERT`/`SELECT`. Validado num PostgreSQL 16. |
| 5 | 2, 4.7, 8.1 | PM2 em *cluster* com 3 instâncias e `@nestjs/schedule`: cada `@Cron` correria 3 vezes. | `pg-boss` num processo *worker* dedicado (`fork`, 1 instância); API com 2 instâncias. O orçamento de memória (3 × 1 GB) mantém-se. |
| 6 | 8.2 | Nginx só tinha o bloco da porta 80, apesar de a secção 2 prometer TLS e *rate limiting*; `Connection 'upgrade'` em todos os pedidos anulava o `keepalive` com o upstream. | Bloco 443 com TLS 1.2/1.3 (Certbot), redirecionamento 80→443, HSTS, CSP e restantes cabeçalhos, *rate limiting* (geral e de autenticação), `Connection ""` e `trust proxy` na API. |
| 7 | 3.2, 7, 10 | A prevenção de IDOR dependia apenas do filtro aplicacional. | *Row-Level Security* como segunda barreira, com contexto por transação (`set_config(..., true)`), *roles* `vciso_owner`/`vciso_app` e testes automáticos de isolamento. |
| 8 | 3.4 | A matriz omitia `HOLDING_BOARD_MEMBER`, `ENTITY_BOARD_MEMBER` e `INCIDENT_RESPONDER` e dava aprovação de políticas/SoA aos papéis `*_ADMIN`, ao contrário da secção 4.4. | Matriz completa e alinhada com a 4.4. Aprovação reservada a CISO/administração e publicação separada da aprovação. |
| 9 | 3.3, 7 | `PLATFORM_SUPER_ADMIN` surgia como papel mas era representado por `users.is_super_admin`; `user_organization_roles.role` aceitava qualquer texto. | Clarificado na tabela de papéis; `CHECK` com a lista de papéis. |
| 10 | 4.1 | O estado `NEEDS_REVIEW` existia no enum mas não tinha pontuação; a regra "IMPLEMENTED sem evidência = 50%" era ambígua. | `NEEDS_REVIEW` = 50%, com regras claras de degradação. |
| 11 | 4.2 | `W_risco` não tinha definição nem escala na fórmula de priorização. | Definido e normalizado para `0–100`. |
| 12 | 4.2, 7 | O endpoint `nis2-scoping` não tinha onde guardar dados; o efeito de grupo da Recomendação 2003/361/CE (empresas associadas) era ignorado numa Holding. A regra das comunicações eletrónicas estava simplificada. | Tabela `nis2_scoping_assessments` versionada, consolidação dos dados do grupo e regras de qualificação corrigidas. |
| 13 | 4.4, 7 | `local_addendum` era referido mas não existia no esquema; a imutabilidade das versões aprovadas não era garantida na BD; as formações da administração não tinham tabela. | Tabelas `policy_local_addenda` e `training_records`; trigger `protect_approved_versions` (testado); snapshots da SoA imutáveis. |
| 14 | 4.1, 7 | O mapeamento não tinha versão. | `mapping_version`, `is_active` e `rationale` em `control_mappings`. |
| 15 | 4.3 | A aceitação de risco cabia só ao `HOLDING_CISO`; a SoA só exigia justificação para exclusões. | Aceitação pelo responsável do risco (ISO 6.1.3 f)) com aprovação adicional da Holding acima do apetite; justificação de inclusão e exclusão (6.1.3 d)). |
| 16 | 7 | `mfa_secret` em texto simples; nada sobre o armazenamento de tokens; `status` livre em incidentes e riscos. | `mfa_secret_enc` + `mfa_enabled`, tabela `user_sessions`, *refresh token* em *cookie* `HttpOnly` e *access token* só em memória; `CHECK` nos estados. |
| 17 | 10 | Os backups ficavam só no próprio servidor, sem cifra nem teste de reposição. | Cópia cifrada fora do servidor, retenção definida e teste de reposição mensal. |
| 18 | 2 | Node.js 20 está em fim de vida desde 30/04/2026; o PostgreSQL 16 não está nos repositórios base do Ubuntu 22.04. | Node.js 24 LTS; Ubuntu 24.04 preferencial (22.04 com o repositório PGDG). |
| 19 | 4.6 | A cláusula contratual de ≤12h aparecia como requisito NIS2. | Indicado como valor por omissão configurável, compatível com o alerta de 24h. |

### 11.2. Enriquecimento Funcional

* **Multi-referencial (4.1):** SOC 2 (TSC 2017/2022) e RGPD juntam-se à ISO 27001 e à NIS2, com modelo *hub-and-spoke* (ISO como pivô), âmbito de referenciais por entidade (`organization_frameworks`), fórmula de pontuação genérica e métrica de cobertura entre referenciais.
* **Novo módulo `privacy` (4.9):** RoPA, triagem e DPIA com consulta prévia, pedidos de titulares com prazos de 1 + 2 meses, papel `DPO` e subcontratantes/DPA ligados aos fornecedores.
* **Violações de dados RGPD (4.5):** prazos RGPD (72h à CNPD, comunicação aos titulares) em paralelo com os da NIS2 no mesmo incidente.
* **Auditoria e atestação (4.8):** SOC 2 Type I/II com janelas de observação, testes de desenho e de eficácia operacional, lista de pedidos do auditor (PBC) e programa de auditoria interna.
* **Governação (4.3, 4.4):** exceções com expiração, formação de todos os colaboradores, revisão pela direção (9.3) e objetivos de segurança (6.2).
* **Fornecedores (4.6):** revisão dos relatórios SOC 2/ISO dos fornecedores e dos CUEC.
* **Novo módulo `reporting` (4.10):** *snapshots* diários de cumprimento, biblioteca de KPIs/KRIs, 8 modelos de relatório agendáveis com hash e notificações.
* **Heatmaps de cumprimento (4.11):** Domínio × Entidade, Controlo × Estado, Referencial × Entidade, Cobertura entre Referenciais e Domínio × Tempo, com escala de cores própria.
* **Coerência:** matriz RBAC (com `DPO` e novas ações), navegação, *dashboards*, estrutura de diretórios e roteiro (agora com 8 fases) atualizados.

### 11.3. Elementos Gráficos e Exposição Externa (v3)

* **Escala de Desempenho de 5 Níveis (5.1):** escala única (`--level-1` a `--level-5`) para gauges, heatmaps e *ratings*, com notas A–E para a escala `0–850` e tons de texto com contraste adequado. Os heatmaps (4.11) passam a usá-la, com a meta como contorno.
* **Biblioteca de componentes gráficos C1–C17 (6.4):** gauge semicircular de 5 segmentos com agulha, cartão "Programa em Curso" com evolução mensal, banner de boas-vindas, cartões de KPI coloridos, *rating* de segurança externa por fator, barras empilhadas por severidade, contadores por severidade, impacto financeiro provável, comparação com a média do setor, pontuação de postura `0–10`, lista de cumprimento por referencial, donut "Vista do Atacante", gauge de risco por cenário, radar atual vs. alvo, lista de tarefas com separadores, progresso de tarefas por severidade e botão "Descarregar Relatório". Cada componente tem regras de cálculo e cores definidas.
* ***Dashboards* (6.1, 6.2) reorganizados** com estes componentes; **novas vistas** de Superfície de Ataque (6.5) e de Suscetibilidade a Ransomware e Impacto Financeiro (6.6).
* **Novo módulo `exposure` (4.12):** inventário de ativos externos com prova de domínio, verificações passivas (DNS, SSL/TLS, aplicação web), conectores para *scanners* e monitorização da *dark web*, e *rating* `0–850` por fator com penalizações por severidade.
* **Quantificação financeira do risco e índice de suscetibilidade a ransomware (4.3):** PERT/Monte Carlo a partir da BIA, com os tetos de coimas NIS2/RGPD mostrados à parte e *benchmarks* setoriais apenas de fontes identificadas.
* **Esquema:** novas tabelas `external_assets`, `security_findings`, `security_ratings`, `risk_quantifications` e `industry_benchmarks`; `remediation_tasks` ganha `severity`, `recurrence` e ligação ao problema de origem. Esquema completo validado num PostgreSQL 16.
* **Coerência:** novos modelos de relatório (`EXTERNAL_RATING`, `RANSOMWARE_SUSCEPTIBILITY`, `DASHBOARD_SNAPSHOT`), KPI `POSTURE_SCORE`, 2 linhas novas na matriz RBAC, navegação, estrutura de diretórios, roteiro e requisito de verificações externas responsáveis.

### 11.4. Pontos a Confirmar

* Os prazos do perfil `PT` (fim de impacto a 24h, relatório final a 30 dias úteis, exceção das 2 horas) vêm de análises de escritórios de advogados ao DL 125/2025 e devem ser confirmados no texto publicado no Diário da República e no Regulamento n.º 756/2026 do CNCS.
* Os pesos da pontuação de postura, as penalizações do *rating* e as fronteiras A–E são valores iniciais propostos, a calibrar com dados reais.
* Algumas obrigações do DL 125/2025 (medidas de gestão de risco e notificação) produzem efeitos de forma faseada após a regulamentação do CNCS. O calendário de aplicação a cada entidade deve ser confirmado.
