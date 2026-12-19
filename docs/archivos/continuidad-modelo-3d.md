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
