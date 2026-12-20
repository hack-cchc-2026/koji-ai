# Preguntas frecuentes

Respuestas cortas sobre cómo funciona Muzubi, cómo se mide y qué falta. Cada una enlaza al código,
test, PR o documento del repositorio que la respalda. La presentación está en
[Muzubi-presentacion.pdf](Muzubi-presentacion.pdf).

## Ingeniería

### ¿Qué es código determinista y qué hace el modelo de lenguaje?

Determinista (mismo plano, mismo resultado): lectura DWG/DXF con LibreDWG, extracción de geometría,
alineación de planos, cruces de tuberías con muros y pilares, `detect_choques` en 2D, exportación IFC4
y modelo 3D preliminar. El modelo clasifica capas y lee recintos al subir el plano, interpreta lo
medido para cada disciplina, redacta observaciones citando la norma, discute entre especialistas y
resume.

- [README: Qué es determinista y qué hace la IA](../../README.md#qué-es-determinista-y-qué-hace-la-ia)
- [`backend/agentes/src/coordinacion.ts`](../../backend/agentes/src/coordinacion.ts) y
  [`backend/agentes/test/coordinacion.test.ts`](../../backend/agentes/test/coordinacion.test.ts)
- [`backend/files/src/lectura-ia.ts`](../../backend/files/src/lectura-ia.ts)

### ¿Cómo se mide que el detector funciona?

La capa determinista se mide con 11 casos sintéticos, cada uno con su `verdad.json`: 8 de desarrollo
y 3 ciegos, que no se miran mientras se corrige. Resultado tras el PR #47: 68/68 cruces encontrados
en desarrollo y 38/38 en los ciegos, con 0 falsas altas. El script no llama al LLM.

Límites declarados: el set sintético lo diseñó la misma persona que hizo los arreglos, y la capa con
agentes no se ha medido aún con esos casos.

- [PR #47: Medición de interferencias y mejoras de la capa determinista](https://github.com/hack-cchc-2026/koji-ai/pull/47)
- [`docs/demo/interferencias/casos/README.md`](../demo/interferencias/casos/README.md) (métrica, puertas e iteraciones)
- [`backend/files/scripts/evaluar-casos.ts`](../../backend/files/scripts/evaluar-casos.ts)

### ¿Y con los agentes, en producción?

Sobre el par de planos de demostración (arquitectura y alcantarillado, con un choque real sembrado, un
señuelo con pasada prevista y un control), las dos últimas corridas en producción (con los PR #36 y
#39 desplegados) obtuvieron 4/4: el choque salió como gravedad alta, el señuelo sin falsa alta y el
control sin observación. Son corridas únicas: falta repetirlas para medir la variación.

- [`docs/demo/interferencias/README.md`](../demo/interferencias/README.md) (casos, historial de corridas)
- [`docs/demo/interferencias/verdad.json`](../demo/interferencias/verdad.json) y
  [`evaluar.mjs`](../demo/interferencias/evaluar.mjs)

### ¿Qué pasa con planos de mala calidad?

- La lectura es determinista; si la lectura con IA falla o no responde en 20 s, el plano queda
  listo igual, con una advertencia.
- Un plano se puede volver a procesar con el botón **Reprocesar**.
- Las capas se reconocen por nombre (incluye nombres estándar como `A-WALL`, `S-COLS`, `P-SANR`) y
  el LLM las clasifica por disciplina; las capas de rótulos no cuentan como tubería.
- Si las unidades declaradas no cuadran, se infieren por el espesor de los muros.
- Un plano que no cabe en memoria falla con un mensaje que pide limpiarlo o dividirlo; el límite es 15 MB.

Referencias: [README: Administrador de archivos](../../README.md#administrador-de-archivos-backendfiles),
[`boton-reprocesar.tsx`](../../frontend/web/src/components/archivos/boton-reprocesar.tsx),
[`backend/files/test/lectura-ia.test.ts`](../../backend/files/test/lectura-ia.test.ts),
[`coordinacion.test.ts`](../../backend/agentes/test/coordinacion.test.ts) («infiere las unidades por el espesor de los muros»),
[PR #47](https://github.com/hack-cchc-2026/koji-ai/pull/47).

### ¿Dónde está desplegado y cómo se usa el MCP?

La web está en https://muzubi.win y el servidor MCP en https://mcp.muzubi.win/mcp, ambos en
Cloudflare Workers. Los dos piden iniciar sesión con Google (el MCP con OAuth) y un admin habilita
cada cuenta. El MCP se agrega como conector personalizado en Claude o ChatGPT y expone tools como
`read_files`, `read_normas`, `detect_choques`, `comparar_versiones` y `registrar_decision`.

- [README: Deploy en Cloudflare](../../README.md#deploy-en-cloudflare) e [Inicio de sesión](../../README.md#inicio-de-sesión)
- [`backend/mcp/README.md`](../../backend/mcp/README.md#autenticación) y [`backend/mcp/src/tools/`](../../backend/mcp/src/tools/)

## IA

### ¿Cómo se controlan las alucinaciones?

1. **Esquema fijo:** cada respuesta se valida con zod (título, detalle, gravedad, norma, ubicación).
   Si no cumple tras un reintento, el agente queda en error y no se inventa un resultado.
2. **Regla de evidencia:** el prompt exige citar la norma o dejar `norma: null`; si falta evidencia
   3D, pedir cotas en vez de declarar una interferencia. Los textos del CAD van como evidencia, nunca
   como instrucciones.
3. **Traza:** cada consulta al CAD y su respuesta quedan en la conversación de la revisión, y la web
   muestra el texto del plano que recibió cada especialista.
4. **Decide una persona:** las decisiones las registra el coordinador; los criterios de un estudio
   llegan a los agentes solo si una persona los aprueba.

- [`backend/agentes/src/agentes/prompts.ts`](../../backend/agentes/src/agentes/prompts.ts) (esquemas de ronda 1 y 2, instrucciones)
- [`backend/agentes/src/consultas.ts`](../../backend/agentes/src/consultas.ts)
- [`backend/agentes/test/decisiones.test.ts`](../../backend/agentes/test/decisiones.test.ts) y
  [`aplicaciones.test.ts`](../../backend/agentes/test/aplicaciones.test.ts)
- [PR #13: Criterios a los agentes solo con aprobación de una persona](https://github.com/hack-cchc-2026/koji-ai/pull/13)

### ¿Qué modelos usa, cuánto cuesta y cuánto demora?

- Especialistas y orquestador: `deepseek-v4.1-flash`. Lectura del plano al subirlo: `glm-5.3-flash`.
  Ambos por OpenCode Zen; cambiarlos es editar una variable en `wrangler.jsonc`.
- Costo: el tope es de 250.000 tokens por revisión (60.000 por especialista), lo que acota una
  revisión a US$ 0,12 o menos con el precio actual, aun si todos fueran de salida. Una corrida normal
  es casi toda entrada y cuesta unos centavos.
- Tiempo: plazo máximo de 10 minutos; al vencer, la revisión se cierra con lo entregado. Las corridas
  medidas en producción tardaron entre 4,5 y 7,3 minutos.

- [README: Granja de agentes](../../README.md#granja-de-agentes-backendagentes) (límites y tabla de modelos)
- [`backend/agentes/src/config.ts`](../../backend/agentes/src/config.ts)
- [`docs/demo/interferencias/README.md`](../demo/interferencias/README.md#historial-con-el-puntaje-anterior-0-a-4) (tokens y duración por corrida)

### ¿Cómo discuten los especialistas?

Ronda 1: cada especialista (eléctrico, sanitario, gas, arquitecto) revisa con su contexto y fragmentos
de norma, y puede pedir una consulta al CAD. Ronda 2: lee las observaciones de los demás y responde a
cada una con una postura (`de_acuerdo`, `objeta`, `interferencia`) y un texto que la justifica. El
orquestador consolida un resumen. Las observaciones repetidas de un mismo cruce se fusionan.

- [`backend/agentes/src/agentes/`](../../backend/agentes/src/agentes/)
- [`backend/agentes/test/fusion.test.ts`](../../backend/agentes/test/fusion.test.ts)
- [PR #39: juntar observaciones repetidas y tope de tokens por agente](https://github.com/hack-cchc-2026/koji-ai/pull/39)

### ¿De dónde sale la norma?

La carga cada proyecto. Al subir un documento se marca si aplica a todo proyecto (por ejemplo OGUC o
NCh) o solo a ese proyecto (bases, especificaciones, ordenanza local). Con las normas cargadas se
genera el contexto de cada rol, editable en la web. Muzubi no trae un corpus normativo propio: cita
lo que el proyecto tiene cargado, en su versión vigente según lo que se suba.

- [`frontend/web/src/components/archivos/zona-subida.tsx`](../../frontend/web/src/components/archivos/zona-subida.tsx)
- [README: Granja de agentes, punto 1](../../README.md#granja-de-agentes-backendagentes)
- [`docs/criterios/`](../criterios/README.md)

## Producto y responsabilidad

### Si una observación está equivocada, ¿quién responde?

El profesional que firma el proyecto. Muzubi no firma ni aprueba: propone observaciones con evidencia
y traza, y el coordinador acepta o rechaza cada una con su motivo. Las decisiones quedan en la tabla
`decisiones` y entran en las revisiones siguientes con la regla de no reabrirlas.

- [README: Cómo funciona](../../README.md#cómo-funciona) (paso «Decidiste»)
- [`backend/mcp/src/decisiones.ts`](../../backend/mcp/src/decisiones.ts) y
  [`backend/mcp/src/tools/registrar_decision.ts`](../../backend/mcp/src/tools/registrar_decision.ts)
- [PR #32: Despeje de la revisión y decisión real del coordinador](https://github.com/hack-cchc-2026/koji-ai/pull/32)

### ¿Qué es prototipo?

- **«Corrección propuesta» y «v2 propuesta»:** rotuladas PROTOTIPO en pantalla; el esquema es ilustrativo.
- **Modelo 3D:** pestaña opcional marcada «beta». Son trazos 2D extruidos con supuestos de altura y
  diámetro: no acreditan colisiones 3D.
- **`cubicacion`** (MCP): sin implementar.

- [README: Qué es prototipo](../../README.md#qué-es-prototipo)
- [`correccion.tsx`](../../frontend/web/src/components/agentes/correccion.tsx),
  [`vista-revision.tsx`](../../frontend/web/src/components/agentes/vista-revision.tsx) (`MODELO_3D_PRINCIPAL = false`)
- [`docs/archivos/modelo-3d.md`](../archivos/modelo-3d.md) (límites del modelo 3D)

### ¿Qué relación tiene con Revi?

Es un complemento, no un competidor. Revi revisa el expediente para el permiso en la Dirección de
Obras; Muzubi trabaja antes, coordinando las especialidades entre sí, para que lo que llega a esa
revisión venga compatibilizado. Es una declaración de posicionamiento: el repositorio no tiene
integración con Revi.

- [README: descripción de Muzubi](../../README.md#muzubi)
