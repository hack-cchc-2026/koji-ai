#!/usr/bin/env bash
# Imprime los argumentos --var de wrangler a partir de las variables de entorno
# (en CI, las variables del repo). Fallan si falta alguna: la API no tiene defaults.
set -euo pipefail

for name in APP_ENV APP_HOST APP_PORT HTTP_TIMEOUT; do
  value="${!name:-}"
  [[ -n "$value" ]] || { echo "Falta la variable $name" >&2; exit 1; }
  printf -- '--var %s:%s\n' "$name" "$value"
done
