# Revisión de dos planos

En el proyecto selecciona el plano principal y, en «Comparar con otro plano», un segundo documento listo del mismo proyecto. La primera versión fija el sistema de coordenadas, la referencia de las decisiones y el IFC de observaciones. El IFC de revisión agrupa por archivo los trazos de las dos plantas alineadas y conserva sus capas e identificadores CAD.

La API acepta el cuerpo anterior con `version_id` o `version_ids: [principal, segundo]`. Los identificadores de ambas versiones se conservan en la revisión. El historial de D1 sigue indexado por la versión principal. «Datos» permite anticipar la lectura individual. El informe terminado muestra el material de plano guardado por rol. Las consultas adicionales aparecen en la conversación.

La comparación busca niveles rotulados por piso y desniveles relativos de tramos con pendiente y longitud. Para cruzar trazos sanitarios con muros se contrastan segmentos comunes, ejes y geometría de bloques insertados. El registro automático exige seis puntos coincidentes y descarta empates. Solo prueba traslaciones y escalas decimales. Las plantas repetidas, símbolos, líneas de anotación y escalas incorrectas requieren revisión. La lista está limitada a 18 cruces por base y el texto de coordinación a 4000 caracteres.

Para alinear manualmente, indica dos puntos homólogos en cada plano en sus unidades de dibujo. Por ejemplo, `0 0 100 0 10 20 10 21` hace corresponder (0,0) con (10,20) y (100,0) con (10,21). El campo opcional `puntos` de la API recibe esos ocho números. El orden de los puntos debe coincidir.

Un cruce XY es un candidato. Antes de confirmar una colisión física hay que verificar cotas absolutas, diámetros, espesores, pasadas y fundaciones. Si no hay referencias suficientes, la ausencia de candidatos no acredita que el proyecto esté libre de conflictos.

## Despliegue del lector

El pipeline de main construye la imagen con Docker al desplegar el Worker de archivos. Requiere Cloudflare Containers habilitado, permisos para publicar imágenes y administrar contenedores y Durable Objects. El lector usa una instancia basic de 1 GiB con apagado tras 120 segundos de inactividad. Sin acceso público ni salida a Internet, recibe los bytes desde la cola y devuelve la extracción. La aplicación conserva los originales en R2. El extractor omite el contenido binario OLE y el espacio papel. Se mantiene el límite de 15 MiB por plano. Los archivos en estado Error requieren reprocesamiento después del despliegue.

Para desarrollo con el binding CAD se necesita Docker. Para probar solo el procesador con los dos DWG originales, desde backend/files y con Node 24 y Bun instalados:

```sh
bun install --frozen-lockfile
bun build scripts/probar-coordinacion.ts --target=node --outfile=.wrangler/prueba.mjs
node --max-old-space-size=480 .wrangler/prueba.mjs ARQUITECTURA.dwg ALCANTARILLADO.dwg
```

La prueba compara cotas, identifica los dos handles de la logia y comprueba el material sanitario. No invoca al LLM ni escribe en producción. Para validar el arranque de la imagen en una máquina con Docker:

```sh
docker build -t muzubi-cad .
docker run --rm --memory=1g -p 127.0.0.1:8080:8080 muzubi-cad
```

El endpoint interno GET /health responde 204. POST /dwg y POST /dxf reciben el archivo binario directamente.

## IFC del proyecto sin revisión

En el panel de revisiones elige la arquitectura como principal, confirma la unidad real y pulsa «Descargar IFC del proyecto sin revisión». La ruta GET `/api/agentes/proyectos/:pid/proyecto.ifc?principal=:vid&unidad=cm` usa la última versión de cada plano y exige que todas estén listas. No llama a los especialistas ni detecta interferencias. Para giro o ajuste manual usa «Ajustar planos del IFC del proyecto» o el parámetro `anclas.<vid>` con ocho números separados por espacios en el orden descrito arriba.

Cada IfcGroup reúne una referencia por archivo y su geometría alineada cuando existe. Las láminas de presentación están reducidas a un máximo de 40 m por lado y no sirven para medir. Koji_Vista guarda el origen, factor y desplazamiento. La vista común usa metros según la unidad del principal. Si varias bases caen sobre la misma planta, se compara su geometría relativa con otras bases ya ubicadas. Se exigen al menos 30 líneas distintas y un 95 % de coincidencia sobre el conjunto menor con un destino único. Sin evidencia suficiente la lámina queda separada.

Son trazos extraídos en XY, con arcos y círculos aproximados mediante 16 segmentos. No se reproducen textos, estilos de ploteo ni entidades no extraídas. La planta superpuesta filtra capas técnicas. Hace falta validar niveles, unidades y referencias antes de usar las medidas.
