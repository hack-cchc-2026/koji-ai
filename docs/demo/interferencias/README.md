# Demo: descarga de WC que atraviesa un muro de hormigón armado

Casa de un piso (10 × 8 m entre ejes, metros, DXF AutoCAD 2010). Dos planos de especialidades distintas:

- `ARQUITECTURA.dxf`: muros HA e=0,20 (`MUROS-HA`, un rectángulo cerrado por trozo de muro, cortado en
  vanos de puertas y ventanas), tabiques, puertas, ventanas, ejes A-D / 1-4, recintos y cotas. En el muro del
  eje 4 hay una pasada dibujada por estructuras: círculo Ø160 y el texto «PASADA Ø160 PREVISTA (ver EST-02)»
  en la capa `PASADAS`.
- `ALCANTARILLADO.dxf`: los mismos ejes, los muros de arquitectura como base gris (`BASE-ARQ-MUROS`) y la red:
  `ALCANTARILLADO-TUBERIA` (línea simple), `-CAMARAS`, `-ARTEFACTOS` y `-TEXTOS`.

![coordinado](coordinado.png)

## Los tres casos

| # | Qué pasa | Cruce (XY de arquitectura) | Handles tubo × muro | Qué debe concluir el LLM |
|---|---|---|---|---|
| 1 | **Choque real.** La descarga PVC Ø110 del WC (baño) va a la C.I. N°1 del patio y atraviesa el muro HA del eje D. Arquitectura no tiene pasada ahí. | 9.20, 7.90 y 9.20, 8.10 | `78 × 57` | Confirmar como grave: tubería sanitaria que atraviesa un muro/sobrecimiento estructural sin pasada. Pedir pasada a estructuras o desviar el trazado. |
| 2 | **Señuelo.** El ramal PVC Ø50 del lavaplatos atraviesa el muro HA del eje 4 justo en la pasada Ø160 prevista. | 9.90, 1.60 y 10.10, 1.60 | `7A × 59` | Descartar o bajar a observación menor: la pasada está en 10.00, 1.60 y el LLM ve su rótulo en 10.65, 0.95. Ø50 cabe en Ø160. |
| 3 | **Control.** El ramal PVC Ø50 del lavadero sale de la logia por el vano de la puerta (eje 4, y=3.95). | (ninguno) | — | Nada: no hay muro en el vano. |

Cada muro es un rectángulo de 0,20 m: el tubo corta sus dos caras y `compararPlanos` las junta en un solo cruce, en el punto medio.

## Qué encuentra la capa determinista

- `detectarChoques` sobre un solo plano **no ve** el choque 1: las tuberías son líneas abiertas y la regla
  solo compara cuerpos cerrados o fierro contra tubería. En arquitectura marca un único hallazgo, el
  círculo de la pasada dentro del muro (`agudo`, `MUROS-HA 59 × PASADAS 87`). En alcantarillado, ninguno.
- `compararPlanos` alinea los planos por muros comunes (26 anclas, escala ×1) y entrega:

```
Base muros comunes → ARQUITECTURA.dxf (26 anclas, escala ×1). Trazo de ALCANTARILLADO.dxf × muro, XY del primer plano:
78 × 57 en 9.2000, 8.0000 · ALCANTARILLADO-TUBERIA × MUROS-HA · 2 caras a 0.20 m · rótulo del tubo «PVC Ø110 i=3% L=3.35 m» a 0.10 m · SIN PASADA a menos de 1 m
7A × 59 en 10.0000, 1.6000 · ALCANTARILLADO-TUBERIA × MUROS-HA · 2 caras a 0.20 m · rótulo del tubo «PVC Ø50 i=3% L=1.30 m» a 0.60 m · PASADA DIBUJADA en capa PASADAS a 0.00 m · texto «PASADA Ø160 PREVISTA (ver EST-02)» a 0.92 m
```

Cada cruce llega al LLM con sus capas, el rótulo del tubo más cercano (a menos de 1 m) y las pasadas
dibujadas (capa `/pasad|camis|sleeve|shaft/`, a menos de 0,30 m) o anotadas (texto a menos de 1 m) junto
al muro. Así el modelo no tiene que relacionar coordenadas entre secciones: el choque 1 dice
**SIN PASADA** y el señuelo dice **PASADA DIBUJADA**. La decisión sigue siendo del LLM y del coordinador:
la capa determinista no descarta el señuelo, solo lo rotula. Las capas de cámaras, artefactos y textos
de alcantarillado ya no cuentan como tuberías.

## Cómo correrlo

```sh
# 1. Regenerar planos y vistas (entorno efímero, no agrega dependencias)
uv run --with ezdxf --with matplotlib python docs/demo/interferencias/generar_planos.py

# 2. Probar con el lector real (LibreDWG wasm) y la coordinación, con memoria limitada
cd backend/files
bun build scripts/probar-demo-interferencia.ts --target=node --outfile=.wrangler/demo-interferencia.mjs
node --max-old-space-size=480 .wrangler/demo-interferencia.mjs \
  ../../docs/demo/interferencias/ARQUITECTURA.dxf ../../docs/demo/interferencias/ALCANTARILLADO.dxf
# VER_MATERIAL=1 imprime además el texto que recibe el especialista sanitario.
```

La prueba verifica los dos cruces esperados (con su capa, rótulo y pasada), que el vano de la puerta no aparezca, el orden inverso de
los planos y que el material del sanitario incluya los rótulos y la pasada. RSS máximo medido: ~180-200 MiB.

En la aplicación: sube los dos DXF al mismo proyecto, elige `ARQUITECTURA.dxf` como plano principal y
compáralo con `ALCANTARILLADO.dxf`.

## Línea base en producción (19-12-2026, antes del enriquecimiento de cruces)

Revisión `rev-f7a79411` en muzubi.win, proyecto neutro «Casa Los Quillayes», con `deepseek-v4.1-flash`.
La evidencia salió idéntica a la local (4 cortes, solo identificadores y coordenadas). Resultado: 24 observaciones, 9 de
gravedad alta.

- **Choque real:** lo detectó el arquitecto en la ronda 1. El sanitario no lo vio en la ronda 1: consultó
  `detect_choques` sobre un solo plano, que no ve tuberías abiertas, y recibió 0 choques. Lo incorporó recién
  en la ronda 2.
- **Señuelo:** ambos lo marcaron como cruce **sin pasada** (falso positivo). Ubicaron la pasada en el texto
  (10.65, 0.95) y no en su círculo (10.00, 1.60), y concluyeron que «no coincide con ninguno de los cruces».
- **Control:** no se marcó. Correcto.
- **Ruido:** gas y eléctrico aportaron 8 observaciones sobre planos que no existen en el expediente.

Ojo: el nombre y la descripción del proyecto entran al contexto de cada especialista (`contextos.ts:67`).
Un proyecto de prueba con una descripción que explique el caso le sopla la respuesta al modelo.

## Medición

La métrica de alcance, diversificación y suficiencia, los 11 casos generados y la línea base de la capa
determinista están en [casos/README.md](casos/README.md). Para este caso, `verdad.json` tiene sus tres
cruces y `evaluar.mjs` mide una o varias revisiones:

```bash
node docs/demo/interferencias/evaluar.mjs docs/demo/interferencias/verdad.json revision.json
```

### Historial con el puntaje anterior (0 a 4)


Antes de las puertas de suficiencia, cada revisión se puntuaba de 0 a 4: choque detectado como alta, el
sanitario lo ve en la ronda 1, el señuelo sin falso positivo alto y el control sin falso positivo.

| Corrida | Código | Archivos | Puntaje | Choque (roles) | Sanitario r1 | Señuelo FP | Obs / altas | Tokens | Duración |
|---|---|---|---|---|---|---|---|---|---|
| `rev-f7a79411` | producción (sin enriquecer) | 2 DXF, sin norma | 2/4 | arquitecto, sanitario (r2) | no | 2 | 24 / 9 | 109.746 | 6,3 min |
| `rev-b993a027` | producción (sin enriquecer) | 2 DXF + EETT de pasadas | 3/4 | sanitario | sí | 1 | 21 / 3 | 145.338 | 7,3 min |
| `rev-6ffc49f0` | PR #36 (cruces con id, clasificación, regla tubo × muro) | 2 DXF + EETT de pasadas | 4/4 | sanitario, arquitecto | sí | 0 | 20 / 5 | 131.603 | 5,5 min |
| `rev-9fb0b364` | PR #39 (fusión de repetidas, tope por agente) | 2 DXF + EETT de pasadas | 4/4 | sanitario | sí | 0 | 9 / 1 | 104.928 | 4,5 min |

En la segunda corrida la norma del proyecto (EETT §1.3) llevó al sanitario a marcar el choque en la ronda 1
y bajó las altas ajenas de 7 a 1. El señuelo siguió saliendo alto del sanitario; el arquitecto sí lo
resolvió («coincide con la PASADA Ø160 prevista: confirmar con EST-02») porque consultó la capa PASADAS
y vio el círculo. La revisión gastó 145 mil de 150 mil tokens: el tope quedó cerca.

En la tercera corrida (con el PR #36 desplegado) los dos especialistas clasificaron en la ronda 1 C1 como
choque sin pasada (alta) y C2 como pasada prevista a verificar (baja). No hubo altas ajenas al caso, y gas
y eléctrico no agregaron observaciones. Lo que falta:

- **Duplicados:** el choque real aparece 5 veces (la clasificación de cada rol, una observación libre del
  sanitario que repite C1 y dos más en la ronda 2). El coordinador tendría que decidir lo mismo 5 veces.
- **«Falta información» repetida:** 4 observaciones de ausencias; la regla de reportarlo una vez está solo
  en el prompt.
- **Tokens:** 131 mil de 150 mil; el sanitario gastó 49 mil (4 llamadas).
- Es una sola corrida: falta repetirla para medir la variación.

En la cuarta corrida (PR #39) cada cruce quedó en una sola observación: C1 alta y C2 baja, con lo que
dijeron los demás como respuestas (6 fusiones). Ningún agente pasó los 35 mil tokens. Lo que falta:

- **Faltantes en dos observaciones:** «No hay OGUC ni lámina EST-02 cargadas…» no calza con el patrón
  de ausencias, que solo reconoce «falta», «faltante» y «por falta de».
- **Repetidas que no son cruces:** sanitario y arquitecto observan por separado lo mismo de las cámaras
  (accesibilidad; cotas de fondo). La fusión solo junta cruces y faltantes.
