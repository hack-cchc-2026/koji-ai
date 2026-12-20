import { IFCANNOTATION, IFCBEAM, IFCBUILDINGSTOREY, IFCPIPESEGMENT, IFCSANITARYTERMINAL, IFCVALVE, IFCRELASSIGNSTOGROUP, IFCRELCONTAINEDINSPATIALSTRUCTURE, IFCSPACE, IFCWALL, type IfcAPI } from "web-ifc";

/**
 * Lo que el visor dibuja del IFC de una revisión (backend/agentes/src/ifc.ts), ya en ejes de
 * three: Y hacia arriba. Un punto IFC (x, y, z) queda en (x, z, -y); web-ifc ya entrega las
 * mallas así (en su `flatTransformation`).
 */
export interface ModeloIfc {
  /** Un sólido por recinto (IfcSpace). */
  recintos: Malla[];
  /** Un sólido por muro (IfcWall). */
  muros: Pieza[];
  /** Vigas (IfcBeam) y tramos de tubería (IfcPipeSegment) del modelo 3D del proyecto. */
  vigas: Pieza[];
  tuberias: Pieza[];
  aparatos: Pieza[];
  /** Pisos del modelo (IfcBuildingStorey), de abajo hacia arriba. */
  pisos: string[];
  /** Trazos CAD de referencia (IfcAnnotation con curvas). */
  trazos: [number, number, number][][];
  capas: string[];
  /** Dónde va cada observación, por su id (IfcAnnotation sin geometría, "id título"). */
  pines: Map<string, [number, number, number]>;
}

type Malla = { posiciones: Float32Array; indices: Uint32Array; matriz: number[] };
/** Un elemento del modelo con su identidad: GUID, capa CAD de origen, piso, grupo (archivo) y color IFC. */
export type Pieza = Malla & { guid: string; capa: string; handle: string; piso: string; grupo: string; color: [number, number, number] | null };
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

    // Piso y grupo (archivo de origen) de cada elemento, por sus relaciones.
    const pisoDe = new Map<number, string>();
    const pisos: { nombre: string; z: number }[] = [];
    const rels = api.GetLineIDsWithType(id, IFCRELCONTAINEDINSPATIALSTRUCTURE);
    for (let i = 0; i < rels.size(); i++) {
      const r = api.GetLine(id, rels.get(i), false);
      const contenedor = api.GetLine(id, r.RelatingStructure.value, true);
      if (contenedor.type !== IFCBUILDINGSTOREY) continue;
      const nombre = String(contenedor.Name?.value ?? `Piso ${pisos.length + 1}`);
      if (!pisos.some((p) => p.nombre === nombre)) pisos.push({ nombre, z: ubicacion(contenedor.ObjectPlacement)[2] });
      for (const e of r.RelatedElements ?? []) pisoDe.set(e.value, nombre);
    }
    pisos.sort((a, b) => a.z - b.z);
    const grupoDe = new Map<number, string>();
    const asig = api.GetLineIDsWithType(id, IFCRELASSIGNSTOGROUP);
    for (let i = 0; i < asig.size(); i++) {
      const r = api.GetLine(id, asig.get(i), false);
      const g = api.GetLine(id, r.RelatingGroup.value, false);
      for (const e of r.RelatedObjects ?? []) grupoDe.set(e.value, String(g.Name?.value ?? ""));
    }
    // Sólidos con identidad: el nombre del exportador es "CAPA / handle".
    const piezas = (tipo: number) => {
      const salida: Pieza[] = [];
      api.StreamAllMeshesWithTypes(id, [tipo], (m) => {
        const linea = api.GetLine(id, m.expressID, false);
        const [capa = "", handle = String(linea.Tag?.value ?? "")] = String(linea.Name?.value ?? "").split(" / ");
        for (let i = 0; i < m.geometries.size(); i++) {
          const g = m.geometries.get(i);
          const geo = api.GetGeometry(id, g.geometryExpressID);
          const v = api.GetVertexArray(geo.GetVertexData(), geo.GetVertexDataSize());
          const posiciones = new Float32Array(v.length / 2);
          for (let k = 0, j = 0; k < v.length; k += 6) posiciones.set([v[k], v[k + 1], v[k + 2]], (j += 3) - 3);
          const indices = api.GetIndexArray(geo.GetIndexData(), geo.GetIndexDataSize()).slice();
          const c = g.color;
          salida.push({
            posiciones, indices, matriz: [...g.flatTransformation],
            guid: String(linea.GlobalId?.value ?? ""), capa, handle,
            piso: pisoDe.get(m.expressID) ?? "", grupo: grupoDe.get(m.expressID) ?? "",
            // web-ifc entrega gris (0,8) cuando no hay estilo: eso se trata como sin color.
            color: c && !(c.x === c.y && c.y === c.z) ? [c.x, c.y, c.z] : null,
          });
          geo.delete();
        }
      });
      return salida;
    };
    const muros = piezas(IFCWALL);
    const vigas = piezas(IFCBEAM);
    const tuberias = piezas(IFCPIPESEGMENT);
    const aparatos = [...piezas(IFCSANITARYTERMINAL), ...piezas(IFCVALVE)];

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
    return { recintos, muros, vigas, tuberias, aparatos, pisos: pisos.map((p) => p.nombre), trazos, pines, capas };
  } finally {
    api.CloseModel(id);
  }
}
