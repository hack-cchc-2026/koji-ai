#!/usr/bin/env bash
# Sube a cada Worker los secretos que estén en el entorno (en CI, GitHub Secrets).
# Uno vacío o ausente NO se toca. Corre después del deploy: el Worker tiene que existir.
set -euo pipefail
cd "$(dirname "$0")/.."

WRANGLER="${WRANGLER:-bunx wrangler@4.171.0}"

# worker:SECRETO_EN_WORKER=VARIABLE_DE_ENTORNO
# Para un Worker nuevo agrega sus líneas aquí y la variable en el `env` del workflow.
MAPA=(
  "koji-ai-api:R2_ENDPOINT=R2_ENDPOINT"
  "koji-ai-api:R2_ACCESS_KEY_ID=R2_ACCESS_KEY_ID"
  "koji-ai-api:R2_SECRET_ACCESS_KEY=R2_SECRET_ACCESS_KEY"
  "koji-ai-api:R2_BUCKET=R2_BUCKET"
  "koji-ai-api:UPLOAD_TOKEN=UPLOAD_TOKEN"
  "koji-ai-web:GOOGLE_CLIENT_ID=GOOGLE_CLIENT_ID"
  "koji-ai-web:GOOGLE_CLIENT_SECRET=GOOGLE_CLIENT_SECRET"
  "koji-ai-web:SESION_CLAVE=SESION_CLAVE"
  "koji-ai-web:ADMIN_CORREOS=ADMIN_CORREOS"
  "koji-ai-mcp:GOOGLE_CLIENT_ID=GOOGLE_CLIENT_ID"
  "koji-ai-mcp:GOOGLE_CLIENT_SECRET=GOOGLE_CLIENT_SECRET"
  "koji-ai-mcp:ADMIN_CORREOS=ADMIN_CORREOS"
  "koji-ai-agentes:OPENCODE_API_KEY=OPENCODE_API_KEY"
  "koji-ai-files:OPENCODE_API_KEY=OPENCODE_API_KEY"
)

# Sin arrays asociativos: el bash de macOS (3.2) no los tiene.
workers=$(printf '%s\n' "${MAPA[@]}" | cut -d: -f1 | sort -u)
for worker in $workers; do
  json='{}'
  for linea in "${MAPA[@]}"; do
    [[ "${linea%%:*}" == "$worker" ]] || continue
    resto="${linea#*:}"; nombre="${resto%%=*}"; var="${resto#*=}"
    valor="${!var:-}"
    if [[ -z "$valor" ]]; then echo "  (sin valor, no se toca) $worker $nombre"; continue; fi
    json=$(jq -c --arg k "$nombre" --arg v "$valor" '. + {($k): $v}' <<<"$json")
  done
  [[ "$json" == '{}' ]] && continue
  echo "== $worker: $(jq -r 'keys | join(", ")' <<<"$json")"
  printf '%s' "$json" | $WRANGLER secret bulk --name "$worker"
done
