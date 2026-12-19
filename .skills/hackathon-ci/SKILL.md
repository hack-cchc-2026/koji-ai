---
name: hackathon-ci
description: Reglas de integración continua del hackathon koji-ai. Úsala SIEMPRE antes de agregar o cambiar cualquier cosa en el repo que toque infraestructura, deploy o configuración - un Worker, base D1, bucket R2, cola, binding, secret, variable de entorno, migración, dependencia, workflow o dominio - y antes de correr cualquier comando contra Cloudflare o GitHub. También antes de agregar o cambiar un proceso que pueda repetirse o crecer solo: cron, cola, reintento, bucle, alarma de Durable Object, contenedor, llamadas a un LLM o a una API de pago.
---

# Hackathon: todo pasa por el pipeline

## Reglas

1. **No crees, modifiques ni borres recursos desde la terminal.** Ni en Cloudflare ni en GitHub.
2. **Todo se declara en el repo** y lo aplica el pipeline (`.github/workflows/deploy-cloudflare.yml`).
3. **Consulta antes.** Explica qué vas a agregar, qué archivos cambian y qué recurso aparecerá, y
   espera un sí. Un sí vale solo para ese cambio.
4. **No hagas commit ni push sin permiso explícito:** cada push a `main` despliega a producción.
5. **Pregunta siempre por duración y costo.** Si un cambio de código o de infraestructura puede
   correr sin fin, no tiene límite de duración o podría provocar un costo grande, dilo antes de
   hacerlo y espera un sí. Ver [Procesos sin límite y costos](#procesos-sin-límite-y-costos).

## Comandos prohibidos

Aunque parezcan inofensivos o el usuario tenga la sesión iniciada:

- `wrangler` con `create`, `delete`, `put`, `bulk`, `deploy`, `rollback` o `--remote`
- `pywrangler deploy`, `bun run deploy`
- `make infra`, `make migrate`, `make deploy`, `make secretos` (son para el pipeline)
- `gh secret set`, `gh variable set`, `gh workflow run`, y `gh api` que escriba

Permitido: `make dev`, `make test`, `make lint`, `make cf-preview`, `make -n <target>`,
`make diagrams` y wrangler con `--local`.

Si algo solo se puede hacer a mano (crear un token, cargar el valor de un secret), no lo hagas:
dile al usuario el paso exacto para que lo haga.

## Procesos sin límite y costos

Antes de agregar o cambiar algo de esta lista, explica el riesgo y pregunta:

- **Se repite solo:** cron, cola, reintentos, alarmas o `schedule` de Durable Objects, `waitUntil`
  que encadena trabajo, un Worker o agente que se llama a sí mismo o a otro en ciclo.
- **Puede no terminar:** bucles sin tope, esperas sin timeout, polling, conexiones abiertas,
  contenedores sin apagado por inactividad.
- **Cobra por uso:** llamadas a un LLM o a otra API de pago, Containers, Durable Objects,
  CPU (`limits.cpu_ms`), R2, D1, KV, colas y salida de datos.

En la pregunta di:

1. Qué lo detiene: tope de iteraciones, de tokens o de reintentos, plazo, timeout o apagado. Si
   no hay nada que lo detenga, dilo así.
2. El peor caso: cuántas veces puede correr, cuánto dura y cuánto podría costar (con el precio
   por unidad y de dónde lo sacaste). Si no sabes el precio, dilo; no inventes una cifra.
3. Qué límite propones agregar si falta.

Un cambio así no está terminado sin un límite explícito en el código o la configuración (por
ejemplo `LIMITES` en `backend/agentes/src/config.ts`, `max_instances` o el apagado de un
contenedor) y un test que lo cubra cuando se pueda.

## Dónde se declara cada cosa

| Quiero agregar | Se declara en |
|---|---|
| D1, R2, cola u otro recurso | `infra/bootstrap.sh` (idempotente) y el binding en `wrangler.jsonc` |
| Tabla o cambio de esquema | `backend/orchestrator/migrations/NNNN_<nombre>.sql` |
| Secret | `MAPA` en `infra/secretos.sh`, `env` del paso que lo usa (nunca el del job), `.env.example` y `src/worker.py` |
| Variable no secreta de la API | `infra/vars.sh`, `env` del workflow, `.env.example` y `src/worker.py` |
| Worker nuevo | Carpeta con `wrangler.jsonc`, `Makefile` (install, test, deploy) y bindings |

Orden del pipeline: test y lint, `make infra`, `make migrate`, `make deploy`, `make secretos`.
Un Worker se despliega después de aquellos a los que llama.

## Antes de dar algo por terminado

- `make test lint` pasa.
- Todo proceso nuevo que se repite, espera o cobra por uso tiene un límite de duración, de
  intentos y de gasto, y el usuario aprobó su peor caso.
- Los scripts de `infra/` se pueden correr dos veces sin error.
- Ningún valor secreto quedó escrito en el repo.
- README y diagramas reflejan el cambio.
- Dile al usuario qué secrets o variables debe crear en GitHub y qué no se pudo probar.
