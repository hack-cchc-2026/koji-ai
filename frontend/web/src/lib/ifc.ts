import { IFCANNOTATION, IFCSPACE, IFCWALL, type IfcAPI } from "web-ifc";

/**
 * Lo que el visor dibuja del IFC de una revisión (backend/agentes/src/ifc.ts), ya en ejes de
 * three: Y hacia arriba. Un punto IFC (x, y, z) queda en (x, z, -y); web-ifc ya entrega las
 * mallas así (en su `flatTransformation`).
 */
export interface ModeloIfc {
  /** Un sólido por recinto (IfcSpace). */
  recintos: Malla[];
  /** Un sólido por muro de estructura (IfcWall). */
  muros: Malla[];
  /** Trazos CAD de referencia (IfcAnnotation con curvas). */
  trazos: [number, number, number][][];
  capas: string[];
  /** Dónde va cada observación, por su id (IfcAnnotation sin geometría, "id título"). */
  pines: Map<string, [number, number, number]>;
}

type Malla = { posiciones: Float32Array; indices: Uint32Array; matriz: number[] };
type Punto = [number, number, number];
type Valor = { value: number };
interface Colocacion {
  PlacementRelTo?: Colocacion | null;
  RelativePlacement?: { Location?: { Coordinates?: Valor[] } };
}
const aThree = ([x, y, z]: number[]): Punto => [x, z ?? 0, -y];

/** Suma la cadena de IfcLocalPlacement. El exportador solo traslada, nunca rota. */
function ubicacion(colocacion: Colocacion | null | undefined): Punto {
  const s: Punto = [0, 0, 0];
  for (let l = colocacion; l; l = l.PlacementRelTo) {
    (l.RelativePlacement?.Location?.Coordinates ?? []).forEach((c, i) => (s[i] += c.value));
  }
  return s;
}

/** Lee un IFC con una IfcAPI ya inicializada. */
export function leerModelo(api: IfcAPI, datos: Uint8Array): ModeloIfc {
  const id = api.OpenModel(datos);
  try {
    // StreamAllMeshes omite IfcSpace: hay que pedirlo. Los muros se piden aparte para pintarlos distinto.
    const mallas = (tipo: number) => {
      const salida: Malla[] = [];
      api.StreamAllMeshesWithTypes(id, [tipo], (m) => {
        for (let i = 0; i < m.geometries.size(); i++) {
          const g = m.geometries.get(i);
          const geo = api.GetGeometry(id, g.geometryExpressID);
          const v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize()); // x y z nx ny nz
          const posiciones = new Float32Array(v.length / 2);
          for (let k = 0, j = 0; k < v.length; k += 6) posiciones.set([v[k], v[k + 1], v[k + 2]], (j += 3) - 3);
          const indices = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize()).slice();
          salida.push({ posiciones, indices, matriz: [...g.flatTransformation] });
          geo.delete();
        }
      });
      return salida;
    };
    const recintos = mallas(IFCSPACE);
    const muros = mallas(IFCWALL);

    const capas: string[] = [];
    const trazos: ModeloIfc["trazos"] = [];
    const pines: ModeloIfc["pines"] = new Map();
    const anotaciones = api.GetLineIDsWithType(id, IFCANNOTATION);
    for (let i = 0; i < anotaciones.size(); i++) {
      const a = api.GetLine(id, anotaciones.get(i), true);
      const [ox, oy, oz] = ubicacion(a.ObjectPlacement);
      if (a.Representation) {
        for (const rep of a.Representation.Representations ?? [])
          for (const item of rep.Items ?? [])
            if (item.Points) {
              capas.push(String(a.Name?.value ?? ""));
              trazos.push(
                ((item.Points.CoordList as Valor[][] | undefined) ?? (item.Points as { Coordinates: Valor[] }[]).map(p => p.Coordinates)).map((coords) => {
                  const [x, y, z = 0] = coords.map((c) => c.value);
                  return aThree([x + ox, y + oy, z + oz]);
                }),
              );
            }
      } else {
        const obs = String(a.Name?.value ?? "").split(" ")[0];
        if (obs) pines.set(obs, aThree([ox, oy, oz]));
      }
    }
    return { recintos, muros, trazos, pines, capas };
  } finally {
    api.CloseModel(id);
  }
}
