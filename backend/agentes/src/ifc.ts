// Salida de la revisión en IFC4 (STEP, ISO 10303-21), escrito a mano: IfcOpenShell no corre en un
// Worker. Se abre en Bonsai (Blender), IfcClash, BIMcollab Zoom, Solibri o cualquier visor IFC4.
//
// Contenido:
// - IfcProject > IfcSite > IfcBuilding > IfcBuildingStorey.
// - Un IfcSpace por recinto del plano, extruido 2,5 m desde su contorno (polilínea cerrada).
// - Una IfcAnnotation por observación, ubicada en su recinto o coordenadas, con el Pset
//   "Koji_Observacion" (disciplina, severidad, norma, respuestas de los demás).
// - Un IfcGroup por disciplina con sus observaciones (para filtrar en el visor).
// Las coordenadas van en metros y trasladadas a la esquina del plano.
import { DEF_ROL, ROLES } from "./config";
import { aMetros } from "./expediente";
import type { Observacion, PlanoExtraccion, Revision } from "./tipos";

const ALTURA_PISO = 2.5;

/** GlobalId de IFC: 128 bits en 22 caracteres. Determinista a partir de una semilla. */
export function guidIfc(semilla: string): string {
  const A = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_$";
  let n = 0n;
  for (let k = 0; k < 4; k++) {
    let h = 0x811c9dc5 ^ (k * 0x9e3779b9);
    for (let i = 0; i < semilla.length; i++) h = Math.imul(h ^ semilla.charCodeAt(i), 0x01000193) >>> 0;
    n = (n << 32n) | BigInt(h >>> 0);
  }
  let s = "";
  for (let i = 21; i >= 0; i--) s += A[Number((n >> BigInt(6 * i)) & 63n)];
  return s;
}

/** Texto STEP: comillas dobladas, barra invertida escapada y lo no ASCII como \X2\hhhh\X0\. */
export function texto(s: string | null | undefined): string {
  if (s == null) return "$";
  let r = "";
  for (const ch of s.replace(/\\/g, "\\\\").replace(/'/g, "''")) {
    const c = ch.codePointAt(0)!;
    if (c >= 0x20 && c < 0x7f) r += ch;
    else if (c < 0x20) r += " ";
    else if (c <= 0xffff) r += `\\X2\\${c.toString(16).toUpperCase().padStart(4, "0")}\\X0\\`;
    else r += `\\X4\\${c.toString(16).toUpperCase().padStart(8, "0")}\\X0\\`;
  }
  return `'${r}'`;
}

const num = (v: number) => {
  const s = (Math.round(v * 1e6) / 1e6).toString();
  return /[.eE]/.test(s) ? s.replace(/e/, "E") : `${s}.`;
};

class Escritor {
  lineas: string[] = [];
  agregar(entidad: string): string {
    this.lineas.push(`#${this.lineas.length + 1}=${entidad};`);
    return `#${this.lineas.length}`;
  }
}

/** Contorno de un recinto: la polilínea cerrada de su capa con el mismo área y centro. */
function contornoDe(x: PlanoExtraccion, r: PlanoExtraccion["recintos"][number]): [number, number][] | null {
  for (const e of x.entidades) {
    if (e.c !== r.capa || e.geo?.k !== "p" || !e.geo.cerrada || e.geo.p.length < 6) continue;
    const pts: [number, number][] = [];
    for (let i = 0; i + 1 < e.geo.p.length; i += 2) pts.push([e.geo.p[i], e.geo.p[i + 1]]);
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[(i + 1) % pts.length];
      const k = x0 * y1 - x1 * y0;
      a += k; cx += (x0 + x1) * k; cy += (y0 + y1) * k;
    }
    if (!a) continue;
    cx /= 3 * a; cy /= 3 * a; a = Math.abs(a / 2);
    const tol = Math.sqrt(r.area) * 0.02 + 1e-9;
    if (Math.abs(a - r.area) <= r.area * 0.01 && Math.hypot(cx - r.centro[0], cy - r.centro[1]) <= tol) return pts;
  }
  return null;
}

export function generarIfc(rev: Revision, x: PlanoExtraccion, proyecto: string): string {
  const f = aMetros(x.unidades) ?? 1;
  const [ox, oy] = x.limites ? [x.limites[0], x.limites[1]] : [0, 0];
  const m = (px: number, py: number): [number, number] => [(px - ox) * f, (py - oy) * f];
  const w = new Escritor();
  const g = (s: string) => texto(guidIfc(`${rev.id}/${s}`));

  // Unidades y contexto geométrico
  const unidades = w.agregar(
    `IFCUNITASSIGNMENT((${[
      w.agregar("IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.)"),
      w.agregar("IFCSIUNIT(*,.AREAUNIT.,$,.SQUARE_METRE.)"),
      w.agregar("IFCSIUNIT(*,.VOLUMEUNIT.,$,.CUBIC_METRE.)"),
      w.agregar("IFCSIUNIT(*,.PLANEANGLEUNIT.,$,.RADIAN.)"),
    ].join(",")}))`,
  );
  const origen = w.agregar("IFCCARTESIANPOINT((0.,0.,0.))");
  const ejeZ = w.agregar("IFCDIRECTION((0.,0.,1.))");
  const ejeX = w.agregar("IFCDIRECTION((1.,0.,0.))");
  const ubicacionBase = w.agregar(`IFCAXIS2PLACEMENT3D(${origen},${ejeZ},${ejeX})`);
  const contexto = w.agregar(`IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,${ubicacionBase},$)`);
  const cuerpo = w.agregar(`IFCGEOMETRICREPRESENTATIONSUBCONTEXT('Body','Model',*,*,*,*,${contexto},$,.MODEL_VIEW.,$)`);

  const proy = w.agregar(`IFCPROJECT(${g("proyecto")},$,${texto(proyecto)},${texto(`Revisión Koji ${rev.id}`)},$,$,$,(${contexto}),${unidades})`);
  const colocar = (rel: string | null, px = 0, py = 0, pz = 0) => {
    const p = px || py || pz ? w.agregar(`IFCCARTESIANPOINT((${num(px)},${num(py)},${num(pz)}))`) : origen;
    return w.agregar(`IFCLOCALPLACEMENT(${rel ?? "$"},${w.agregar(`IFCAXIS2PLACEMENT3D(${p},$,$)`)})`);
  };
  const lSitio = colocar(null);
  const sitio = w.agregar(`IFCSITE(${g("sitio")},$,'Sitio',$,$,${lSitio},$,$,.ELEMENT.,$,$,$,$,$)`);
  const lEdificio = colocar(lSitio);
  const edificio = w.agregar(`IFCBUILDING(${g("edificio")},$,${texto(proyecto)},$,$,${lEdificio},$,$,.ELEMENT.,$,$,$)`);
  const lPiso = colocar(lEdificio);
  const piso = w.agregar(`IFCBUILDINGSTOREY(${g("piso")},$,${texto(rev.plano || "Planta")},$,$,${lPiso},$,$,.ELEMENT.,0.)`);
  w.agregar(`IFCRELAGGREGATES(${g("r-proy")},$,$,$,${proy},(${sitio}))`);
  w.agregar(`IFCRELAGGREGATES(${g("r-sitio")},$,$,$,${sitio},(${edificio}))`);
  w.agregar(`IFCRELAGGREGATES(${g("r-edif")},$,$,$,${edificio},(${piso}))`);

  const pset = (clave: string, nombre: string, objetos: string[], props: [string, string][]) => {
    const ps = props.map(([n, v]) => w.agregar(`IFCPROPERTYSINGLEVALUE(${texto(n)},$,${v},$)`));
    const set = w.agregar(`IFCPROPERTYSET(${g(`ps-${clave}`)},$,${texto(nombre)},$,(${ps.join(",")}))`);
    w.agregar(`IFCRELDEFINESBYPROPERTIES(${g(`rp-${clave}`)},$,$,$,(${objetos.join(",")}),${set})`);
  };
  const etiqueta = (s: string) => `IFCLABEL(${texto(s.slice(0, 255))})`;
  const textoLargo = (s: string) => `IFCTEXT(${texto(s)})`;

  // Recintos
  const espacios: string[] = [];
  x.recintos.forEach((r, i) => {
    const nombre = r.etiqueta ?? `Recinto ${i + 1}`;
    const uso = x.ia?.recintos.find((u) => u.etiqueta === r.etiqueta)?.uso ?? null;
    const pts = contornoDe(x, r);
    let rep = "$";
    if (pts) {
      const ptsIfc = pts.map(([px, py]) => w.agregar(`IFCCARTESIANPOINT((${num(m(px, py)[0])},${num(m(px, py)[1])}))`));
      const poli = w.agregar(`IFCPOLYLINE((${[...ptsIfc, ptsIfc[0]].join(",")}))`);
      const perfil = w.agregar(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,${texto(nombre)},${poli})`);
      const solido = w.agregar(`IFCEXTRUDEDAREASOLID(${perfil},${ubicacionBase},${ejeZ},${num(ALTURA_PISO)})`);
      const forma = w.agregar(`IFCSHAPEREPRESENTATION(${cuerpo},'Body','SweptSolid',(${solido}))`);
      rep = w.agregar(`IFCPRODUCTDEFINITIONSHAPE($,$,(${forma}))`);
    }
    const esp = w.agregar(`IFCSPACE(${g(`esp-${i}`)},$,${texto(nombre)},${texto(uso)},$,${colocar(lPiso)},${rep},${texto(nombre)},.ELEMENT.,.INTERNAL.,$)`);
    espacios.push(esp);
    pset(`esp-${i}`, "Koji_Recinto", [esp], [
      ["Area", `IFCAREAMEASURE(${num(r.area * f * f)})`],
      ["Capa", etiqueta(r.capa)],
      ...(uso ? ([["Uso", etiqueta(uso)]] as [string, string][]) : []),
    ]);
  });
  if (espacios.length) w.agregar(`IFCRELAGGREGATES(${g("r-espacios")},$,$,$,${piso},(${espacios.join(",")}))`);

  // Observaciones
  const anotaciones = new Map<string, string>();
  rev.observaciones.forEach((o) => {
    const [px, py] = posicion(o, x);
    const an = w.agregar(
      `IFCANNOTATION(${g(`obs-${o.id}`)},$,${texto(`${o.id} ${o.titulo}`)},${texto(o.detalle)},${texto(`Observación ${DEF_ROL[o.rol].nombre}`)},${colocar(lPiso, ...m(px, py), ALTURA_PISO)},$)`,
    );
    anotaciones.set(o.id, an);
    pset(`obs-${o.id}`, "Koji_Observacion", [an], [
      ["Id", etiqueta(o.id)],
      ["Disciplina", etiqueta(DEF_ROL[o.rol].nombre)],
      ["Severidad", etiqueta(o.severidad)],
      ["Ronda", `IFCINTEGER(${o.ronda})`],
      ["Titulo", etiqueta(o.titulo)],
      ["Detalle", textoLargo(o.detalle)],
      ["Norma", o.norma ? etiqueta(o.norma) : "$"],
      ["Recinto", o.ubicacion?.recinto ? etiqueta(o.ubicacion.recinto) : "$"],
      ["Respuestas", textoLargo(o.respuestas.map((r) => `${DEF_ROL[r.rol].nombre} (${r.postura}): ${r.texto}`).join(" | ") || "Sin respuestas")],
      ["Revision", etiqueta(rev.id)],
    ].filter(([, v]) => v !== "$") as [string, string][]);
  });
  if (anotaciones.size) w.agregar(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g("r-obs")},$,$,$,(${[...anotaciones.values()].join(",")}),${piso})`);
  for (const rol of ROLES) {
    const ids = rev.observaciones.filter((o) => o.rol === rol).map((o) => anotaciones.get(o.id)!);
    if (!ids.length) continue;
    const grupo = w.agregar(`IFCGROUP(${g(`grupo-${rol}`)},$,${texto(`Observaciones ${DEF_ROL[rol].nombre}`)},$,$)`);
    w.agregar(`IFCRELASSIGNSTOGROUP(${g(`rg-${rol}`)},$,$,$,(${ids.join(",")}),$,${grupo})`);
  }

  const fecha = (rev.terminado_en ?? new Date().toISOString()).slice(0, 19);
  return [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    `FILE_NAME(${texto(`koji-${rev.id}.ifc`)},'${fecha}',('Koji AI'),('Koji AI'),'','Koji AI','');`,
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
    ...w.lineas,
    "ENDSEC;",
    "END-ISO-10303-21;",
    "",
  ].join("\n");
}

/** Dónde va una observación: sus coordenadas, el centro de su recinto o el centro del plano. */
function posicion(o: Observacion, x: PlanoExtraccion): [number, number] {
  const u = o.ubicacion;
  if (u?.x != null && u?.y != null) return [u.x, u.y];
  if (u?.recinto) {
    const buscado = u.recinto.toLowerCase();
    const r = x.recintos.find((r) => r.etiqueta?.toLowerCase() === buscado) ?? x.recintos.find((r) => r.etiqueta?.toLowerCase().includes(buscado));
    if (r) return r.centro;
  }
  if (x.limites) return [(x.limites[0] + x.limites[2]) / 2, (x.limites[1] + x.limites[3]) / 2];
  return [0, 0];
}
