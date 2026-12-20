# Continuidad de Muzubi 3D

Retomar desde `feat/ifc-3d`. El último cambio funcional de esta entrega es `164ade2`. El trabajo de coordinación CAD y niveles está en `feat/coordinacion-bim` con `a20294a`. Las ramas se mantienen separadas. Revisar los cambios del equipo en el visor y en dev antes de integrarlas.

## Reproducir la revisión

1. Abrir el panel de agentes del proyecto y expandir **Modelo 3D preliminar**.
2. Elegir las versiones listas de arquitectura, estructura, agua potable y alcantarillado. Usar las mismas versiones y ajustes para exportar el IFC y revisar interferencias. Las extracciones antiguas pueden requerir reprocesamiento para incluir los bloques CAD.
3. Pulsar **Revisar interferencias** y exportar el JSON antes de cerrar la página. Los dictámenes manuales se guardan en la exportación y no reentrenan el sistema.
4. Para validar localmente, seguir la [guía del detector independiente](../../backend/coordinacion/README.md). Comparar por ambos GUID. Mantener los planos y resultados del proyecto fuera del repositorio público.

## Referencia de la última validación

En el ejemplo de cuatro planos se modelaron 1.334 elementos. Los motores coincidieron en los 655 pares sin conexión directa. La clasificación quedó en 38 conflictos probables, 200 falsos positivos probables y 417 pendientes. La coincidencia geométrica no acredita la intención constructiva.

De los 417 pendientes, 257 corresponden a losas, 28 a artefactos y 132 a otros encuentros. En losas, 202 dependen del espesor y la cota, 47 son descargas, cuatro son montantes y cuatro carecen de continuidad comprobada. **Comprobar espesores de losas** permite ensayar el espesor documentado manteniendo fija la cara superior. La simulación considera los solapes existentes y conserva el IFC original.

## Próximo trabajo

Priorizar la interpretación genérica de espesores, niveles y reservas a partir de detalles estructurales con correspondencia inequívoca de planta. Conservar la procedencia de cada cota y evitar inferir una abertura por el solo hecho de que pase una tubería. Verificar las cuatro bajantes que atraviesan envolventes de lavamanos. No fijar reglas por nombre de archivo, coordenada, handle o GUID del ejemplo.

La lectura eléctrica sigue pendiente de autorización. Cuando se retome, comparar por separado los dos originales con la interpretación de Muzubi y volver a mostrar la comparación antes de trabajar en la alineación.

El exportador y las redes están en `backend/agentes/src`. La detección y clasificación web están en `frontend/web/src/lib/solapes-3d.ts`, `clasificar-3d.ts` y `pasos-3d.ts`. Ejecutar `bun run test` y `bun run lint` desde cada módulo modificado y `bun run build` desde la web.

## Lectura de losas y fundaciones

El modelo usa alturas uniformes entre NPT compatibles y conserva el origen de las cotas. Las notas locales requieren cara identificable. Un detalle general externo solo se asigna si indica un piso numérico identificado de forma única. Se mantienen separados el piso y el cielo de la planta. Si dos fuentes para la misma losa discrepan se conserva la estimación de 150 mm.

La unidad escrita tiene prioridad. Sin unidad se suponen centímetros de 10 a 50 en losas y de 20 a 100 en fundaciones, incluidos los extremos. El panel y el IFC indican la incertidumbre. Una nota de fundación queda como evidencia independiente y no dimensiona una losa de entrepiso. Las reservas circulares o rectangulares explícitas se evalúan en ambas caras, sin perforar el sólido ni resolver automáticamente el par. La capa Pasos por sí sola no prueba una reserva.

La repetición local con los cuatro DWG mantuvo los 417 pendientes. La anotación de fundación no aporta el espesor del entrepiso. Se compararon los pares por GUID antes y después con el motor web y se reabrió el IFC con web-ifc.

## Revisión posterior de encuentros

Con la misma geometría, los 655 pares sin conexión directa pasan a 38 conflictos probables, 204 falsos positivos probables y 413 pendientes. Cuatro contactos de extremo entre muros perpendiculares de arquitectura y estructura tienen 0,0005 mm de solape dentro del umbral de revisión. No se eliminan del informe. Las cuatro bajantes en lavamanos pertenecen a los 38 conflictos probables.

En 18 derivaciones de tres vías la envolvente estimada es más estrecha que ambos tubos. Continúan pendientes. Revisar el radio limitado por la longitud de los tramos en redes-3d.ts antes de inferir un desvío. Los 202 casos sensibles al espesor de losa corresponden a las caras superiores del modelo en 0 y 2,46 m. Comprobar por separado las cotas de la red y los espesores asignados a cada planta.

## Accesorios sanitarios y cortes estructurales

En saneamiento el diámetro de la envolvente estimada no puede ser menor que el mayor tramo incidente. Cada boca recorta como máximo el 45 % de la longitud original del tramo. Si queda dentro del accesorio se indica en el criterio. Esta aproximación cilíndrica no reproduce la geometría de catálogo ni prueba la viabilidad del montaje.

El lector de cortes admite identificadores en la nota o en la capa, por ejemplo «Corte B-B losa cielo piso 3 NSL=3,00 m» y «Corte B-B losa cielo piso 3 NIL=2,82 m». También admite espesor directo. Exige piso inequívoco o planta tipo, y ambas cotas con unidades para calcular una diferencia. No combina cortes, caras ni niveles distintos, ni sustituye una cota estructural por NPT. No reconstruye secciones sin rótulos.

Validación local con cuatro DWG y el clasificador web. Se ampliaron 52 de 78 accesorios sanitarios. Se conservaron los 1.334 elementos y 1.031 enlaces de puertos, verificados al reabrir el IFC. Las coordenadas cambiaron y algunos GUID también. No comparar solo por GUID entre estas dos versiones. Los 680 pares sin conexión directa son 35 conflictos probables, 180 falsos positivos probables y 465 pendientes. Los 233 pares con conexión directa son solo los enlaces con solape geométrico. Los 18 casos de envolvente pequeña siguen como derivaciones para revisar. Hay 48 pares de accesorio sin unión y 220 sensibles al espesor. Las envolventes más grandes pueden generar solapes con piezas próximas. Contrastar con piezas de catálogo y cotas reales antes de cerrar casos.

## Espesor geométrico en elevaciones estructurales

El detector lee solo la extracción estructural con la escala del registro de planta. Busca caras horizontales de un mismo vano y comprueba que los dos soportes verticales unan los niveles consecutivos. Requiere dos vanos con repetición o tres bandas consecutivas en uno. Ignora cotas, refuerzo, cubiertas y fundaciones. Si las medidas repetidas difieren más de 2 mm, informa la discrepancia en vez de generalizar. La altura arquitectónica sirve de contraste, no determina el espesor.

La nota estructural local con unidad tiene prioridad. Una medición repetida prevalece sobre las unidades supuestas. Solo se aplica a entrepisos y al cielo de la planta tipo cuando representa pisos consecutivos. No se propaga a la base ni a una cubierta aislada. El IFC registra EspesorMedidoEnCorte y el criterio conserva documento, capa, identificadores y coordenadas de las caras. Requiere vistas ortogonales a escala de modelo y capas identificables. Secciones giradas, detalles ampliados o varias zonas deben verificarse.

Prueba local de cuatro DWG. Se midieron 140 mm en las dos losas de entrepiso. La base sigue en 150 mm estimados. El rótulo de fundación se mantiene separado. Se reabrió el IFC y se verificaron profundidades, 1.334 elementos y 1.031 conexiones. Se mantienen 35 conflictos probables, 180 falsos positivos probables y 465 pendientes. En los 102 solapes sensibles al espesor del entrepiso, el mínimo pasó de 25 a 15 mm.

## Agrupación de interferencias por nivel

GET /api/agentes/proyectos/:pid/patrones-3d.json acepta los mismos parámetros que solidos-3d.json. Reutiliza las funciones geométricas de frontend/web, por lo que deben instalarse también sus dependencias (make install). El límite de entrada es de 12 millones de caracteres de sólidos serializados.

La respuesta incluye resumen, patrones y pares con GUID, handles y niveles desde cero. Solo agrupa cruces abiertos con igual regla, estado, solape y geometría local de ambas piezas en versiones coincidentes, redondeando al milímetro. Excluye cruces entre niveles y firmas ambiguas repetidas dentro de una planta. El identificador del patrón depende de la firma, incluidas las versiones. Cada par conserva su estado.

Prueba local con arquitectura, estructura, agua y alcantarillado. De 913 pares, 500 abiertos dieron 38 grupos de dos y 424 individuales, para 462 casos de revisión. La interfaz sigue sin consumir esta ruta.
