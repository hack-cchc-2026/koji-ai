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

Modo oscuro único (proyectores y pantallas LED). Los tokens viven en
`frontend/web/src/app/globals.css`, en dos capas:

1. **Primitivos** (`--p-*` en `:root`): la paleta cruda. No generan clases de Tailwind.
2. **Semánticos** (`@theme`): nombrados por uso. Son las únicas clases de color que existen.

| Uso | Clase | Valor |
|---|---|---|
| Lienzo del plano | `bg-lienzo` | `#0B0D10` |
| Fondo de página | `bg-fondo` | `#101317` |
| Paneles y tarjetas | `bg-superficie` | `#15191E` |
| Hover, fila elevada | `bg-superficie-2` | `#1C2127` |
| Líneas | `border-borde` | `#242A31` |
| Líneas de control, foco débil | `border-borde-fuerte` | `#363D46` |
| Texto principal | `text-texto` | `#ECE8DF` |
| Texto secundario | `text-texto-2` | `#AAA69D` |
| Rótulos y texto tenue | `text-texto-3` | `#8F8B83` |
| Texto sobre botón claro o acento | `text-sobre-claro` | `#0B0D10` |
| Único acento: selección, foco, en vivo | `acento`, `acento-fondo`, `acento-borde` | `#8FE3C8` |
| Listo | `ok`, `ok-fondo`, `ok-borde` | menta |
| Error, choque grave | `peligro`, `peligro-fondo`, `peligro-borde` | `#F2777A` |
| Conflicto | `aviso`, `aviso-fondo`, `aviso-borde` | `#E69F00` |

Cambios entre revisiones (Okabe-Ito, aptos para daltónicos), siempre con un segundo canal.
Cualquier diferencia entre versiones, de plano o de norma, usa **solo** estos tokens, nunca `ok` ni `peligro`:

| Cambio | Clase | Color | Forma |
|---|---|---|---|
| + agregado | `diff-agregado`, `diff-agregado-fondo` | `#56B4E9` | trazo sólido |
| − eliminado | `diff-eliminado`, `diff-eliminado-fondo` | `#E69F00` | trazo punteado |
| ~ modificado | `diff-modificado` | `#CC79A7` | nube de revisión y triángulo Δ |
| sin cambio | `diff-sin-cambio` | `#5C636C` | trazo fino |

El SVG de comparación que genera `backend/files/src/comparar.ts` usa los mismos valores.

## Tipografía

- **Archivo** (variable, ancho 75–125) para interfaz y texto. Ancha (125 %) para la marca KOJI,
  condensada (75 %) para rótulos de cajetín (`.rotulo`).
- **Red Hat Mono** para versiones, tamaños, áreas, coordenadas y la consola del agente. Cifras
  tabulares y formato chileno: `11,2 m²`, `1.204`.

Escala única (los tamaños por defecto de Tailwind están apagados):

| Clase | Tamaño | Uso |
|---|---|---|
| `text-rotulo` | 11 px | rótulos de cajetín, en mayúsculas |
| `text-meta` | 13 px | datos de tabla, fechas, metadatos |
| `text-cuerpo` | 15 px | texto de lectura e interfaz |
| `text-titulo-s` | 18 px | títulos de panel |
| `text-titulo` | 22 px | títulos de sección, cifras destacadas |
| `text-titulo-l` | 28 px | título de página |
| `text-display` | 36 px | portada o cifra protagonista |

Pesos: 400 lectura, 500 mono y rótulos, 600 énfasis, 700 títulos; 800 solo la marca.
Párrafos de 60–70 caracteres por línea.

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

## Gobierno del sistema

Para que cinco personas y sus agentes construyan sin que la interfaz se desordene:

**Fuente de verdad.** Los tokens de `globals.css` y este documento. La lámina de diseño es un
boceto que usa los mismos nombres; si no coinciden, gana lo que esté escrito aquí.

**Lo que no se hace en un componente:**
- Colores escritos a mano (`#…`, `rgb(…)`) o valores arbitrarios (`text-[13px]`, `bg-[#…]`).
- Clases de la paleta por defecto de Tailwind (`bg-gray-800`, `text-red-500`): no existen.
- `rounded-*`, sombras o gradientes.
- Usar `ok` o `peligro` para diferencias entre versiones: eso es `diff-*`.

**Excepciones declaradas.** Los dibujos SVG del plano pueden llevar colores literales en sus
atributos, pero todos desde un solo mapa (`backend/files/src/comparar.ts`, `svg.ts`).

**Cómo se cambia una regla.** Se propone, decide quien corresponde (lo visual, Nicolás; la
factibilidad técnica, Andrés) y se anota abajo con fecha. Primero cambia el token, después las
pantallas.

### Registro de cambios

| Fecha | Cambio | Decidió |
|---|---|---|
| 19·12·2026 | Dirección "Cajetín instrumental", modo oscuro | Nicolás |
| 19·12·2026 | Tokens en dos capas; se apagan colores, tamaños y radios por defecto de Tailwind | Nicolás |
| 19·12·2026 | Escala tipográfica 11 · 13 · 15 · 18 · 22 · 28 · 36 | Nicolás |
| 19·12·2026 | Diferencias de norma en colores `diff-*` (antes rojo y verde) | Nicolás |
