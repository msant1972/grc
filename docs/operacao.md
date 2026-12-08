# Operação em produção

Guia de instalação, atualização e recuperação da plataforma em bare-metal Ubuntu (secções 8 e 10 da especificação).
Nesta máquina a produção corre ao lado do ambiente de desenvolvimento.

## Visão geral

| Componente | Onde | Notas |
| :--- | :--- | :--- |
| Nginx | `0.0.0.0:80`, `:443` | Único serviço exposto. HTTP redireciona para HTTPS; pedidos por IP ou para outros nomes são recusados. |
| API (PM2 `vciso-api`, cluster × 2) | `127.0.0.1:3100` | A porta 3000 fica para a API de desenvolvimento. |
| Worker (PM2 `vciso-worker`, fork × 1) | — | pg-boss: agendamentos, relatórios, pacotes de auditoria, snapshots, varrimentos. |
| PostgreSQL 18 | `127.0.0.1:5432`, base `vciso_prod` | Tuning em `/etc/postgresql/18/main/conf.d/vciso-tuning.conf`. |
| Aplicação | `/opt/vciso-platform/current` → `releases/<data>-<commit>` | Utilizador de sistema `vciso` (sem shell). |
| Ficheiros | `/opt/vciso-platform/storage/{evidence,reports}` | Fora do webroot. |
| Segredos | `/etc/vciso/` | Ver abaixo. |
| Logs | `/var/log/vciso/` (PM2, rotação diária, 30 dias), `/var/log/nginx/` | |
| Backups | `/var/backups/vciso/restic` (cifrado) | Timer diário às 03:00 UTC; teste de reposição mensal. |

### Segredos em `/etc/vciso/`

| Ficheiro | Dono / modo | Conteúdo |
| :--- | :--- | :--- |
| `vciso.env` | `vciso` 0600 | Ligações à BD, `JWT_SECRET`, origem pública, `STORAGE_DIR`. Lido pelo PM2 com `node --env-file`. |
| `mfa.key` | `vciso` 0600 | Chave AES-256 dos segredos MFA **e dos dados pessoais cifrados** (privacidade). Excluída dos backups. |
| `restic.pass` | `root` 0600 | Palavra-passe do repositório de backups. Excluída dos backups. |
| `backup.env` | `root` 0600 | Destino externo dos backups (`OFFSITE_REPOSITORY` e credenciais). |
| `initial-admin.pass` | `root` 0600 | Palavra-passe inicial do super-admin (só usada na primeira instalação). |

> **Guardar `mfa.key` e `restic.pass` fora do servidor** (cofre de palavras-passe da organização). Sem a
> `restic.pass` os backups são ilegíveis; sem a `mfa.key` perdem-se os segredos MFA de todos os utilizadores e os
> dados pessoais cifrados, mesmo com a base de dados reposta.

## Instalação (uma vez)

```bash
sudo DOMAIN=grc.graus.pt DB_OWNER_PW=... DB_APP_PW=... ./deploy/setup-ubuntu.sh
sudo ./deploy/deploy.sh
```

`setup-ubuntu.sh` é idempotente:
- instala os pacotes (Nginx, PostgreSQL, restic, Node 24, PM2);
- cria o utilizador `vciso`, os diretórios e os segredos;
- aplica o tuning do PostgreSQL (reinicia-o só se o ficheiro mudar) e cria a base `vciso_prod`;
- gera o certificado autoassinado e instala o site Nginx;
- regista o PM2 como serviço `pm2-vciso` e ativa os timers de backup.

Não ativa nem configura o `ufw`: a firewall é a externa.

Os roles PostgreSQL são do cluster e partilhados com a base de desenvolvimento. Por isso `DB_OWNER_PW` e
`DB_APP_PW` têm de ser as palavras-passe atuais, senão o bootstrap altera-as. Num servidor só de produção podem
ficar por definir, e o script gera-as.

### Primeiro acesso
1. Entrar em `https://grc.graus.pt` com `admin@grc.graus.pt` e a palavra-passe de
   `sudo cat /etc/vciso/initial-admin.pass`.
2. Configurar o 2FA (QR code) e criar a primeira Holding com o respetivo administrador.

Enquanto o DNS de `grc.graus.pt` não apontar para o servidor, para testar a partir desta máquina:
`echo "127.0.0.1 grc.graus.pt" | sudo tee -a /etc/hosts`.

## Certificado TLS

É autoassinado: `/etc/ssl/vciso/grc.graus.pt.{crt,key}`, ECDSA P-256, válido 825 dias (até março de 2029).
O browser mostra um aviso até o certificado ser importado como confiável. Para passar a outro certificado:
- **Certificado próprio ou da organização:** `sudo CERT_FILE=... KEY_FILE=... ./deploy/setup-ubuntu.sh`.
- **Let's Encrypt** (quando o DNS e a porta 80 estiverem acessíveis da Internet):
  `sudo apt install certbot`, depois
  `sudo certbot certonly --webroot -w /var/www/certbot -d grc.graus.pt --deploy-hook "systemctl reload nginx"`.
  Por fim, apontar `ssl_certificate`/`ssl_certificate_key` em `/etc/nginx/sites-available/vciso.conf` para
  `/etc/letsencrypt/live/grc.graus.pt/` (ou correr o setup com `CERT_FILE`/`KEY_FILE`).

O HSTS (2 anos) só é respeitado pelo browser quando o certificado é válido para ele.

## Atualizar a aplicação

```bash
git pull
sudo ./deploy/deploy.sh            # ou: sudo ./deploy/deploy.sh <commit|tag>
```

Cada execução:
1. exporta o commit para uma nova release;
2. instala as dependências e compila como `vciso`;
3. aplica as migrations e o seed (catálogo normativo; o super-admin só é criado se não existir);
4. troca o symlink `current`;
5. faz `pm2 reload` sem downtime e espera pelo `/api/v1/health`.

Ficam as 3 releases mais recentes. Alterações não commitadas não entram na release.

**Rollback:** `sudo ./deploy/deploy.sh --rollback` volta à release anterior, sem tocar na base de dados. As
migrations só avançam, por isso uma migration incompatível obriga a repor a base a partir de backup.

## Comandos úteis

```bash
sudo -u vciso PM2_HOME=/var/lib/vciso/.pm2 sh -c 'cd / && pm2 ls'          # estado
sudo -u vciso PM2_HOME=/var/lib/vciso/.pm2 sh -c 'cd / && pm2 logs --lines 100'
sudo systemctl status pm2-vciso nginx postgresql
systemctl list-timers 'vciso-*'
sudo nginx -t && sudo systemctl reload nginx
```

## Módulo AI (OpenRouter)

- Configuração em Plataforma → AI → *Configuração* (super-admin): chave OpenRouter (guardada cifrada com a chave de
  `/etc/vciso/mfa.key`: perder esse ficheiro obriga a reintroduzir a chave), modelo, thinking, esforço e limite de tokens.
  «Testar ligação» faz uma chamada curta e fica registada.
- *IA Logs* e *Resumo Custos* mostram todas as chamadas, o custo (USD, valor do OpenRouter) e a latência. O conteúdo
  (prompt, resposta, raciocínio) é apagado ao fim de 12 meses; os custos ficam.
- Sinais a vigiar nos logs: `finish_reason = length` (texto cortado: subir o máximo de tokens), latência próxima de 5
  minutos (limite do pedido) e erros 402 (saldo insuficiente na conta OpenRouter).

## Consultas de leitura à base de produção

Para diagnóstico, usar sempre uma sessão só de leitura:

```bash
sudo -u postgres psql -d vciso_prod -c "SET default_transaction_read_only = on; SELECT ..."
```

## Retirar uma política aprovada

As versões aprovadas, publicadas ou arquivadas são imutáveis (trigger `protect_approved_versions`) e a aplicação só
elimina políticas que nunca foram aprovadas. Para retirar uma política aprovada (por exemplo criada por engano), fazer
backup e correr, numa transação, desativando os triggers só durante o `DELETE`:

```bash
sudo -u postgres psql -d vciso_prod <<'SQL'
BEGIN;
ALTER TABLE policy_versions DISABLE TRIGGER trg_protect_policy_versions;
ALTER TABLE policy_local_addenda DISABLE TRIGGER trg_protect_policy_addenda;
DELETE FROM policies WHERE id = '<uuid>';
ALTER TABLE policy_versions ENABLE TRIGGER trg_protect_policy_versions;
ALTER TABLE policy_local_addenda ENABLE TRIGGER trg_protect_policy_addenda;
COMMIT;
SQL
```

Confirmar depois que os triggers estão ativos (`SELECT tgname, tgenabled FROM pg_trigger WHERE tgname LIKE 'trg_protect_policy%'`
deve mostrar `O`). Esta operação não fica no trilho de auditoria da aplicação: registar o motivo à parte.

## Backups (secção 10)

`/usr/local/sbin/vciso-backup` corre pelo timer `vciso-backup.timer` todos os dias às 03:00 UTC:
1. `pg_dump -Fc vciso_prod`, como `postgres`. Como o `FORCE ROW LEVEL SECURITY` também se aplica ao dono das
   tabelas, só um superutilizador exporta as linhas de todos os tenants.
2. `restic backup` (cifrado, incremental, com deduplicação) do dump, de `storage/` e de `/etc/vciso` (sem
   `mfa.key`, `restic.pass` nem `initial-admin.pass`).
3. Retenção: 7 diários, 4 semanais e 12 mensais.
4. Cópia para o repositório externo, se `OFFSITE_REPOSITORY` estiver definido em `/etc/vciso/backup.env`.

Manual: `sudo systemctl start vciso-backup` e `journalctl -u vciso-backup`. Último sucesso:
`/var/backups/vciso/last-success`.

> **Ainda sem destino externo:** os backups ficam só neste servidor. Definir `OFFSITE_REPOSITORY` (SFTP para
> outro servidor, S3 noutro fornecedor ou região) para cumprir a secção 10.

### Teste de reposição mensal

`/usr/local/sbin/vciso-restore-test` corre pelo timer `vciso-restore-test.timer` no primeiro domingo de cada mês,
às 05:00 UTC. Pode também correr-se manualmente. Faz o seguinte:
- verifica 5 % dos dados do repositório (`restic check`);
- repõe o último snapshot numa base isolada (`vciso_restore_test`);
- compara as contagens das tabelas principais com a produção;
- confirma cada ficheiro de evidência contra o SHA-256 registado.

No fim apaga tudo. O relatório fica em `/var/log/vciso/restore-tests/` e deve ser anexado como evidência no cofre
(ISO/IEC 27001:2022 A.8.13; NIS2 Art. 21.º, n.º 2, alínea c)).

### Reposição real

```bash
export RESTIC_PASSWORD_FILE=/etc/vciso/restic.pass XDG_CACHE_HOME=/var/cache/vciso-restic
sudo -E restic --repo /var/backups/vciso/restic snapshots
sudo -E restic --repo /var/backups/vciso/restic restore <snapshot> --target /tmp/restore
sudo -u vciso PM2_HOME=/var/lib/vciso/.pm2 sh -c 'cd / && pm2 stop all'
sudo -u postgres dropdb vciso_prod && sudo -u postgres createdb -O vciso_owner vciso_prod
sudo -u postgres pg_restore -d vciso_prod < /tmp/restore/var/backups/vciso/staging/vciso_prod.dump
sudo rsync -a /tmp/restore/opt/vciso-platform/storage/ /opt/vciso-platform/storage/
sudo -u vciso PM2_HOME=/var/lib/vciso/.pm2 sh -c 'cd / && pm2 start all'
```

Num servidor novo: correr primeiro `setup-ubuntu.sh`, repor `mfa.key` e `restic.pass` a partir do cofre e
`vciso.env` a partir do snapshot, depois seguir os passos acima e correr `deploy.sh`.
