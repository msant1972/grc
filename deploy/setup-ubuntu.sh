#!/usr/bin/env bash
# ============================================================================
# vCISO GRC — provisionamento bare-metal Ubuntu (secção 8). Corre como root, é idempotente.
#
#   sudo DOMAIN=grc.graus.pt ./deploy/setup-ubuntu.sh
#
# Variáveis opcionais:
#   DOMAIN          nome público (omissão: grc.graus.pt)
#   ADMIN_EMAIL     login do super-admin inicial (omissão: admin@$DOMAIN)
#   DB_OWNER_PW     palavra-passe de vciso_owner } só na primeira execução. Os roles são do cluster:
#   DB_APP_PW       palavra-passe de vciso_app   } se já existirem (ex.: base de desenvolvimento na mesma
#                   máquina), passar as atuais para não as alterar.
#   CERT_FILE / KEY_FILE   certificado próprio; sem eles, é gerado um autoassinado.
#
# Não ativa nem configura o ufw (secção 10): a firewall é a externa, do fornecedor.
# A aplicação é instalada/atualizada depois com deploy/deploy.sh.
# ============================================================================
set -euo pipefail

DOMAIN="${DOMAIN:-grc.graus.pt}"
ADMIN_EMAIL="${ADMIN_EMAIL:-admin@${DOMAIN}}"
APP_USER=vciso
APP_HOME=/var/lib/vciso
BASE=/opt/vciso-platform
ETC=/etc/vciso
LOG=/var/log/vciso
BACKUP_ROOT=/var/backups/vciso
PG_MAJOR=18
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

log() { printf '\033[1;34m[setup]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[setup]\033[0m %s\n' "$*" >&2; exit 1; }
rand() { openssl rand -base64 "$1" | tr -d '\n=+/' | cut -c1-"$2"; }

[[ $EUID -eq 0 ]] || die "Correr como root (sudo)."
. /etc/os-release
[[ "$ID" == ubuntu ]] || die "Só suportado em Ubuntu (detetado: $ID)."

# ---------------------------------------------------------------- pacotes
log "Pacotes do sistema"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq nginx postgresql postgresql-contrib build-essential curl ca-certificates \
  openssl git restic logrotate >/dev/null

if ! command -v node >/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]]; then
  log "Node.js 24 (NodeSource)"
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y -qq nodejs >/dev/null
fi
corepack enable
command -v pm2 >/dev/null || { log "PM2"; npm install -g pm2@latest --silent; }

if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  log "AVISO: o ufw está ativo. A especificação (secção 10) pede que fique desligado; não foi alterado."
fi

# ---------------------------------------------------------------- utilizador e diretórios
if ! id "$APP_USER" >/dev/null 2>&1; then
  log "Utilizador de sistema $APP_USER"
  useradd --system --home-dir "$APP_HOME" --create-home --shell /usr/sbin/nologin "$APP_USER"
fi
install -d -o "$APP_USER" -g "$APP_USER" -m 0750 "$APP_HOME" "$BASE" "$BASE/releases" \
  "$BASE/storage" "$BASE/storage/evidence" "$BASE/storage/reports" "$LOG"
install -d -o root -g "$APP_USER" -m 0750 "$ETC"
install -d -o root -g root -m 0700 "$BACKUP_ROOT"
install -d -o root -g root -m 0755 /var/www/certbot

# ---------------------------------------------------------------- segredos
# Lê uma chave de um ficheiro KEY=VALUE sem o executar.
env_get() { [[ -f "$1" ]] && sed -n "s/^$2=//p" "$1" | head -n1 || true; }
url_pw() { sed -E 's#^[a-z]+://[^:]+:([^@]*)@.*#\1#'; }

if [[ ! -f "$ETC/mfa.key" ]]; then
  log "Chave MFA/PII (AES-256) em $ETC/mfa.key"
  ( umask 077; openssl rand -base64 32 > "$ETC/mfa.key" )
fi
chown "$APP_USER:$APP_USER" "$ETC/mfa.key"; chmod 0600 "$ETC/mfa.key"

ENV_FILE="$ETC/vciso.env"
if [[ -f "$ENV_FILE" ]]; then
  DB_OWNER_PW="${DB_OWNER_PW:-$(env_get "$ENV_FILE" DATABASE_OWNER_URL | url_pw)}"
  DB_APP_PW="${DB_APP_PW:-$(env_get "$ENV_FILE" DATABASE_URL | url_pw)}"
fi
roles_exist=$(sudo -u postgres psql -tAc "SELECT count(*) FROM pg_roles WHERE rolname IN ('vciso_owner','vciso_app')")
if [[ -z "${DB_OWNER_PW:-}" || -z "${DB_APP_PW:-}" ]]; then
  [[ "$roles_exist" == 0 ]] || die "Os roles vciso_owner/vciso_app já existem: passar DB_OWNER_PW e DB_APP_PW atuais."
  DB_OWNER_PW=$(rand 48 40); DB_APP_PW=$(rand 48 40)
fi

if [[ ! -f "$ENV_FILE" ]]; then
  log "Configuração de produção em $ENV_FILE"
  ( umask 077; cat > "$ENV_FILE" <<EOF
# vCISO GRC — produção. Lido pelo PM2 (node --env-file) e por deploy.sh. 0600, dono $APP_USER.
NODE_ENV=production
DATABASE_URL=postgres://vciso_app:${DB_APP_PW}@127.0.0.1:5432/vciso_prod
DATABASE_OWNER_URL=postgres://vciso_owner:${DB_OWNER_PW}@127.0.0.1:5432/vciso_prod
DB_POOL_MAX=10
JWT_SECRET=$(openssl rand -base64 48 | tr -d '\n')
MFA_KEY_FILE=$ETC/mfa.key
MFA_ISSUER=vCISO GRC
APP_ORIGIN=https://${DOMAIN}
COOKIE_SECURE=true
STORAGE_DIR=$BASE/storage
EVIDENCE_MAX_BYTES=52428800
SEED_SUPERADMIN_EMAIL=${ADMIN_EMAIL}
EOF
  )
fi
chown "$APP_USER:$APP_USER" "$ENV_FILE"; chmod 0600 "$ENV_FILE"

# Palavra-passe inicial do super-admin: só a root a lê; usada pelo seed na primeira instalação
# (o seed nunca reescreve a palavra-passe de um utilizador existente).
if [[ ! -f "$ETC/initial-admin.pass" ]]; then
  ( umask 077; rand 32 20 > "$ETC/initial-admin.pass" )
  log "Palavra-passe inicial do super-admin gerada em $ETC/initial-admin.pass"
fi
chown root:root "$ETC/initial-admin.pass"; chmod 0600 "$ETC/initial-admin.pass"

# ---------------------------------------------------------------- PostgreSQL
log "PostgreSQL $PG_MAJOR: tuning, roles e base vciso_prod"
PG_CONF_D=/etc/postgresql/$PG_MAJOR/main/conf.d
install -d "$PG_CONF_D"
if ! cmp -s "$SRC/postgres-tuning.conf" "$PG_CONF_D/vciso-tuning.conf"; then
  install -o postgres -g postgres -m 0644 "$SRC/postgres-tuning.conf" "$PG_CONF_D/vciso-tuning.conf"
  log "Tuning alterado: a reiniciar o PostgreSQL (as ligações abertas caem)"
  systemctl restart "postgresql@$PG_MAJOR-main"
fi
systemctl enable --now postgresql >/dev/null
sudo -u postgres psql -q -v owner_pw="$DB_OWNER_PW" -v app_pw="$DB_APP_PW" -v dbs=vciso_prod \
  < "$SRC/db/bootstrap.sql" >/dev/null

# ---------------------------------------------------------------- TLS
CERT_FILE="${CERT_FILE:-/etc/ssl/vciso/$DOMAIN.crt}"
KEY_FILE="${KEY_FILE:-/etc/ssl/vciso/$DOMAIN.key}"
if [[ ! -f "$CERT_FILE" || ! -f "$KEY_FILE" ]]; then
  log "Certificado autoassinado para $DOMAIN (825 dias)"
  install -d -m 0755 /etc/ssl/vciso
  ( umask 077; openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 825 \
      -keyout "$KEY_FILE" -out "$CERT_FILE" -subj "/CN=$DOMAIN/O=vCISO GRC" \
      -addext "subjectAltName=DNS:$DOMAIN" -addext "extendedKeyUsage=serverAuth" \
      -addext "keyUsage=digitalSignature" 2>/dev/null )
  chmod 0644 "$CERT_FILE"; chmod 0600 "$KEY_FILE"
fi

# ---------------------------------------------------------------- Nginx
log "Nginx: site $DOMAIN"
install -m 0644 "$SRC/nginx-proxy-params.conf" /etc/nginx/snippets/vciso-proxy-params.conf
install -m 0644 "$SRC/nginx-security-headers.conf" /etc/nginx/snippets/vciso-security-headers.conf
sed -e "s#__DOMAIN__#$DOMAIN#g" -e "s#__CERT__#$CERT_FILE#g" -e "s#__KEY__#$KEY_FILE#g" \
  "$SRC/nginx-vciso.conf" > /etc/nginx/sites-available/vciso.conf
ln -sfn /etc/nginx/sites-available/vciso.conf /etc/nginx/sites-enabled/vciso.conf
rm -f /etc/nginx/sites-enabled/default   # o nosso default_server responde 444
# O Nginx corre como www-data e precisa de atravessar /opt/vciso-platform até apps/web/dist.
usermod -aG "$APP_USER" www-data
nginx -t -q
systemctl enable nginx >/dev/null
systemctl restart nginx   # restart (e não reload) para o www-data ganhar o grupo vciso

# ---------------------------------------------------------------- PM2 como serviço
log "PM2: serviço systemd pm2-$APP_USER"
if [[ ! -f /etc/systemd/system/pm2-$APP_USER.service ]]; then
  env PATH="$PATH" pm2 startup systemd -u "$APP_USER" --hp "$APP_HOME" >/dev/null
fi
systemctl enable "pm2-$APP_USER" >/dev/null

install -m 0644 "$SRC/logrotate-vciso" /etc/logrotate.d/vciso

# ---------------------------------------------------------------- backups
log "Backups cifrados (restic) em $BACKUP_ROOT/restic"
install -m 0750 "$SRC/backup/vciso-backup.sh" /usr/local/sbin/vciso-backup
install -m 0750 "$SRC/backup/vciso-restore-test.sh" /usr/local/sbin/vciso-restore-test
install -m 0644 "$SRC/backup/vciso-backup.service" "$SRC/backup/vciso-backup.timer" \
  "$SRC/backup/vciso-restore-test.service" "$SRC/backup/vciso-restore-test.timer" /etc/systemd/system/
if [[ ! -f "$ETC/restic.pass" ]]; then
  ( umask 077; openssl rand -base64 48 | tr -d '\n' > "$ETC/restic.pass" )
fi
chown root:root "$ETC/restic.pass"; chmod 0600 "$ETC/restic.pass"
if [[ ! -f "$ETC/backup.env" ]]; then
  ( umask 077; cat > "$ETC/backup.env" <<'EOF'
# Destino externo (fora do servidor) para os backups restic. Vazio = só o repositório local.
# Exemplos:
#   OFFSITE_REPOSITORY=sftp:backup@outro-servidor:/srv/restic/vciso
#   OFFSITE_REPOSITORY=s3:https://s3.eu-west-1.amazonaws.com/bucket/vciso
#   AWS_ACCESS_KEY_ID=...
#   AWS_SECRET_ACCESS_KEY=...
# O repositório externo usa a mesma palavra-passe (/etc/vciso/restic.pass).
OFFSITE_REPOSITORY=
EOF
  )
fi
chown root:root "$ETC/backup.env"; chmod 0600 "$ETC/backup.env"
if [[ ! -f "$BACKUP_ROOT/restic/config" ]]; then
  restic init --repo "$BACKUP_ROOT/restic" --password-file "$ETC/restic.pass" >/dev/null
fi
systemctl daemon-reload
systemctl enable --now vciso-backup.timer vciso-restore-test.timer >/dev/null

log "Concluído. Próximo passo: sudo ./deploy/deploy.sh"
log "Guardar FORA do servidor (cofre de palavras-passe): $ETC/mfa.key e $ETC/restic.pass."
log "Sem eles, os backups não são legíveis e os segredos MFA/dados pessoais cifrados ficam perdidos."
