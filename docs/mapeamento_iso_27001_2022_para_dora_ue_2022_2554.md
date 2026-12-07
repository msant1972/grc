# Mapeamento Completo: ISO/IEC 27001:2022 vs. Regulamento DORA (UE) 2022/2554

**Versão:** 1.0  
**Referenciais:** ISO/IEC 27001:2022 (SGSI) | Regulamento (UE) 2022/2554 (DORA - *Digital Operational Resilience Act*) e respetivas RTS/ITS  
**Setor Aplicável:** Setor Financeiro da União Europeia (Bancos, Seguradoras, Empresas de Investimento, Instituições de Pagamento, Prestadores de Serviços de Criptoativos e Terceiros Prestadores Críticos de Serviços de TIC)  
**Objetivo:** Fornecer uma matriz de correspondência técnica e regulamentar que permita às entidades financeiras aproveitar o seu Sistema de Gestão de Segurança da Informação (SGSI) certificado na ISO/IEC 27001:2022 para cumprir os 5 pilares do regulamento DORA.

---

## 1. Sumário Executivo

O regulamento **DORA (Regulamento (UE) 2022/2554)**, plenamente aplicável desde **17 de janeiro de 2025**, harmoniza e eleva as regras de resiliência operacional digital no setor financeiro europeu. 

Embora a norma **ISO/IEC 27001:2022** forneça uma excelente base estrutural e técnica (cobrindo cerca de **65% a 75%** dos requisitos gerais de gestão de risco de TIC), o DORA é **significativamente mais prescritivo, granular e rigoroso** do que a norma ISO. Enquanto a ISO 27001 permite flexibilidade na definição de controlos com base no apetite pelo risco da organização, o DORA impõe:
* **Obrigações regulamentares estritas** detalhadas através de Normas Técnicas de Regulamentação (*RTS - Regulatory Technical Standards*) e Normas Técnicas de Execução (*ITS - Implementing Technical Standards*).
* **Foco específico na resiliência operacional de TIC** (garantir que os serviços financeiros críticos continuam a operar mesmo sob ciberataques graves), indo além da tradicional tríade Confidencialidade, Integridade e Disponibilidade (CIA).
* **Supervisão direta sobre terceiros prestadores de serviços de TIC** (*ICT Third-Party Risk Management*), incluindo requisitos contratuais obrigatórios e testes avançados baseados em ameaças (TLPT).

---

## 2. Visão Geral dos 5 Pilares do DORA vs. ISO/IEC 27001:2022

O DORA estrutura-se em cinco pilares fundamentais (Capítulos II a VI). A tabela abaixo resume o alinhamento com a norma ISO/IEC 27001:2022:

| Pilar DORA | Capítulo / Artigos DORA | Cláusulas ISO 27001:2022 | Controlos Anexo A (ISO 27001:2022) | Nível de Cobertura e Gap Principal |
| :--- | :--- | :--- | :--- | :--- |
| **1. Gestão de Riscos de TIC e Governação** | Cap. II (Arts. 5.º a 16.º) | Cláusulas 4, 5, 6, 7, 8, 9, 10 | A.5.1–A.5.4, A.5.7–A.5.18, A.5.29–A.5.30, A.8.1–A.8.34 | **Médio-Alto (~75%).** A estrutura do SGSI alinha-se bem, mas o DORA exige responsabilização direta do órgão de administração, mapeamento detalhado de funções críticas e RTS muito específicas. |
| **2. Gestão, Classificação e Reporte de Incidentes de TIC** | Cap. III (Arts. 17.º a 23.º) | Cláusula 10.2 | A.5.24 a A.5.28, A.6.8, A.8.15, A.8.16 | **Médio (~60%).** Os processos internos são cobertos, mas a ISO não tem taxonomia regulamentar de classificação nem prazos rígidos de reporte às autoridades financeiras (BCE, EBA, EIOPA, ESMA, BdP, ASF, CMVM). |
| **3. Testes de Resiliência Operacional Digital** | Cap. IV (Arts. 24.º a 27.º) | Cláusula 9.1, 9.2 | A.5.35, A.8.8, A.8.29 | **Baixo-Médio (~45%).** A ISO exige testes de segurança e gestão de vulnerabilidades, mas o DORA impõe testes anuais abrangentes e **TLPT** (*Threat-Led Penetration Testing* / TIBER-EU) a cada 3 anos para entidades críticas. |
| **4. Gestão de Riscos de Terceiros Prestadores de TIC** | Cap. V (Arts. 28.º a 44.º) | Cláusula 6.1.3, 8.1 | A.5.19 a A.5.23 | **Baixo-Médio (~40%).** É uma das maiores lacunas. O DORA exige um **Registo de Informação** normalizado, cláusulas contratuais obrigatórias, avaliação de risco de concentração e estratégias de saída (*Exit Plans*) testadas. |
| **5. Partilha de Informações e Inteligência** | Cap. VI (Art. 45.º) | — | A.5.5, A.5.6, A.5.7 | **Alto (~80%).** O controlo A.5.7 (*Threat Intelligence*) e A.5.6 (*Contacto com grupos de interesse especial*) cobrem a participação voluntária em comunidades de partilha de ciberameaças. |

---

## 3. Matriz de Mapeamento Detalhado por Pilar DORA

### Pilar 1: Gestão de Riscos de TIC e Governação (Artigos 5.º a 16.º)

| Requisito DORA | Artigo DORA | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Análise de Alinhamento e Requisitos Adicionais DORA |
| :--- | :--- | :--- | :--- | :--- |
| **Governação e Organização (Responsabilidade do Órgão de Administração)** | Art. 5.º | 5.1, 5.2, 5.3, 7.1, 7.2 | A.5.1, A.5.2, A.5.4, A.6.3 | **Parcial.** Na ISO 27001, a gestão de topo pode delegar responsabilidades. No DORA, o órgão de administração assume responsabilidade final e pessoal, aprova o orçamento de TIC, supervisiona planos de continuidade e frequenta formação contínua específica. |
| **Quadro de Gestão de Riscos de TIC** | Art. 6.º | 4.1–4.4, 6.1, 6.2, 8.1, 9.3, 10.3 | A.5.1, A.5.35, A.5.36 | **Alto.** O SGSI responde à necessidade de um quadro documentado e revisto anualmente. O DORA exige adicionalmente auditoria independente regular ao quadro de gestão de riscos de TIC e planos de remediação formalizados. |
| **Sistemas, Protocolos e Ferramentas de TIC** | Art. 7.º | 7.1.3, 8.1 | A.8.1, A.8.6, A.8.9, A.8.19 | **Alto.** Exige sistemas atualizados, fiáveis e com capacidade suficiente para suportar picos de transações e condições de stress de mercado. |
| **Identificação (Funções Críticas e Ativos de Informação/TIC)** | Art. 8.º | 4.2, 6.1.2, 8.2 | A.5.9, A.5.12 | **Médio-Alto.** Além do inventário de ativos (A.5.9), o DORA exige o mapeamento completo das **Funções Críticas ou Importantes (CIF)**, identificando todas as dependências entre processos de negócio, ativos TIC, redes e fornecedores terceiros. |
| **Proteção e Prevenção** | Art. 9.º | 8.1 | A.5.14–A.5.18, A.7.1–A.7.14, A.8.2–A.8.5, A.8.7, A.8.8, A.8.20–A.8.32 | **Alto.** Cobre segurança de redes, controlo de acessos (MFA/privilégios mínimos), cifra em trânsito e em repouso, gestão de patches/vulnerabilidades e gestão de alterações (*Change Management*). |
| **Deteção** | Art. 10.º | 9.1 | A.5.7, A.8.15, A.8.16 | **Alto.** Exige mecanismos contínuos de monitorização de atividades anómalas, múltiplos níveis de deteção, recolha centralizada de logs e limiares de alerta definidos. |
| **Resposta e Recuperação (Continuidade de Negócio TIC)** | Art. 11.º | 8.1 | A.5.29, A.5.30, A.8.13, A.8.14 | **Médio-Alto.** Exige uma Política de Continuidade de Negócio de TIC dedicada, Planos de Resposta e Recuperação de TIC separados, análise de impacto no negócio (BIA) específica para cenários cibernéticos e testes anuais rigorosos. |
| **Políticas de Cópias de Segurança (*Backup*) e Procedimentos de Restauro** | Art. 12.º | — | A.8.13, A.8.14 | **Médio-Alto.** O DORA impõe requisitos estritos: segmentação física/lógica dos backups (imutabilidade / *air-gap*), testes periódicos de restauro, definição rigorosa de **RTO** e **RPO** para cada função crítica e sistemas redundantes geograficamente separados. |
| **Aprendizagem e Evolução** | Art. 13.º | 7.2, 7.3, 10.2, 10.3 | A.5.27, A.6.3 | **Alto.** Revisões pós-incidente (*lessons learned*), monitorização da evolução tecnológica e programas obrigatórios de sensibilização em segurança digital para todos os colaboradores e membros da direção. |
| **Comunicação (Interna e de Crise)** | Art. 14.º | 7.4 | A.5.5, A.5.6, A.5.26 | **Médio-Alto.** Exige planos de comunicação de crise para divulgar incidentes graves de TIC a clientes, contrapartes e público em geral, com porta-vozes designados. |
| **Quadro Simplificado de Gestão de Riscos de TIC** | Art. 16.º | — | — | **N/A na ISO.** Regime proporcional aplicável apenas a microempresas e entidades financeiras específicas de menor dimensão/risco (ex.: pequenas empresas de investimento). |

---

### Pilar 2: Gestão, Classificação e Reporte de Incidentes de TIC (Artigos 17.º a 23.º)

| Requisito DORA | Artigo DORA | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Análise de Alinhamento e Requisitos Adicionais DORA |
| :--- | :--- | :--- | :--- | :--- |
| **Processo de Gestão de Incidentes de TIC** | Art. 17.º | 10.2 | A.5.24, A.5.25, A.5.26, A.5.27, A.5.28, A.6.8 | **Alto.** Processo formal para detetar, gerir, registar, analisar causas raiz e resolver incidentes relacionados com TIC. |
| **Classificação de Incidentes de TIC e Ciberameaças** | Art. 18.º | — | A.5.25 | **Baixo (Lacuna Crítica).** A ISO deixa os critérios de severidade ao critério da empresa. O DORA e a respetiva RTS impõem **critérios obrigatórios e quantitativos** (clientes afetados, duração, dispersão geográfica, perda de dados, impacto económico e criticidade dos serviços) para classificar um incidente como **"Grave"** (*Major*). Também exige registar ciberameaças significativas. |
| **Comunicação de Incidentes Graves de TIC às Autoridades** | Art. 19.º | — | A.5.5, A.5.26 | **Baixo (Lacuna Crítica).** A ISO não estabelece prazos legais de reporte. O DORA exige submissão de relatórios normalizados (ITS) à autoridade competente em 3 fases:<br>1. **Notificação Inicial:** Até **4 horas** após a classificação como grave (e nunca mais de **24 horas** após a deteção).<br>2. **Relatório Intercalar:** Até **72 horas** após a notificação inicial.<br>3. **Relatório Final:** Até **1 mês** após o relatório intercalar (com análise completa da causa raiz).<br>*Nota:* Exige também notificar os clientes afetados sem demora injustificada caso haja impacto nos seus interesses financeiros. |
| **Harmonização dos Conteúdos e Modelos de Comunicação** | Art. 20.º | 7.5 | A.5.24 | **Baixo.** Exige a utilização dos formulários eletrónicos e campos de dados exatos definidos pelas Autoridades Europeias de Supervisão (ESAs). |

---

### Pilar 3: Testes de Resiliência Operacional Digital (Artigos 24.º a 27.º)

| Requisito DORA | Artigo DORA | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Análise de Alinhamento e Requisitos Adicionais DORA |
| :--- | :--- | :--- | :--- | :--- |
| **Requisitos Gerais dos Testes de Resiliência Operacional Digital** | Art. 24.º | 9.1, 9.2 | A.5.35, A.8.8, A.8.29 | **Médio.** Exige um programa anual abrangente e baseado no risco, executado por testadores independentes (internos ou externos), com validação formal da correção de todas as vulnerabilidades detetadas. |
| **Testes de Ferramentas e Sistemas de TIC (Testes Básicos)** | Art. 25.º | — | A.8.8, A.8.29 | **Médio-Alto.** Exige avaliações de vulnerabilidades, análises de código-fonte, testes de segurança baseados em cenários, testes de compatibilidade, desempenho, end-to-end e testes de intrusão (*pentesting*) anual a todos os sistemas que suportam funções críticas. |
| **Testes Avançados baseados em Intrusão Orientada por Ameaças (TLPT)** | Art. 26.º | — | — | **Inexistente na ISO (Lacuna Crítica).** Entidades financeiras identificadas pelas autoridades (critérios de impacto sistémico) têm de realizar **TLPT** (*Threat-Led Penetration Testing*, alinhado com o quadro **TIBER-EU**) pelo menos **a cada 3 anos**, cobrindo ambientes de produção em direto e envolvendo fornecedores críticos de TIC. |
| **Requisitos Aplicáveis aos Testadores (TLPT)** | Art. 27.º | 7.2 | A.5.35 | **Baixo.** Exige requisitos rigorosos de independência, reputação, certificações técnicas, seguro de responsabilidade civil e gestão de risco rigorosa para os testadores internos ou externos (*Red Team* e *Threat Intelligence Providers*). |

---

### Pilar 4: Gestão de Riscos de Terceiros Prestadores de Serviços de TIC (Artigos 28.º a 44.º)

| Requisito DORA | Artigo DORA | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Análise de Alinhamento e Requisitos Adicionais DORA |
| :--- | :--- | :--- | :--- | :--- |
| **Princípios Gerais e Registo de Informação** | Art. 28.º | 6.1.3, 8.1 | A.5.19, A.5.21, A.5.22, A.5.23 | **Baixo-Médio (Lacuna Crítica).** Além da gestão de fornecedores da ISO, o DORA exige:<br>• Uma Estratégia dedicada ao Risco de Terceiros de TIC.<br>• Manutenção de um **Registo de Informação** (*Register of Information*) altamente estruturado (ITS) com todos os contratos de serviços de TIC (submetido anualmente aos supervisores).<br>• Avaliação pré-contratual de **risco de concentração** e cadeias de subcontratação. |
| **Avaliação Preliminar do Risco de Concentração e Subcontratação** | Art. 29.º | 6.1.2 | A.5.19, A.5.21 | **Baixo.** Obriga a avaliar se a contratação cria dependência excessiva de um único fornecedor (ou grupo restrito) e a controlar a subcontratação em cadeia de funções críticas. |
| **Disposições Contratuais Fundamentais** | Art. 30.º | — | A.5.20 | **Baixo-Médio (Lacuna Crítica).** O controlo A.5.20 é genérico. O Artigo 30.º impõe uma lista exaustiva de **cláusulas contratuais obrigatórias**, incluindo: níveis de serviço (SLAs) claros, localizações geográficas de processamento/armazenamento de dados, assistência obrigatória em incidentes sem custos adicionais, direitos ilimitados de acesso/inspeção/auditoria (pela entidade e pelos supervisores), participação obrigatória em testes TLPT e **estratégias de saída (*Exit Plans*)** detalhadas e testadas. |
| **Quadro de Supervisão dos Terceiros Prestadores Críticos (CTPP)** | Arts. 31.º–44.º | — | — | **N/A na ISO.** Estabelece o regime direto de supervisão europeia (pelas ESAs) sobre grandes fornecedores tecnológicos críticos (ex.: grandes *Cloud Service Providers* como AWS, Azure, Google Cloud). |

---

### Pilar 5: Acordos de Partilha de Informações (Artigo 45.º)

| Requisito DORA | Artigo DORA | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Análise de Alinhamento e Requisitos Adicionais DORA |
| :--- | :--- | :--- | :--- | :--- |
| **Acordos de Partilha de Informações sobre Ciberameaças** | Art. 45.º | 7.4 | A.5.5, A.5.6, A.5.7 | **Alto.** Permite e encoraja a troca de indicadores de compromisso (IoCs), TTPs e alertas de ciberameaças entre entidades financeiras no seio de comunidades de confiança (ISACs, CERTs/CSIRTs), garantindo o cumprimento do RGPD e regras de concorrência. |

---

## 4. Resumo das Principais Lacunas (ISO 27001 $\rightarrow$ DORA)

Para uma entidade financeira já certificada na **ISO/IEC 27001:2022**, o esforço de adaptação deve concentrar-se nas seguintes **6 lacunas críticas**:

1. **Governação e Responsabilidade Executiva (Art. 5.º):** Transferir a responsabilidade formal da gestão do risco de TIC para o Conselho de Administração/Gerência, garantindo aprovação documentada do quadro de risco, orçamento dedicado e formação periódica aos administradores.
2. **Mapeamento de Funções Críticas ou Importantes (Art. 8.º):** Ir além do inventário de ativos da ISO (A.5.9) e mapear o ciclo completo de cada serviço financeiro crítico, ligando processos de negócio $\leftrightarrow$ aplicações $\leftrightarrow$ infraestruturas $\leftrightarrow$ fornecedores terceiros.
3. **Classificação Quantitativa e Prazos de Reporte de Incidentes (Arts. 18.º–19.º):** Reconfigurar o processo de gestão de incidentes (A.5.24) para aplicar os limiares exatos das RTS do DORA e cumprir os prazos de **4h/24h (inicial)**, **72h (intercalar)** e **1 mês (final)**.
4. **Registo de Informação e Adendas Contratuais (Arts. 28.º e 30.º):** Construir o Registo de Informação normalizado de todos os prestadores de TIC e renegociar contratos (especialmente de *Cloud* e *Outsourcing* crítico) para incluir as cláusulas obrigatórias do Artigo 30.º e planos de saída (*Exit Plans*) validados.
5. **Backups Imutáveis e Testes de Resiliência Avançados (Arts. 12.º, 25.º e 26.º):** Garantir isolamento lógico/físico (*air-gap*/imutabilidade) das cópias de segurança de funções críticas e preparar a organização para testes de intrusão anuais e testes TLPT/TIBER-EU (se aplicável).
6. **Integração de RTS e ITS:** Acompanhar e incorporar os requisitos técnicos detalhados publicados pelas ESAs (EBA, EIOPA, ESMA) sobre gestão de risco de TIC, políticas de subcontratação e modelos de reporte.

---

## 5. Roteiro de Implementação (Gap Analysis para DORA)

| Fase | Atividades Principais | Entregáveis Chave |
| :--- | :--- | :--- |
| **Fase 1: Governação e Âmbito** | • Alargar o âmbito do SGSI para cobrir todas as Funções Críticas ou Importantes (CIF) da entidade financeira.<br>• Definir a estrutura de governação DORA junto do Órgão de Administração. | • Carta de Governação de Riscos de TIC.<br>• Plano de Formação Executiva (Art. 5.º).<br>• Matriz de Funções Críticas e Dependências (Art. 8.º). |
| **Fase 2: Adaptação do Quadro de Risco** | • Atualizar políticas de segurança, continuidade de negócio de TIC, cópias de segurança (RTO/RPO) e gestão de vulnerabilidades conforme as RTS do DORA. | • Política de Continuidade de Negócio de TIC e Política de Backup.<br>• Declaração de Aplicabilidade (SoA) atualizada com referências DORA. |
| **Fase 3: Incidentes e Reporte** | • Integrar a taxonomia de classificação de incidentes graves do DORA no SIEM/SOC e no Plano de Resposta a Incidentes.<br>• Configurar fluxos de aprovação rápida para cumprir a janela de 4h/24h. | • Procedimento de Classificação e Reporte Regulamentar DORA.<br>• Modelos de reporte alinhados com as ITS. |
| **Fase 4: Terceiros e Registo de Informação** | • Inventariar todos os contratos de serviços de TIC e preencher o Registo de Informação.<br>• Executar análise de lacunas contratuais (Art. 30.º) e elaborar planos de saída para fornecedores críticos. | • Registo de Informação DORA (Art. 28.º).<br>• Adendas contratuais (Art. 30.º).<br>• Planos de Saída (*Exit Plans*) documentados e testados. |
| **Fase 5: Testes e Auditoria** | • Executar o programa anual de testes de resiliência operacional digital.<br>• Realizar auditoria interna independente de conformidade DORA. | • Relatórios de Pentesting / TLPT (Art. 25.º/26.º).<br>• Relatório de Auditoria Independente e Plano de Remediação. |
