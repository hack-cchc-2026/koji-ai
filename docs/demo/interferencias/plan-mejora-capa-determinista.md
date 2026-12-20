# Plan de mejora de la capa determinista con planos reales

Diagnóstico de `compararPlanos` sobre los planos de un edificio real de 5 pisos y dos bloques
(arquitectura, estructura, alcantarillado y agua potable; DWG procesados en producción). Los planos y
sus extracciones no están en el repo: son de una obra real. Se corrió en local y se revisó a mano
superponiendo los planos.

## Lo que salió

| Par | Alineación | Candidatos | De una capa de textos | Duplicados (≤ 0,3 m) | Choque alta |
|---|---|---|---|---|---|
| Arquitectura × alcantarillado | 2 vistas, ×100, 34 y 45 anclas | 54 | 18 | 17 | 54 |
| Arquitectura × agua potable | 4 vistas, ×100, 22–47 anclas | 29 | 0 | 16 | 29 |
| Estructura × alcantarillado | 1 vista, ×1, 6 anclas | 26 | 16 | 5 | 26 |

Lo bueno: la alineación funcionó en los tres pares. Encontró la escala ×100 entre planos que declaran
las mismas unidades sin serlo, y cada vista sanitaria cayó sobre una planta correcta. Ningún caso de mi
set sintético tenía tantas vistas por archivo.

Lo malo: de 109 candidatos, ninguno trae pasada y todos salen como choque alto. A ojo, los cruces
reales distintos son del orden de 15 a 20. El resto es ruido que la capa de agentes tiene que filtrar con
un modelo chico.

## Fallas, de más a menos impacto

1. **Capas de anotación tomadas como tubería (34 de 109).** `T-ALCANTARILLADO` tiene 228 textos y 57
   líneas: son las líneas de llamada de los rótulos, que cruzan muros. `NO_TUBO` no la excluye porque
   el nombre no dice «texto». Arreglo: una capa cuya mayoría de entidades son TEXT/MTEXT es de
   anotación, se llame como se llame; además, prefijos `T-` / `TXT` / `TX-`.
2. **Unidades declaradas falsas.** Los cuatro planos declaran mm. Arquitectura está en cm, estructura y
   sanitario en metros. La alineación lo absorbe, pero las distancias en metros no: el radio de pasada
   (0,3 m) mide 3 m en arquitectura, las «caras a 0,48 m» de un muro son 4,8 m, y en el sanitario el
   rótulo «a 0,00 m» se busca en un radio de 1 km. Arreglo: inferir la unidad real con medidas que no
   cambian (espesor de muro 0,1–0,4 m, vano de puerta 0,7–1,0 m, altura de texto) y, entre dos planos,
   con la escala de la alineación. Avisar cuando la declarada no cuadra.
3. **Duplicados (38).** Muros dibujados con una sola cara más líneas coincidentes en otras capas, y
   tubos que cruzan la misma cara dos veces en 1 cm. Arreglo: agrupar por tubo × muro dentro del espesor
   real del muro (con la unidad corregida del punto 2).
4. **No se sabe qué muro es de hormigón.** En arquitectura, `MUROS` mezcla hormigón y albañilería; el
   que sabe es estructura (`Est-Muros0`). Con estructura, el par da muchos menos cruces y los que quedan
   (por ejemplo, la salida del colector por el muro perimetral) son los que importan. Arreglo: cuando el
   proyecto tiene estructura, usarla como fuente de muros HA y dejar arquitectura para tabiques y
   vanos; un cruce que solo existe en arquitectura baja a media.
5. **Pasadas buscadas solo en arquitectura.** Ningún plano tiene una pasada dibujada ni un texto de
   pasada; las del edificio, si existen, estarían en láminas de estructura que no se subieron. Arreglo:
   buscar también en estructura, y si el proyecto no tiene ninguna pasada en ningún plano, decirlo una
   vez («el expediente no trae pasadas») en vez de repetir «SIN PASADA» en cada cruce.
6. **Agua potable tratada igual que alcantarillado.** 29 cruces de cañerías de agua fría y caliente
   salen como choque alto. Esas cañerías (Ø20–32) cruzan muros con perforación o camisa chica y se
   resuelven en obra con más facilidad. Arreglo: severidad por red y diámetro, o un umbral de diámetro
   bajo el cual el cruce es media.
7. **Piso equivocado.** Arquitectura tiene unas diez plantas en el mismo archivo y el sanitario dos a
   cuatro. Cada vista sanitaria se alinea con la planta que mejor calza, que en un edificio de planta
   tipo puede ser la de otro piso. Arreglo: leer el título de cada vista («PLANTA 1° PISO», «PISO
   TIPO») y preferir la planta con el mismo título; informar el piso en cada cruce.
8. **Comparación parcial por presupuesto geométrico** en arquitectura × alcantarillado: se cortó antes
   de recorrer todo. Arreglo: recortar primero los muros a la ventana de cada vista, para no gastar el
   presupuesto en las otras nueve plantas.
9. **Bloques sin expandir.** Siete INSERT quedaron como punto (cinco en agua potable). Si alguno es una
   vista de red, sus tubos no se comparan. Medirlo antes de tocarlo.

## Orden propuesto

| Paso | Arreglo | Esfuerzo | Efecto esperado en este edificio |
|---|---|---|---|
| 1 | Capas de anotación (1) | bajo | −34 candidatos falsos |
| 2 | Unidades inferidas (2) | medio | distancias, rótulos y pasadas con sentido |
| 3 | Duplicados por espesor (3) | bajo, depende de 2 | −38 duplicados |
| 4 | Estructura como fuente de HA (4, 5) | medio | separa alta de media |
| 5 | Severidad por red y diámetro (6) | bajo | agua potable deja de inundar de altas |
| 6 | Vistas y pisos (7, 8) | alto | ubicación correcta en edificios en altura |

Los pasos 1 a 3 son locales a `coordinacion.ts` y se pueden probar con el set sintético y con este
edificio. El 4 cambia qué planos entran a la revisión: hay que decidirlo antes.

## Resultado de los pasos 1 a 3

- **Anotación:** una capa es de rótulos si su nombre empieza con `T-`, `TX` o `TXT`, o si más de la
  mitad de sus entidades (con al menos 5) son textos, cotas o llamadas. Sus líneas no son tuberías.
- **Unidades:** se mide la separación entre caras paralelas de los muros, pesada por largo. Si con la
  unidad declarada no da un espesor de 0,07 a 0,6 m, se prueba con mm, cm y m, y la evidencia lo avisa
  («declara mm, pero sus muros miden como cm»). El plano sanitario toma la unidad del de muros por la
  escala de la alineación.
- **Duplicados:** son el mismo cruce los cortes de un tubo en caras a menos de 0,6 m (aunque sean
  entidades distintas), los contornos paralelos de un tubo de doble línea a menos de 0,2 m, y el cruce
  que otra vista del mismo plano sanitario ya había dado sobre la misma planta.

| Par | Candidatos antes | Después | Duplicados que quedan |
|---|---|---|---|
| Arquitectura × alcantarillado | 54 | 30 | 4 pares a 10 cm (ramal y bajada en el mismo punto) |
| Arquitectura × agua potable | 29 | 13 | 0 |
| Estructura × alcantarillado | 26 | 7 | 2 pares a 1 cm (unión de dos tubos) |

Las distancias ahora tienen sentido: «2 caras a 0,15 m» es el espesor real del muro y el rótulo del
tubo está a 0,10 m. En el set sintético los 11 casos siguen al 100 % y los duplicados bajan de 21 a 0.

Lo que no cambió: todos siguen siendo choque alto porque ningún plano trae pasadas (pasos 4 y 5), y los
dos pares con arquitectura todavía cortan por presupuesto geométrico (paso 6). Un caso que se pierde
a propósito: agua fría y caliente que cruzan el mismo muro a menos de 0,2 m, en vistas distintas, salen
como un solo cruce.

## Cómo medirlo

Este edificio no tiene verdad: nadie ha marcado qué cruces son reales. Para usarlo como caso de
prueba hace falta que alguien que sepa de instalaciones marque en una planta los cruces reales (unos
15 a 20) y diga cuáles tienen pasada. Con eso se escribe un `verdad.json` que queda fuera del repo y se
mide con el mismo `evaluar-casos.ts`. Mientras tanto, la métrica útil es la reducción de candidatos
sin perder ninguno de los cruces que hoy se ven reales a ojo.

Los planos y las superposiciones de esta revisión están en el scratchpad de la sesión, no en el repo.
