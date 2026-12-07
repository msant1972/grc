#!/usr/bin/env bash
# ============================================================================
# vCISO GRC — backup diário cifrado (secção 10). Instalado em /usr/local/sbin/vciso-backup, corre como root
# pelo timer vciso-backup.timer (03:00 UTC).
#
# 1. pg_dump -Fc vciso_prod, como postgres: o FORCE ROW LEVEL SECURITY aplica-se também ao dono das
#    tabelas, por isso só um superutilizador exporta todas as linhas de todos os tenants.
# 2. restic backup (cifrado, incremental, com deduplicação) do dump, de storage/ (evidências e relatórios)
#    e de /etc/vciso SEM mfa.key nem restic.pass: a chave MFA/PII fica fora dos backups da BD (secção 10).
# 3. Retenção 7 diários, 4 semanais e 12 mensais.
# 4. Cópia para o destino externo, se OFFSITE_REPOSITORY estiver definido em /etc/vciso/backup.env.
# ============================================================================
set -euo pipefail

ETC=/etc/vciso
REPO=/var/backups/vciso/restic
STAGING=/var/backups/vciso/staging
STATUS=/var/backups/vciso/last-success
export RESTIC_PASSWORD_FILE=$ETC/restic.pass
export XDG_CACHE_HOME=/var/cache/vciso-restic   # o systemd não define HOME

log() { echo "[backup] $(date -u +%FT%TZ) $*"; }

set -a; . "$ETC/backup.env"; set +a

install -d -m 0700 "$STAGING"
trap 'rm -f "$STAGING"/*.dump' EXIT

log "pg_dump vciso_prod"
sudo -u postgres pg_dump -Fc --no-password vciso_prod > "$STAGING/vciso_prod.dump"
pg_restore --list "$STAGING/vciso_prod.dump" >/dev/null   # dump legível

log "restic backup → $REPO"
restic --repo "$REPO" backup --quiet --tag vciso --host vciso-prod \
  --exclude "$ETC/mfa.key" --exclude "$ETC/restic.pass" --exclude "$ETC/initial-admin.pass" \
  "$STAGING/vciso_prod.dump" /opt/vciso-platform/storage "$ETC"

log "retenção (7d/4s/12m)"
restic --repo "$REPO" forget --quiet --tag vciso --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune

if [[ -n "${OFFSITE_REPOSITORY:-}" ]]; then
  log "cópia externa → $OFFSITE_REPOSITORY"
  if ! restic --repo "$OFFSITE_REPOSITORY" cat config >/dev/null 2>&1; then
    restic --repo "$OFFSITE_REPOSITORY" init --copy-chunker-params --from-repo "$REPO" \
      --from-password-file "$RESTIC_PASSWORD_FILE"
  fi
  restic --repo "$OFFSITE_REPOSITORY" copy --quiet --from-repo "$REPO" --from-password-file "$RESTIC_PASSWORD_FILE"
  restic --repo "$OFFSITE_REPOSITORY" forget --quiet --tag vciso --keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune
else
  log "AVISO: sem OFFSITE_REPOSITORY; o backup fica só neste servidor."
fi

date -u +%FT%TZ > "$STATUS"
log "concluído"
