# Mapeamento Completo: ISO/IEC 27001:2022 vs. Diretiva NIS2

**Versão:** 1.0  
**Referenciais:** ISO/IEC 27001:2022 (SGSI) | Diretiva (UE) 2022/2555 (NIS2) | Decreto-Lei n.º 125/2025 (Transposição Nacional)  
**Objetivo:** Guiar organizações com um Sistema de Gestão de Segurança da Informação (SGSI) certificado ou alinhado com a ISO 27001:2022 na adaptação e cumprimento integral dos requisitos da Diretiva NIS2.

---

## 1. Sumário Executivo

A norma internacional **ISO/IEC 27001:2022** constitui a base mais sólida e reconhecida para estruturar a conformidade com a **Diretiva NIS2**. Uma organização com um SGSI maduro já cumpre, em média, **70% a 80%** das medidas técnicas e organizacionais exigidas pelo **Artigo 21.º** da NIS2.

Contudo, **a certificação ISO 27001 não garante automaticamente a conformidade legal com a NIS2**. Existem diferenças estruturais e requisitos prescritivos na legislação europeia que exigem adaptações específicas, nomeadamente:
1. **Âmbito de Aplicação:** A ISO 27001 permite definir um âmbito restrito (ex.: apenas um departamento ou serviço), enquanto a NIS2 abrange a entidade jurídica como um todo nos serviços que presta.
2. **Responsabilização Pessoal da Gestão:** O Artigo 20.º da NIS2 impõe responsabilidades diretas, aprovação formal de medidas de risco e formação obrigatória aos órgãos de direção.
3. **Prazos Legais de Notificação:** O Artigo 23.º impõe uma janela rígida de reporte multifásico (24h, 72h, 1 mês) às autoridades competentes (CNCS / CSIRT Nacional).
4. **Abordagem Multirriscos ("All-Hazards"):** Exige a integração explícita de riscos físicos e ambientais na proteção das redes e sistemas de informação.

---

## 2. Mapeamento de Governação e Requisitos Gerais (NIS2 vs. Cláusulas ISO 27001)

Antes das medidas técnicas, a NIS2 estabelece obrigações de governação, âmbito e reporte que se cruzam com as cláusulas principais (4 a 10) da ISO/IEC 27001:2022.

| Requisito NIS2 | Artigo NIS2 | Cláusula ISO 27001:2022 | Análise de Alinhamento e Adaptações Necessárias |
| :--- | :--- | :--- | :--- |
| **Âmbito e Identificação de Entidades** | Art. 2.º e 3.º | 4.1, 4.2, 4.3 (Contexto e Âmbito do SGSI) | **Requer Revisão.** Alargar o âmbito do SGSI para cobrir todos os sistemas de informação e redes que suportam as operações da entidade essencial ou importante. |
| **Governação e Responsabilidade da Gestão** | Art. 20.º, n.º 1 | 5.1 (Liderança e Compromisso)<br>5.3 (Papéis e Responsabilidades) | **Lacuna Crítica.** Os órgãos de gestão devem aprovar formalmente as medidas de gestão de riscos (Art. 21.º) e supervisionar a sua execução. A delegação não isenta de responsabilidade legal. |
| **Formação Obrigatória da Gestão** | Art. 20.º, n.º 2 | 7.2 (Competência)<br>7.3 (Consciencialização) | **Lacuna Crítica.** Os membros dos órgãos de direção são obrigados a frequentar formação específica para adquirir conhecimentos e competências na identificação e avaliação de riscos de cibersegurança. |
| **Abordagem Multirriscos** | Art. 21.º, n.º 1 | 6.1.2 (Avaliação de Riscos)<br>8.2 (Avaliação de Riscos) | **Parcial.** A metodologia ISO 27001 deve ser ajustada para garantir que ameaças físicas, ambientais e de infraestruturas (energia, telecomunicações) são avaliadas com o mesmo rigor que as ameaças lógicas. |
| **Divulgação Coordenada de Vulnerabilidades** | Art. 12.º | — (Apenas A.8.8 interno) | **Lacuna.** Implementar uma política pública ou canal de contacto (ex.: `security.txt`) para receção e tratamento de vulnerabilidades reportadas por investigadores externos. |
| **Obrigações de Comunicação de Incidentes** | Art. 23.º | 10.2 (Não conformidade e ações corretivas) | **Lacuna Crítica.** Integrar os prazos legais obrigatórios (24h alerta rápido, 72h notificação, 1 mês relatório final) e a comunicação aos destinatários dos serviços afetados. |
| **Supervisão e Execução (Auditorias)** | Art. 32.º e 33.º | 9.2 (Auditoria Interna)<br>9.3 (Revisão pela Gestão) | **Alinhado.** Os relatórios de auditoria interna e as atas de revisão pela gestão da ISO 27001 servem como evidência documental perante as autoridades de supervisão. |

---

## 3. Mapeamento Detalhado: Artigo 21.º da NIS2 vs. Anexo A (ISO/IEC 27001:2022)

O Artigo 21.º, n.º 2 da Diretiva NIS2 enumera dez domínios mínimos obrigatórios. Abaixo encontra-se o mapeamento exaustivo para os controlos do Anexo A da ISO 27001:2022 e as evidências de auditoria recomendadas.

### 3.1. Alínea a) Políticas de análise de riscos e de segurança dos sistemas de informação
* **Cobertura ISO 27001:2022:** **Alta**
* **Cláusulas / Controlos:**
  * Cláusulas `5.2`, `6.1.2`, `6.1.3`, `8.2`, `8.3`
  * `A.5.1` Políticas para a segurança da informação
  * `A.5.2` Papéis e responsabilidades pela segurança da informação
  * `A.5.3` Segregação de funções
  * `A.5.4` Responsabilidades da gestão
* **Evidências e Adaptações NIS2:**
  * Política Geral de Segurança da Informação aprovada formalmente pelo Conselho de Administração/Gerência.
  * Metodologia e Matriz de Avaliação de Riscos atualizada com critérios de impacto operacional e multirriscos.
  * Declaração de Aplicabilidade (SoA) atualizada.

### 3.2. Alínea b) Tratamento de incidentes
* **Cobertura ISO 27001:2022:** **Média-Alta**
* **Cláusulas / Controlos:**
  * Cláusula `10.2`
  * `A.5.24` Planeamento e preparação da gestão de incidentes de segurança da informação
  * `A.5.25` Avaliação e decisão sobre eventos de segurança da informação
  * `A.5.26` Resposta a incidentes de segurança da informação
  * `A.5.27` Aprender com os incidentes de segurança da informação
  * `A.5.28` Recolha de provas
  * `A.6.8` Reporte de eventos de segurança da informação
  * `A.8.15` Registo (Logging) e `A.8.16` Atividades de monitorização
* **Evidências e Adaptações NIS2:**
  * Plano de Resposta a Incidentes (IRP) com definição explícita dos limiares de **"Incidente Significativo"** (Art. 23.º, n.º 3).
  * Fluxograma operacional que garanta o cumprimento dos prazos de **24h** e **72h** junto do CSIRT Nacional/CNCS.
  * Registo de simulacros e testes de resposta a incidentes.

### 3.3. Alínea c) Continuidade de negócio (cópias de segurança, recuperação de desastres e gestão de crises)
* **Cobertura ISO 27001:2022:** **Alta**
* **Cláusulas / Controlos:**
  * `A.5.29` Segurança da informação durante uma disrupção
  * `A.5.30` Prontidão das TIC para a continuidade de negócio
  * `A.8.13` Cópias de segurança da informação (Backups)
  * `A.8.14` Redundância dos meios de processamento de informação
* **Evidências e Adaptações NIS2:**
  * Análise de Impacto no Negócio (BIA) e Planos de Continuidade de Negócio (BCP) e Recuperação de Desastres (DRP) testados anualmente.
  * Política de backups com regras de imutabilidade/isolamento (proteção contra *ransomware*) e registo de testes de restauro.
  * Plano de Gestão de Crises com cadeia de comando definida.

### 3.4. Alínea d) Segurança da cadeia de abastecimento
* **Cobertura ISO 27001:2022:** **Média**
* **Cláusulas / Controlos:**
  * `A.5.19` Segurança da informação nas relações com fornecedores
  * `A.5.20` Abordar a segurança da informação nos acordos com fornecedores
  * `A.5.21` Gestão da segurança da informação na cadeia de abastecimento de TIC
  * `A.5.22` Monitorização, revisão e gestão de alterações dos serviços de fornecedores
  * `A.5.23` Segurança da informação para utilização de serviços na nuvem (Cloud)
* **Evidências e Adaptações NIS2:**
  * Inventário de fornecedores críticos de TIC e prestadores de serviços geridos (MSP).
  * Avaliações de risco individuais por fornecedor direto (considerando vulnerabilidades específicas e práticas de desenvolvimento seguro do fornecedor).
  * Adendas contratuais com cláusulas de cibersegurança, direito de auditoria e obrigação de notificação imediata de incidentes pelo fornecedor.

### 3.5. Alínea e) Segurança na aquisição, desenvolvimento e manutenção de redes e sistemas (incl. tratamento e divulgação de vulnerabilidades)
* **Cobertura ISO 27001:2022:** **Alta**
* **Cláusulas / Controlos:**
  * `A.5.8` Segurança da informação na gestão de projetos
  * `A.8.8` Gestão de vulnerabilidades técnicas
  * `A.8.9` Gestão de configurações
  * `A.8.19` Instalação de software em sistemas operacionais
  * `A.8.25` a `A.8.32` Ciclo de vida de desenvolvimento seguro (SDLC), requisitos de segurança, arquitetura, testes de segurança e ambientes separados
* **Evidências e Adaptações NIS2:**
  * Política de Gestão de Vulnerabilidades e *Patch Management* com SLAs definidos por criticidade (CVSS).
  * Relatórios de *Vulnerability Assessments* e *Penetration Testing* periódicos.
  * Processo documentado de divulgação coordenada de vulnerabilidades (Art. 12.º).

### 3.6. Alínea f) Políticas e procedimentos para avaliar a eficácia das medidas de gestão dos riscos
* **Cobertura ISO 27001:2022:** **Alta**
* **Cláusulas / Controlos:**
  * Cláusulas `9.1` (Monitorização, medição, análise e avaliação), `9.2` (Auditoria interna), `9.3` (Revisão pela gestão)
  * `A.5.35` Revisão independente da segurança da informação
  * `A.5.36` Conformidade com políticas, regras e normas de segurança da informação
* **Evidências e Adaptações NIS2:**
  * Programa anual de auditorias internas e externas independentes.
  * Painel de KPIs/KRIs de cibersegurança reportado regularmente aos órgãos de gestão.

### 3.7. Alínea g) Práticas básicas de ciber-higiene e formação em cibersegurança
* **Cobertura ISO 27001:2022:** **Média-Alta**
* **Cláusulas / Controlos:**
  * Cláusulas `7.2`, `7.3`
  * `A.6.3` Sensibilização, educação e formação em segurança da informação
  * `A.8.1` Dispositivos de utilizador final
  * `A.8.7` Proteção contra malware
  * `A.8.10` Eliminação de informação e `A.8.11` Mascaramento de dados
* **Evidências e Adaptações NIS2:**
  * Plano anual de sensibilização para todos os colaboradores (incluindo simulações de *phishing*).
  * Registos de presença e certificados da **formação obrigatória dos órgãos de gestão** (Art. 20.º, n.º 2).
  * Políticas de ciber-higiene (atualizações automáticas, bloqueio de sessões, gestão de palavras-passe, proteção de *endpoints*).

### 3.8. Alínea h) Políticas e procedimentos relativos à utilização de criptografia e cifragem
* **Cobertura ISO 27001:2022:** **Alta**
* **Cláusulas / Controlos:**
  * `A.8.24` Utilização de criptografia
* **Evidências e Adaptações NIS2:**
  * Política de Criptografia que defina algoritmos aprovados (ex.: TLS 1.3, AES-256), cifragem de dados em repouso (*at rest*) e em trânsito (*in transit*), e ciclo de vida de gestão de chaves criptográficas.

### 3.9. Alínea i) Segurança dos recursos humanos, políticas de controlo de acessos e gestão de ativos
* **Cobertura ISO 27001:2022:** **Alta**
* **Cláusulas / Controlos:**
  * **Ativos:** `A.5.9` (Inventário), `A.5.10` (Utilização aceitável), `A.5.11` (Devolução), `A.5.12` (Classificação), `A.5.13` (Rotulagem), `A.7.1` a `A.7.14` (Segurança física e ambiental)
  * **Controlo de Acessos:** `A.5.15` a `A.5.18` (Controlo de acessos, gestão de identidades, informação de autenticação, direitos de acesso), `A.8.2` (Acesso privilegiado), `A.8.3` (Restrição de acesso), `A.8.4` (Acesso ao código-fonte)
  * **Recursos Humanos:** `A.6.1` a `A.6.7` (Triagem pré-contratação, termos e condições, processo disciplinar, cessação de funções, trabalho remoto)
* **Evidências e Adaptações NIS2:**
  * Inventário atualizado de ativos de hardware, software, dados e serviços.
  * Revisões periódicas de acessos (especialmente contas privilegiadas/administrativas) e aplicação do princípio do menor privilégio.
  * Controlos de segurança física (datacenter, bastidores, energia, climatização) integrados na análise multirriscos.

### 3.10. Alínea j) Autenticação multifator (MFA) ou contínua, comunicações seguras e sistemas de comunicação de emergência
* **Cobertura ISO 27001:2022:** **Média-Alta**
* **Cláusulas / Controlos:**
  * `A.8.5` Autenticação segura
  * `A.8.20` Segurança de redes
  * `A.8.21` Segurança dos serviços de rede
  * `A.8.22` Segregação de redes
* **Evidências e Adaptações NIS2:**
  * Implementação obrigatória de **MFA** em acessos remotos (VPN), serviços cloud, correio eletrónico, contas privilegiadas e sistemas críticos.
  * Canais de comunicação de voz, vídeo e texto cifrados de ponta a ponta.
  * Sistemas de comunicação de emergência alternativos (ex.: comunicações fora de banda / *out-of-band* para cenários em que a rede corporativa esteja comprometida).

---

## 4. Tabela Resumo de Lacunas Críticas (Gap Analysis)

| Domínio | Estado na ISO 27001:2022 | Exigência Adicional na NIS2 | Prioridade |
| :--- | :--- | :--- | :---: |
| **Responsabilidade Executiva** | Delegável operacionalmente | Aprovação formal pelo órgão de gestão e responsabilização pessoal | **Crítica** |
| **Formação da Gestão** | Geral (consciencialização) | Formação específica e obrigatória para membros da direção | **Crítica** |
| **Reporte de Incidentes** | Sem prazos fixos | 24h (Alerta) / 72h (Notificação) / 1 Mês (Relatório Final) | **Crítica** |
| **Âmbito Organizacional** | Definido pela organização | Abrange toda a entidade e serviços críticos/importantes | **Alta** |
| **Cadeia de Abastecimento** | Foco contratual e avaliação | Avaliação de vulnerabilidades por fornecedor e riscos sistémicos UE | **Alta** |
| **Segurança Física** | Controlos A.7 (separados) | Integrada na mesma matriz multirriscos das redes e sistemas | **Média** |
| **Comunicações de Emergência** | Implícita na continuidade | Sistemas de comunicação de emergência seguros explícitos | **Média** |

---

## 5. Roteiro de Implementação em 5 Fases

1. **Fase 1 — Diagnóstico e Alargamento de Âmbito (Semanas 1 a 3):**
   * Rever o âmbito do SGSI (Cláusula 4.3) para garantir que cobre todos os sistemas que suportam a atividade regulada pela NIS2.
   * Executar uma *Gap Analysis* detalhada utilizando a matriz da Secção 3.
2. **Fase 2 — Governação e Formação Executiva (Semanas 4 a 6):**
   * Agendar sessão de formação em cibersegurança para o Conselho de Administração / Gerência.
   * Submeter a Política de Segurança e a Metodologia de Riscos à aprovação formal em ata do órgão de gestão.
3. **Fase 3 — Revisão da Matriz de Riscos e Cadeia de Abastecimento (Semanas 7 a 10):**
   * Atualizar a avaliação de riscos incluindo cenários físicos/ambientais (abordagem multirriscos).
   * Classificar fornecedores críticos de TIC, rever contratos e iniciar avaliações de risco de fornecedores.
4. **Fase 4 — Reforço Técnico e Resposta a Incidentes (Semanas 11 a 16):**
   * Garantir cobertura total de MFA, segmentação de rede, backups imutáveis e canais de comunicação de emergência fora de banda.
   * Atualizar o Plano de Resposta a Incidentes com os fluxos de notificação de 24h/72h/1 mês e realizar um exercício de simulação (*tabletop exercise*).
5. **Fase 5 — Auditoria de Conformidade e Melhoria Contínua (Semanas 17 a 20):**
   * Realizar auditoria interna focada nos requisitos combinados ISO 27001 + NIS2.
   * Apresentar resultados na Revisão pela Gestão (Cláusula 9.3) e preparar dossiê de evidências para eventual supervisão.
