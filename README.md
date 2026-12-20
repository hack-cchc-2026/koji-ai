<p align="center"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/marca/svg/muzubi-completo-oscuro.svg">
  <img src="docs/marca/svg/muzubi-completo-claro.svg" alt="Muzubi" width="280">
</picture></p>

# Muzubi

**Coordinación de especialidades para equipos que todavía trabajan con planos 2D.** Muzubi lee los
DWG/DXF del proyecto, mide las interferencias con código determinista, sienta a una mesa de agentes
especialistas (eléctrico, sanitario, gas y arquitecto) a discutirlas con la norma del proyecto cargada,
deja que el coordinador decida y guarda la traza de todo.

Muzubi by Koji AI · Hack CChC 2026 (18 al 20 de diciembre de 2026) · Track: Agentes para el desarrollo
del proyecto. Los servicios y paquetes se llaman `koji-ai-*` por razones históricas.

## Contenido

1. [Pruébalo](#pruébalo)
2. [Cómo funciona](#cómo-funciona)
3. [Qué es determinista y qué hace la IA](#qué-es-determinista-y-qué-hace-la-ia)
4. [Evidencia verificable](#evidencia-verificable)
5. [Qué construimos y qué es prototipo](#qué-construimos-y-qué-es-prototipo)
6. [Mapa del repo](#mapa-del-repo)
7. [Correr en local](#correr-en-local)
8. [CI/CD y reglas del repo](#cicd-y-reglas-del-repo)
9. [Variables y secretos](#variables-y-secretos)
10. [Equipo](#equipo)

## Pruébalo

| | URL | Acceso |
|---|---|---|
| Web | **https://muzubi.win** | Login con Google; un admin habilita cada cuenta en `/admin` (hoy, el equipo) |
| Servidor MCP | **https://mcp.muzubi.win/mcp** | OAuth con Google, mismas cuentas que la web |

Para usar el MCP desde Claude: Configuración → Conectores → Agregar conector personalizado → pegar la
URL. Sirve igual para ChatGPT o cualquier cliente MCP (Streamable HTTP). Tools y detalles en
[backend/mcp/README.md](backend/mcp/README.md).

Rutas principales de la web: `/proyectos/<id>` (planos y normas), `/proyectos/<id>/revisiones/<rid>`
(revisión en vivo), `/proyectos/<id>/agentes` (contexto de cada especialista) y `/estudios/<id>`.

## Cómo funciona

Cada revisión sigue un ciclo de cinco pasos, el mismo que muestra la pantalla
([`ciclo.tsx`](frontend/web/src/components/agentes/ciclo.tsx)):

| Paso | Qué pasa | Dónde |
|---|---|---|
| **Leyó** | Se sube el DWG/DXF; LibreDWG (WebAssembly) en un Cloudflare Container extrae capas, entidades y bloques. Un LLM rápido clasifica capas por disciplina y anota recintos | `backend/files` |
| **Midió** | Código determinista alinea los planos (muros, ejes, bloques o dos puntos homólogos), encuentra los cruces tubería × muro/pilar, revisa pasadas y cotas | `backend/agentes/src/coordinacion.ts` y afines |
| **Discutieron** | Ronda 1: cada especialista revisa con su contexto y fragmentos de norma, y puede pedir una consulta al CAD. Ronda 2: responde a los demás (de acuerdo, objeta, interferencia). El orquestador consolida | `backend/agentes/src/agentes/` |
| **Decidiste** | El coordinador decide sobre cada observación (motivo, qué disciplina cede, restricción). Queda en la tabla `decisiones` y entra en las revisiones siguientes | `POST /api/agentes/revisiones/<rid>/decisiones`, tool MCP `registrar_decision` |
| **Próxima versión** | Se sube la versión corregida y se compara con la anterior. La propuesta automática de v2 es **prototipo** (ver abajo) | `comparar_versiones`, `correccion.tsx` |

```mermaid
flowchart LR
  U[Coordinador<br/>navegador] --> WEB[koji-ai-web<br/>Next.js en Workers]
  C[Claude / ChatGPT] -->|OAuth| MCP[koji-ai-mcp<br/>servidor MCP]
  WEB -->|/api/*| API[koji-ai-api<br/>FastAPI]
  WEB -->|/api/archivos/*| FILES[koji-ai-files<br/>archivos y cola]
  WEB -->|/api/agentes/*| AG[koji-ai-agentes<br/>orquestador + especialistas<br/>Durable Objects]
  MCP --> FILES
  MCP --> AG
  FILES --> CAD[Container LibreDWG]
  FILES --> R2[(R2<br/>planos y normas)]
  FILES --> D1[(D1<br/>SQLite)]
  AG --> D1
  AG --> FILES
  AG --> LLM[LLM<br/>OpenCode Zen]
  FILES --> LLM
```

Diagramas C4 en [`docs/architecture/`](docs/architecture/) (`make diagrams` los regenera con D2).
Contrato de archivos en [`docs/archivos/contrato.md`](docs/archivos/contrato.md); coordinación de dos
planos en [`docs/archivos/coordinacion.md`](docs/archivos/coordinacion.md).

## Qué es determinista y qué hace la IA

| Código determinista (mismo plano, mismo resultado) | Modelo de lenguaje |
|---|---|
| Lectura DWG/DXF (LibreDWG) y extracción de geometría | Clasificar capas por disciplina y leer recintos al subir el plano |
| Alineación de planos, unidades y retículas | Interpretar lo medido para su disciplina |
| Cruces tubería × muro/pilar, pasadas, diámetros, cotas | Redactar observaciones y citar la norma |
| `detect_choques` en 2D (superposición y fierro × tubería) | Discutir entre especialistas (ronda 2) |
| Exportación IFC4 y modelo 3D preliminar (sin LLM) | Resumen del orquestador y sugerencia de decisión |

**Control de alucinaciones**, cada punto con su código:

- **Esquema fijo:** cada respuesta se valida con zod ([`prompts.ts`](backend/agentes/src/agentes/prompts.ts)).
  Si no cumple tras un reintento, el agente queda en error; no se rellena un resultado.
- **Regla de evidencia:** el prompt exige citar la norma o dejar `norma: null`; si falta evidencia 3D,
  pedir cotas y no declarar interferencia. Los textos del CAD se tratan como evidencia, nunca como
  instrucciones. Los cruces los clasifica el dato medido; el especialista no recalcula geometría.
- **Traza por observación:** cada consulta al CAD y su respuesta quedan en la conversación; la web
  muestra qué texto del plano recibió cada especialista y la traza de cada observación.
- **Decide una persona:** las decisiones las firma la cuenta del coordinador; solo se agregan filas
  (cambiar de opinión es otra decisión con `reemplaza`).
- **Nada se aplica sin aprobación:** los criterios aprendidos en un estudio llegan a los agentes solo si
  una persona los aprueba (tabla `aplicaciones_estudio`, con quién lo hizo). La tool `cubicacion` no
  está implementada y responde error para que el modelo no invente cantidades.

## Evidencia verificable

**Tests.** `make test` pasa completo (corrido el 20-12-2026 sobre esta rama):

| Servicio | Runner | Tests |
|---|---|---|
| `frontend/web` | bun test | 183 |
| `backend/orchestrator` | pytest | 9 |
| `backend/files` | vitest | 58 |
| `backend/agentes` | vitest | 160 |
| `backend/mcp` | bun test | 66 |
| **Total** | | **476** |

`make lint` (ESLint, Ruff y `tsc`) también pasa. Aparte, `backend/coordinacion/` trae 6 tests de
Python (`python -m unittest discover`) para el detector de interferencias sobre IFC; no están en
`make test` ni se corrieron para este README.

**Evaluador de errores sembrados.** [`docs/demo/interferencias/casos/`](docs/demo/interferencias/casos/README.md):
11 casos DXF generados con `verdad.json` (cada cruce: choque, señuelo, permitido o control), calculada
por el generador sin usar el detector. 8 casos de desarrollo y 3 ciegos que no se miran al corregir.

| Capa determinista | Encontrados | Clasificación por datos | Falsas altas |
|---|---|---|---|
| Línea base (PR #39) | 43/68 dev · 0/38 ciegos | 31/43 · — | 0 |
| Tras 3 iteraciones | **68/68 dev · 38/38 ciegos** | **68/68 · 38/38** | 0 |

Con agentes, [`evaluar.mjs`](docs/demo/interferencias/evaluar.mjs) aplica puertas fijas (ningún choque
perdido, precisión de altas ≥ 0,8, ruido ≤ 40 %, ≤ 120 mil tokens, ≤ 6 min). Medido sobre el caso
original en producción: la corrida `rev-9fb0b364` pasó todas (0 altas espurias, precisión 1, ruido
0,33, 104.928 tokens). **Pendiente:** la medición de los casos ciegos con agentes (3 corridas cada uno)
no está registrada en el repo.

**Costo y tiempo de una revisión** (límites en [`config.ts`](backend/agentes/src/config.ts)): 2 rondas,
tope de 250.000 tokens por revisión y 60.000 por especialista, 8.000 de salida por llamada y plazo de
10 minutos. Al agotarse, la revisión se cierra con lo entregado y no queda ningún Durable Object
trabajando.

| Uso | Modelo (OpenCode Zen) | US$ por millón (entrada / salida) |
|---|---|---|
| Especialistas y orquestador | `deepseek-v4.1-flash` | 0,12 / 0,48 (con descuento; lista 0,30 / 1,20) |
| Lectura del plano al subirlo | `glm-5.3-flash` | 0,15 / 0,50 |

El tope acota una revisión a **US$ 0,12 o menos** aun si todo fuera salida (US$ 0,30 a precio de lista).
Una corrida normal es casi toda entrada y cuesta unos centavos. Precios de la
[tabla de OpenCode Zen](https://opencode.ai/docs/en/zen/) al 19-12-2026.

## Qué construimos y qué es prototipo

Partimos de una base previa importada al inicio (commit `b87a992`, «importa base previa al
hackathon»). Durante la hackathon:

- **Lectura de planos:** DWG en Cloudflare Container aislado (sin Internet), geometría de bloques, lectura
  con IA de capas y recintos, cola FIFO con reprocesamiento.
- **Medición:** coordinación de dos planos, cruces tubería × muro/pilar con pasadas y diámetros,
  encuentros en T, cotas NPT y planta tipo, fusión de interferencias repetidas entre niveles, y el
  evaluador de casos sembrados.
- **Mesa de agentes:** consultas al CAD por agente, ronda de discusión, observaciones repetidas
  fusionadas, relectura del CAD por el coordinador, sugerencia de decisión.
- **Decisiones y estudios:** registro de decisiones (reabrir incluido), estudio de proyectos de una
  empresa vía MCP con aprobación humana de criterios.
- **IFC:** salida IFC4 por revisión, IFC federado del proyecto y modelo 3D preliminar
  (arquitectura, estructura, agua potable, alcantarillado) con visor web-ifc/three.
- **Interfaz:** marca Muzubi, sistema de diseño ([DESIGN.md](DESIGN.md)), ciclo visible, mesa de
  especialistas, reproducción de la revisión, enlaces directos a una observación.
- **MCP:** tools de lectura, `detect_choques`, decisiones, estudio y la maqueta `ver_plano` dentro del chat.

**Prototipo o pendiente (dicho así en el código o en pantalla):**

- **«Corrección propuesta» y «v2 propuesta»:** rotuladas PROTOTIPO; esquema ilustrativo, no guarda ni
  exporta ([`correccion.tsx`](frontend/web/src/components/agentes/correccion.tsx)).
- **Modelo 3D:** pestaña opcional marcada «beta» (`MODELO_3D_PRINCIPAL = false`). Son trazos 2D
  extruidos con supuestos de altura y diámetro: no sirve para ejecución, cubicación ni para acreditar
  colisiones 3D ([límites](docs/archivos/modelo-3d.md)).
- **`cubicacion`** (MCP): sin implementar.
- La medición de cruces del evaluador cubre redes de agua (alcantarillado y agua potable) contra muros
  y pilares; es lo que miden los casos sembrados.

## Mapa del repo

```
frontend/web/          Next.js 16 + React 19 + Tailwind 4; worker.ts reparte /api/* y hace el login
backend/orchestrator/  FastAPI (Python Worker); migrations/ = esquema de D1
backend/files/         Worker de archivos: planos, normas, versiones, cola, Container LibreDWG
backend/agentes/       Orquestador y especialistas (Durable Objects), medición, IFC
backend/mcp/           Servidor MCP: una tool por archivo en src/tools/, MCP App en ui/
backend/coordinacion/  Detector de interferencias sobre IFC (Python, uso local)
docs/                  architecture/ (C4), archivos/ (contratos), criterios/, demo/, marca/
infra/                 bootstrap de D1/R2, vars y secretos (los corre el pipeline)
.skills/hackathon-ci/  reglas de CI/CD para humanos y agentes
```

## Correr en local

Requisitos: [Bun](https://bun.sh/) ≥ 1.4, [uv](https://docs.astral.sh/uv/) ≥ 0.13.4, Node.js ≥ 22
(Wrangler), Python 3.14 (vía uv).

```bash
make install
cp backend/orchestrator/.env.example backend/orchestrator/.env
make test lint        # lo mismo que corre CI
make dev              # web :3000, API :8080, archivos :8787, MCP :8788/mcp, agentes :8789
```

Con `make dev` no hay login. `make cf-preview` prueba los Workers en local (:3000); para entrar sin
login ahí, crea `frontend/web/.dev.vars` con `KOJI_LOCAL=1`. Para los agentes y la lectura con IA en
local, pon `OPENCODE_API_KEY` en `backend/agentes/.dev.vars` y `backend/files/.dev.vars`.
Solo el front: `cd frontend/web && bun run dev`. `make help` lista todos los comandos.

## CI/CD y reglas del repo

- **Un solo entorno, producción.** Cada push a `main` corre
  [`deploy-cloudflare.yml`](.github/workflows/deploy-cloudflare.yml): `make test lint`, `make infra`,
  `make migrate`, `make deploy`, `make secretos`.
- **Flujo:** ramas de trabajo → PR a `dev` → PR de `dev` a `main` (ver el historial de merges).
- **Reglas** ([`.skills/hackathon-ci/SKILL.md`](.skills/hackathon-ci/SKILL.md)): nada se crea ni se
  borra en Cloudflare o GitHub desde la terminal; todo se declara en el repo y lo aplica el pipeline.
  Todo proceso que se repite, espera o cobra por uso necesita un límite explícito en código (p. ej.
  `LIMITES`) y un test cuando se pueda.

| Worker | Acceso |
|---|---|
| `koji-ai-web` | https://muzubi.win |
| `koji-ai-api`, `koji-ai-files`, `koji-ai-agentes` | sin URL pública; por `/api/*` de la web (service bindings) |
| `koji-ai-mcp` | https://mcp.muzubi.win/mcp |

Datos: D1 `koji-ai-db` (migraciones en `backend/orchestrator/migrations/`) y R2 `koji-ai-files`.
`backend/files` necesita el plan Workers Paid (leer un plano usa más CPU que el plan gratis).

## Variables y secretos

Producción toma todo de GitHub; no se edita en Cloudflare ni en `wrangler.jsonc`. Local:
`backend/orchestrator/.env` (ver `.env.example`).

| Variable | En GitHub | Llega a Cloudflare por |
|---|---|---|
| `APP_ENV`, `APP_HOST`, `APP_PORT`, `HTTP_TIMEOUT` | Variables del repo | `infra/vars.sh` (`--var`) |
| `R2_ENDPOINT`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `UPLOAD_TOKEN` | Secrets | `infra/secretos.sh` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `SESION_CLAVE`, `ADMIN_CORREOS` | Secrets | `infra/secretos.sh` a web (y Google + admins al MCP) |
| `OPENCODE_API_KEY` | Secret | `infra/secretos.sh` a agentes y archivos |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | Secrets | los usa Wrangler en el deploy |

Para agregar una: `.env.example`, `src/worker.py`, `infra/vars.sh` o `infra/secretos.sh`, y el `env`
del paso del workflow que la usa. Sin los secretos de Google o `SESION_CLAVE` la web queda cerrada
para todos (503). La sesión es una cookie firmada de 12 h y cada petición verifica en D1 que la cuenta
siga habilitada. Configuración del cliente OAuth de Google y del MCP en
[backend/mcp/README.md](backend/mcp/README.md#autenticación).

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
