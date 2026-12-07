# Mapeamento Completo: ISO/IEC 27001:2022 vs. RGPD (Regulamento (UE) 2016/679)

**Versão:** 1.0

**Referenciais:** ISO/IEC 27001:2022 (SGSI) | Regulamento (UE) 2016/679 (RGPD / GDPR) | Lei n.º 58/2019 (Lei de Execução Nacional em Portugal)

**Nota Normativa:** Para uma integração completa de um Sistema de Gestão de Informação de Privacidade (PIMS), recomenda-se o uso conjunto da extensão **ISO/IEC 27701**.

**Objetivo:** Fornecer uma matriz detalhada de correspondência entre os controlos técnicos e organizacionais da ISO/IEC 27001:2022 e os requisitos legais do RGPD, identificando o que já está coberto pelo SGSI e o que exige processos jurídicos e de privacidade específicos.

---

## 1. Sumário Executivo

A norma **ISO/IEC 27001:2022** e o **RGPD** partilham um objetivo comum na proteção de ativos críticos, mas partem de perspetivas distintas:

* **ISO/IEC 27001:2022:** Foca-se na proteção da **Informação da Organização** (em qualquer formato) sob a tríade Confidencialidade, Integridade e Disponibilidade (CIA), gerindo riscos para o negócio.
* **RGPD:** Foca-se na proteção dos **Direitos e Liberdades Fundamentais das Pessoas Singulares** no que diz respeito ao tratamento dos seus dados pessoais, gerindo riscos para os titulares dos dados.

### Nível de Cobertura
A implementação da **ISO/IEC 27001:2022** cobre cerca de **85% a 90%** dos requisitos do **Artigo 32.º do RGPD (Segurança do Tratamento)** e fornece uma base excelente para o princípio da **Responsabilidade Demonstrada (*Accountability* — Artigo 5.º, n.º 2)**. Contudo, no conjunto global do RGPD, a ISO 27001 cobre aproximadamente **45% a 55%** dos requisitos, uma vez que não aborda bases de licitude, consentimento, direitos dos titulares ou transferências internacionais de dados.

---

## 2. Visão Geral das Áreas do RGPD vs. ISO/IEC 27001:2022

| Domínio / Capítulo RGPD | Artigos RGPD | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Nível de Alinhamento |
| :--- | :--- | :--- | :--- | :--- |
| **Princípios e Licitude do Tratamento** | Arts. 5.º a 11.º | Cláusula 4.1, 4.2, 5.2 | A.5.1, A.5.31, A.5.34 | **Baixo.** Exige análise jurídica (consentimento, contrato, obrigação legal, interesse legítimo). |
| **Direitos dos Titulares dos Dados** | Arts. 12.º a 23.º | — | A.5.34, A.8.10, A.8.11 | **Baixo.** A ISO suporta tecnicamente o apagamento e a exportação, mas não define os fluxos legais nem o prazo de 1 mês. |
| **Responsabilidade e Governação (*Accountability*)** | Arts. 24.º, 25.º, 30.º | Cláusulas 4, 5, 7.5, 8.1, 9, 10 | A.5.1, A.5.2, A.5.9, A.5.34, A.8.25 | **Médio-Alto.** A estrutura documental e de melhoria contínua do SGSI comprova a diligência devida. |
| **Subcontratantes e Cadeia de Fornecimento** | Arts. 28.º e 29.º | Cláusula 8.1 | A.5.19 a A.5.23, A.6.6 | **Alto.** Os acordos com fornecedores da ISO 27001 alinham-se bem com os Acordos de Tratamento de Dados (DPA). |
| **Segurança do Tratamento** | Art. 32.º | Cláusula 6.1.2, 8.2, 8.3 | A.5.14–A.5.18, A.7, A.8.2–A.8.5, A.8.11–A.8.14, A.8.24 | **Muito Alto.** É o ponto de maior convergência técnica e organizacional. |
| **Notificação de Violações de Dados (*Data Breaches*)** | Arts. 33.º e 34.º | Cláusula 10.2 | A.5.24 a A.5.28, A.6.8 | **Médio-Alto.** Os processos de incidentes existem, mas exigem o gatilho legal das **72 horas** para a CNPD. |
| **AIPD (DPIA) e Encarregado de Proteção de Dados (DPO)** | Arts. 35.º a 39.º | Cláusula 5.3, 6.1.2 | A.5.2, A.5.34 | **Médio.** A metodologia de risco da ISO pode ser adaptada para AIPD, mas o papel do DPO tem estatuto legal próprio. |
| **Transferências Internacionais de Dados** | Arts. 44.º a 50.º | — | A.5.14, A.5.31, A.5.34 | **Baixo.** Requer decisões de adequação, Cláusulas Contratuais-Tipo (SCC) e Avaliações de Impacto (TIA). |

---

## 3. Matriz de Mapeamento Detalhado (Artigos do RGPD vs. ISO 27001:2022)

### 3.1. Princípios, Governação e Registos

| Requisito RGPD | Artigo RGPD | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Análise de Alinhamento e Evidências Necessárias |
| :--- | :--- | :--- | :--- | :--- |
| **Integridade e Confidencialidade + Responsabilidade Demonstrada** | Art. 5.º, n.º 1, al. f) e n.º 2 | 4.4, 5.1, 7.5, 9.1–9.3, 10.3 | A.5.1, A.5.34, A.5.36 | **Alto.** O SGSI fornece a prova documental exigida pelo princípio do *Accountability* (políticas aprovadas, auditorias internas, atas de revisão pela gestão). |
| **Limitação da Conservação (*Data Retention*)** | Art. 5.º, n.º 1, al. e) | — | A.5.12, A.5.13, A.5.33, A.8.10 | **Médio-Alto.** O controlo **A.8.10 (Eliminação de informação)** e o **A.5.33 (Proteção de registos)** garantem que os dados não são mantidos além do necessário e são destruídos de forma segura. |
| **Responsabilidade do Responsável pelo Tratamento** | Art. 24.º | 4.1, 4.2, 5.1, 6.1, 8.1 | A.5.1, A.5.2, A.5.31 | **Alto.** Implementação de medidas técnicas e organizativas proporcionais ao risco, revistas e atualizadas periodicamente. |
| **Proteção de Dados desde a Conceção e por Defeito (*Privacy by Design & by Default*)** | Art. 25.º | 8.1 | A.8.9, A.8.11, A.8.25, A.8.26, A.8.27 | **Médio-Alto.** O ciclo de vida de desenvolvimento seguro (A.8.25), gestão de configuração (A.8.9) e mascaramento de dados (A.8.11) suportam a engenharia de privacidade desde a fase de requisitos. |
| **Registo das Atividades de Tratamento (RAT / ROPA)** | Art. 30.º | 4.1, 7.5 | A.5.9, A.5.12, A.5.34 | **Médio.** O inventário de ativos de informação (A.5.9) é a base ideal para construir o RAT, mas o RGPD exige campos jurídicos específicos (finalidades, categorias de titulares, prazos de retenção, destinatários). |

### 3.2. Subcontratantes e Segurança do Tratamento (Foco Técnico Principal)

| Requisito RGPD | Artigo RGPD | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Análise de Alinhamento e Evidências Necessárias |
| :--- | :--- | :--- | :--- | :--- |
| **Subcontratantes (*Data Processors*)** | Art. 28.º | 8.1 | A.5.19, A.5.20, A.5.21, A.5.22, A.5.23 | **Alto.** Avaliação prévia de fornecedores, inclusão de requisitos de segurança nos contratos (DPA) e monitorização de serviços *Cloud* (A.5.23). |
| **Tratamento sob Autoridade (Confidencialidade dos Colaboradores)** | Art. 29.º | 7.2, 7.3 | A.6.1, A.6.2, A.6.3, A.6.6 | **Muito Alto.** Verificação pré-contratação (A.6.1), termos de emprego (A.6.2), acordos de confidencialidade/NDA (A.6.6) e formação contínua (A.6.3). |
| **Pseudonimização e Cifragem de Dados Pessoais** | Art. 32.º, n.º 1, al. a) | — | A.8.11 (Mascaramento de dados)<br>A.8.24 (Utilização de criptografia) | **Muito Alto.** A ISO 27001:2022 introduziu o controlo específico **A.8.11** (que cobre anonimização e pseudonimização) e reforça a cifragem em trânsito e em repouso (**A.8.24**). |
| **Capacidade de Assegurar Confidencialidade, Integridade, Disponibilidade e Resiliência Permanentes** | Art. 32.º, n.º 1, al. b) | 8.1 | A.5.14–A.5.18, A.7.1–A.7.14, A.8.2–A.8.5, A.8.6, A.8.14, A.8.20–A.8.22 | **Muito Alto.** Coberto pelo controlo de acessos (MFA/privilégios mínimos), segurança física, gestão de capacidade (A.8.6), redundância (A.8.14) e segurança de redes. |
| **Capacidade de Restabelecer a Disponibilidade e o Acesso aos Dados em Caso de Incidente** | Art. 32.º, n.º 1, al. c) | 8.1 | A.5.29, A.5.30, A.8.13, A.8.14 | **Muito Alto.** Planos de continuidade de negócio (A.5.29), prontidão das TIC (A.5.30) e políticas de cópias de segurança testadas regularmente (A.8.13). |
| **Processo para Testar, Apreciar e Avaliar Regularmente a Eficácia das Medidas** | Art. 32.º, n.º 1, al. d) | 9.1, 9.2, 9.3 | A.5.35, A.5.36, A.8.8, A.8.29 | **Muito Alto.** Gestão de vulnerabilidades técnicas/pentests (A.8.8), testes de segurança (A.8.29), auditorias internas (9.2) e revisões independentes (A.5.35). |
| **Avaliação dos Riscos do Tratamento** | Art. 32.º, n.º 2 | 6.1.2, 6.1.3, 8.2, 8.3 | A.5.34 | **Alto.** A matriz de risco da ISO 27001 avalia destruição, perda, alteração e divulgação não autorizada, devendo incluir a perspetiva do impacto nos direitos dos titulares. |

### 3.3. Violações de Dados Pessoais, AIPD e Governação de Privacidade

| Requisito RGPD | Artigo RGPD | Cláusulas ISO 27001 | Controlos Anexo A (ISO 27001:2022) | Análise de Alinhamento e Evidências Necessárias |
| :--- | :--- | :--- | :--- | :--- |
| **Notificação de Violação de Dados à Autoridade de Controlo (CNPD)** | Art. 33.º | 10.2 | A.5.24, A.5.25, A.5.26, A.5.28, A.6.8 | **Médio-Alto.** O processo de gestão de incidentes responde à deteção, contenção, registo e recolha forense (A.5.28), mas deve integrar o prazo legal máximo de **72 horas** para notificar a CNPD. |
| **Comunicação de Violação de Dados ao Titular** | Art. 34.º | 7.4, 10.2 | A.5.26 | **Médio.** O plano de resposta a incidentes deve prever critérios para avaliar "elevado risco para os direitos e liberdades" e modelos de comunicação direta aos titulares afetados. |
| **Avaliação de Impacto sobre a Proteção de Dados (AIPD / DPIA)** | Art. 35.º | 6.1.2, 8.2 | A.5.34 | **Médio.** A metodologia de avaliação de riscos da ISO 27001 serve de base estrutural, mas a AIPD exige critérios específicos (tratamento em grande escala, dados sensíveis, vigilância sistemática) e consulta ao DPO. |
| **Encarregado de Proteção de Dados (DPO)** | Arts. 37.º a 39.º | 5.3, 7.1 | A.5.2, A.5.5, A.5.34 | **Médio.** A definição de papéis e responsabilidades (5.3 / A.5.2) deve formalizar a autonomia, independência e ausência de conflito de interesses do DPO (que não deve acumular com o cargo de CISO/Gestor de TI). |

---

## 4. Principais Lacunas (O que a ISO 27001 não cobre sozinha)

Para alcançar a conformidade integral com o RGPD a partir de um SGSI certificado na ISO/IEC 27001:2022, a organização deve endereçar as seguintes lacunas:

1. **Enfoque da Análise de Risco (Organização vs. Titular):**
   * *ISO 27001:* Avalia o impacto financeiro, operacional e reputacional para a organização.
   * *RGPD:* Exige avaliar o impacto nos direitos e liberdades das pessoas singulares (discriminação, roubo de identidade, perdas financeiras para o cidadão, danos reputacionais pessoais).
2. **Bases de Licitude e Transparência (Artigos 6.º, 9.º, 13.º e 14.º):**
   * A ISO 27001 não exige identificar se um dado é tratado com base em consentimento, execução de contrato ou obrigação legal, nem exige Políticas de Privacidade transparentes no momento da recolha.
3. **Gestão de Pedidos de Exercício de Direitos (DSAR — Artigos 15.º a 22.º):**
   * Necessidade de criar procedimentos operacionais e prazos (1 mês) para responder a pedidos de acesso, retificação, apagamento ("direito a ser esquecido"), limitação e portabilidade dos dados.
4. **Prazo de 72 Horas e Registo Interno de *Data Breaches* (Artigo 33.º):**
   * Nem todos os incidentes de segurança são violações de dados pessoais, e nem todas as violações são notificáveis à CNPD (apenas as que resultam em risco para os titulares). Contudo, **todas** as violações de dados pessoais têm de ser documentadas num registo interno específico (Art. 33.º, n.º 5).
5. **Segregação de Funções entre CISO e DPO (Artigo 38.º, n.º 6):**
   * Na ISO 27001, o Gestor de Segurança da Informação (CISO) define os meios e objetivos de segurança. No RGPD, o DPO tem de fiscalizar independentemente esses mesmos meios, pelo que não pode haver acumulação de cargos que gere conflito de interesses.

---

## 5. Roteiro de Integração (SGSI + Privacidade)

Para unificar a gestão da ISO 27001 e do RGPD num sistema eficiente sem duplicar burocracia:

1. **Alargar a Declaração de Aplicabilidade (SoA) e o Controlo A.5.34:** Documentar expressamente os controlos de privacidade e privacidade de dados pessoais (PII) no âmbito do SGSI (ou adotar a extensão **ISO/IEC 27701**).
2. **Integrar o Inventário de Ativos com o RAT (Artigo 30.º):** Adicionar colunas de privacidade (finalidade, base de licitude, categorias de titulares, prazo de retenção e transferências internacionais) ao inventário de ativos existente no SGSI.
3. **Atualizar a Metodologia de Gestão de Riscos:** Incorporar critérios de impacto nos titulares dos dados na matriz de avaliação de riscos da ISO 27001, criando um gatilho automático para realizar uma **AIPD (Artigo 35.º)** sempre que o risco inerente seja elevado.
4. **Adaptar o Plano de Resposta a Incidentes (A.5.24):** Inserir uma árvore de decisão específica para incidentes que envolvam dados pessoais, garantindo a comunicação imediata ao DPO e a contagem do prazo legal de **72 horas** para eventual notificação à CNPD.
5. **Unificar a Avaliação de Fornecedores (A.5.19–A.5.23):** Combinar o questionário de segurança da informação com a verificação do Acordo de Tratamento de Dados (DPA — Artigo 28.º) e das transferências internacionais (Artigo 44.º) no processo de *onboarding* de fornecedores.
