#!/usr/bin/env bash
# ============================================================================
# vCISO GRC — instala/atualiza a aplicação a partir do repositório git (corre como root).
#
#   sudo ./deploy/deploy.sh [ref]        # ref: commit, tag ou branch (omissão: HEAD)
#   sudo ./deploy/deploy.sh --rollback   # volta à release anterior (sem migrations)
#
# Cada release fica em /opt/vciso-platform/releases/<data>-<commit>; o symlink `current` aponta para a
# ativa. Passos: exportar o commit, instalar dependências e compilar (como vciso), aplicar migrations e
# seed (catálogo + super-admin inicial), trocar o symlink, recarregar o PM2 sem downtime e verificar.
# As migrations só avançam: um rollback de código não desfaz alterações à base de dados.
# ============================================================================
set -euo pipefail

APP_USER=vciso
APP_HOME=/var/lib/vciso
BASE=/opt/vciso-platform
ENV_FILE=/etc/vciso/vciso.env
KEEP=3
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

log() { printf '\033[1;34m[deploy]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[deploy]\033[0m %s\n' "$*" >&2; exit 1; }
g() { git -c safe.directory="$REPO" -C "$REPO" "$@"; }
as_app() { sudo -u "$APP_USER" -H env HOME="$APP_HOME" PM2_HOME="$APP_HOME/.pm2" COREPACK_ENABLE_DOWNLOAD_PROMPT=0 "$@"; }
# O PM2 corre a partir de $BASE: com o cwd numa home inacessível ao vciso, o spawn falha com EACCES.
pm2_app() { (cd "$BASE" && as_app pm2 "$@"); }

[[ $EUID -eq 0 ]] || die "Correr como root (sudo)."
[[ -f "$ENV_FILE" ]] || die "$ENV_FILE não existe: correr primeiro deploy/setup-ubuntu.sh."

reload_and_check() {
  pm2_app startOrReload "$BASE/current/ecosystem.config.cjs" --update-env >/dev/null
  pm2_app save >/dev/null
  log "A verificar a API"
  for _ in $(seq 1 30); do
    if curl -fsS http://127.0.0.1:3100/api/v1/health >/dev/null 2>&1; then
      log "API ativa: $(readlink "$BASE/current")"
      return 0
    fi
    sleep 1
  done
  pm2_app logs --nostream --lines 30 || true
  die "A API não respondeu em 30 s."
}

if [[ "${1:-}" == "--rollback" ]]; then
  cur=$(readlink -f "$BASE/current")
  prev=$(ls -1d "$BASE"/releases/*/ | sed 's#/$##' | sort | grep -B1 -Fx "$cur" | head -n1)
  [[ -n "$prev" && "$prev" != "$cur" ]] || die "Não há release anterior a $cur."
  log "Rollback para $prev"
  ln -sfn "$prev" "$BASE/current.tmp" && mv -T "$BASE/current.tmp" "$BASE/current"
  reload_and_check
  exit 0
fi

REF="${1:-HEAD}"
SHA=$(g rev-parse --verify "$REF^{commit}")
if [[ "$REF" == HEAD ]] && [[ -n "$(g status --porcelain)" ]]; then
  log "AVISO: há alterações não commitadas; a release usa apenas o commit ${SHA:0:12}."
fi
REL="$BASE/releases/$(date +%Y%m%d%H%M%S)-${SHA:0:12}"
log "Release $REL"

install -d -o "$APP_USER" -g "$APP_USER" -m 0750 "$REL"
g archive --format=tar "$SHA" | tar -x -C "$REL"
echo "$SHA" > "$REL/REVISION"
chown -R "$APP_USER:$APP_USER" "$REL"

log "Dependências e build"
( cd "$REL" && as_app env CI=true pnpm install --frozen-lockfile --reporter=silent )
( cd "$REL" && as_app pnpm build )
# O Nginx (grupo vciso) lê o frontend: diretórios 0750 e ficheiros 0640 bastam.
chmod -R g+rX,o-rwx "$REL"

log "Migrations e seed (catálogo normativo, super-admin inicial)"
ADMIN_PW=$(cat /etc/vciso/initial-admin.pass)
( cd "$REL/apps/api" && as_app env SEED_SUPERADMIN_PASSWORD="$ADMIN_PW" \
    pnpm exec tsx --env-file="$ENV_FILE" src/db/migrate.ts )
( cd "$REL/apps/api" && as_app env SEED_SUPERADMIN_PASSWORD="$ADMIN_PW" \
    pnpm exec tsx --env-file="$ENV_FILE" src/db/seed.ts )

ln -sfn "$REL" "$BASE/current.tmp" && mv -T "$BASE/current.tmp" "$BASE/current"
reload_and_check

# Mantém as últimas $KEEP releases (nunca a ativa).
active=$(readlink -f "$BASE/current")
ls -1d "$BASE"/releases/*/ | sed 's#/$##' | sort | head -n -"$KEEP" | while read -r old; do
  [[ "$old" == "$active" ]] || { log "A remover release antiga $old"; rm -rf -- "$old"; }
done
log "Concluído."
