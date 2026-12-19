# Coordinación XY del IFC de proyecto

Selecciona como principal el plano que define el sistema de coordenadas. La descarga de proyecto conserva una lámina por documento y añade vistas alineadas cuando existe evidencia suficiente. Las láminas se reducen para presentación. Las medidas de obra corresponden a las vistas alineadas. Todo el dibujo es 2D.

## Cómo decide Muzubi

La unidad seleccionada manualmente tiene prioridad. En automático, para bases declaradas en mm, cm o m, se buscan arcos de apertura de 60 a 120 grados en capas de puertas. Se requieren al menos seis centros distintos y un 90 % de radios entre 0,55 y 1,35 m para una misma unidad candidata. Sin consenso se conserva la declaración. Es una estimación para edificación que conviene contrastar con una cota conocida, especialmente en detalles dibujados a otra escala o puertas de tamaños excepcionales.

Las retículas se comparan por posiciones de ejes perpendiculares dentro de cada vista. El ángulo se mide sin redondear sobre el eje más largo de la familia. Si falta un extremo, la dirección que conserva su extensión aporta la escala y se prueban ambos extremos de la otra. Si faltan extremos en ambas direcciones el ajuste puede quedar sin resolver.

Se exigen al menos tres ejes y un 75 % de cobertura por dirección, además de tres correspondencias de muros. Las alternativas con diferencia de puntuación de hasta 0,015 para un mismo origen o destino se descartan. Las vistas ajustadas por retícula incluyen los ejes para medirlos. Se excluyen marcos cuyos lados quedan fuera de la ventana, conservándolos en la lámina.

Cuando no hay retículas comparables se pueden emplear muros, ejes o bloques compartidos. Los patrones de bloques repetidos requieren un destino inequívoco. Si falta evidencia, se mantiene la referencia independiente. Para corregir una vista se pueden indicar dos puntos homólogos distintos en el mismo orden.

Cada IfcGroup contiene el conjunto de propiedades Muzubi_Coordinacion con AlineacionXY, UnidadBaseDeclarada, UnidadBaseAplicada y CriterioUnidad. La escala relativa convierte coordenadas del documento a unidades de la base. La unidad automática descrita aquí se aplica a la descarga del proyecto.

## Plantas repetidas

El extractor conserva el nombre de cada inserción y expande hasta 4096 piezas por bloque con un máximo global de 100 000. Los documentos ya procesados requieren una nueva extracción para recuperar bloques descartados. En cada plano se evalúan hasta doce bloques grandes, excluyendo capas de formato y simbología.

Cuando varias vistas compiten por un destino, Muzubi busca el nivel en el nombre del bloque o en el rótulo próximo a su borde inferior. Una referencia ya registrada de otra disciplina puede delimitar la búsqueda si identifica un destino único para ese nivel. La posición se recalcula contra los muros de la base. Se exigen al menos doce puntos, distribución en ambas direcciones de al menos el 30 % de la ventana, la misma escala y márgenes compatibles dentro del 5 %. Un piso sin correspondencia conserva su dibujo en la lámina. Si no se identifica el nivel, sigue disponible el reconocimiento por geometría de bloques.

Los rótulos de vistas sin escala se indican en la referencia cuando no se confirma un ajuste. Un esquema no aporta por sí solo una posición métrica.

## Comprobación

Ejecuta `bun run test` y `bun run lint` en `backend/agentes`. Las pruebas incluyen escalas, giros, ejes interiores y exteriores ausentes, longitudes desiguales, plantas duplicadas, marcos, unidades contradictorias y propiedades del IFC.

En la comprobación local de seis DWG se usó arquitectura v2 como base sin unidad manual. Los 29 radios respaldaron centímetros. La estructura compartió ocho ejes verticales y doce horizontales con arquitectura, con desviación máxima de 2,634 mm. Tras repetir la extracción se verificaron en web-ifc cinco documentos con vistas alineadas. Canalización aportó 1160 curvas en dos plantas, con 30 y 37 puntos coincidentes. El último piso y empalme quedaron sin ajuste. No se ejecutó detección de interferencias sobre estos documentos.
