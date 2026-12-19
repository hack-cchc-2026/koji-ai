# Koji · Sistema de diseño "Cajetín instrumental"

Una herramienta de diseño con alma de lámina técnica: el plano al centro como lienzo, todo medido,
todo rotulado, y el color solo para lo que cambió. Láminas de referencia y maquetas de las cuatro
pantallas de la demo: "Koji: decisiones de interfaz" (Rev. D, 19-12-2026).

Los tokens viven en `frontend/web/src/app/globals.css`. **Cambia el estilo ahí, no en los
componentes.**

## Referentes y qué se toma de cada uno

| Referente | Qué tomamos |
|---|---|
| Arcol | Estructura de app de diseño: revisiones y capas a la izquierda, lienzo al centro, inspector a la derecha. 3D en maqueta blanca con etiquetas de dato |
| Ethiack (Hackian) | Grilla visible con cruces en las intersecciones; consola en mono para "lo que hace el agente" |
| Hadrian | Trazo finísimo y un solo acento |
| Continuance | Rótulos de instrumento en las esquinas del lienzo (lámina, escala, coordenadas, zoom) |
| Quynh Cao | Indicador radial de marcas finas para la cola de procesamiento |

## Color

Modo oscuro único (proyectores y pantallas LED). Las escalas están invertidas: `neutro-50` es lo
más profundo y `neutro-900` el papel, así las clases existentes conservan su sentido.

| Rol | Token | Valor |
|---|---|---|
| Lienzo del plano | `--color-lienzo` | `#0B0D10` |
| Fondo de la app | `neutro-50` / `fondo` | `#101317` |
| Paneles | `superficie` | `#15191E` |
| Hover, fila elegida | `neutro-100` | `#1C2127` |
| Líneas | `neutro-200` | `#242A31` |
| Rótulos y texto tenue | `neutro-400` | `#8F8B83` |
| Texto secundario | `neutro-500` | `#AAA69D` |
| Texto y acción principal | `neutro-900` | `#ECE8DF` |
| Único acento: selección, foco, en vivo | `acento-500` | `#8FE3C8` |
| Error, choque grave | `peligro-500` | `#F2777A` |

Cambios entre revisiones (Okabe-Ito, aptos para daltónicos), siempre con un segundo canal:

| Cambio | Color | Forma |
|---|---|---|
| + agregado | `#56B4E9` | trazo sólido |
| − eliminado | `#E69F00` | trazo punteado |
| ~ modificado | `#CC79A7` | nube de revisión y triángulo Δ |
| sin cambio | `#5C636C` | trazo fino |

El SVG de comparación que genera `backend/files/src/comparar.ts` usa los mismos valores.

## Tipografía

- **Archivo** (variable, ancho 75–125) para interfaz y texto. Ancha (125 %) para la marca KOJI,
  condensada (75 %) para rótulos de cajetín (`.rotulo`).
- **Red Hat Mono** para versiones, tamaños, áreas, coordenadas y la consola del agente. Cifras
  tabulares y formato chileno: `11,2 m²`, `1.204`.

## Firma

- `.lienzo`: grilla de 24 px con cruces de registro cada 96 px.
- `.registro`: marca de registro en las esquinas del lienzo.
- `.delta`: triángulo de revisión con el número de versión.
- Rótulos de instrumento en las cuatro esquinas del lienzo.
- Barra superior como cajetín: celdas separadas por líneas de 1 px.

## Reglas

- Radio 0. Líneas de 1 px. Sin sombras salvo menús flotantes. Sin gradientes, brillos ni vidrio.
- Una sola acción principal por pantalla (fondo papel, texto carbón).
- El menta solo marca selección, foco y "en vivo". Nunca decora.
- Texto principal con contraste de 7:1 o más; nada bajo 11 px.
- Movimiento bajo 300 ms, salvo el paso de planta a 3D.
- Errores y conflictos se dicen con palabras: qué pasó y qué hacer.
