# Mapeamento de Correspondência: QNRCS ↔ ISO/IEC 27001:2022 ↔ Capacidades (1.1–5.3)

> **Nota metodológica:** Como o ficheiro específico das capacidades `1.1–5.3` não foi fornecido no contexto, este documento estabelece a matriz oficial completa entre o **Quadro Nacional de Referência para a Cibersegurança (QNRCS — CNCS)** e a **ISO/IEC 27001:2022** (Cláusulas 4–10 e Anexo A), incluindo o mapeamento estrutural para os 5 domínios de capacidades (`1.x` a `5.x`) para validação final face ao seu índice interno.

---

## 1. Visão Macro: Funções QNRCS ↔ Domínios (1.1–5.3) ↔ ISO/IEC 27001:2022

Em modelos de maturidade ou catálogos organizados em **5 áreas principais (`1.x` a `5.x`)**, a função transversal **Governar (`GR`)** do QNRCS está tipicamente agregada à área **Identificar (`1.x`)** ou distribuída pelas cláusulas de gestão do SGSI.

| Código QNRCS | Função QNRCS | Área de Capacidades (Documento) | Cláusulas SGSI (ISO 27001) | Domínios Anexo A (ISO 27001:2022) |
| :--- | :--- | :--- | :--- | :--- |
| **GR** | Governar | **1.x** (Governança e Identificação) | Cláusulas 4, 5, 6, 7, 9, 10 | **A.5** (5.1–5.6, 5.19–5.22, 5.31–5.37) |
| **ID** | Identificar | **1.x** (Governança e Identificação) | Cláusulas 4.1, 4.2, 6.1.2, 8.2 | **A.5** (5.7–5.14, 5.23) |
| **PR** | Proteger | **2.x** (Proteção) | Cláusulas 7.2, 7.3, 8.1 | **A.5** (5.15–5.18, 5.23), **A.6**, **A.7**, **A.8** (8.1–8.14, 8.18–8.34) |
| **DE** | Detetar | **3.x** (Deteção) | Cláusula 9.1 | **A.5** (5.7), **A.8** (8.15, 8.16, 8.17) |
| **RS** | Responder | **4.x** (Resposta) | Cláusula 10.2 | **A.5** (5.24, 5.25, 5.26, 5.27, 5.28) |
| **RC** | Recuperar | **5.x** (Recuperação) | Cláusula 8.1 | **A.5** (5.29, 5.30), **A.8** (8.13, 8.14) |

---

## 2. Tabela Detalhada de Correspondência (Objetivos QNRCS ↔ Controlos ISO/IEC 27001:2022)

### Função 1: Governar (`GR`) — *[Correspondência típica: 1.1–1.2]*

| Código QNRCS | Objetivo / Categoria QNRCS | Capacidade Doc. (`1.x`) | Cláusula / Controlo ISO/IEC 27001:2022 | Designação ISO/IEC 27001:2022 |
| :--- | :--- | :--- | :--- | :--- |
| **GR.1** | Contexto Organizacional | `1.1` | Cláusula 4.1, 4.2, 4.3, 4.4 | Compreensão da organização, partes interessadas e âmbito do SGSI |
| **GR.2** | Estratégia de Gestão de Risco | `1.1` / `1.2` | Cláusula 6.1.1, 6.1.2, 6.1.3 | Ações para tratar riscos e oportunidades; apreciação e tratamento do risco |
| **GR.3** | Papéis, Responsabilidades e Autoridades | `1.1` | Cláusula 5.1, 5.3 / **A.5.2**, **A.5.3**, **A.5.4** | Liderança; papéis e responsabilidades de segurança; segregação de funções |
| **GR.4** | Política de Cibersegurança | `1.1` | Cláusula 5.2 / **A.5.1** | Políticas para a segurança da informação |
| **GR.5** | Supervisão e Conformidade | `1.1` / `1.2` | Cláusula 9.2, 9.3, 10 / **A.5.31**, **A.5.35**, **A.5.36** | Auditoria interna; revisão pela gestão; requisitos legais e conformidade |
| **GR.6** | Gestão de Risco na Cadeia de Abastecimento | `1.2` | **A.5.19**, **A.5.20**, **A.5.21**, **A.5.22**, **A.5.23** | Segurança da informação nas relações com fornecedores e serviços na *cloud* |

---

### Função 2: Identificar (`ID`) — *[Correspondência típica: 1.2–1.4]*

| Código QNRCS | Objetivo / Categoria QNRCS | Capacidade Doc. (`1.x`) | Cláusula / Controlo ISO/IEC 27001:2022 | Designação ISO/IEC 27001:2022 |
| :--- | :--- | :--- | :--- | :--- |
| **ID.1** | Gestão de Ativos | `1.2` / `1.3` | **A.5.9**, **A.5.10**, **A.5.11**, **A.5.12**, **A.5.13** | Inventário de informação e ativos associados; uso aceitável; devolução; classificação e rotulagem |
| **ID.2** | Ambiente de Negócio | `1.1` / `1.2` | Cláusula 4.1, 4.2 / **A.5.5**, **A.5.6** | Contacto com autoridades e grupos de interesse especial |
| **ID.3** | Governação (Operacionalização) | `1.1` | **A.5.1**, **A.5.2**, **A.5.31** | Políticas, atribuição de responsabilidades e identificação de requisitos legais |
| **ID.4** | Avaliação de Risco | `1.3` / `1.4` | Cláusula 6.1.2, 8.2 / **A.5.7**, **A.8.8** | Apreciação do risco; inteligência de ameaças; gestão de vulnerabilidades técnicas |
| **ID.5** | Estratégia de Gestão de Risco | `1.4` | Cláusula 6.1.3, 8.3 | Plano de tratamento de riscos de segurança da informação |
| **ID.6** | Gestão de Risco na Cadeia de Abastecimento | `1.4` | **A.5.19**, **A.5.20**, **A.5.21**, **A.5.22** | Avaliação e monitorização de fornecedores e cadeias de abastecimento TIC |

---

### Função 3: Proteger (`PR`) — *[Correspondência típica: 2.1–2.6]*

| Código QNRCS | Objetivo / Categoria QNRCS | Capacidade Doc. (`2.x`) | Cláusula / Controlo ISO/IEC 27001:2022 | Designação ISO/IEC 27001:2022 |
| :--- | :--- | :--- | :--- | :--- |
| **PR.1** | Gestão de Identidades, Autenticação e Controlo de Acessos | `2.1` | **A.5.15**, **A.5.16**, **A.5.17**, **A.5.18**, **A.8.2**, **A.8.3**, **A.8.4**, **A.8.5** | Controlo de acessos; gestão de identidades; autenticação segura; direitos de acesso privilegiado |
| **PR.2** | Consciencialização e Formação | `2.2` | Cláusula 7.2, 7.3 / **A.6.3** | Competência; consciencialização, educação e formação em segurança da informação |
| **PR.3** | Segurança dos Dados | `2.3` | **A.5.14**, **A.5.33**, **A.5.34**, **A.8.10**, **A.8.11**, **A.8.12**, **A.8.24** | Transferência de informação; proteção de registos; privacidade/PII; eliminação, mascaramento, DLP e criptografia |
| **PR.4** | Processos e Procedimentos de Proteção da Informação | `2.4` | Cláusula 7.5, 8.1 / **A.5.37**, **A.8.9**, **A.8.19**, **A.8.25–A.8.32** | Procedimentos operacionais documentados; gestão de configuração; ciclo de vida de desenvolvimento seguro (SDLC) |
| **PR.5** | Manutenção | `2.5` | **A.7.13**, **A.8.8**, **A.8.19** | Manutenção de equipamentos; gestão de vulnerabilidades técnicas; instalação de software |
| **PR.6** | Tecnologia de Proteção | `2.6` | **A.7.1–A.7.12**, **A.7.14**, **A.8.1**, **A.8.7**, **A.8.20–A.8.23** | Segurança física e ambiental; proteção de *endpoints*; proteção contra *malware*; segurança de redes e filtragem web |

---

### Função 4: Detetar (`DE`) — *[Correspondência típica: 3.1–3.3]*

| Código QNRCS | Objetivo / Categoria QNRCS | Capacidade Doc. (`3.x`) | Cláusula / Controlo ISO/IEC 27001:2022 | Designação ISO/IEC 27001:2022 |
| :--- | :--- | :--- | :--- | :--- |
| **DE.1** | Anomalias e Eventos | `3.1` | **A.5.7**, **A.8.16** | Inteligência de ameaças; monitorização de atividades e deteção de comportamentos anómalos |
| **DE.2** | Monitorização Contínua de Segurança | `3.2` | Cláusula 9.1 / **A.7.4**, **A.8.15**, **A.8.16**, **A.8.17** | Monitorização física; registo de eventos (*logging*); monitorização de redes/sistemas; sincronização de relógios |
| **DE.3** | Processos de Deteção | `3.3` | **A.5.24**, **A.5.25**, **A.5.35**, **A.8.8** | Planeamento de gestão de incidentes; avaliação e decisão sobre eventos de segurança; testes e análises técnicas |

---

### Função 5: Responder (`RS`) — *[Correspondência típica: 4.1–4.5]*

| Código QNRCS | Objetivo / Categoria QNRCS | Capacidade Doc. (`4.x`) | Cláusula / Controlo ISO/IEC 27001:2022 | Designação ISO/IEC 27001:2022 |
| :--- | :--- | :--- | :--- | :--- |
| **RS.1** | Planeamento da Resposta | `4.1` | **A.5.24** | Planeamento e preparação da gestão de incidentes de segurança da informação |
| **RS.2** | Comunicações | `4.2` | Cláusula 7.4 / **A.5.5**, **A.5.6**, **A.5.26**, **A.6.8** | Comunicação interna/externa; contacto com autoridades (ex.: CERT.PT/CNCS); reporte de eventos de segurança |
| **RS.3** | Análise | `4.3` | **A.5.25**, **A.5.28** | Avaliação e decisão sobre eventos de segurança; recolha de evidências forenses |
| **RS.4** | Mitigação | `4.4` | **A.5.26** | Resposta a incidentes de segurança da informação (contenção e erradicação) |
| **RS.5** | Melhorias | `4.5` | Cláusula 10.1, 10.2 / **A.5.27** | Não conformidade e ação corretiva; melhoria contínua; aprendizagem com incidentes |

---

### Função 6: Recuperar (`RC`) — *[Correspondência típica: 5.1–5.3]*

| Código QNRCS | Objetivo / Categoria QNRCS | Capacidade Doc. (`5.x`) | Cláusula / Controlo ISO/IEC 27001:2022 | Designação ISO/IEC 27001:2022 |
| :--- | :--- | :--- | :--- | :--- |
| **RC.1** | Planeamento da Recuperação | `5.1` | **A.5.29**, **A.5.30**, **A.8.13**, **A.8.14** | Segurança da informação durante interrupções; prontidão das TIC para continuidade; cópias de segurança; redundância |
| **RC.2** | Melhorias | `5.2` | Cláusula 10.1 / **A.5.27**, **A.5.30** | Revisão pós-recuperação, testes aos planos de continuidade e atualização de procedimentos |
| **RC.3** | Comunicações | `5.3` | Cláusula 7.4 / **A.5.5**, **A.5.26**, **A.5.29** | Comunicação interna e externa durante e após a recuperação (partes interessadas e autoridades) |

---

## 3. Resumo de Controlos Anexo A (ISO/IEC 27001:2022) por Função QNRCS

* **GR (Governar):** `A.5.1`, `A.5.2`, `A.5.3`, `A.5.4`, `A.5.19`, `A.5.20`, `A.5.21`, `A.5.22`, `A.5.23`, `A.5.31`, `A.5.32`, `A.5.35`, `A.5.36`
* **ID (Identificar):** `A.5.5`, `A.5.6`, `A.5.7`, `A.5.8`, `A.5.9`, `A.5.10`, `A.5.11`, `A.5.12`, `A.5.13`, `A.8.8`
* **PR (Proteger):** `A.5.14`–`A.5.18`, `A.5.33`, `A.5.34`, `A.5.37`, `A.6.1`–`A.6.7`, `A.7.1`–`A.7.3`, `A.7.5`–`A.7.14`, `A.8.1`–`A.8.7`, `A.8.9`–`A.8.12`, `A.8.18`–`A.8.34`
* **DE (Detetar):** `A.5.7`, `A.6.8`, `A.7.4`, `A.8.15`, `A.8.16`, `A.8.17`
* **RS (Responder):** `A.5.24`, `A.5.25`, `A.5.26`, `A.5.27`, `A.5.28`
* **RC (Recuperar):** `A.5.29`, `A.5.30`, `A.8.13`, `A.8.14`