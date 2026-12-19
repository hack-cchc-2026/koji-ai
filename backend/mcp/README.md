# koji-ai-mcp

Servidor MCP de koji-ai, para usar sus herramientas desde Claude, ChatGPT o cualquier cliente MCP.

- **Worker de Cloudflare** en TypeScript, sin estado: cada petición crea su `McpServer`
  (`createMcpHandler` de `agents`). Transporte Streamable HTTP en `/mcp`.
- **URL:** `https://koji-ai-mcp.andres-seba-ai.workers.dev/mcp`. Lo despliega el pipeline con cada
  push a `main`, junto con la API y la web.
- **Sin autenticación por ahora:** cualquiera con la URL puede llamar las tools. Antes de que
  lean datos reales, hay que agregar OAuth (ver [Autenticación](#autenticación)).

## Tools

Todas están declaradas, con su entrada, pero **ninguna está implementada**: responden
`isError` con "todavía no está implementada", para que el modelo no invente resultados.

| Tool | Para qué | Archivo |
|---|---|---|
| `detect_choques` | Choques (interferencias) entre elementos de un modelo | [src/tools/detect_choques.ts](src/tools/detect_choques.ts) |
| `cubicacion` | Cantidades de obra de un modelo o plano | [src/tools/cubicacion.ts](src/tools/cubicacion.ts) |
| `read_files` | Listar o leer archivos del proyecto | [src/tools/read_files.ts](src/tools/read_files.ts) |
| `read_normas` | Buscar y leer normas técnicas | [src/tools/read_normas.ts](src/tools/read_normas.ts) |

Las entradas (`inputSchema`) son provisorias: las define quien construya cada tool.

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

Por ahora no hay. Para agregarla, la referencia es `argos-mcp` (proyecto Argos):
`@cloudflare/workers-oauth-provider` con login de Google, tokens en un KV que crea
`wrangler deploy` y los secrets `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` en `infra/secretos.sh`.
