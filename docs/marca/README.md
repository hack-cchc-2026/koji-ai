# Marca Muzubi

Logo elegido por Nicolás el 19·12·2026: símbolo **B4 Mira abierta** con el giro **G1 Cota**
(lámina "Muzubi: logo, cuatro direcciones", Rev. B).

- **Símbolo:** dos esquineros en diagonal y un punto menta al centro. Es la mira que pone un agente
  cuando encuentra algo en el plano. Está dibujado en una grilla de 16 × 16 con líneas de 1 unidad,
  así que el favicon de 16 px es el dibujo exacto, sin reducir.
- **Nombre:** MUZUBI en Archivo ancha (wdth 125) peso 800, pasado a curvas.
- **Cota:** "POR KOJI AI" en Red Hat Mono 500, como la cifra de una cota que mide el nombre de punta a punta.

## Archivos

| Carpeta | Qué hay | Para qué |
|---|---|---|
| `svg/` | `muzubi-completo-*` (con cota), `muzubi-corto-*` (símbolo + nombre), `muzubi-simbolo-*` | Web, app, documentos. Fondo transparente |
| `png/` | Las mismas piezas en PNG de 2400 px de ancho, y `*-con-fondo` con margen y fondo | Presentaciones y piezas donde no entra SVG |
| `favicon/` | `favicon.svg`, `favicon.ico` (16, 32, 48), PNG de 16, 32 y 48, `apple-touch-icon.png` (180), `icon-192.png`, `icon-512.png` | Pestaña del navegador e íconos de la app |

`-oscuro` va sobre fondos oscuros (tinta papel). `-claro` va sobre fondos claros (tinta carbón).

## Colores

| Uso | Oscuro | Claro |
|---|---|---|
| Fondo | `#0B0D10` | `#FBFCFD` |
| Símbolo y nombre | `#ECE8DF` | `#17191C` |
| Punto del símbolo | `#8FE3C8` | `#0A6C57` |
| Cota | `#8F8B83` | `#5D6168` |

Son los mismos tokens de `DESIGN.md`. El menta solo va en el punto del símbolo.

## Reglas de uso

- **Qué versión:** la completa (con cota) en portadas, inicio de sesión y presentaciones. La corta en la
  barra de la app y donde haya poco espacio: bajo 32 px de alto la cota no se lee.
- **Tamaño mínimo:** la versión corta, 20 px de alto; bajo eso, solo el favicon.
- **Zona de respeto:** alrededor del logo, un espacio libre igual a la altura del punto menta × 4.
- **No:** cambiar la letra, estirar, girar, poner sombras ni degradados, ni poner el punto en otro
  color que no sea el menta del tema.
- **En el lienzo:** la misma mira marca lo que encuentra un agente, pero ahí va en el color del agente,
  nunca en papel ni en menta, para que no se confunda con el logo.

## Cómo se regenera

`fuente/genmarca.py` arma todo desde las fuentes que ya usa la app (Archivo variable y Red Hat Mono, de
Google Fonts):

```bash
python3 -m venv /tmp/marca && /tmp/marca/bin/pip install fonttools brotli uharfbuzz pillow
```

```bash
/tmp/marca/bin/python fuente/genmarca.py <carpeta con archivo.ttf y redhatmono.ttf> .
```
