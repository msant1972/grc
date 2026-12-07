# Mapeamento Completo: ISO/IEC 27001:2022 vs. SOC 2 (AICPA Trust Services Criteria)

**Versão:** 1.0  
**Referenciais:** ISO/IEC 27001:2022 (SGSI) | AICPA *Trust Services Criteria* (TSC) - SOC 2 (2017/2022)  
**Objetivo:** Fornecer uma matriz detalhada de correspondência entre os requisitos e controlos da ISO/IEC 27001:2022 e os critérios do SOC 2, permitindo às organizações otimizar esforços de auditoria dupla (*compliance mapping*).

---

## 1. Sumário Executivo

A **ISO/IEC 27001:2022** e o **SOC 2** (*System and Organization Controls 2*, definido pelo *American Institute of Certified Public Accountants* - AICPA) são os dois referenciais mais exigidos a nível global para demonstrar maturidade em segurança da informação, especialmente em empresas de tecnologia, *Cloud* e *SaaS*.

A sobreposição entre ambos é muito elevada (**cerca de 80% a 85%** no critério obrigatório de **Segurança**), mas a abordagem de auditoria é fundamentalmente distinta:

* **ISO/IEC 27001:2022:** Certificação internacional focada na implementação, manutenção e melhoria contínua de um **Sistema de Gestão de Segurança da Informação (SGSI)** baseado na gestão de riscos. Resulta num certificado válido por 3 anos (com auditorias anuais de acompanhamento).
* **SOC 2 (Tipo I e Tipo II):** Relatório de atestação emitido por um auditor independente (CPA) sobre a eficácia do desenho (Tipo I) e da operação ao longo de um período de 6 a 12 meses (Tipo II) dos controlos internos relevantes para os **5 Critérios de Serviços de Confiança (*Trust Services Criteria* - TSC)**:
  1. **Segurança (*Common Criteria* - CC):** Obrigatório em todos os relatórios SOC 2.
  2. **Disponibilidade (*Availability* - A):** Opcional.
  3. **Integridade de Processamento (*Processing Integrity* - PI):** Opcional.
  4. **Confidencialidade (*Confidentiality* - C):** Opcional.
  5. **Privacidade (*Privacy* - P):** Opcional.

---

## 2. Visão Geral das Séries de Critérios SOC 2 vs. ISO 27001:2022

| Série SOC 2 (TSC) | Designação | Principais Cláusulas ISO 27001 | Principais Controlos Anexo A (ISO 27001:2022) | Nível de Alinhamento |
| :--- | :--- | :--- | :--- | :--- |
| **CC1** | Ambiente de Controlo (*Control Environment*) | Cláusulas 4, 5, 7.1, 7.2, 7.3 | A.5.1, A.5.2, A.5.3, A.5.4, A.6.1 a A.6.5 | **Alto** |
| **CC2** | Comunicação e Informação | Cláusulas 7.4, 7.5 | A.5.1, A.5.5, A.5.6, A.6.3, A.6.8 | **Alto** |
| **CC3** | Avaliação de Riscos (*Risk Assessment*) | Cláusulas 6.1, 6.2, 8.2, 8.3 | A.5.7 (Threat Intelligence) | **Muito Alto** |
| **CC4** | Monitorização de Controlos | Cláusulas 9.1, 9.2, 9.3, 10.2 | A.5.35, A.5.36 | **Muito Alto** |
| **CC5** | Atividades de Controlo | Cláusulas 8.1 | A.5.1, A.5.37, A.8.1, A.8.9 | **Alto** |
| **CC6** | Controlos de Acesso Lógico e Físico | — | A.5.15 a A.5.18, A.7.1 a A.7.14, A.8.2 a A.8.5, A.8.20 a A.8.24 | **Muito Alto** |
| **CC7** | Operações de Sistema | — | A.5.24 a A.5.28, A.8.6, A.8.7, A.8.8, A.8.15, A.8.16 | **Muito Alto** |
| **CC8** | Gestão de Alterações (*Change Management*) | Cláusula 6.3 | A.8.9, A.8.25 a A.8.33 | **Alto** |
| **CC9** | Mitigação de Riscos (Fornecedores) | Cláusula 6.1.3 | A.5.19 a A.5.23, A.5.29, A.5.30 | **Alto** |
| **A1** | Disponibilidade (*Availability*) | — | A.5.29, A.5.30, A.8.6, A.8.13, A.8.14 | **Alto** |
| **C1** | Confidencialidade (*Confidentiality*) | — | A.5.10, A.5.12, A.5.13, A.5.14, A.8.10, A.8.11, A.8.12 | **Alto** |
| **PI1** | Integridade de Processamento | — | A.8.25, A.8.26, A.8.28, A.8.29, A.8.31 | **Médio** (Foco aplicacional específico) |
| **P1–P8** | Privacidade (*Privacy*) | — | A.5.34 (Privacidade e proteção de PII) | **Baixo** (Requer ISO 27701 ou RGPD) |

---

## 3. Mapeamento Detalhado: *Common Criteria* (Segurança - CC1 a CC9)

### CC1: Ambiente de Controlo (Baseado nos Princípios COSO 1 a 5)

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC1.1** | Compromisso com a integridade e valores éticos. | 5.1 | A.5.4 (Responsabilidades da gestão)<br>A.6.2 (Termos e condições de emprego) | Código de Ética/Conduta assinado pelos colaboradores; políticas de conflito de interesses. |
| **CC1.2** | Independência do órgão de gestão na supervisão do controlo interno. | 5.1, 9.3 | A.5.2 (Papéis e responsabilidades)<br>A.5.35 (Revisão independente) | Atas do Conselho de Administração/Comité de Auditoria; organograma demonstrando independência da função de risco/segurança. |
| **CC1.3** | Estabelecimento de estruturas, linhas de reporte, autoridades e responsabilidades. | 5.3 | A.5.2 (Papéis e responsabilidades)<br>A.5.3 (Segregação de funções) | Descritivos funcionais (Job Descriptions); matriz RACI; matriz de segregação de funções (SoD). |
| **CC1.4** | Compromisso em atrair, desenvolver e reter indivíduos competentes. | 7.1, 7.2 | A.6.1 (Triagem/Screening)<br>A.6.3 (Sensibilização e formação) | Registos de *background checks* pré-contratação; planos de formação anual; avaliações de desempenho. |
| **CC1.5** | Responsabilização dos indivíduos pelas suas responsabilidades de controlo interno. | 5.3, 7.3 | A.6.4 (Processo disciplinar)<br>A.6.5 (Responsabilidades após cessação) | Política disciplinar aplicada a violações de segurança; evidência de revogação de acessos no *offboarding*. |

### CC2: Comunicação e Informação (Princípios COSO 13 a 15)

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC2.1** | Obtenção, geração e utilização de informação relevante e de qualidade. | 7.5, 9.1 | A.5.12 (Classificação da informação)<br>A.8.15 (Registos / Logs) | Inventário de ativos de informação; métricas de segurança (KPIs/KRIs) reportadas à gestão. |
| **CC2.2** | Comunicação interna de objetivos e responsabilidades de segurança. | 7.3, 7.4 | A.5.1 (Políticas)<br>A.6.3 (Formação)<br>A.6.8 (Reporte de eventos) | Intranet com políticas publicadas; registos de leitura e aceitação; canais internos de reporte de incidentes. |
| **CC2.3** | Comunicação externa sobre questões que afetam o funcionamento do controlo interno. | 7.4 | A.5.5 (Contacto com autoridades)<br>A.5.6 (Grupos de interesse)<br>A.5.20 (Acordos com fornecedores) | Página de estado (*Status Page*); contratos com clientes (SLAs); canais de reporte de vulnerabilidades (*security.txt*). |

### CC3: Avaliação de Riscos (Princípios COSO 6 a 9)

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC3.1** | Especificação clara de objetivos para permitir a identificação e avaliação de riscos. | 4.1, 4.2, 6.2 | A.5.1 (Políticas de segurança) | Objetivos de segurança documentados e mensuráveis; identificação de requisitos legais e contratuais (A.5.31). |
| **CC3.2** | Identificação e análise de riscos para a consecução dos objetivos. | 6.1.2, 8.2 | A.5.7 (Threat Intelligence) | Metodologia de avaliação de riscos; registo de riscos atualizado anualmente; análise de ameaças emergentes. |
| **CC3.3** | Consideração do potencial de fraude na avaliação de riscos. | 6.1.2 | A.5.3 (Segregação de funções)<br>A.8.2 (Acessos privilegiados) | Inclusão explícita de cenários de fraude interna e externa (ex.: *phishing*, abuso de privilégios) na matriz de risco. |
| **CC3.4** | Identificação e avaliação de alterações que possam impactar significativamente o sistema de controlo. | 6.3, 8.1, 8.2 | A.8.32 (Gestão de alterações) | Avaliações de risco efetuadas antes de grandes migrações, novos produtos, fusões ou mudanças na arquitetura. |

### CC4: Monitorização de Controlos (Princípios COSO 16 e 17)

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC4.1** | Seleção, desenvolvimento e execução de avaliações contínuas e/ou separadas. | 9.1, 9.2, 9.3 | A.5.35 (Revisão independente)<br>A.5.36 (Conformidade)<br>A.8.8 (Gestão de vulnerabilidades) | Relatórios de auditoria interna; relatórios de testes de intrusão (*Pentests*); *scans* periódicos de vulnerabilidades. |
| **CC4.2** | Avaliação e comunicação atempada de deficiências de controlo interno. | 9.3, 10.2 | A.5.36 (Conformidade com políticas) | Registo de não conformidades e ações corretivas (CAPA); atas de revisão pela gestão com acompanhamento de remediação. |

### CC5: Atividades de Controlo (Princípios COSO 10 a 12)

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC5.1** | Seleção e desenvolvimento de atividades de controlo que contribuam para mitigar riscos. | 6.1.3, 8.1 | Todos os controlos selecionados na SoA | Declaração de Aplicabilidade (SoA) justificando a seleção de controlos face aos riscos identificados. |
| **CC5.2** | Seleção e desenvolvimento de controlos gerais sobre a tecnologia (ITGC). | 8.1 | A.8.1 (Dispositivos finais)<br>A.8.9 (Gestão de configuração)<br>A.8.19 (Instalação de software) | Padrões de *hardening* de sistemas; gestão centralizada de dispositivos (MDM); controlo de licenciamento e software. |
| **CC5.3** | Implementação de atividades de controlo através de políticas e procedimentos. | 7.5, 8.1 | A.5.1 (Políticas)<br>A.5.37 (Procedimentos operacionais documentados) | Políticas aprovadas anualmente e procedimentos operacionais padrão (SOPs) acessíveis às equipas técnicas. |

### CC6: Controlos de Acesso Lógico e Físico

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC6.1** | Implementação de segurança lógica para proteger ativos de informação contra acesso não autorizado. | — | A.5.15 (Controlo de acessos)<br>A.5.16 (Gestão de identidades)<br>A.5.17 (Autenticação)<br>A.8.2 (Acessos privilegiados)<br>A.8.3 (Restrição de acesso)<br>A.8.4 (Acesso a código-fonte) | Políticas de senhas fortes e MFA; controlo de acesso baseado em funções (RBAC); gestão de segredos e chaves API. |
| **CC6.2** | Registo e autorização de novos utilizadores e revogação atempada de acessos. | — | A.5.16 (Gestão de identidades)<br>A.5.18 (Direitos de acesso)<br>A.6.5 (Cessação de emprego) | *Tickets* de aprovação de *onboarding* e *offboarding*; revisões periódicas (trimestrais/semestrais) de acessos. |
| **CC6.3** | Autorização, modificação e remoção de acessos baseadas no princípio do menor privilégio. | — | A.5.15 (Controlo de acessos)<br>A.5.18 (Direitos de acesso)<br>A.8.2 (Acessos privilegiados) | Matriz de perfis de acesso; aprovação formal para elevação de privilégios; revisões de contas de administrador. |
| **CC6.4** | Restrição do acesso físico às instalações e ativos protegidos. | — | A.7.1 a A.7.6 (Perímetros físicos, entradas, escritórios, monitorização física) | Registos de acesso por cartão/biometria; logs de visitantes; imagens/evidências de CCTV; relatórios SOC 2 dos *Data Centers* (AWS/Azure/GCP). |
| **CC6.5** | Eliminação segura de ativos e suportes de armazenamento. | — | A.7.10 (Suportes de armazenamento)<br>A.7.14 (Eliminação/reutilização segura)<br>A.8.10 (Eliminação de informação) | Certificados de destruição física de discos ou limpeza criptográfica (*crypto-shredding*). |
| **CC6.6** | Implementação de medidas de segurança contra ameaças externas fora das fronteiras do sistema. | — | A.8.20 (Segurança de redes)<br>A.8.21 (Segurança de serviços de rede)<br>A.8.22 (Segregação de redes)<br>A.8.23 (Filtragem web) | Regras de *Firewall* e *Security Groups*; configuração de WAF; segmentação de VLANs/VPCs; VPN com MFA. |
| **CC6.7** | Restrição da transmissão, movimentação e remoção de informação a utilizadores autorizados. | — | A.5.14 (Transferência de informação)<br>A.8.12 (Prevenção de fuga de dados - DLP)<br>A.8.24 (Criptografia) | Encriptação em trânsito (TLS 1.2/1.3) e em repouso (AES-256); políticas de DLP; bloqueio de portas USB. |
| **CC6.8** | Implementação de controlos para prevenir ou detetar software malicioso (Malware). | — | A.8.7 (Proteção contra malware)<br>A.8.19 (Instalação de software) | Implementação de EDR/Antivírus gerido centralmente em todos os *endpoints* e servidores. |

### CC7: Operações de Sistema

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC7.1** | Utilização de procedimentos de deteção e monitorização para identificar alterações de configuração que introduzam vulnerabilidades. | — | A.8.8 (Gestão de vulnerabilidades)<br>A.8.9 (Gestão de configuração)<br>A.8.16 (Atividades de monitorização) | *Scans* contínuos de vulnerabilidades; ferramentas de monitorização de postura na nuvem (CSPM) e integridade de ficheiros (FIM). |
| **CC7.2** | Monitorização dos componentes do sistema para identificar anomalias indicativas de eventos maliciosos. | 9.1 | A.8.15 (Registos / Logs)<br>A.8.16 (Atividades de monitorização)<br>A.8.17 (Sincronização de relógios) | Centralização de logs num SIEM; regras de alerta configuradas; sincronização NTP ativa em toda a infraestrutura. |
| **CC7.3** | Avaliação de eventos de segurança para determinar se constituem incidentes de segurança. | — | A.5.24 (Planeamento de gestão de incidentes)<br>A.5.25 (Avaliação e decisão sobre eventos) | Matriz de triagem e severidade de incidentes; registos de alertas analisados pela equipa de segurança/SOC. |
| **CC7.4** | Resposta a incidentes de segurança identificados através de um programa definido. | 10.2 | A.5.26 (Resposta a incidentes)<br>A.5.28 (Recolha de provas) | Plano de Resposta a Incidentes (IRP); evidência de testes/simulações anuais (*Tabletop Exercises*); registos de incidentes reais. |
| **CC7.5** | Identificação, desenvolvimento e implementação de atividades para recuperar de incidentes identificados. | 10.2 | A.5.27 (Aprender com os incidentes)<br>A.5.29 (Continuidade de negócio) | Relatórios de *Post-Mortem* / Análise de Causa Raiz (RCA); ações preventivas implementadas após incidentes. |

### CC8: Gestão de Alterações (*Change Management*)

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC8.1** | Autorização, desenho, desenvolvimento, configuração, documentação, teste, aprovação e implementação de alterações. | 6.3, 8.1 | A.8.25 a A.8.33 (Ciclo de vida de desenvolvimento seguro, segregação de ambientes, testes, gestão de alterações) | Fluxo de CI/CD documentado; *Pull Requests* com revisão por pares (*Code Review*); aprovação antes de *deploy* em produção; separação entre Dev, Staging e Prod. |

### CC9: Mitigação de Riscos (Fornecedores e Continuidade)

| Critério SOC 2 | Descrição do Critério | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Notas de Auditoria e Evidências |
| :--- | :--- | :--- | :--- | :--- |
| **CC9.1** | Identificação, seleção e desenvolvimento de atividades de mitigação de riscos decorrentes de interrupções de negócio. | 6.1.3 | A.5.29 (Continuidade de negócio)<br>A.5.30 (Prontidão TIC)<br>A.7.5 (Ameaças físicas/ambientais) | Análise de Impacto no Negócio (BIA); Plano de Continuidade de Negócio (BCP) e Recuperação de Desastres (DRP); seguros cibernéticos. |
| **CC9.2** | Avaliação e gestão de riscos associados a fornecedores e parceiros de negócio. | 8.1 | A.5.19 a A.5.23 (Segurança nas relações com fornecedores e serviços na nuvem) | Inventário de fornecedores críticos; avaliações de risco de terceiros (questionários, análise de relatórios SOC 2 / certificados ISO dos fornecedores); cláusulas contratuais de segurança. |

---

## 4. Mapeamento dos Critérios Adicionais (Opcionais no SOC 2)

Caso o relatório SOC 2 inclua categorias adicionais além da Segurança (*Common Criteria*), a correspondência com a ISO 27001:2022 é a seguinte:

### Disponibilidade (*Availability* - Série A1)

| Critério SOC 2 | Descrição | Controlos Anexo A (ISO 27001:2022) | Notas de Alinhamento |
| :--- | :--- | :--- | :--- |
| **A1.1** | Manutenção, monitorização e avaliação da capacidade atual de processamento e previsão de necessidades futuras. | A.8.6 (Gestão de capacidade) | Monitorização de métricas de CPU, memória, armazenamento e largura de banda; alertas de limiares de capacidade e *auto-scaling*. |
| **A1.2** | Proteções ambientais, design de software, infraestrutura de recuperação de dados e cópias de segurança. | A.7.5, A.7.11, A.7.12, A.7.13 (Proteção ambiental e utilidades)<br>A.8.13 (Cópias de segurança)<br>A.8.14 (Redundância) | Política de *backups* automatizados com encriptação e replicação geográfica; arquitetura de alta disponibilidade (Multi-AZ). |
| **A1.3** | Testes periódicos dos procedimentos do plano de recuperação para suportar os compromissos de disponibilidade. | A.5.29, A.5.30 (Continuidade e prontidão TIC)<br>A.8.13 (Testes de restauro) | Testes documentados de restauro de *backups* e simulações anuais de *Disaster Recovery* validando RTO e RPO. |

### Confidencialidade (*Confidentiality* - Série C1)

| Critério SOC 2 | Descrição | Controlos Anexo A (ISO 27001:2022) | Notas de Alinhamento |
| :--- | :--- | :--- | :--- |
| **C1.1** | Identificação e manutenção de informação confidencial para cumprir os objetivos de confidencialidade. | A.5.9 (Inventário de ativos)<br>A.5.10 (Uso aceitável)<br>A.5.12 (Classificação)<br>A.5.13 (Etiquetagem)<br>A.6.6 (Acordos de confidencialidade - NDA) | Política de classificação de dados; NDAs assinados por colaboradores e terceiros; encriptação e controlo de acesso restrito a dados confidenciais. |
| **C1.2** | Eliminação de informação confidencial para cumprir os objetivos de confidencialidade. | A.8.10 (Eliminação de informação)<br>A.7.14 (Eliminação de equipamento) | Procedimentos de retenção e expurgo automático ou manual de dados de clientes após o término do contrato. |

### Integridade de Processamento (*Processing Integrity* - Série PI1)

| Critério SOC 2 | Descrição | Controlos Anexo A (ISO 27001:2022) | Notas de Alinhamento |
| :--- | :--- | :--- | :--- |
| **PI1.1 a PI1.5** | Políticas, validação de *inputs*, processamento completo/exato/atempado, proteção de *outputs* e armazenamento íntegro. | A.8.25 (Desenvolvimento seguro)<br>A.8.26 (Requisitos de segurança)<br>A.8.28 (Codificação segura)<br>A.8.29 (Testes de segurança)<br>A.8.31 (Separação de ambientes) | **Nota:** A ISO 27001 cobre os controlos gerais de desenvolvimento, mas o SOC 2 (PI) exige evidências específicas da lógica de negócio (ex.: validação de formulários, reconciliação de transações, filas de processamento sem perda de mensagens). |

### Privacidade (*Privacy* - Séries P1 a P8)

| Critério SOC 2 | Descrição | Controlos Anexo A (ISO 27001:2022) | Notas de Alinhamento |
| :--- | :--- | :--- | :--- |
| **P1.1 a P8.1** | Aviso, escolha e consentimento, recolha, utilização/retenção, acesso, divulgação a terceiros, qualidade e monitorização de dados pessoais. | A.5.34 (Privacidade e proteção de dados pessoais - PII)<br>A.8.11 (Mascaramento de dados) | **Lacuna:** A ISO 27001:2022 tem apenas o controlo A.5.34 (muito genérico). Para cumprir os critérios P1–P8 do SOC 2, é necessário utilizar a **ISO/IEC 27701** ou os processos do **RGPD**. |

---

## 5. Diferenças Críticas na Auditoria (ISO 27001 vs. SOC 2)

Ao preparar uma auditoria SOC 2 aproveitando o SGSI ISO 27001, a equipa de conformidade deve ter em atenção quatro diferenças metodológicas essenciais:

1. **Amostragem Temporal (SOC 2 Tipo II):**
   * Na ISO 27001, o auditor verifica se o processo existe e está implementado no momento da auditoria.
   * No **SOC 2 Tipo II**, o auditor seleciona amostras aleatórias ao longo de um período de observação (ex.: 1 de janeiro a 31 de dezembro). Se houve 50 contratações ou 200 alterações em produção nesse ano, o auditor pedirá evidências de uma amostra (ex.: 15 a 25 casos) distribuída por todos os meses. **Qualquer falha numa amostra é reportada como uma exceção no relatório final.**
2. **Descrição do Sistema (*System Description* - Secção III do Relatório SOC 2):**
   * O SOC 2 exige uma narrativa detalhada da arquitetura técnica, fluxos de dados, componentes de infraestrutura, software, pessoas e processos que suportam o serviço auditado, incluindo os *Complementary User Entity Controls (CUECs)* (controlos que os clientes têm de implementar do seu lado).
3. **Controlos de Subserviços (*Carve-out* vs. *Inclusive*):**
   * Se a organização aloja a sua infraestrutura na AWS, Azure ou Google Cloud, o relatório SOC 2 deve identificar esses fornecedores como *Subservice Organizations* e especificar os *Complementary Subservice Organization Controls (CSOCs)* monitorizados anualmente através dos relatórios SOC 2 desses fornecedores.
4. **Inexistência de Cláusulas de Gestão Obrigatórias como na ISO:**
   * O SOC 2 não exige formalmente um "Manual do SGSI" ou uma "Declaração de Aplicabilidade (SoA)", embora estes documentos da ISO 27001 sejam excelentes para mapear e demonstrar o desenho dos controlos ao auditor CPA.
