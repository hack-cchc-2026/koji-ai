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

Dos temas. **Oscuro por defecto** (proyectores y pantallas LED) y **claro** opcional, con el
botón "Tema claro / Tema oscuro" de la barra superior. La elección se guarda en `localStorage`
(`koji-tema`); sin elección se sigue `prefers-color-scheme`. Un script inline en
`app/layout.tsx` pone `data-tema` en `<html>` antes de pintar, así no parpadea.

Los tokens viven en `frontend/web/src/app/globals.css`, en tres capas:

1. **Primitivos** (`--p-*` en `:root`): la paleta cruda, los únicos hex. No generan clases.
2. **Marca** (`--marca-*`): los papeles de la marca (`--marca-fondo`, `--marca-superficie`,
   `--marca-linea`, `--marca-tinta`, `--marca-tinta-2`, `--marca-acento`, `--marca-error`,
   `--marca-alerta`, `--marca-agregado`…) apuntando a primitivos. **Es la única capa que cambia
   con el tema** (`:root` oscuro, `[data-tema="claro"]` claro). Tampoco generan clases.
3. **Semánticos** (`@theme`): nombrados por uso y apuntando a la marca, nunca a un hex. Son las
   únicas clases de color que existen, y son las mismas en ambos temas.

Un componente nunca sabe en qué tema está: usa `bg-superficie` y la capa 2 hace el resto.

**Excepción: el lienzo del plano es oscuro en ambos temas**, como el espacio modelo de AutoCAD.
Los SVG del backend traen colores fijos pensados para fondo oscuro. `.lienzo` recibe la marca
oscura y vuelve a declarar los semánticos, así que todo lo que va dentro (rótulos de esquina,
botones de zoom) usa las clases de siempre y se ve oscuro. Si agregas un `--color-*`, agrégalo
también en el bloque `.lienzo` de `globals.css`.

Valores en tema oscuro, y en claro cuando cambian (contraste medido sobre el fondo de página del
tema claro, `#F3F1EC`):

| Uso | Clase | Oscuro | Claro |
|---|---|---|---|
| Lienzo del plano | `bg-lienzo` | `#0B0D10` | `#0B0D10` (no cambia) |
| Fondo de página | `bg-fondo` | `#101317` | `#F3F1EC` |
| Paneles y tarjetas | `bg-superficie` | `#15191E` | `#FBFAF8` |
| Hover, fila elevada | `bg-superficie-2` | `#1C2127` | `#EBE8E1` |
| Líneas | `border-borde` | `#242A31` | `#DCD8CF` |
| Líneas de control, foco débil | `border-borde-fuerte` | `#363D46` | `#B9B4A9` |
| Texto principal | `text-texto` | `#ECE8DF` | `#17191C` (15,6:1) |
| Texto secundario | `text-texto-2` | `#AAA69D` | `#474B51` (7,8:1) |
| Rótulos y texto tenue | `text-texto-3` | `#8F8B83` | `#5D6168` (5,5:1) |
| Texto sobre `bg-texto` o `bg-acento` | `text-sobre-claro` | `#0B0D10` | `#FBFAF8` |
| Único acento: selección, foco, en vivo | `acento`, `acento-fondo`, `acento-borde` | `#8FE3C8` | `#0A6C57` (5,7:1; 6,4:1 sobre blanco) |
| Listo | `ok`, `ok-fondo`, `ok-borde` | menta | menta oscura |
| Error, choque grave | `peligro`, `peligro-fondo`, `peligro-borde` | `#F2777A` | `#B3261E` (5,8:1) |
| Conflicto | `aviso`, `aviso-fondo`, `aviso-borde` | `#E69F00` | `#8C5A00` (5,2:1) |

`text-sobre-claro` se llama así por el tema oscuro: es el texto que va sobre `bg-texto` o
`bg-acento`, y en claro pasa a ser claro.

Cambios entre revisiones (Okabe-Ito, aptos para daltónicos), siempre con un segundo canal.
Cualquier diferencia entre versiones, de plano o de norma, usa **solo** estos tokens, nunca `ok` ni `peligro`:

| Cambio | Clase | Oscuro | Claro (texto) | Forma |
|---|---|---|---|---|
| + agregado | `diff-agregado`, `diff-agregado-fondo` | `#56B4E9` | `#0B6AA0` (5,2:1) | trazo sólido |
| − eliminado | `diff-eliminado`, `diff-eliminado-fondo` | `#E69F00` | `#8C5A00` (5,2:1) | trazo punteado |
| ~ modificado | `diff-modificado` | `#CC79A7` | `#A3437A` (5,1:1) | nube de revisión y triángulo Δ |
| sin cambio | `diff-sin-cambio` | `#5C636C` | `#636970` (4,9:1) | trazo fino |

Agentes especialistas (granja de revisión): un color por disciplina, solo para puntos y marcas
(nunca texto), y siempre con el nombre del agente al lado. El orquestador usa `texto-2`.

| Agente | Clase | Oscuro | Claro |
|---|---|---|---|
| Eléctrico | `agente-electrico` | `#F0E442` | `#857C00` |
| Sanitario | `agente-sanitario` | `#56B4E9` | `#0B6AA0` |
| Gas | `agente-gas` | `#D55E00` | `#A94A00` |
| Arquitecto | `agente-arquitecto` | `#009E73` | `#007A59` |

En claro son los mismos tonos Okabe-Ito oscurecidos para pasar AA como texto. El SVG de
comparación que genera `backend/files/src/comparar.ts` usa los valores oscuros: va sobre el
lienzo, que siempre es oscuro.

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
- `.delta`: triángulo de revisión con el número de versión (papel en oscuro, tinta en claro).
- Rótulos de instrumento en las cuatro esquinas del lienzo.
- Barra superior como cajetín: celdas separadas por líneas de 1 px.

## Reglas

- Radio 0. Líneas de 1 px. Sin sombras salvo menús flotantes. Sin gradientes, brillos ni vidrio.
- Una sola acción principal por pantalla (`bg-texto` con `text-sobre-claro`: papel sobre carbón en oscuro, al revés en claro).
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
atributos, pero todos desde un solo mapa (`backend/files/src/comparar.ts`, `svg.ts`); por eso el
lienzo es oscuro en ambos temas. Las páginas de inicio de sesión (`src/auth/paginas.ts`) son HTML
autocontenido que se sirve antes de Next y no puede importar `globals.css`: copian los valores de
los tokens como variables CSS propias, con los dos temas vía `prefers-color-scheme`. Si cambia un
token, se cambia también ahí.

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
| 19·12·2026 | Tokens en tres capas (primitivos → marca → semánticos); tema claro opcional con botón en la barra; el lienzo del plano sigue oscuro en ambos temas; páginas de inicio de sesión con los mismos tokens | Nicolás |
| 19·12·2026 | Colores `agente-*` (Okabe-Ito) para la granja de agentes. **Por confirmar** | Andrés (propuesto) |
