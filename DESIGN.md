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
| Material 3 · IBM Carbon | Escala de duraciones y curvas (Material 3); registros productivo y expresivo, y coreografía (Carbon) |
| Continuance | Rótulos de instrumento en las esquinas del lienzo (lámina, escala, coordenadas, zoom) |
| Quynh Cao | Indicador radial de marcas finas para la cola de procesamiento |

## Color

Dos temas. **Oscuro por defecto** (proyectores y pantallas LED) y **claro** opcional, con el
botón "Tema claro / Tema oscuro" de la barra superior. El claro va en grises fríos: nada de crema
ni beige, que se lee como la estética genérica de los asistentes de IA. La elección se guarda en `localStorage`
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
tema claro, `#F1F3F5`):

| Uso | Clase | Oscuro | Claro |
|---|---|---|---|
| Lienzo del plano | `bg-lienzo` | `#0B0D10` | `#0B0D10` (no cambia) |
| Fondo de página | `bg-fondo` | `#101317` | `#F1F3F5` |
| Paneles y tarjetas | `bg-superficie` | `#15191E` | `#FBFCFD` |
| Hover, fila elevada | `bg-superficie-2` | `#1C2127` | `#E6E9ED` |
| Líneas | `border-borde` | `#242A31` | `#D4D9DF` |
| Líneas de control, foco débil | `border-borde-fuerte` | `#363D46` | `#A9B1BB` |
| Texto principal | `text-texto` | `#ECE8DF` | `#17191C` (15,8:1) |
| Texto secundario | `text-texto-2` | `#AAA69D` | `#474B51` (7,9:1) |
| Rótulos y texto tenue | `text-texto-3` | `#8F8B83` | `#5D6168` (5,6:1) |
| Texto sobre `bg-texto` o `bg-acento` | `text-sobre-claro` | `#0B0D10` | `#FBFCFD` |
| Único acento: selección, foco, en vivo, enlaces | `acento`, `acento-fondo`, `acento-borde` | `#8FE3C8` | `#0A6C57` (5,7:1; 6,4:1 sobre blanco) |
| Listo | `ok`, `ok-fondo`, `ok-borde` | menta | menta oscura |
| Error, choque grave | `peligro`, `peligro-fondo`, `peligro-borde` | `#F2777A` | `#B3261E` (5,9:1) |
| Conflicto | `aviso`, `aviso-fondo`, `aviso-borde` | `#E69F00` | `#8C5A00` (5,3:1) |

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
- Barra superior como cajetín: celdas separadas por líneas de 1 px. Las celdas dicen dónde estás
  (Proyectos · PROY. · PLANO/NORMA · REV.), cada una enlazada a su nivel: cada pantalla las declara
  con `<Migas>`, que no se dibuja en la página. Al extremo, Estudios y la cuenta (un cuadro con la
  inicial que abre un menú con tema, usuarios y salir).
- Lo simulado se dice: un rótulo "Simulado" junto a todo lo que todavía no guarda el servidor.

## Movimiento

El movimiento muestra trabajo real: lo que se procesa, lo que revisa un agente, lo que cambió.
Nunca decora. Si algo se mueve, se puede decir qué significa.

### Dos registros

Tomado de IBM Carbon:
- **Productivo:** el uso diario. Pasar el cursor, plegar un panel, cambiar de herramienta, saltar
  a un choque. Es rápido y no llama la atención: la persona está trabajando.
- **Expresivo:** los momentos protagonistas. Reproducir la revisión de los agentes, el resultado de
  una comparación al terminar, el paso de planta a 3D. Dura más y usa la curva enfatizada.

Una pantalla de trabajo es productiva. Lo expresivo se reserva para lo que la persona pidió ver
o para la demo.

### Tokens

Viven en `globals.css`. Las duraciones salen de la escala de Material 3; los papeles, de Carbon.

| Token | Valor | Registro | Para qué |
|---|---|---|---|
| `--dur-micro` | 100 ms | productivo | pasar el cursor, presionar, prender o apagar |
| `--dur-corto` | 150 ms | productivo | aparecer o desaparecer, tarjetas, chips, retícula |
| `--dur-medio` | 240 ms | productivo | plegar paneles, cámara a un choque o zona, avisos |
| `--dur-largo` | 400 ms | expresivo | cursor de agente, mensaje entre agentes, mesa ↔ plano |
| `--dur-escena` | 700 ms | expresivo | cámara entre puntos lejanos, decisión del coordinador |

El paso de planta a 3D puede llegar a 800 ms. Nada más pasa de `--dur-escena`.

| Curva | Valor (Material 3) | Para qué |
|---|---|---|
| `ease-estandar` | `cubic-bezier(0.2, 0, 0, 1)` | lo que se mueve dentro de la pantalla (productivo) |
| `ease-entrada` | `cubic-bezier(0, 0, 0, 1)` | lo que aparece |
| `ease-salida` | `cubic-bezier(0.3, 0, 1, 1)` | lo que se va |
| `ease-enfasis` | `cubic-bezier(0.05, 0.7, 0.1, 1)` | lo expresivo: sale rápido y llega suave (cámara, mensajes, resultados) |
| `ease-enfasis-salida` | `cubic-bezier(0.3, 0, 0.8, 0.15)` | lo expresivo que se va |
| `ease-lineal` | `linear` | solo progreso real (escaneo, porcentaje) |

Las transiciones de Tailwind sin curva ni duración usan `ease-estandar` y `--dur-corto` por
defecto. Las curvas por defecto de Tailwind (`ease-in`, `ease-out`…) están apagadas. Para una
duración se usa el token: `duration-(--dur-medio)`.

### Coreografía

1. **Una cosa protagonista a la vez.** Si la cámara se mueve, lo demás espera o ya está quieto.
2. **Primero la cámara, después el contenido.** La cámara llega y recién entonces aparece el
   resaltado o la marca, con 60 ms de desfase.
3. **Escalonar listas y marcas** de a 20 a 30 ms, en orden de lectura. El total no pasa de
   500 ms: si hay más elementos, los que sobran entran juntos.
4. **Orden de entrada:** estructura (paneles) → contenido (plano, lista) → marcas (zonas,
   choques, pines) → acción principal.
5. **Más distancia, más duración,** siempre dentro de la escala.
6. **Todo se puede interrumpir.** Una tecla repetida (J, K, N, flechas) salta sin animar la
   cámara; solo se anima la retícula (`--dur-micro`).
7. **Sin diagonales en la interfaz:** los paneles y tarjetas se mueven sobre la grilla. En el
   lienzo la cámara y los cursores sí van en línea recta.
8. **No se anima:** el cambio de tema, la paleta de comandos, los menús que se abren seguido, el
   texto que se lee (nada de máquina de escribir) ni las cifras de una tabla.
9. **Progreso honesto:** curva lineal solo para un avance real. Nada de barras falsas ni de
   bucles de carga decorativos. Lo indeterminado se muestra con el anillo de marcas finas que
   avanza a saltos (`steps`), no con un giro suave.
10. **Movimiento reducido:** cortes directos, sin desplazamientos ni bucles. Lo que cambió se
    sigue entendiendo porque queda marcado, no porque se movió.

En el DOM solo se animan `transform` y `opacity`. En el lienzo se interpola la vista y no se
redibujan las capas que no cambian. El canvas lee los tokens con `getComputedStyle`, igual que
los colores.

### Recetas

| Momento | Registro | Cómo |
|---|---|---|
| Pasar el cursor, presionar | productivo | solo color, `--dur-micro`, `ease-estandar` |
| Tarjeta flotante (propiedades, choque) | productivo | opacidad y 4 px hacia arriba, `--dur-corto`, `ease-entrada` |
| Plegar historial o panel lateral | productivo | `--dur-medio`, `ease-estandar` |
| Saltar a un choque o zona | productivo | cámara `--dur-medio` `ease-estandar`; luego la retícula se cierra de 1,15× a 1× en `--dur-corto` |
| Zonas de cambio al terminar la comparación | expresivo | esquineros de 1,15× a 1× en `--dur-corto` con `ease-enfasis`, escalonados 30 ms en orden de lectura |
| Procesando un DWG | productivo | línea de escaneo y porcentaje reales, `ease-lineal` |
| Agente trabajando | expresivo | anillo de 36 marcas con 8 encendidas que avanza a saltos, 12 por segundo |
| Cursor de agente | expresivo | viaja al elemento que revisa en `--dur-largo` con `ease-enfasis`, solo cuando hay un evento real |
| Mensaje entre agentes | expresivo | un cuadrado de su color recorre la línea en `--dur-largo` (cerca) a `--dur-escena` (lejos), `ease-enfasis` |
| Observación nueva | expresivo | el pin aparece cuando el mensaje llega al coordinador: `--dur-corto`, `ease-entrada`, y un marco que se cierra en `--dur-medio` |
| Postura (de acuerdo, objeta, interferencia) | expresivo | etiqueta sobre la línea en `--dur-corto`; queda 6 s y baja a 22 % de opacidad |
| Decisión del coordinador (quién cede) | expresivo | la cámara encuadra los dos elementos en `--dur-escena`; el que cede se atenúa y aparece la flecha de cesión. Es el clímax de la reproducción |
| Mesa ↔ plano en grande | expresivo | intercambio de tamaños en `--dur-largo` con `ease-enfasis` |
| Aviso al terminar un proceso | productivo | `--dur-medio`, `ease-entrada`; uno solo por proceso |

Al reproducir una revisión, la velocidad (1×, 2×, 4×) acelera la escena, no las
microinteracciones de la interfaz.

**Librería.** CSS para lo simple, Motion (motion.dev, aprobado) para las transiciones de React
(paneles, listas que entran, mesa ↔ plano) y el canvas o el SVG a mano para la escena. Los tokens
viven en `globals.css` y, para JS, en `src/lib/movimiento.ts` (`DUR`, `EASE`, `curva()`); una
prueba avisa si las dos copias se separan.

## Reglas

- Radio 0. Líneas de 1 px. Sin sombras salvo menús flotantes. Sin gradientes, brillos ni vidrio.
- Una sola acción principal por pantalla (`bg-texto` con `text-sobre-claro`: papel sobre carbón en oscuro, al revés en claro).
- El menta solo marca selección, foco, "en vivo" y acciones de texto (enlaces). Nunca decora.
- **Enlaces y acciones de texto en menta**, con la clase `enlace` (`globals.css`): `text-acento`,
  subrayado solo al pasar el cursor. Nunca gris subrayado: se pierde que es clicable. La acción
  principal sigue siendo el botón papel (`bg-texto`); el enlace es para ir a otra parte o para
  acciones secundarias dentro de una línea de texto. Las celdas de la barra superior y los títulos
  de una lista (nombre de un plano o una norma) son navegación, no enlaces de texto.
- Texto principal con contraste de 7:1 o más; nada bajo 11 px.
- Movimiento según "Movimiento": productivo hasta 240 ms, expresivo hasta 700 ms, planta a 3D hasta 800 ms.
- Errores y conflictos se dicen con palabras: qué pasó y qué hacer.

## Espaciado

Escala de 4 px: **4 · 8 · 12 · 16 · 24 · 32 · 48** (en Tailwind: `1 · 2 · 3 · 4 · 6 · 8 · 12`).
Nada fuera de la escala salvo medio paso (2 px) en insignias y chips.

- **Relleno de un contenedor con borde o fondo:** mínimo 12 px (`p-3`), preferido 16 px
  (`p-4`, `px-4 py-3` en filas y encabezados). Nada pegado al borde. Excepción: insignias, chips
  y celdas de tabla, que son piezas de una línea.
- **Proximidad:** entre grupos, más espacio que dentro de un grupo. Dentro de un grupo 4–8 px
  (rótulo y su valor, título y su línea de datos); entre bloques de una tarjeta 16–24 px; entre
  tarjetas o secciones de una página 24–32 px.
- **Rótulo y contenido:** el rótulo de cajetín va a 4–8 px de lo que nombra, nunca más lejos que
  del bloque anterior.
- Si dos cosas se ven igual de separadas de todo, la lectura no sabe a cuál pertenece cada una:
  agrupa antes de agregar líneas.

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
| 19·12·2026 | Especificación de movimiento: registros productivo y expresivo, tokens `--dur-*` y `ease-*` (Material 3 y Carbon), coreografía y recetas. Reemplaza "bajo 300 ms" | Nicolás (por revisar) |
| 20·12·2026 | Enlaces y acciones de texto en menta con subrayado al pasar el cursor (clase `enlace`); la regla del menta se amplía a "…y acciones de texto". Nunca gris subrayado | Nicolás |
| 20·12·2026 | Sección "Espaciado": escala de 4 px, relleno mínimo 12 px (16 preferido) en contenedores con borde o fondo, más aire entre grupos que dentro | Nicolás |
