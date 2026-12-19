# Modelo 3D preliminar en IFC4

La web ofrece una descarga independiente del IFC de referencias 2D. En **Revisión con agentes → Modelo 3D preliminar · IFC4**, selecciona una versión lista por disciplina, comprueba la unidad de arquitectura y, si corresponde, indica la altura entre pisos en metros. Los nombres ayudan a sugerir opciones. La selección explícita determina las versiones utilizadas.

## Integración con el visor

`GET /api/agentes/proyectos/{pid}/modelo-3d.ifc?arquitectura={vid}&estructura={vid}&agua={vid}&alcantarillado={vid}`

Los cuatro valores son identificadores de las últimas versiones del proyecto. Parámetros opcionales: `unidad` (mm, cm, m), `altura` (de 2 a 6 m) y `anclas.{vid}` (ocho coordenadas separadas por espacios, dos puntos por plano, primero arquitectura). La descarga responde con STEP IFC4 y las validaciones devuelven JSON con `error`. No crea revisiones ni usa LLM. Solo se leen las cuatro versiones seleccionadas, con una segunda lectura para resolver bases ambiguas cuando hace falta.

```mermaid
flowchart LR
  CAD[4 extracciones CAD] --> XY[Registro XY]
  XY --> Nivel[Plantas compatibles]
  Nivel --> Perfil[Perfiles y extrusiones]
  Perfil --> IFC[IFC4 en metros]
  IFC --> Visor[Visor o descarga]
```

- El eje vertical del IFC es Z. Aplica una vez las transformaciones de ubicación y las que haga el lector para su sistema de ejes.
- Filtra por `IfcBuildingStorey` y por `IfcGroup` mediante `IfcRelAssignsToGroup`. Los grupos corresponden a archivos. Las piezas son `IfcWall`, `IfcBeam` e `IfcPipeSegment` con representación Body/SweptSolid. Los colores distinguen arquitectura, estructura, agua fría, agua caliente y saneamiento. Utiliza la capa y la procedencia para clasificar las redes.
- Cada pieza posee `Muzubi_OrigenCAD` con archivo, versión, capa, handle de referencia, criterio, ancho o diámetro, y cota local. El identificador de producto distingue tramos que comparten handle. El proyecto contiene `Muzubi_ModeloPreliminar` con las hipótesis de unidad y altura.

## Qué se puede inferir

Se admite una vista o una planta base y una tipo con extensión equivalente y suficientes muros comunes tras centrar cada planta por la esquina inferior izquierda de sus muros. No se replica la planta tipo por cada piso. Una vista estructural se conserva solo en el nivel donde se registró. Se rechazan vistas ambiguas, versiones duplicadas y documentos sin sólidos reconocidos.

La unidad sigue el criterio de [coordinación XY](coordinacion-ifc.md). Se asume una altura uniforme, a partir de rótulos de nivel de piso terminado (NPT) con primer piso a cero. Si faltan cotas coherentes se aplican 2,60 m. La entrada manual prevalece.

Se estiman espesores de caras ortogonales paralelas y se prioriza estructura al conciliar tramos superpuestos. Para trazos simples se usan 12 cm de muro, 8 cm de tabique y 20 cm de ancho de viga. El canto de viga se estima en 35 cm. Las redes representan recorridos en planta, con diámetros de referencia de 25 mm para agua y 110 mm para desagüe. Las cotas locales son +0,40 m para agua fría, +0,55 m para caliente y -0,18 m para desagüe. El modelo no resuelve pendientes, montantes, accesorios, losas, vanos detallados ni conexiones hidráulicas. No usar para ejecución, cubicación ni validación de interferencias sin comprobar las medidas.

La exportación admite hasta 12 ajustes por pasada y plano, 10 000 segmentos y 5000 sólidos, con topes de comparaciones geométricas. No requiere recursos nuevos, secretos ni cambios de infraestructura.

## Prueba local

Ejecuta `bun run test` y `bun run lint` en backend/agentes y frontend/web. En la prueba de cuatro DWG, la respuesta local se reabrió en IfcOpenShell y web-ifc con dos niveles a 0 y 2,46 m, cuatro grupos, 265 muros, 19 vigas y 337 tramos de tubería. Los recuentos dependen de las extracciones.
