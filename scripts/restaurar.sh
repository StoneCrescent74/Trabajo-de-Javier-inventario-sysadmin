#!/usr/bin/env bash
set -euo pipefail
file=${1:?Indica la copia}
target=${2:?Indica una base nueva con prefijo ensayo_}
[[ $target =~ ^ensayo_[a-z0-9_]+$ ]] || exit 2
sha256sum --check "$file.sha256"
createdb "$target"
pg_restore --exit-on-error --single-transaction --no-owner --no-acl -d "$target" "$file"
psql -X -v ON_ERROR_STOP=1 -d "$target" -c 'SELECT (SELECT count(*) FROM usuarios) usuarios, (SELECT count(*) FROM activos) activos, (SELECT count(*) FROM historial) eventos;'
