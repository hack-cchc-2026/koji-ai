# Coordinación local de Muzubi

Ejecutar en un entorno Python aislado. La validación usó Python 3.12, IfcOpenShell 0.9.0.post1, manifold3d 4.0.0 y NumPy 2.5.5. El detector no depende del visor ni de servicios remotos.

```sh
python interferencias.py modelo.ifc pares.json
python informe.py pares.json revision.html
python informe.py pares.json clasificacion.html Muzubi-interferencias.json
python verificar_convexos.py modelo.ifc pares.json
python -m unittest discover
```

## Clasificación web

En el panel de agentes, abrir **Modelo 3D preliminar**, seleccionar cuatro versiones y pulsar **Revisar interferencias**. El navegador recibe los sólidos del exportador en `solidos-3d.json`, reconstruye las conexiones y aplica ejes separadores. El análisis web se limita a los perfiles de Muzubi. Los tubos se aproximan con polígonos y los encuentros muy pequeños pueden diferir de las mallas de IfcOpenShell. La tolerancia de clasificación de 1 mm sirve para priorizar la revisión. No representa una tolerancia de construcción. El valor `mm` es una medida geométrica de separación de los prismas en el eje de menor traslación, aproximada para perfiles triangulados.

Las reglas evalúan geometría, puertos, redes y tipo de pieza. Una abertura sin modelar, un diámetro estimado o una conexión plausible requieren juicio técnico. Las conexiones directas se conservan en su propia categoría. Los dictámenes manuales permanecen en memoria y se incluyen al exportar la revisión. No modifican las reglas. Para comparar motores usar el segundo comando de informe con el JSON exportado en la web y el IFC de la misma selección. El informe rechaza diferencias entre los conjuntos de pares sin conexión directa.

El primer comando procesa un IFC federado en coordenadas mundiales y metros. Enumera IfcElement, omite los elementos sustractivos como objetos independientes y deja sus huecos en la geometría. Exige GUID únicos. Devuelve código 2 si hay omisiones, errores de pares o ningún sólido evaluable. Revisar siempre el resumen y los errores.

Un barrido de cajas limita los pares que requieren operaciones booleanas de malla. Por defecto se registra todo volumen positivo. El parámetro opcional `--minimo-mm3` excluye volúmenes menores o iguales al umbral por región. Cada resultado identifica los GUID a y b y sus límites. El centro de la caja es una referencia de navegación y puede quedar fuera del sólido. El diccionario elementos permite resolver los GUID a sus referencias CAD. unidos señala puertos directamente conectados, sin descartar el par.

El verificador calcula los pares por ejes separadores y compara conjuntos de GUID con el JSON sin umbral. Se limita a sólidos convexos y prismas verticales simples de sección constante. Usa la misma triangulación de IfcOpenShell que el detector y una tolerancia lineal de 1e-8 m. La coincidencia evalúa los algoritmos sobre las mallas, sin certificar el levantamiento ni la intención de diseño.

El alcance comprende penetraciones volumétricas. Los contactos sin volumen, las holguras normativas y la accesibilidad de mantenimiento requieren otras reglas. Revisar especialmente las envolventes estimadas, las reservas de losas, los accesorios y las piezas conectadas antes de declarar un conflicto de obra.
