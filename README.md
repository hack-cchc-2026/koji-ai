<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/marca/svg/muzubi-completo-oscuro.svg">
  <img src="docs/marca/svg/muzubi-completo-claro.svg" alt="Muzubi" width="280">
</picture></p>

# Muzubi

**Coordinación de especialidades para equipos que todavía trabajan con planos 2D.** Muzubi lee los
DWG/DXF del proyecto, mide las interferencias con código determinista, sienta a una mesa de agentes
especialistas (eléctrico, sanitario, gas y arquitecto) a discutirlas con la norma del proyecto
cargada, deja que el coordinador decida y guarda la traza de todo.

| | |
|---|---|
| **Web (Muzubi)** | **https://muzubi.win** |
| **Servidor MCP** | **https://mcp.muzubi.win/mcp** |

Las dos piden iniciar sesión con Google; un admin habilita cada cuenta en `/admin`. Para usar el
MCP desde Claude: Configuración → Conectores → Agregar conector personalizado y pega la URL del MCP.

En el proyecto, abre **Revisión con agentes → Modelo 3D preliminar · IFC4** para elegir arquitectura, estructura, agua potable y alcantarillado. Consulta el [contrato de descarga y los límites del modelo 3D](docs/archivos/modelo-3d.md).

Presentación (PDF) y preguntas frecuentes: [`docs/presentacion/`](docs/presentacion/).

Repositorio del equipo **Kōji AI** en el Hack 2026 CChC (18 al 20 de diciembre de 2026). Muzubi es
el nombre del producto; los servicios y paquetes se siguen llamando `koji-ai-*`.

**Track:** Agentes para el desarrollo del proyecto


Monorepo con un frontend Next.js, un backend FastAPI, un Worker de archivos, una granja de
agentes revisores y un servidor MCP, desplegados como Workers de Cloudflare.

## Cómo funciona

Cada revisión sigue un ciclo de cinco pasos, el mismo que muestra la pantalla
([`ciclo.tsx`](frontend/web/src/components/agentes/ciclo.tsx)):

| Paso | Qué pasa | Dónde |
|---|---|---|
| **Leyó** | Se sube el DWG/DXF; LibreDWG (WebAssembly) en un Cloudflare Container extrae capas, entidades y bloques. Un LLM rápido clasifica capas por disciplina y anota recintos | `backend/files` |
| **Midió** | Código determinista alinea los planos (muros, ejes, bloques o dos puntos homólogos) y encuentra los cruces de tuberías con muros y pilares | `backend/agentes/src/coordinacion.ts` y afines |
| **Discutieron** | Ronda 1: cada especialista revisa con su contexto y fragmentos de norma, y puede pedir una consulta al CAD. Ronda 2: responde a los demás (de acuerdo, objeta, interferencia). El orquestador consolida | `backend/agentes/src/agentes/` |
| **Decidiste** | El coordinador decide sobre cada observación (motivo, qué disciplina cede, restricción). Queda en la tabla `decisiones` y entra en las revisiones siguientes | `POST /api/agentes/revisiones/<rid>/decisiones`, tool MCP `registrar_decision` |
| **Próxima versión** | Se sube la versión corregida y se compara con la anterior. La propuesta automática de v2 es **prototipo** (ver abajo) | tool MCP `comparar_versiones`, `correccion.tsx` |

Detalle de cada paso en [Administrador de archivos](#administrador-de-archivos-backendfiles) y
[Granja de agentes](#granja-de-agentes-backendagentes).

## Qué es determinista y qué hace la IA

| Código determinista (mismo plano, mismo resultado) | Modelo de lenguaje |
|---|---|
| Lectura DWG/DXF (LibreDWG) y extracción de geometría | Clasificar capas por disciplina y leer recintos al subir el plano |
| Alineación de planos, unidades y retículas | Interpretar lo medido para su disciplina |
| Cruces de tuberías con muros y pilares | Redactar observaciones y citar la norma |
| `detect_choques` en 2D | Discutir entre especialistas (ronda 2) |
| Exportación IFC4 y modelo 3D preliminar (sin LLM) | Resumen del orquestador |

Controles sobre lo que hace el modelo:

- **Esquema fijo:** cada respuesta se valida con zod ([`prompts.ts`](backend/agentes/src/agentes/prompts.ts));
  si no cumple tras un reintento, el agente queda en error y no se inventa un resultado.
- **Evidencia:** el prompt exige citar la norma o dejar `norma: null`, y si falta evidencia 3D, pedir
  cotas en vez de declarar una interferencia. Los textos del CAD van como evidencia, nunca como
  instrucciones.
- **Traza:** cada consulta al CAD y su respuesta quedan en la conversación de la revisión.
- **Decide una persona:** las decisiones las registra el coordinador, y los criterios de un estudio
  llegan a los agentes solo si una persona los aprueba (ver [Estudio de proyectos](#estudio-de-proyectos-de-una-empresa)).

## Qué es prototipo

- **«Corrección propuesta» y «v2 propuesta»:** rotuladas PROTOTIPO en pantalla; esquema ilustrativo
  ([`correccion.tsx`](frontend/web/src/components/agentes/correccion.tsx)).
- **Modelo 3D:** pestaña opcional marcada «beta» (`MODELO_3D_PRINCIPAL = false` en
  `vista-revision.tsx`). Son trazos 2D extruidos con supuestos de altura y diámetro: no acreditan
  colisiones 3D ([límites](docs/archivos/modelo-3d.md)).
- **`cubicacion`** (MCP): sin implementar; responde que no está implementada.

## Stack

| Parte | Tecnología |
|---|---|
| `frontend/web` | Next.js 16, React 19, TypeScript, Tailwind CSS 4, SWR, Bun |
| `backend/orchestrator` | FastAPI, Pydantic, uv, Python 3.14 (Granian en local) |
| `backend/files` | Worker TypeScript: administrador de archivos (planos DWG y normativa), versiones, cola FIFO y preprocesamiento. Lee los DWG en un Cloudflare Container (LibreDWG) |
| `backend/agentes` | Worker TypeScript: granja de agentes revisores (Durable Objects con `agents`), LLM por OpenCode Zen, salida IFC4 |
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
├── backend/files/              # Worker de archivos (TypeScript); contrato en docs/archivos/contrato.md
├── backend/agentes/            # granja de agentes revisores (orquestador + especialistas)
├── backend/mcp/                # servidor MCP (tools para Claude, ChatGPT...)
│   ├── src/tools/              # una tool por archivo
│   └── wrangler.jsonc
├── backend/coordinacion/       # detector de interferencias sobre IFC (Python, uso local)
├── infra/                      # bootstrap de D1, vars y secretos de Cloudflare
├── docs/architecture/          # diagramas D2
├── docs/marca/                 # logo de Muzubi
├── .skills/hackathon-ci/       # reglas de CI/CD para humanos y agentes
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
Workers con `make cf-preview` (http://localhost:3000). Para entrar sin login en `cf-preview`,
crea `frontend/web/.dev.vars` con `KOJI_LOCAL=1` (git lo ignora). Con `make dev` no hay login.

## Comandos (`make help`)

| Comando | Descripción |
|---|---|
| `make install` | Instala dependencias |
| `make dev` | Next + Granian |
| `make test` | Tests de web, backend (API, archivos, agentes) y MCP |
| `make lint` | ESLint, Ruff y typecheck del MCP |
| `make fmt` | Ruff format |
| `make cf-preview` | Los Workers en local |
| `make mcp-dev` | Servidor MCP en local (http://localhost:8788/mcp) |
| `make cf-login` | `wrangler login` |
| `make infra` | Crea la D1 y el bucket R2 si no existen |
| `make migrate` | Aplica las migraciones de D1 |
| `make deploy` | Despliega API, archivos, agentes, web y MCP |
| `make secretos` | Sube los secrets que estén en el entorno |
| `make diagrams` | Regenera los diagramas |

### Llamar al backend desde el frontend

1. Define el tipo y la función en `src/api/<recurso>.ts` usando `apiFetch`.
2. Crea el hook en `src/hooks/use-<recurso>.ts`.
3. Úsalo en un componente con `"use client"`; las páginas siguen siendo Server Components.

No crees rutas en `src/app/api/` (la única es `api/yo`, solo para `next dev`): en Cloudflare `/api/archivos/*` va al Worker de archivos y el resto de
`/api/*` al backend FastAPI.

## Variables de entorno

El backend no tiene defaults: `APP_ENV`, `APP_HOST`, `APP_PORT` y `HTTP_TIMEOUT`.
R2 y `UPLOAD_TOKEN` son opcionales (sin ellos la subida queda desactivada).

- Local: `backend/orchestrator/.env` (ver `.env.example`).
- Producción: todo viene de GitHub; no se edita en Cloudflare ni en `wrangler.jsonc`.

| Variable | Dónde en GitHub | Cómo llega a Cloudflare |
|---|---|---|
| `APP_ENV`, `APP_HOST`, `APP_PORT`, `HTTP_TIMEOUT` | Variables del repo | `wrangler deploy --var` (`infra/vars.sh`) |
| `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `UPLOAD_TOKEN` | Secrets del repo | `wrangler secret bulk` (`infra/secretos.sh`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESION_CLAVE`, `ADMIN_CORREOS` | Secrets del repo | `wrangler secret bulk` a `koji-ai-web`; los de Google y `ADMIN_CORREOS` también a `koji-ai-mcp` (`infra/secretos.sh`). Ver [Inicio de sesión](#inicio-de-sesión) |
| `OPENCODE_API_KEY` | Secret del repo | `wrangler secret bulk` a `koji-ai-agentes` y `koji-ai-files` (`infra/secretos.sh`). En local, en `backend/agentes/.dev.vars` y `backend/files/.dev.vars` |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Secrets del repo | Los usa Wrangler en el deploy |

Para agregar una variable: ponla en `.env.example`, en la lista de `src/worker.py`, en
`infra/vars.sh` o `infra/secretos.sh` y en el bloque `env` del workflow.

El token de Cloudflare necesita permisos de edición sobre Workers Scripts, D1,
Workers R2 Storage y Workers KV Storage (el KV `OAUTH_KV` del MCP lo crea `wrangler deploy`).

## Inicio de sesión

La plataforma web pide entrar con Google (`frontend/web/src/auth`, el mismo esquema de Argos).
`worker.ts` lo revisa antes que todo, también los archivos estáticos (`run_worker_first`):

- `/login`, `/auth/google`, `/auth/callback` (vuelta de Google) y `/salir`.
- Una cuenta nueva queda **pendiente** (rol `miembro`, deshabilitada) hasta que un admin la
  habilite en `/admin`. Los correos de `ADMIN_CORREOS` entran siempre como admin.
- La sesión es una cookie firmada con `SESION_CLAVE` (12 h). En cada petición se mira en D1
  (tabla `usuarios`) que la cuenta siga habilitada.
- La web le pasa el correo de la sesión a `koji-ai-files` en la cabecera `X-Koji-Usuario`
  (borra la que mande el navegador). `GET /api/yo` devuelve la cuenta de la sesión.
- Sin la sesión, las páginas van a `/login` y `/api/*` responde 401. Excepción: `POST /api/files`
  con `Authorization: Bearer` pasa directo a la API, que valida `UPLOAD_TOKEN`.
- Sin los secretos de Google o `SESION_CLAVE` la web queda **cerrada para todos** (503).
- El servidor MCP (`koji-ai-mcp`) usa las mismas cuentas con su propio OAuth: ver
  [backend/mcp/README.md](backend/mcp/README.md#autenticación).

Cliente de Google (una vez, a mano):

1. https://console.cloud.google.com → un proyecto → **APIs y servicios** → **Pantalla de
   consentimiento OAuth**: tipo *Externo*, nombre Koji, y publicarla.
2. **Credenciales** → **Crear credenciales** → **ID de cliente de OAuth** → *Aplicación web*.
3. **URIs de redireccionamiento autorizados**, una por Worker:
   `https://muzubi.win/auth/callback` y
   `https://mcp.muzubi.win/auth/callback`.
4. Guarda el ID y el secreto como secrets del repo `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`.
   `SESION_CLAVE`: `openssl rand -base64 48`. `ADMIN_CORREOS`: correos separados por coma.

## Archivos (R2)

`make infra` crea el bucket `koji-ai-files` si no existe; el secret `R2_BUCKET` debe tener ese
nombre. R2 se activa una vez en el panel de Cloudflare, y las llaves S3 (`R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`) también se crean ahí. `R2_ENDPOINT` es
`https://<account_id>.r2.cloudflarestorage.com`.

## Administrador de archivos (`backend/files`)

Guarda, versiona y preprocesa los planos (`.dwg`, `.dxf`) y la normativa (`.pdf`, `.docx`,
`.txt`, `.md`) de cada proyecto para que el agente los lea. API, tipos y decisiones en
[`docs/archivos/contrato.md`](docs/archivos/contrato.md).

- Worker `koji-ai-files`, sin URL pública: la web le pasa `/api/archivos/*` por el service
  binding `FILES`. Usa la misma D1 (`DB`) y el bucket `koji-ai-files` con un binding directo
  (`BUCKET`).
- Lectura con IA: al procesar un plano, un LLM rápido (`LLM_MODELO_LECTURA`, GLM-5.3 Flash por
  OpenCode Zen) clasifica sus capas por disciplina, interpreta los recintos y anota alertas
  (`ia` en la extracción, `src/lectura-ia.ts`). Usa el secret `OPENCODE_API_KEY`; sin él, o si
  falla o no responde en 20 s, el plano queda listo igual con una advertencia.
- Cola FIFO en la tabla `trabajos` de D1. Se procesa al subir (`waitUntil`) y con un cron cada
  minuto.
- Lee DWG con `@mlightcad/libredwg-web` (LibreDWG en WebAssembly, **GPL-3.0**). En producción
  corre en un **Cloudflare Container** (`LectorCad`, binding `CAD`, imagen del `Dockerfile` con
  Node 24): instancia basic de 1 GiB, sin acceso a Internet ni URL pública, que se apaga tras 120 s
  sin trabajo. El Worker le manda los bytes y recibe la extracción. Detalle en
  [`docs/archivos/coordinacion.md`](docs/archivos/coordinacion.md#despliegue-del-lector).
- Sin el binding (tests, local sin Docker) lo lee el propio Worker con el mismo WebAssembly,
  parchado al instalar porque usa `new Function`, que Workers no permite.
- Necesita el plan **Workers Paid**: leer un plano usa más de los 10 ms de CPU del plan gratis
  (`limits.cpu_ms` en su `wrangler.jsonc`).
- Memoria en el Worker: 128 MB en cualquier plan. LibreDWG viene compilado con 1 GB de memoria
  inicial; el `postinstall` lo deja en 16 MB que crecen hasta 96 MB (`scripts/memoria-wasm.mjs`).
  Un plano que no cabe falla con un mensaje que pide limpiarlo o dividirlo. Los planos admiten
  hasta 15 MB.
- Quién sube: el correo de la sesión, en la cabecera `X-Koji-Usuario` que pone la web. Sin
  cabecera (local sin login, MCP) usa el usuario simulado `u-nicolas`.
- En local corre en el puerto 8787 (`make dev`) y `next dev` le reescribe `/api/archivos/*`.

## Granja de agentes (`backend/agentes`)

Revisión coordinada de un plano, o de dos planos del mismo proyecto, por un orquestador y cuatro
especialistas: eléctrico, sanitario, gas y arquitecto. Cada uno es un Durable Object (`OrquestadorAgent` por revisión,
`EspecialistaAgent` con nombre `<revisión>--<rol>`), como en Argos.

1. **Contexto `.md` por proyecto y rol** (tabla `contextos_agente`): se genera con el LLM desde
   las normas cargadas en el proyecto y se edita en la web (`/proyectos/<id>/agentes`). Los
   criterios de la empresa entran solo aprobando un estudio (ver abajo); el MCP no puede escribirlo.
2. **Ronda 1:** cada especialista revisa el plano (lo de sus capas, usando la lectura con IA) con
   su contexto y los fragmentos de norma de su disciplina, y entrega observaciones.
   **Evidencia por agente:** antes de cerrar la ronda puede pedir una consulta al CAD
   (`src/consultas.ts`: buscar textos, entidades por capa o zona, o `detect_choques` en una zona) y
   rehace sus observaciones con esa respuesta. Cada consulta y su respuesta quedan en la
   conversación, y la web muestra el texto del plano que recibió cada especialista. Los datos del
   CAD van como evidencia, nunca como instrucciones.
3. **Ronda 2:** cada uno lee lo que dijeron los demás y responde: de acuerdo, objeta o
   interferencia.
4. **Cierre:** el orquestador consolida un resumen. La conversación se ve en vivo en
   `/proyectos/<id>/revisiones/<rid>`.
5. **Salida IFC4** (`GET /api/agentes/revisiones/<rid>/revision.ifc`): un `IfcSpace` extruido por
   recinto y una `IfcAnnotation` por observación con su Pset `Koji_Observacion`, agrupadas por
   disciplina. Solo exporta recintos de arquitectura plausibles (descarta notas, cotas y
   simbología) y lleva los trazos eléctricos como referencias CAD 2D. Se genera en cada pedido,
   así que las revisiones antiguas también salen con la versión vigente. Se abre en Bonsai,
   IfcClash o cualquier visor IFC4; se valida con IfcOpenShell. La página de la revisión lo
   muestra en 3D (`frontend/web/src/components/agentes/visor-ifc.tsx`, con web-ifc y three):
   clic en un punto = su observación. `public/web-ifc/web-ifc.wasm` se copia de
   `node_modules/web-ifc` al actualizar la dependencia; un test avisa si no coinciden.
6. **Dos planos** (`version_ids: [principal, segundo]`): se alinean por muros, ejes, bloques o
   dos puntos homólogos indicados a mano, y los cruces de tuberías con muros en planta se entregan
   a los especialistas como candidatos. El IFC de la revisión trae las dos plantas alineadas.
   Detalle en [`docs/archivos/coordinacion.md`](docs/archivos/coordinacion.md).
7. **IFC del proyecto sin revisión**
   (`GET /api/agentes/proyectos/<pid>/proyecto.ifc?principal=<vid>&unidad=cm`): junta la última
   versión de todos los planos del proyecto alineados al principal. No llama a los especialistas
   ni busca interferencias, y exige que todos los planos estén procesados. Los que no se pueden
   ubicar con seguridad quedan separados. Son trazos 2D: no acreditan colisiones 3D.
8. **Decisiones del coordinador** (tabla `decisiones`, la misma de las tools `registrar_decision` y
   `read_decisiones` del MCP): al preparar, las vigentes del proyecto van en el encargo de cada
   especialista (las de su disciplina y todas las restricciones), con la regla de no reabrirlas, y
   el resumen dice qué observaciones ya están resueltas o las contradicen. El coordinador decide
   sobre una observación con `POST /api/agentes/revisiones/<rid>/decisiones`
   (`{observacion, decision, motivo, cede?, restriccion?, reemplaza?}`): queda registrada y marcada
   en la observación (`decision`). El registro vive en `backend/mcp/src/decisiones.ts` y agentes lo
   importa.

Límites (`src/config.ts`): 2 rondas, 250.000 tokens por revisión (entrada y salida de todos los
agentes), 60.000 por especialista, 2 llamadas por especialista y ronda (la consulta al CAD o el
reintento por JSON inválido), 8.000 tokens de salida por llamada y un plazo de 10 minutos. Al
vencer o agotarse, la revisión se cierra con lo entregado y se detiene a los especialistas: ningún
Durable Object queda trabajando. Cada respuesta se valida contra un esquema (zod); si no cumple
tras el reintento, el agente queda en error y no se inventa un resultado.

Modelos (OpenCode Zen, endpoint OpenAI-compatible; `vars` en su `wrangler.jsonc`):

| Uso | Variable | Modelo | Precio por millón de tokens (entrada / salida) |
|---|---|---|---|
| Especialistas | `LLM_MODELO_ESPECIALISTA` | `deepseek-v4.1-flash` | US$ 0,12 / 0,48 (con descuento; lista 0,30 / 1,20) |
| Orquestador: contextos y resumen | `LLM_MODELO_ORQUESTADOR` | `deepseek-v4.1-flash` | Igual |
| Lectura del plano al subirlo (`koji-ai-files`) | `LLM_MODELO_LECTURA` | `glm-5.3-flash` | US$ 0,15 / 0,50 |
| Declarado para tools rápidas del MCP; hoy sin uso en el código | `LLM_MODELO_RAPIDO` | `glm-5.3-flash` | US$ 0,15 / 0,50 |

Costo de una revisión: el tope de 250.000 tokens la acota a **US$ 0,12 o menos** con el precio
actual (US$ 0,30 a precio de lista), aun si todos fueran de salida. Una corrida normal es casi
toda entrada y cuesta unos centavos. Para más calidad se puede subir solo el orquestador a un
modelo más capaz: con `kimi-k3.1-pro` (US$ 2 / 10) el peor caso sube a US$ 2,50. Precios de la
[tabla de OpenCode Zen](https://opencode.ai/docs/en/zen/) al 19·12·2026. En local corre en el puerto 8789 y comparte la D1 local de `koji-ai-files`
(`--persist-to`).

## Estudio de proyectos de una empresa

El agente revisa las carpetas de proyectos de una persona (desde Claude Code en su computador, con
el conector MCP de Koji y la rutina `estudiar_proyectos`), evalúa la calidad de los datos y concluye
con evidencia cómo revisa cada disciplina y cómo decide el coordinador. Cada paso se ve en vivo en
`/estudios/<id>`. Detalle y pasos en [backend/mcp/README.md](backend/mcp/README.md#estudio-de-proyectos-de-una-empresa).

Los criterios del estudio llegan a los agentes revisores solo cuando una persona los aprueba en esa
página: elige el proyecto y los criterios, y `koji-ai-agentes`
(`POST /api/agentes/estudios/<id>/aplicaciones`) los escribe en un bloque marcado del contexto de
cada rol, con su evidencia. Cada aprobación queda en la tabla `aplicaciones_estudio` (migración
`0007`) con quién la hizo. Regenerar el contexto desde las normas conserva esos bloques.

## Base de datos (D1)

`make infra` crea la base `koji-ai-db` si no existe y `make migrate` aplica
`backend/orchestrator/migrations/*.sql`. El `wrangler.jsonc` la declara solo por nombre (sin
`database_id`): wrangler la busca en la cuenta. En el Worker de la API es el binding `DB`. Para agregar tablas crea la siguiente migración (`migrations/0008_<nombre>.sql`).

## Deploy en Cloudflare

Solo hay un entorno, producción, y se despliega con cada push a `main`
(también a mano con `gh workflow run deploy-cloudflare.yml --ref main`). Pasos del workflow:
test y lint, `make infra`, `make migrate`, `make deploy` y `make secretos` (después del
deploy, porque el Worker tiene que existir).

| Worker | URL |
|---|---|
| `koji-ai-web` | https://muzubi.win (login con Google) |
| `koji-ai-api` | sin URL pública; se accede por `/api/*` en la URL de la web |
| `koji-ai-files` | sin URL pública; se accede por `/api/archivos/*` en la URL de la web |
| `koji-ai-agentes` | sin URL pública; se accede por `/api/agentes/*` en la URL de la web y desde el MCP |
| `koji-ai-mcp` | https://mcp.muzubi.win/mcp (OAuth con Google, las mismas cuentas de la web) |

Todo pide iniciar sesión: la web y el MCP usan las mismas cuentas de Google, habilitadas en
`/admin`.

El MCP y sus tools: [backend/mcp/README.md](backend/mcp/README.md).

Los Workers se crean solos en el primer deploy. Desde tu máquina, con `APP_*` y
`HTTP_TIMEOUT` exportadas (y los secrets de R2 si quieres subirlos):

```bash
make cf-login
make infra migrate deploy secretos
```

## Tests y calidad

```bash
make test   # bun test (web, MCP), pytest (API) y vitest (archivos, agentes)
make lint   # eslint, ruff y tsc
```

## VS Code

Abrir el workspace con `web`, `orchestrator`, `files` y `mcp` como raíces:

```bash
code koji-ai.code-workspace
```

## Equipo

Equipo Koji AI:

| Quién | Rol en la hackathon |
|---|---|
| Andrés | Integración, lectura de archivos, agentes, infraestructura y CI/CD |
| Daniel | Algoritmos deterministas: geometría, interferencias, estudios |
| Cristóbal | Ingeniería civil; motor 3D/IFC y validación de interferencias |
| Claudia | Ingeniería estructural; casos de obra y presentación |
| Nico | Producto, diseño e interfaz |

Contribuciones por persona: `git shortlog -sn origin/main`.
