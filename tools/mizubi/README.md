# Mizubi · De canalizaciones DWG a sólidos para Revit

Para ver el resultado, descarga [Mizubi-Revit-2x3.ifc](ejemplo/Mizubi-Revit-2x3.ifc) y ábrelo en Revit con **File → Open → IFC**. Activa la vista 3D y ajusta el zoom. La captura de Revit 2027 mostró el trazado en esta versión. Los objetos son genéricos, no familias MEP nativas. Todos los ejes están en el mismo plano.

![Detalle y extensión del trazado de referencia](ejemplo/Mizubi-Planta.png)

También están disponibles el [IFC4 con IfcCableCarrierSegment](ejemplo/Mizubi-Electrico-3D.ifc) y el [DXF auxiliar en mm](ejemplo/Mizubi-Electrico-mm.dxf). Para IFC4 Revit advirtió compatibilidad parcial al abrir y recomendó **Link IFC**. El DXF procede de la fase 2D, tiene otro origen y no incluye todas las curvas. No superponerlo directamente.

## Obtener una copia independiente

Desde una carpeta donde no exista el destino, con acceso al repositorio, ejecutar

~~~sh
git clone --single-branch --branch local/mizubi-coordinacion https://github.com/hack-cchc-2026/koji-ai.git koji-mizubi
cd koji-mizubi/tools/mizubi
~~~

## Qué se implementó

1. El cambio 18080d5 en [el exportador del servicio](../../backend/agentes/src/ifc.ts) filtra recintos por nombre, disciplina, capa y contorno. Se descartan candidatos con menos de 0,25 m² o caja menor de 0,20 m en algún eje. Son heurísticas del piloto. Se rechazan unidades desconocidas y se mantienen observaciones y referencias eléctricas. Hay [pruebas de regresión](../../backend/agentes/test/ifc.test.ts).
2. El prototipo 3D de esta carpeta se ejecuta aparte. No está desplegado ni conectado al botón de exportación. El IFC inicial contenía 106 espacios y 99 áreas declaradas en cero. El prototipo parte del DWG y exporta solo canalizaciones, sin espacios ni las observaciones de la revisión inicial.
3. [generar.ts](generar.ts) usa LibreDWG y extraerPlano. Selecciona capas por nombre, toma líneas, arcos y polilíneas abiertas y omite contornos cerrados. Aproxima arcos con cuerdas, descarta segmentos menores de 3 mm y elimina duplicados incluso invertidos. Agrupa extrusiones circulares por entidad CAD y conserva el identificador de origen. Usa [base.step](base.step) para el contexto, el edificio y el nivel. La variante IFC2X3 adapta el encabezado, los perfiles y el historial de propiedad y usa IfcBuildingElementProxy. La conversión está limitada a esta plantilla.
4. [validar.ts](validar.ts) comprueba el esquema, la ausencia de IfcSpace y la generación de 658 elementos con 2576 mallas no vacías por archivo mediante Web-IFC. No valida cumplimiento normativo, conectividad, exactitud constructiva ni todos los requisitos del esquema.

## Reproducir con Bun

Probado con Bun 1.5.0. Desde tools/mizubi, para validar los ejemplos sin DWG, ejecutar

~~~sh
bun install --frozen-lockfile --ignore-scripts
bun validar.ts
~~~

Para regenerar ambos IFC, desde la misma carpeta, usar el DWG original autorizado, que no se incluye en Git. Sustituir la ruta del último comando.

~~~sh
cd ../../backend/files
bun install --frozen-lockfile --ignore-scripts
bun scripts/preparar-libredwg.mjs
cd ../agentes
bun install --frozen-lockfile --ignore-scripts
bun node_modules/typescript/bin/tsc --noEmit
bun node_modules/vitest/vitest.mjs run
cd ../../tools/mizubi
bun generar.ts "/ruta/ELECTRICO Canalizacion Dpto.dwg"
~~~

Los resultados se escriben en salida/ después de verificar ambas mallas de conjunto. Las fechas pueden cambiar. El DXF y la imagen son referencias estáticas. LibreDWG emitió el aviso «Open dwg file with error code: 4» durante la extracción. Se recuperó geometría, pero la cobertura completa sigue pendiente de contraste con CAD.

## Supuestos que deben revisarse antes de coordinar

- La hoja declara mm. Por extensión y radios se interpretó una unidad como un metro. Se sumaron 1051 a X y 377 a Y para acercar el trazado al origen. Las vistas permanecen en posición de lámina, con grupos alejados. No hay alineación entre pisos o disciplinas.
- Se usó diámetro exterior provisional de 20 mm y eje a 2,50 m. Hay notas de 16 y 20 mm sin asignar por circuito. Las curvas representan envolventes sólidas sin bajadas, accesorios ni espesor de pared. Pueden quedar símbolos o líneas esquemáticas.
- El script verifica la huella SHA-256 del original. Para generalizarlo hay que parametrizar la escala, el origen, las plantas, las capas y las cotas y establecer pruebas para cada caso. No usar esta maqueta para obra ni afirmar interferencias confirmadas.
- El [catálogo interactivo](Mizubi-reglas.html) y el [JSON](Mizubi-reglas.json) proponen 30 reglas para 15 pares. Descargar el HTML y abrirlo localmente. Las reglas aún no se ejecutan en el motor de detección.
