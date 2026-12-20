# Casos de medición: alcance, diversificación y suficiencia

Un solo caso con una sola corrida deja de medir en cuanto sale bien: el caso original ya marca 4/4.
Además, lo que se corrige mirando ese caso queda ajustado a su texto. Estos casos miden la detección de
interferencias sobre todo el problema que la demo promete resolver, y dicen cuándo dejar de iterar.

## Las tres métricas

**Alcance.** Es la parte del problema que cubren los casos: cuántos valores de los ejes de
`catalogo.json` aparecen en al menos un cruce, sobre el total de valores.

| Eje | Valores | Nivel |
|---|---|---|
| Elemento cruzado | muro HA, tabique, pilar | cruce |
| Pasada | ninguna, dibujada, solo texto, desplazada 0,7 m, de diámetro insuficiente | cruce |
| Geometría del tubo | línea, polilínea con quiebre, doble línea | cruce |
| Alineación de planos | idéntica, desplazada (120; 45), rotada 15°, otra unidad (mm/m) | caso |
| Nombres de capa | estándar chilenos, no estándar (A-WALL-CONC, P-SANR-PIPE…) | caso |
| Tamaño | pequeño, mediano (~2.000 entidades y muros achurados), muchos cruces (26) | caso |
| Red | alcantarillado, agua potable | caso |

**Diversificación.** Tres reglas para que el resultado no dependa del caso ni del azar:
- se informa el eje menos cubierto, no el promedio;
- los casos de desarrollo (c01–c08) cambian un solo eje respecto de c01, para saber qué eje falla;
- los casos ciegos (c09–c11) combinan varios ejes y **no se miran mientras se corrige**: solo sirven
  para juzgar una mejora.

Con los agentes, además, cada caso ciego corre 3 veces y vale la peor corrida.

**Suficiencia.** Son puertas que se cumplen o no; no hay promedio ponderado.

| Capa | Puerta |
|---|---|
| Determinista (local, gratis, todos los casos) | encuentra el 100 % de los choques y señuelos; la clasificación por datos acierta en 95 % o más; ninguna falsa alta (un tabique o un control clasificado como choque) |
| Con agentes (producción, casos ciegos × 3 corridas) | ningún choque real sin una observación alta en ninguna corrida; altas espurias: 0 en al menos 2 de 3 corridas y 1 como máximo en la peor; precisión de altas 0,8 o más; ruido 40 % o menos (observaciones media o alta que no son de un cruce); 120 mil tokens o menos; 6 minutos o menos; revisión terminada |

**Cuándo dejar de iterar:**
- cuando los casos ciegos pasan todas las puertas, o
- cuando dos iteraciones seguidas no mejoran la peor corrida de los casos ciegos.

En el segundo caso, lo que falta es un límite de la solución y se documenta como tal.

## Cómo correrlo

```bash
# 1. Generar los casos (entorno efímero; ya están generados en el repo)
uv run --with ezdxf python docs/demo/interferencias/casos/generar_casos.py
```

```bash
# 2. Capa determinista, desde backend/files
bun build scripts/evaluar-casos.ts --target=node --outfile=.wrangler/evaluar-casos.mjs
node --max-old-space-size=480 .wrangler/evaluar-casos.mjs ../../docs/demo/interferencias/casos
```

```bash
# 3. Capa con agentes: una o varias revisiones del mismo caso (JSON de GET /api/agentes/revisiones/<rid>)
node docs/demo/interferencias/evaluar.mjs docs/demo/interferencias/casos/c09/verdad.json rev1.json rev2.json rev3.json
```

Cada caso tiene `verdad.json`, con cada cruce, su tipo (choque, señuelo, permitido, control), su punto en
el plano de arquitectura y la clasificación esperada. La verdad se calcula en el generador, sin usar el
detector, y el generador comprueba que cada tubo cruce exactamente lo que dice su verdad.

## Línea base de la capa determinista (20-12-2026, `main` con el PR #39)

| Conjunto | Encontrados | Clasificación por datos | Falsas altas | Duplicados | Puertas |
|---|---|---|---|---|---|
| Desarrollo (8) | 43/68 (63 %) | 31/43 (72 %) | 0 | 17 | ❌ ❌ ✅ |
| Ciego (3) | 0/38 (0 %) | — | 0 | 0 | ❌ — ✅ |

Alcance de los 11 casos: 22 de 22 valores. En los ciegos: 21 de 22 (no hay alineación idéntica).

Qué eje falla, según los casos de desarrollo (cada uno cambia un solo eje respecto de c01):

| Falla | Casos | Causa |
|---|---|---|
| Capas no estándar: no encuentra nada | c05 | `coordinacion.ts` busca tubos solo con `/alcantar\|tuber\|desag/`; «P-SANR-PIPE» no calza |
| Agua potable: no encuentra nada | c08 | lo mismo: «AGUA-POTABLE-CANERIA» no calza |
| Pilar HA: nunca | todos | solo cuenta como muro una capa `/muro\|wall/`; «PILARES-HA» no calza |
| Pasada desplazada 0,7 m: la da por prevista | todos | basta un texto de pasada a menos de 1 m |
| Pasada de diámetro insuficiente: la da por prevista | todos | no compara el Ø de la pasada con el del tubo (EETT §1.2) |
| Muchos cruces: corta en 18 | c07 | tope de 18 cruces por alineación |
| Muros achurados: 11 duplicados | c06 | cada línea de achurado en una capa de muros cuenta como muro |

Lo que sí funciona: la alineación desplazada, rotada y en otra unidad (c02–c04) encuentra los mismos
cruces que la idéntica; los tabiques (permitidos) nunca salen como choque; ningún control sale.

Los tres casos ciegos dan 0 porque cada uno tiene capas no estándar o agua potable. Mientras el filtro de
capas no cambie, los agentes no reciben ningún cruce en esos casos.

## Iteración 1: filtro de capas

`coordinacion.ts` lee como tubería cualquier red de agua, con nombres en español o estándar
(`CAPAS_TUBO`: alcantarillado, agua potable, P-SANR-PIPE, P-DOMW-PIPE). Como obstáculo lee muros y
pilares (`CAPAS_MURO`: A-WALL-CONC, S-COLS…), y deja fuera los tabiques y los achurados (`NO_MURO`).
`config.ts` agrega los mismos nombres a las capas de los roles sanitario y arquitecto, que deciden si
cada especialista ve su disciplina.

| Conjunto | Encontrados | Clasificación por datos | Falsas altas | Duplicados |
|---|---|---|---|---|
| Desarrollo (8) | 43/68 → **60/68 (88 %)** | 31/43 → 44/60 (73 %) | 0 | 17 → 14 |
| Ciego (3) | 0/38 → **30/38 (79 %)** | — → 26/30 (87 %) | 0 | 0 → 4 |

Lo que falta, en orden de impacto:

| Falla | Casos | Causa |
|---|---|---|
| Pasada desplazada 0,7 m: la da por prevista | todos | basta un texto de pasada a menos de 1 m del cruce |
| Pasada de diámetro insuficiente: la da por prevista | todos | no compara el Ø de la pasada con el del tubo (EETT §1.2) |
| Con 26 cruces, solo informa 18 | c07, c11 | tope de 18 cruces por alineación |
| El tubo de doble línea da dos cruces | todos con doble línea | cada contorno del tubo es un trazo distinto |

## Iteración 2: pasadas corridas y de diámetro insuficiente

Una pasada dibujada solo cubre el cruce si está en él (a 0,3 m o menos). Si la más cercana está más
lejos, la línea del cruce dice «SIN PASADA EN EL CRUCE», aunque haya un texto de pasada cerca. El
diámetro de la pasada (del círculo dibujado o de su texto) se compara con el del rótulo del tubo: si no
es mayor, la línea dice «PASADA INSUFICIENTE»; si es mayor, informa la holgura en mm para que los
especialistas la contrasten con la EETT del proyecto. Las dos marcas se clasifican como choque. La capa
`A-PENETRACION` también cuenta como pasada.

| Conjunto | Encontrados | Clasificación por datos | Falsas altas | Duplicados | Puertas |
|---|---|---|---|---|---|
| Desarrollo (8) | 60/68 (88 %) | 44/60 → **60/60 (100 %)** | 0 | 14 | ❌ ✅ ✅ |
| Ciego (3) | 30/38 (79 %) | 26/30 → **30/30 (100 %)** | 0 | 4 | ❌ ✅ ✅ |

Lo único que falta encontrar son los 16 cruces que corta el tope de 18 por alineación (c07 y c11, de
26 cruces cada uno). Los duplicados vienen de los tubos de doble línea, que dan un cruce por contorno.

## Iteración 3: tope de cruces y recorte de la evidencia

Se perdían cruces por dos topes: 18 por alineación, y la salida completa de `compararPlanos`, que se
cortaba en 4.000 caracteres (en c07 cortaba antes que el tope de 18). Los dos quedaron en `LIMITES`:

- `max_cruces: 60`. Van primero los choques. Los primeros `cruces_con_detalle: 18` llevan rótulo y
  distancias; el resto, solo capas y marcas de pasada, que bastan para clasificarlos.
- `max_evidencia: 9.000` caracteres, cortados en un fin de línea. Lo que ocupa la evidencia se descuenta
  de los resúmenes de plano (entre 3.500 y 5.750 caracteres cada uno), así que el material de cada
  especialista sigue bajo `max_plano_md` y los tokens por llamada no suben.
- `max_candidatos_llm: 18`: el especialista clasifica a lo más 18 cruces; el resto lo clasifican los
  datos de su línea. Así la respuesta del modelo no crece con el plano.

| Conjunto | Encontrados | Clasificación por datos | Falsas altas | Duplicados | Puertas |
|---|---|---|---|---|---|
| Desarrollo (8) | **68/68 (100 %)** | **68/68 (100 %)** | 0 | 15 | ✅ ✅ ✅ |
| Ciego (3) | **38/38 (100 %)** | **38/38 (100 %)** | 0 | 6 | ✅ ✅ ✅ |

La evidencia mide entre 2.100 y 2.600 caracteres en los casos chicos y unos 4.800 con 26 cruces. Los
duplicados (un cruce por cada contorno de un tubo de doble línea) no son pérdidas, pero cada uno sería
una observación más para los agentes. **La capa determinista pasa sus puertas**: lo siguiente es medir la
capa con agentes en producción con los casos ciegos, 3 corridas cada uno.

## Validación del evaluador de agentes

`evaluar.mjs` con `../verdad.json` (el caso original) sobre las corridas ya hechas en producción:

| Revisión | Altas espurias | Precisión de altas | Ruido | Tokens | Puertas que fallan |
|---|---|---|---|---|---|
| `rev-f7a79411` (línea base) | 7 | 0,22 | 0,75 | 109.746 | espurias, precisión, ruido, duración |
| `rev-b993a027` (con EETT) | 2 | 0,33 | 0,05 | 145.338 | espurias, precisión, tokens, duración |
| `rev-6ffc49f0` (PR #36) | 0 | 1 | 0,10 | 131.603 | tokens |
| `rev-9fb0b364` (PR #39) | 0 | 1 | 0,33 | 104.928 | ninguna |

Ordena las corridas igual que el juicio hecho a mano. El ruido cuenta solo las observaciones media o alta
que no son de un cruce. Con la definición anterior, que contaba también las bajas, la corrida del PR #39
fallaba por avisos legítimos de faltantes.
