# Mapeamento Completo: ISO/IEC 27001:2022 vs. QNRCS (CNCS)

**Versão:** 1.0  
**Referenciais:** ISO/IEC 27001:2022 (SGSI) | Quadro Nacional de Referência para a Cibersegurança (QNRCS - CNCS Portugal)  
**Contexto Legal:** Regime Jurídico da Segurança do Ciberespaço (RJSC) e articulação com a Diretiva NIS2 (Decreto-Lei n.º 125/2025)  
**Objetivo:** Fornecer uma matriz de correspondência técnica e organizacional que permita às entidades com um SGSI baseado na ISO/IEC 27001:2022 demonstrar alinhamento e conformidade com os objetivos, capacidades e subcapacidades do QNRCS.

---

## 1. Sumário Executivo

O **Quadro Nacional de Referência para a Cibersegurança (QNRCS)**, publicado pelo Centro Nacional de Cibersegurança (CNCS), estabelece um conjunto de boas práticas organizacionais e técnicas destinadas a elevar a maturidade de cibersegurança das entidades públicas e privadas em Portugal. Inspirado na estrutura funcional do *NIST Cybersecurity Framework (CSF)*, o QNRCS organiza-se em **5 Objetivos** fundamentais, subdivididos em **Capacidades** e **Subcapacidades**.

A norma **ISO/IEC 27001:2022** (com o seu Anexo A reestruturado em 4 temas: *Organizacional, Pessoas, Físico e Tecnológico*) apresenta uma **cobertura superior a 85%** dos requisitos do QNRCS. A principal diferença reside na abordagem:
* **ISO/IEC 27001:2022:** Foca-se na implementação e melhoria contínua de um Sistema de Gestão de Segurança da Informação (SGSI) baseado na gestão do risco.
* **QNRCS:** Adota uma visão operacional do ciclo de vida da cibersegurança (*Identificar, Proteger, Detetar, Responder, Recuperar*), com forte enfoque na articulação com o ecossistema nacional (CNCS, CERT.PT e redes de CSIRT).

---

## 2. Visão Geral da Estrutura (QNRCS vs. ISO/IEC 27001:2022)

| Objetivo QNRCS | Foco Operacional | Principais Cláusulas ISO 27001 | Principais Temas do Anexo A (ISO 27001:2022) |
| :--- | :--- | :--- | :--- |
| **1. IDENTIFICAR** | Compreender o contexto organizacional, ativos, governação e gestão de riscos. | Cláusulas 4, 5, 6 e 8.2 | A.5 (Controlos Organizacionais: Políticas, Papéis, Ativos, Fornecedores) |
| **2. PROTEGER** | Implementar salvaguardas técnicas, físicas e humanas para limitar o impacto de eventos. | Cláusulas 7 e 8.1 | A.5 (Acessos), A.6 (Pessoas), A.7 (Físico), A.8 (Tecnológico: Cifra, Cópias de Segurança, Rede) |
| **3. DETETAR** | Desenvolver atividades para identificar atempadamente a ocorrência de incidentes. | Cláusula 9.1 | A.5.7 (Threat Intel), A.8.15 (Registos/Logs), A.8.16 (Monitorização) |
| **4. RESPONDER** | Agir de forma estruturada perante um incidente detetado para conter o seu impacto. | Cláusula 10.2 | A.5.24 a A.5.28 (Gestão de Incidentes e Evidências), A.6.8 (Reporte) |
| **5. RECUPERAR** | Manter planos de resiliência e restaurar capacidades ou serviços afetados. | Cláusula 10.1 e 10.3 | A.5.29, A.5.30 (Continuidade de Negócio e Prontidão TIC), A.8.13, A.8.14 |

---

## 3. Matriz de Mapeamento Detalhado (Objetivos e Capacidades QNRCS)

### Objetivo 1: IDENTIFICAR

| Capacidade QNRCS | Subcapacidades / Requisitos Principais | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Evidências Típicas de Conformidade |
| :--- | :--- | :--- | :--- | :--- |
| **1.1 Gestão de Ativos** | Inventário de ativos físicos e lógicos; classificação da informação; definição de proprietários; mapeamento de fluxos de dados. | — | **A.5.9** (Inventário de informação e outros ativos associados)<br>**A.5.10** (Utilização aceitável)<br>**A.5.12** (Classificação da informação)<br>**A.5.13** (Rotulagem da informação) | Inventário de ativos atualizado; Política de Classificação da Informação; Diagramas de arquitetura e fluxos de rede. |
| **1.2 Ambiente de Negócio** | Identificação da missão, objetivos, partes interessadas, dependências críticas e serviços essenciais/importantes. | **4.1** (Compreender a organização e o seu contexto)<br>**4.2** (Partes interessadas)<br>**4.3** (Âmbito do SGSI) | **A.5.31** (Requisitos legais, estatutários, regulamentares e contratuais) | Documento de Contexto da Organização; Matriz de Partes Interessadas e Requisitos Legais; Análise de Impacto no Negócio (BIA). |
| **1.3 Governação** | Política de cibersegurança; definição de papéis e responsabilidades; alinhamento estratégico; cumprimento legal e regulamentar. | **5.1** (Liderança e compromisso)<br>**5.2** (Política)<br>**5.3** (Papéis, responsabilidades e autoridades) | **A.5.1** (Políticas de segurança da informação)<br>**A.5.2** (Papéis e responsabilidades)<br>**A.5.3** (Segregação de funções)<br>**A.5.4** (Responsabilidades da gestão)<br>**A.5.36** (Conformidade com políticas) | Política Geral de Segurança da Informação aprovada pela Gestão; Matriz RACI; Organograma de Cibersegurança (ex.: CISO / Responsável de Segurança). |
| **1.4 Avaliação de Riscos** | Identificação de ameaças e vulnerabilidades; análise de impacto e probabilidade; registo e tratamento de riscos. | **6.1.1, 6.1.2** (Avaliação de riscos)<br>**6.1.3** (Tratamento de riscos)<br>**8.2, 8.3** (Operação do risco) | **A.5.7** (Informações sobre ameaças / *Threat Intelligence*)<br>**A.8.8** (Gestão de vulnerabilidades técnicas) | Metodologia de Gestão de Riscos; Matriz/Registo de Riscos; Plano de Tratamento de Riscos (RTP); Declaração de Aplicabilidade (SoA). |
| **1.5 Gestão de Riscos da Cadeia de Abastecimento** | Identificação de fornecedores críticos; requisitos contratuais de segurança; avaliação e monitorização contínua de terceiros. | — | **A.5.19** (Segurança nas relações com fornecedores)<br>**A.5.20** (Abordar a segurança nos acordos)<br>**A.5.21** (Gestão da segurança na cadeia de abastecimento TIC)<br>**A.5.22** (Monitorização e revisão de serviços)<br>**A.5.23** (Segurança para serviços na nuvem) | Política de Segurança para Fornecedores; Cláusulas contratuais de cibersegurança / SLA; Relatórios de auditoria ou questionários de avaliação de fornecedores. |

---

### Objetivo 2: PROTEGER

| Capacidade QNRCS | Subcapacidades / Requisitos Principais | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Evidências Típicas de Conformidade |
| :--- | :--- | :--- | :--- | :--- |
| **2.1 Gestão de Identidades e Controlo de Acessos** | Gestão do ciclo de vida de identidades; privilégio mínimo; autenticação forte (MFA); controlo de acesso físico e remoto. | — | **A.5.15** (Controlo de acessos)<br>**A.5.16** (Gestão de identidades)<br>**A.5.17** (Informação de autenticação)<br>**A.5.18** (Direitos de acesso)<br>**A.7.1 a A.7.4** (Perímetros e entrada física)<br>**A.8.2** (Direitos de acesso privilegiado)<br>**A.8.3** (Restrição de acesso à informação)<br>**A.8.5** (Autenticação segura) | Política de Controlo de Acessos; Registos de revisão periódica de acessos; Configurações de MFA; Registos de acesso físico a salas técnicas/bastidores. |
| **2.2 Sensibilização e Formação** | Programas contínuos de sensibilização; formação específica para perfis técnicos, privilegiados e órgãos de gestão. | **7.2** (Competência)<br>**7.3** (Consciencialização) | **A.6.1** (Seleção/Triagem)<br>**A.6.2** (Termos e condições de emprego)<br>**A.6.3** (Sensibilização, educação e formação)<br>**A.6.4** (Processo disciplinar)<br>**A.6.5** (Responsabilidades após cessação) | Plano Anual de Formação e Sensibilização; Registos de presença; Resultados de simulações de *phishing*; Acordos de confidencialidade (NDA). |
| **2.3 Segurança dos Dados** | Proteção de dados em repouso e em trânsito; criptografia; prevenção de fuga de informação (DLP); eliminação segura. | — | **A.5.33** (Proteção de registos)<br>**A.5.34** (Privacidade e proteção de PII)<br>**A.7.10** (Suportes de armazenamento)<br>**A.7.14** (Eliminação segura de equipamentos)<br>**A.8.10** (Eliminação de informação)<br>**A.8.11** (Mascaramento de dados)<br>**A.8.12** (Prevenção de fuga de dados - DLP)<br>**A.8.24** (Utilização de criptografia) | Política de Criptografia e Gestão de Chaves; Certificados TLS/SSL; Regras de DLP ativas; Certificados de destruição segura de suportes. |
| **2.4 Processos e Procedimentos de Proteção da Informação** | Configurações seguras (*hardening*); gestão de alterações; gestão de vulnerabilidades e *patches*; cópias de segurança (*backups*). | **7.5** (Informação documentada)<br>**8.1** (Planeamento e controlo operacional) | **A.8.9** (Gestão de configuração)<br>**A.8.13** (Cópias de segurança da informação)<br>**A.8.19** (Instalação de *software* em sistemas operacionais)<br>**A.8.25 a A.8.32** (Desenvolvimento seguro e gestão de alterações) | Normas de *Hardening* (ex.: CIS Benchmarks); Procedimento de Gestão de Alterações; Relatórios de execução e testes de restauro de *backups*; Relatórios de *patching*. |
| **2.5 Manutenção** | Manutenção preventiva e corretiva controlada de equipamentos físicos e sistemas lógicos, incluindo manutenção remota. | — | **A.7.13** (Manutenção de equipamentos)<br>**A.8.6** (Gestão de capacidade) | Registos de manutenção de infraestruturas (UPS, AVAC, servidores); Procedimento de acesso remoto controlado para manutenção. |
| **2.6 Tecnologia de Proteção** | Segmentação de redes; proteção contra *malware*; filtragem de tráfego (*firewalls*, WAF, proxies); proteção de *endpoints*. | — | **A.7.5 a A.7.9, A.7.11, A.7.12** (Segurança física e ambiental)<br>**A.8.1** (Dispositivos de utilizador final)<br>**A.8.7** (Proteção contra *malware*)<br>**A.8.20** (Segurança de redes)<br>**A.8.21** (Segurança de serviços de rede)<br>**A.8.22** (Segregação de redes)<br>**A.8.23** (Filtragem web) | Regras de *Firewall* e segmentação VLAN; Consola de EDR/Antimalware; Proteção ambiental de *datacenters* (deteção de incêndios, redundância elétrica). |

---

### Objetivo 3: DETETAR

| Capacidade QNRCS | Subcapacidades / Requisitos Principais | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Evidências Típicas de Conformidade |
| :--- | :--- | :--- | :--- | :--- |
| **3.1 Anomalias e Eventos** | Estabelecimento de linhas de base de operação; deteção de desvios; correlação e análise de eventos de segurança. | — | **A.8.16** (Atividades de monitorização)<br>**A.8.17** (Sincronização de relógios) | Regras de correlação em SIEM; Alertas de comportamento anómalo; Configuração de servidores NTP para sincronização temporal. |
| **3.2 Monitorização Contínua de Segurança** | Recolha centralizada de *logs*; monitorização de redes, sistemas físicos e atividade de utilizadores; análise periódica de vulnerabilidades. | **9.1** (Monitorização, medição, análise e avaliação) | **A.8.8** (Gestão de vulnerabilidades técnicas)<br>**A.8.15** (Registos / *Logging*)<br>**A.8.29** (Testes de segurança em desenvolvimento e aceitação) | Arquitetura de *Logging* centralizado (proteção contra adulteração); Relatórios periódicos de *vulnerability scans* e *pentests*; Dashboards SOC. |
| **3.3 Processos de Deteção** | Definição de papéis de monitorização; testes aos mecanismos de deteção; melhoria contínua com base em *threat intelligence*. | **9.2** (Auditoria interna)<br>**9.3** (Revisão pela gestão) | **A.5.7** (Informações sobre ameaças)<br>**A.5.35** (Revisão independente da segurança da informação) | Procedimentos operacionais de monitorização (SOC/NOC); Relatórios de auditoria interna e testes de eficácia dos controlos de deteção. |

---

### Objetivo 4: RESPONDER

| Capacidade QNRCS | Subcapacidades / Requisitos Principais | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Evidências Típicas de Conformidade |
| :--- | :--- | :--- | :--- | :--- |
| **4.1 Planeamento da Resposta** | Elaboração, manutenção e teste de um Plano de Resposta a Incidentes (PRI) com papéis e critérios de escalonamento claros. | — | **A.5.24** (Planeamento e preparação da gestão de incidentes de segurança da informação) | Plano de Resposta a Incidentes (PRI) aprovado; *Playbooks* para cenários específicos (ex.: *ransomware*, fuga de dados, DDoS). |
| **4.2 Comunicações** | Mecanismos de reporte interno; canais de comunicação seguros em crise; notificação obrigatória às autoridades (CNCS/CERT.PT) e partes afetadas. | **7.4** (Comunicação) | **A.5.5** (Contacto com autoridades)<br>**A.5.6** (Contacto com grupos de interesse especial)<br>**A.6.8** (Reporte de eventos de segurança da informação) | Matriz de comunicação de crise; Contactos diretos com CNCS/CSIRT; Procedimento de notificação legal (24h/72h/1 mês conforme NIS2/RJSC). |
| **4.3 Análise** | Triagem, classificação de severidade, investigação de causa raiz e recolha forense de evidências digitais. | **10.2** (Não conformidade e ação corretiva) | **A.5.25** (Avaliação e decisão sobre eventos de segurança)<br>**A.5.28** (Recolha de provas) | Registos de triagem e classificação de incidentes; Procedimento de cadeia de custódia e preservação de evidências; Relatórios de análise forense. |
| **4.4 Mitigação** | Contenção imediata do incidente; erradicação da ameaça; isolamento de sistemas comprometidos e neutralização de vulnerabilidades exploradas. | — | **A.5.26** (Resposta a incidentes de segurança da informação) | Registos de execução de ações de contenção (ex.: bloqueio de IPs, isolamento de *hosts*, revogação de credenciais). |
| **4.5 Melhorias** | Lições aprendidas (*post-mortem*); atualização de planos, políticas e controlos preventivos após incidentes ou simulacros. | **10.1** (Melhoria contínua)<br>**10.2** (Não conformidade e ação corretiva) | **A.5.27** (Aprender com os incidentes de segurança da informação) | Relatórios *Post-Mortem* de incidentes; Registo de ações corretivas e atualizações ao Plano de Resposta a Incidentes. |

---

### Objetivo 5: RECUPERAR

| Capacidade QNRCS | Subcapacidades / Requisitos Principais | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Evidências Típicas de Conformidade |
| :--- | :--- | :--- | :--- | :--- |
| **5.1 Planeamento da Recuperação** | Planos de Continuidade de Negócio (PCN) e Recuperação de Desastres (DRP) com objetivos RTO e RPO definidos e testados. | — | **A.5.29** (Segurança da informação durante uma disrupção)<br>**A.5.30** (Prontidão das TIC para a continuidade de negócio)<br>**A.8.14** (Redundância de instalações de processamento de informação) | Plano de Continuidade de Negócio (PCN); Plano de Recuperação de Desastres (DRP); Definição formal de RTO e RPO; Relatórios de exercícios/simulacros. |
| **5.2 Melhorias** | Revisão e atualização dos planos de recuperação com base nos resultados de testes, exercícios e incidentes reais. | **10.1** (Melhoria contínua) | **A.5.30** (Prontidão das TIC - revisão após testes) | Atas de revisão pós-exercício de continuidade; Versões atualizadas do PCN/DRP. |
| **5.3 Comunicações** | Gestão da reputação e comunicação transparente com colaboradores, clientes, fornecedores e reguladores durante e após a recuperação. | **7.4** (Comunicação) | **A.5.5** (Contacto com autoridades)<br>**A.5.29** (Comunicação durante disrupções) | Plano de Comunicação de Crise; Modelos de comunicados externos e internos; Registo de comunicações de retoma de serviço. |

---

## 4. Pontos de Atenção na Adaptação ISO 27001 para o QNRCS

Embora a ISO/IEC 27001:2022 cubra a quase totalidade dos controlos técnicos e organizacionais do QNRCS, recomenda-se especial atenção a quatro aspetos para garantir um alinhamento exemplar perante auditorias nacionais ou supervisão do CNCS:

1. **Níveis de Maturidade do QNRCS:**  
   O QNRCS é frequentemente utilizado com escalas de maturidade (ex.: Nível 1 - Inicial a Nível 5 - Otimizado). A ISO 27001 exige apenas que os controlos aplicáveis estejam implementados e eficazes, mas não impõe graus de maturidade progressivos por subcapacidade. Convém documentar o nível de maturidade atingido em cada capacidade do QNRCS.
2. **Articulação com o Ecossistema Nacional (CNCS / CERT.PT):**  
   Os controlos **A.5.5** e **A.5.6** da ISO 27001 são genéricos. Para cumprir o QNRCS (Capacidade 4.2), a organização deve formalizar os procedimentos de articulação com o **CERT.PT**, integrar os alertas e recomendações técnicas do **CNCS** nos seus fluxos de *Threat Intelligence* (**A.5.7**) e assegurar o cumprimento dos prazos legais de notificação de incidentes.
3. **Alinhamento Explícito entre BIA, RTO/RPO e Prontidão TIC:**  
   O novo controlo **A.5.30** da ISO/IEC 27001:2022 (*Prontidão das TIC para a continuidade de negócio*) cria a ponte ideal para o Objetivo 5 (**Recuperar**) do QNRCS. Garanta que os testes de recuperação de *backups* (**A.8.13**) e de redundância (**A.8.14**) validam efetivamente os tempos máximos de recuperação (RTO) exigidos pelo negócio.
4. **Mapeamento Bidirecional na Declaração de Aplicabilidade (SoA):**  
   Uma boa prática recomendada para organizações portuguesas certificadas é adicionar uma coluna extra na sua **Declaração de Aplicabilidade (SoA)** da ISO 27001:2022 indicando a correspondência direta com os códigos das subcapacidades do **QNRCS** (e com o Artigo 21.º da **NIS2**). Isto simplifica drasticamente auditorias cruzadas.
