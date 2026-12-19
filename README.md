# Kōji AI

Repositorio del equipo **Kōji AI** en el Hack 2026 CChC (18 al 20 de diciembre de 2026).

**Track:** Agentes para el desarrollo del proyecto


Monorepo con un frontend Next.js, un backend FastAPI y un servidor MCP, desplegados como
Workers de Cloudflare.

## Stack

| Parte | Tecnología |
|---|---|
| `frontend/web` | Next.js 16, React 19, TypeScript, Tailwind CSS 4, SWR, Bun |
| `backend/orchestrator` | FastAPI, Pydantic, uv, Python 3.14 (Granian en local) |
| `backend/mcp` | Servidor MCP en TypeScript (`@modelcontextprotocol/server` + `agents`), Bun |
| Datos | Cloudflare D1 (SQLite) y R2 |
| Deploy | Cloudflare Workers (OpenNext + Python Workers), GitHub Actions |

## Arquitectura

![Arquitectura general](docs/architecture/general.svg)

El frontend siempre llama a rutas relativas (`/api/...`), sin CORS.

### C4 nivel 1: contexto

![C4 nivel 1: contexto](docs/architecture/c4-context.svg)

### C4 nivel 2: contenedores

![C4 nivel 2: contenedores](docs/architecture/c4-containers.svg)

Las fuentes están en `docs/architecture/*.d2`. Para regenerarlos: `make diagrams`
(requiere [D2](https://d2lang.com/) y conexión para descargar los logos).

## Estructura

```
.
├── frontend/web/               # Next.js
│   ├── src/app/                # páginas
│   ├── src/api/                # llamadas al backend
│   ├── src/hooks/              # datos con SWR
│   ├── src/components/         # componentes
│   ├── worker.ts               # entrada en Cloudflare: reparte /api/* y Next
│   └── wrangler.jsonc
├── backend/orchestrator/       # API (FastAPI)
│   ├── src/app/                # código de la API
│   ├── src/worker.py           # entrada del Python Worker
│   ├── migrations/             # migraciones de D1
│   ├── tests/
│   └── wrangler.jsonc
├── backend/mcp/                # servidor MCP (tools para Claude, ChatGPT...)
│   ├── src/tools/              # una tool por archivo
│   └── wrangler.jsonc
├── infra/                      # bootstrap de D1, vars y secretos de Cloudflare
├── docs/architecture/          # diagramas D2
├── Makefile
└── koji-ai.code-workspace
```

## Requisitos

- [Bun](https://bun.sh/) ≥ 1.4
- [uv](https://docs.astral.sh/uv/) ≥ 0.13.4 (`uv self update`)
- Node.js ≥ 22 (lo usa Wrangler)
- Python 3.14 (lo gestiona uv)
- `jq` (solo para `infra/secretos.sh`)

## Setup

```bash
make install

# El backend exige todas las variables de entorno
cp backend/orchestrator/.env.example backend/orchestrator/.env
```

## Desarrollo

```bash
make dev
```

- Web: http://localhost:3000
- API: http://localhost:8080/api/health

Para apuntar el rewrite a otra API: `API_URL=http://host:puerto bun run dev`.

Local usa Granian y producción no, así que antes de desplegar conviene probar los
Workers con `make cf-preview` (http://localhost:3000).

## Comandos (`make help`)

| Comando | Descripción |
|---|---|
| `make install` | Instala dependencias |
| `make dev` | Next + Granian |
| `make test` | Tests del backend y del MCP |
| `make lint` | ESLint, Ruff y typecheck del MCP |
| `make fmt` | Ruff format |
| `make cf-preview` | Los dos Workers en local |
| `make mcp-dev` | Servidor MCP en local (http://localhost:8788/mcp) |
| `make cf-login` | `wrangler login` |
| `make infra` | Crea la D1 y el bucket R2 si no existen |
| `make migrate` | Aplica las migraciones de D1 |
| `make deploy` | Despliega API, web y MCP |
| `make secretos` | Sube los secrets que estén en el entorno |
| `make diagrams` | Regenera los diagramas |

### Llamar al backend desde el frontend

1. Define el tipo y la función en `src/api/<recurso>.ts` usando `apiFetch`.
2. Crea el hook en `src/hooks/use-<recurso>.ts`.
3. Úsalo en un componente con `"use client"`; las páginas siguen siendo Server Components.

No crees `src/app/api/`: en Cloudflare `/api/*` va al backend FastAPI.

## Variables de entorno

El backend no tiene defaults: `APP_ENV`, `APP_HOST`, `APP_PORT` y `HTTP_TIMEOUT`.
R2 y `UPLOAD_TOKEN` son opcionales (sin ellos la subida queda desactivada).

- Local: `backend/orchestrator/.env` (ver `.env.example`).
- Producción: todo viene de GitHub; no se edita en Cloudflare ni en `wrangler.jsonc`.

| Variable | Dónde en GitHub | Cómo llega a Cloudflare |
|---|---|---|
| `APP_ENV`, `APP_HOST`, `APP_PORT`, `HTTP_TIMEOUT` | Variables del repo | `wrangler deploy --var` (`infra/vars.sh`) |
| `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `UPLOAD_TOKEN` | Secrets del repo | `wrangler secret bulk` (`infra/secretos.sh`) |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Secrets del repo | Los usa Wrangler en el deploy |

Para agregar una variable: ponla en `.env.example`, en la lista de `src/worker.py`, en
`infra/vars.sh` o `infra/secretos.sh` y en el bloque `env` del workflow.

El token de Cloudflare necesita permisos de edición sobre Workers Scripts, D1 y
Workers R2 Storage.

## Archivos (R2)

`make infra` crea el bucket `koji-ai-files` si no existe; el secret `R2_BUCKET` debe tener ese
nombre. R2 se activa una vez en el panel de Cloudflare, y las llaves S3 (`R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`) también se crean ahí. `R2_ENDPOINT` es
`https://<account_id>.r2.cloudflarestorage.com`.

## Base de datos (D1)

`make infra` crea la base `koji-ai-db` si no existe y `make migrate` aplica
`backend/orchestrator/migrations/*.sql`. El `wrangler.jsonc` la declara solo por nombre (sin
`database_id`): wrangler la busca en la cuenta. En el Worker de la API es el binding `DB`. Para agregar tablas crea `migrations/0002_<nombre>.sql`.

## Deploy en Cloudflare

Solo hay un entorno, producción, y se despliega con cada push a `main`
(también a mano con `gh workflow run deploy-cloudflare.yml --ref main`). Pasos del workflow:
test y lint, `make infra`, `make migrate`, `make deploy` y `make secretos` (después del
deploy, porque el Worker tiene que existir).

| Worker | URL |
|---|---|
| `koji-ai-web` | https://koji-ai-web.andres-seba-ai.workers.dev |
| `koji-ai-api` | sin URL pública; se accede por `/api/*` en la URL de la web |
| `koji-ai-mcp` | https://koji-ai-mcp.andres-seba-ai.workers.dev/mcp (sin autenticación por ahora) |

El MCP y sus tools: [backend/mcp/README.md](backend/mcp/README.md).

Los Workers se crean solos en el primer deploy. Desde tu máquina, con `APP_*` y
`HTTP_TIMEOUT` exportadas (y los secrets de R2 si quieres subirlos):

```bash
make cf-login
make infra migrate deploy secretos
```

## Tests y calidad

```bash
make test   # pytest
make lint   # eslint + ruff
```

## VS Code

Abrir el workspace con `web` y `orchestrator` como raíces:

```bash
code koji-ai.code-workspace
```
