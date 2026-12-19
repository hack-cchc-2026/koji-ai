# koji-ai-mcp

Servidor MCP de koji-ai, para usar sus herramientas desde Claude, ChatGPT o cualquier cliente MCP.

- **Worker de Cloudflare** en TypeScript, sin estado: cada petición crea su `McpServer`
  (`createMcpHandler` de `agents`). Transporte Streamable HTTP en `/mcp`.
- **URL:** `https://mcp.muzubi.win/mcp`. Lo despliega el pipeline con cada
  push a `main`, junto con la API y la web.
- **Pide iniciar sesión:** OAuth con Google, las mismas cuentas de la plataforma web (ver
  [Autenticación](#autenticación)).

## Tools

Las de lectura usan el administrador de archivos (`koji-ai-files`, service binding `FILES`, ver
[docs/archivos/contrato.md](../../docs/archivos/contrato.md)) y **recortan** lo que devuelve
(`src/recortes.ts`): la extracción de un plano trae cada entidad con su geometría y llenaría el
contexto del modelo. Nunca salen las `entidades` completas ni el SVG de la comparación.

| Tool | Para qué | Usa de koji-ai-files |
|---|---|---|
| `read_files` | Proyectos → documentos → plano resumido o índice de artículos de una norma | `/proyectos`, `/documentos/:did`, `/versiones/:vid/extraccion` |
| `read_entidades` | Geometría de un plano filtrada por capa, tipo o zona, paginada | `/versiones/:vid/extraccion` |
| `read_normas` | Buscar por tema en las normas de un proyecto | `/proyectos/:pid/normas/buscar` |
| `read_articulo` | Texto de un artículo | `/versiones/:vid/extraccion` |
| `comparar_versiones` | Qué cambió entre dos versiones (sin el SVG) | `/documentos/:did/comparar` |
| `detect_choques` | Choques entre elementos de un plano (ver abajo) | `/versiones/:vid/extraccion` |
| `read_decisiones` | Decisiones vigentes del coordinador y sus restricciones, por plano, disciplina o handle | D1 `decisiones` |
| `registrar_decision` | **Escribe.** Guarda una decisión del coordinador (ver abajo) | D1 `decisiones` |
| `estudio_rutina` | Devuelve la rutina del estudio (la misma del prompt `estudiar_proyectos`), para clientes que no muestran prompts | — |
| `estudio_iniciar`, `estudio_avance`, `estudio_registrar_proyecto`, `estudio_registrar_casos`, `estudio_concluir` | **Escriben.** Estudio de los proyectos de una empresa (ver abajo) | D1 `estudios`, `estudio_eventos`, `estudio_casos` |
| `cubicacion` | **Sin implementar.** Cantidades de obra de un plano | Pendiente |
| `ver_plano` | Maqueta 3D del plano dentro del chat (MCP App, ver abajo) | `/versiones/:vid/extraccion` |
| `geometria_plano` | Geometría de la maqueta. Solo la llama el panel (`visibility: ["app"]`) | `/versiones/:vid/extraccion` |

`cubicacion` responde `isError` con "todavía no está implementada", para que el modelo no
invente resultados. Su entrada es provisoria y el comentario del archivo dice qué parte de la
extracción usar.

`detect_choques` (lógica en `src/choques.ts`) aplica dos reglas sobre la geometría 2D:

- Dos cuerpos cerrados (polilíneas cerradas, círculos y bloques) chocan si se superponen; tocarse
  en el borde no cuenta. Un bloque es un solo cuerpo: la unión de sus partes cerradas. Entrega el
  área superpuesta (con `polyclip-ts`).
- Los fierros solo se revisan contra tuberías: chocan si la cruzan o entran en ella. Ambos se
  reconocen por capa (`capas_fierro` y `capas_tuberia`, expresiones regulares con default).

Los sombreados (hatch) no se revisan: la extracción no trae su geometría.

Los choques de un mismo evento se agrupan: dos choques van juntos si, en cada lado, sus elementos
son el mismo o piezas de la misma capa que se tocan (los tramos encadenados de una cañería que
cruzan un muro son un grupo; la misma cañería contra dos muros separados, dos). Cada grupo tiene
un nivel según la disciplina de sus capas (también por nombre, ver `DISCIPLINAS`):

| Nivel | Cuándo |
|---|---|
| grave | Fierro contra tubería; estructura contra sanitaria, eléctrica, clima o gas |
| medio | Instalaciones entre sí; estructura contra estructura |
| agudo | Participa arquitectura o una capa sin disciplina reconocida |

## Criterios y decisiones

Contexto de los agentes que resuelven choques:

- **Criterios por disciplina** (cómo revisa cada departamento de la empresa): documentos en
  [`docs/criterios/`](../../docs/criterios/README.md) que se suben a cada proyecto como norma local
  `Criterios <Disciplina>`. Los especialistas los buscan con `read_normas` y los citan como artículos.
- **Decisiones del coordinador:** tabla `decisiones` de D1 (migración `0005_decisiones.sql`). Solo se
  agregan filas: cambiar de opinión es otra decisión con `reemplaza`, y `read_decisiones` muestra por
  defecto solo las vigentes. Cada decisión guarda las propuestas consideradas, la elegida, qué
  disciplina cede, el motivo y, si aplica, una restricción para el resto del proyecto. La firma el
  correo de la cuenta del token (`local` sin login).

## Estudio de proyectos de una empresa

Para aprender, desde las carpetas de proyectos de una persona, cómo revisa cada disciplina, cómo
decide el coordinador y cómo se resuelven las interferencias. El servidor no ve el disco: el cliente
(Claude Code en el computador de la persona) recorre y lee las carpetas, y deja cada paso en Koji.

- **Rutina:** el prompt MCP `estudiar_proyectos` (`src/prompts/estudiar_proyectos.ts`), también
  como tool `estudio_rutina` para clientes que no muestran prompts. Cinco fases:
  inventario, calidad de los datos (rúbrica de 0 a 3 en versiones, actas, EETT y trazabilidad),
  evidencia (casos de interferencias resueltas con fuente y cita), síntesis y resultado.
- **Registro:** las tools `estudio_*` (`src/estudios.ts`, migración `0006_estudios.sql`). La
  confianza de cada criterio la calcula Koji desde los casos que cita (alta: 3 o más casos en 2 o
  más proyectos; media: 2; baja: 1 o solo documentos) y descarta ids de casos que no existen.
- **Vista:** `/estudios/<id>` en la web, en vivo: fases, métricas, calidad por proyecto, casos,
  quién cede ante quién, conclusiones por disciplina y la bitácora del agente. La sirve
  `koji-ai-agentes` (`GET /api/agentes/estudios/:id`). `estudio_iniciar` da el enlace (`WEB_URL`).
- **Qué sube a Koji:** conteos, calificaciones, conclusiones y citas de hasta 400 caracteres. No
  sube archivos.
- **Cómo llega a los agentes:** solo con la aprobación de una persona en la página del estudio
  ("Aplicar a los agentes revisores"). El MCP no tiene tool ni binding para escribir el contexto de
  los agentes, así que el modelo no puede hacerlo por su cuenta. Ver `backend/agentes/src/aplicaciones.ts`.

Cómo correrlo en el computador de la persona, con Claude Code (su cuenta de Koji tiene que estar
habilitada por un admin):

```bash
claude mcp add --transport http koji https://mcp.muzubi.win/mcp
```

Dentro de `claude`, abrir la carpeta de proyectos (o agregarla con `/add-dir`), conectar con `/mcp`
(abre el login de Google) y escribir `/mcp__koji__estudiar_proyectos`. La rutina pide confirmar la
carpeta, da el enlace de la página y pide permiso antes de cargar criterios a los agentes.

Con Codex (OpenAI), que también lee el disco pero no muestra prompts MCP:

```bash
codex mcp add koji --url https://mcp.muzubi.win/mcp
codex mcp login koji
```

Abrir `codex` en la carpeta de proyectos (en un hilo nuevo después del login) y pedir: "Usa la tool
estudio_rutina de Koji y síguela para estudiar los proyectos de esta carpeta". ChatGPT web no sirve:
no ve las carpetas del computador.

## Maqueta 3D (`ver_plano`)

`ver_plano` es una **MCP App**: además del JSON, Claude (o ChatGPT) muestra en el chat el panel
`ui/plano.html`, una maqueta 3D con Three.js que se gira, se pasa a vista 2D y apaga disciplinas.

- **Los planos son 2D:** las alturas son ilustrativas. Las líneas y cuerpos cerrados de
  estructura y arquitectura se levantan 2,4 m (en las unidades del plano, acotado al tamaño del
  dibujo), y cada instalación (sanitaria, eléctrica, clima, gas) va en su propio nivel encima.
  La disciplina sale del nombre de la capa, igual que en `detect_choques`.
- **Choques:** los grupos de `detect_choques` aparecen como pines por gravedad. Un clic en uno le
  pregunta al agente por ese choque (`app.sendMessage`).
- **El modelo no recibe la geometría:** `ver_plano` devuelve un resumen. El panel pide la
  geometría con `geometria_plano` (`src/maqueta.ts`: coordenadas relativas al centro,
  redondeadas, con tope de ~250 mil números; lo que cae lejos del dibujo no se dibuja).
- **Build:** `bun run build:ui` compila el panel con Vite a un solo HTML (`dist-ui/plano.html`,
  Three.js en línea, sin CDN ni CSP) y el Worker lo importa como texto. `dev`, `test` y
  `deploy` lo corren antes. La URI del recurso lleva una huella del HTML
  (`ui://koji/plano-<huella>.html`) para que los hosts no usen un panel viejo.

Para verlo en local sin Claude, con `bun run dev` corriendo:

```bash
cd backend/mcp && bun run host    # http://localhost:5174/?documento=<id de un plano>
```

`test/host/` es un host mínimo de MCP Apps: llama `ver_plano`, monta el panel y anota en el
registro lo que el panel pide (tools, mensajes al agente).

## Construir una tool

Cada tool vive en su archivo de `src/tools/`, así cada persona trabaja en el suyo sin pisarse.

1. Reemplaza el `throw new NoImplementada(...)` por la lógica y devuelve un objeto: sale como
   JSON (`structuredContent`).
2. Para un error que el modelo deba explicar a la persona, lanza `ErrorParaModelo("mensaje")`.
   Cualquier otro error vuelve como "Error interno de la tool." y queda en los logs.
3. Ajusta `inputSchema` (zod) y `description`: el modelo decide cuándo usar la tool por la
   descripción.
4. Si la tool cambia algo (no solo lee), quita `SOLO_LECTURA` y pon las anotaciones que
   correspondan.
5. Actualiza el test en `test/server.test.ts`.

Una tool nueva: copia uno de los archivos, regístrala en `src/server.ts` y súmala a `TOOLS` en
el test.

Si una tool necesita D1, R2 o la API: declara el binding en `wrangler.jsonc`, agrégalo a `Env` en
`src/tools/comun.ts`, y si es un recurso nuevo, créalo en `infra/bootstrap.sh`. Nada se crea a
mano: ver la skill `hackathon-ci`.

## Local

En local `/mcp` no pide login: `bun run dev` pasa `MCP_SIN_LOGIN=1`, que solo vale en `localhost`.

```bash
make mcp-dev                       # http://localhost:8788/mcp (wrangler pide Node ≥ 22.19)
cd backend/mcp && bun run smoke    # prueba de humo contra el local, por HTTP
```

Para probarlo con un cliente: `npx @modelcontextprotocol/inspector` y conecta a
`http://localhost:8788/mcp`.

## Tests

```bash
make test lint    # incluye bun test y tsc del MCP
```

`test/server.test.ts` conecta un cliente MCP real al servidor en memoria: revisa nombres,
anotaciones y que cada tool responda.

## Autenticación

`/mcp` pide un token OAuth. El Worker es el servidor de autorización
(`@cloudflare/workers-oauth-provider`, `src/index.ts`, adaptado de `argos-mcp`):

1. El cliente (Claude, ChatGPT) se registra solo: DCR en `/oauth/register` o su documento CIMD.
2. Abre `/authorize`: la página "Conectar … con Koji". Al aceptar, la persona entra con Google.
3. La vuelta de Google (`/auth/callback`) crea o actualiza la cuenta en la tabla `usuarios`, la
   misma de la web. Si está **pendiente**, no conecta: un admin la habilita en la web (`/admin`).
4. Cada llamada a `/mcp` revisa que la cuenta siga habilitada: deshabilitarla corta el conector.

Tokens y clientes viven en el KV `OAUTH_KV`, que crea `wrangler deploy` (binding sin id). El
login con Google, las cuentas y las páginas son los de la web (`frontend/web/src/auth`).

Secrets (los sube `infra/secretos.sh` desde GitHub): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`
y `ADMIN_CORREOS`, los mismos de la web. En el cliente de Google, además de la URI de la web,
va `https://mcp.muzubi.win/auth/callback`.

### Conectarlo en Claude y ChatGPT

- **Claude** (web y escritorio): Configuración → Conectores → Agregar conector personalizado →
  `https://mcp.muzubi.win/mcp`.
- **ChatGPT**: Plugins → + → *Add custom MCP server* → la misma URL.
