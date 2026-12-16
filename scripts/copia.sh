#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${PGDATABASE:?Define PGDATABASE y la conexión PostgreSQL}"
dest=${1:?Indica el directorio privado de destino}
mkdir -p "$dest"
file=$(mktemp "$dest/inventario-XXXXXXXX.dump")
pg_dump -Fc --exclude-table-data=public.session >"$file"
pg_restore --list "$file" >/dev/null
sha256sum "$file" >"$file.sha256"
echo "$file"
