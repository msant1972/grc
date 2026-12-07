#!/usr/bin/env bash
# ============================================================================
# vCISO GRC — teste de reposição mensal (secção 10; ISO/IEC 27001:2022 A.8.13; NIS2 Art. 21.º, n.º 2, c)).
# Instalado em /usr/local/sbin/vciso-restore-test, corre como root pelo timer vciso-restore-test.timer.
#
# Repõe o snapshot mais recente num diretório temporário e numa base isolada (vciso_restore_test), verifica
# o dump, as contagens das tabelas principais, os ficheiros de evidência contra o SHA-256 registado na BD e
# uma amostra dos dados do repositório. Grava um relatório em /var/log/vciso/restore-tests/ para anexar
# como evidência no cofre. A base temporária e os ficheiros são apagados no fim.
# ============================================================================
set -euo pipefail

ETC=/etc/vciso
REPO=/var/backups/vciso/restic
OUT_DIR=/var/log/vciso/restore-tests
TEST_DB=vciso_restore_test
export RESTIC_PASSWORD_FILE=$ETC/restic.pass
export XDG_CACHE_HOME=/var/cache/vciso-restic   # o systemd não define HOME

install -d -m 0750 "$OUT_DIR"
REPORT="$OUT_DIR/restore-test-$(date -u +%Y%m%d-%H%M%S).txt"
WORK=$(mktemp -d /var/backups/vciso/restore.XXXXXX)
cleanup() {
  sudo -u postgres dropdb --if-exists "$TEST_DB" >/dev/null 2>&1 || true
  rm -rf -- "$WORK"
}
trap cleanup EXIT
exec > >(tee "$REPORT") 2>&1

status=OK
fail() { echo "FALHA: $*"; status=FALHA; }

echo "Teste de reposição vCISO GRC — $(date -u +%FT%TZ) — $(hostname)"
echo "Repositório: $REPO"
SNAP=$(restic --repo "$REPO" snapshots --tag vciso --latest 1 --json | python3 -c 'import json,sys; s=json.load(sys.stdin)[-1]; print(s["short_id"], s["time"])')
echo "Snapshot: $SNAP"

echo "--- restic check (5% dos dados)"
restic --repo "$REPO" check --read-data-subset=5% || fail "restic check"

echo "--- restic restore"
restic --repo "$REPO" restore latest --tag vciso --target "$WORK" --quiet
DUMP="$WORK/var/backups/vciso/staging/vciso_prod.dump"
[[ -s "$DUMP" ]] || { fail "dump ausente no snapshot"; exit 1; }
echo "dump: $(stat -c %s "$DUMP") bytes, sha256 $(sha256sum "$DUMP" | cut -c1-16)…"

echo "--- pg_restore → $TEST_DB"
sudo -u postgres dropdb --if-exists "$TEST_DB"
sudo -u postgres createdb -O vciso_owner "$TEST_DB"
# Por stdin: o postgres não atravessa /var/backups/vciso (0700, root).
sudo -u postgres pg_restore --exit-on-error -d "$TEST_DB" < "$DUMP" || fail "pg_restore"

echo "--- contagens (reposto vs. produção)"
for t in organizations users framework_controls risks policies security_incidents evidences audit_logs; do
  r=$(sudo -u postgres psql -tAd "$TEST_DB" -c "SELECT count(*) FROM $t" 2>/dev/null || echo "?")
  p=$(sudo -u postgres psql -tAd vciso_prod -c "SELECT count(*) FROM $t" 2>/dev/null || echo "?")
  printf '%-22s reposto=%-8s produção=%s\n' "$t" "$r" "$p"
  [[ "$r" != "?" ]] || fail "tabela $t ilegível"
done
m=$(sudo -u postgres psql -tAd "$TEST_DB" -c "SELECT count(*) FROM vciso_meta.schema_migrations")
echo "migrations aplicadas: $m"

echo "--- evidências: ficheiros vs. SHA-256 registado"
STORE="$WORK/opt/vciso-platform/storage"
checked=0; bad=0
while IFS='|' read -r key sha; do
  [[ -n "$key" ]] || continue
  f="$STORE/$key"
  if [[ ! -f "$f" ]]; then bad=$((bad+1)); echo "em falta: $key"; continue; fi
  [[ "$(sha256sum "$f" | cut -d' ' -f1)" == "$sha" ]] || { bad=$((bad+1)); echo "hash diferente: $key"; }
  checked=$((checked+1))
done < <(sudo -u postgres psql -tAd "$TEST_DB" -F'|' -c \
  "SELECT file_path, sha256_hash FROM evidences" 2>/dev/null || true)
echo "evidências verificadas: $checked, problemas: $bad"
[[ $bad -eq 0 ]] || fail "$bad evidências em falta ou alteradas"

echo "=== Resultado: $status"
[[ $status == OK ]]
