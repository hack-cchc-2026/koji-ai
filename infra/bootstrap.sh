#!/usr/bin/env bash
# Crea lo que `wrangler deploy` no crea solo (D1 y R2). Idempotente: si ya existe, sigue.
# La D1 va en wrangler.jsonc solo por nombre (sin id): wrangler la busca en la cuenta.
# Se crea aquí y no en el deploy porque las migraciones (make migrate) corren antes.
set -euo pipefail
cd "$(dirname "$0")/.."

WRANGLER="${WRANGLER:-bunx wrangler@4.171.0}"

if $WRANGLER d1 info koji-ai-db >/dev/null 2>&1; then
  echo "  ya existe: koji-ai-db"
else
  $WRANGLER d1 create koji-ai-db >/dev/null && echo "  creada: koji-ai-db"
fi

# Bucket R2. La API lo usa por la API S3: el secret R2_BUCKET debe valer koji-ai-files.
# Tolera "ya existe"; cualquier otro error corta.
if salida=$($WRANGLER r2 bucket create koji-ai-files 2>&1); then
  echo "  creado: koji-ai-files"
elif grep -qiE "already exists|already own|10004" <<<"$salida"; then
  echo "  ya existe: koji-ai-files"
else
  echo "$salida" >&2
  exit 1
fi
