// Salida de la revisión en IFC4 (STEP, ISO 10303-21), escrito a mano: IfcOpenShell no corre en un
// Worker. Se abre en Bonsai (Blender), IfcClash, BIMcollab Zoom, Solibri o cualquier visor IFC4.
//
// Contenido:
// - IfcProject > IfcSite > IfcBuilding > IfcBuildingStorey.
// - Solo recintos arquitectónicos plausibles. Altura de referencia, no medida.
// - Una IfcAnnotation por observación, ubicada en su recinto o coordenadas, con el Pset
//   "Koji_Observacion" (disciplina, severidad, norma, respuestas de los demás).
// - Un IfcGroup por disciplina con sus observaciones (para filtrar en el visor).
// - Muros de estructura (capas de muro, contornos cerrados) como IfcWall extruidos a la altura de
//   referencia, y trazos de instalaciones (sanitaria y eléctrica) como referencias CAD a una cota
//   de referencia, para que el cruce entre una cañería y un muro se vea en 3D. Cotas no medidas.
// Las coordenadas van en metros y trasladadas a la esquina del plano.
import { DEF_ROL, ROLES } from "./config";
import { aMetros } from "./expediente";
import type { Observacion, PlanoExtraccion, Revision } from "./tipos";

const ALTURA_PISO = 2.5;
import { ErrorPlanoIfc, federar, type Fuente } from "./federacion";
export { ErrorPlanoIfc };

const normalizar = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const grafica = /simbolog|simbolo|leyenda|cajetin|vineta|formato|rotulo|anotacion|texto|cota|cuadro|detalle|mobiliario|certificacion|\b(dim|text|notes|titleblock)\b/;
const instalacion = /canaliz|enchufe|interruptor|luminaria|alumbrado|empalme|tablero|cable|tuberia|ducto|\b(electrico|electrica|elec|sanitaria|gas|hvac|tel)\b/;
const capaRecinto = /\b(recintos?|habitaciones?|habitacion|rooms?|spaces?|ambientes?|espacios?)\b/;
const nombreRecinto = /^(cocina|bano|dormitorio|living|comedor|estar|pasillo|hall|oficina|sala|bodega|lavadero|logia|terraza|vestidor|recepcion|local|closet|wc|vestibulo|patio|estacionamiento)\b/;

// Muro de estructura: "E-MURO", "A-MURO-HA", "MUROS HORMIGON"; no tabiques ni recintos.
const esMuro = (capa: string) => /\b(muro|muros|wall|walls)\b/.test(normalizar(capa)) && !grafica.test(normalizar(capa));
// Instalación que conviene ver en 3D. Cota de referencia (no medida): sanitaria cerca del piso,
// eléctrica cerca del cielo, así se distinguen del muro que cruzan.
function cotaInstalacion(capa: string): number | null {
  const c = normalizar(capa);
  if (grafica.test(c)) return null;
  if (/^s /.test(c) || /alcantar|agua potable|\bap\b|sanit|desag|tuberia|caneria/.test(c)) return 0.3;
  if (/^el /.test(c) || /circuito|\bcirc\b|canaliz|electr/.test(c)) return 2.3;
  return null;
}

// Solo una referencia de planta. La capa no proporciona dimensiones ni cota de montaje.
function categoriaElectrica(capa: string) {
  const c = normalizar(capa);
  if (grafica.test(c)) return null;
  if (/enchufe|tomacorriente/.test(c)) return "IfcOutlet";
  if (/interruptor/.test(c)) return "IfcSwitchingDevice";
  if (/luminaria/.test(c)) return "IfcLightFixture";
  if (/tablero/.test(c)) return "IfcElectricDistributionBoard";
  if (/canaliz|bandeja electr/.test(c)) return "IfcCableCarrierSegment";
  return null;
}

function candidato(x: PlanoExtraccion, r: PlanoExtraccion["recintos"][number], tecnico: boolean) {
  const capa = normalizar(r.capa);
  const nombre = normalizar(r.etiqueta ?? "");
  if (grafica.test(capa) || grafica.test(nombre) || instalacion.test(capa) || instalacion.test(nombre)) return false;
  const rol = x.ia?.capas.find(c => c.capa === r.capa)?.disciplina;
  if (rol && rol !== "arquitecto" && rol !== "otra") return false;
  const arquitectura = rol === "arquitecto" || /\b(arq|arquitectura|muros?|walls?)\b/.test(capa);
  return capaRecinto.test(capa) || (nombreRecinto.test(nombre) && (!tecnico || arquitectura));
}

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

export const num = (v: number) => {
  const s = (Math.round(v * 1e6) / 1e6).toString();
  return /[.eE]/.test(s) ? s.replace(/e/, "E") : `${s}.`;
};

class Escritor {
  lineas: string[] = [];
  private n=0;
  agregar(entidad: string): string {
    this.lineas.push(`#${++this.n}=${entidad};`);
    return `#${this.n}`;
  }
}

/** Contorno de un recinto: la polilínea cerrada de su capa con el mismo área y centro. */
function contornoDe(x: PlanoExtraccion, r: PlanoExtraccion["recintos"][number]): [number, number][] | null {
  for (const e of x.entidades) {
    if (e.c !== r.capa || e.geo?.k !== "p" || !e.geo.cerrada || e.geo.p.length < 6) continue;
    if (e.geo.p.length % 2 || !e.geo.p.every(Number.isFinite)) continue;
    const pts: [number, number][] = [];
    for (let i = 0; i < e.geo.p.length; i += 2) {
      const [px, py] = [e.geo.p[i], e.geo.p[i + 1]];
      const anterior = pts[pts.length - 1];
      if (!anterior || anterior[0] !== px || anterior[1] !== py) pts.push([px, py]);
    }
    const ultimo = pts[pts.length - 1];
    if (ultimo[0] === pts[0][0] && ultimo[1] === pts[0][1]) pts.pop();
    if (pts.length < 3) continue;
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

export function generarIfc(rev: Revision, x: PlanoExtraccion, proyecto: string, otro?: PlanoExtraccion, decisiones: import("./decisiones").DecisionDeObservacion[] = []): string {
  let fuentes:Map<string,Fuente>|undefined;
  if(rev.version_ids?.length === 2) {
    if(!otro) throw new ErrorPlanoIfc("Falta el segundo plano de la revisión.");
    const [id1,id2]=rev.version_ids;
    const nombres=rev.archivos ?? rev.plano.split(" + ");
    const modelo=federar(rev,{nombre:nombres[0]??id1,id:id1,x},{nombre:nombres[1]??id2,id:id2,x:otro});
    x=modelo.x;
    fuentes=modelo.fuentes;
  }
  const f = aMetros((rev.unidad_ifc ?? x.unidades).trim().toLowerCase());
  if (typeof f !== "number" || !Number.isFinite(f) || f <= 0)
    throw new ErrorPlanoIfc("Confirma las unidades del dibujo y reprocesa el plano antes de exportar IFC.");
  if (x.limites && !x.limites.every(Number.isFinite)) throw new ErrorPlanoIfc("Límites de plano inválidos.");
  const [ox, oy] = x.limites ? [x.limites[0], x.limites[1]] : [0, 0];
  const m = (px: number, py: number): [number, number] => [(px - ox) * f, (py - oy) * f];
  const {w,g,contexto,cuerpo,proy,piso,lPiso,colocar,pset,etiqueta,textoLargo,ubicacionBase,ejeZ}=estructura(rev,proyecto);
  // Recintos
  const espacios: string[] = [];
  const tecnico = instalacion.test(normalizar(rev.plano || ""));
  const aceptados: PlanoExtraccion["recintos"] = [];
  x.recintos.forEach((r, i) => {
    // Filtros conservadores de exportación, no mínimos normativos.
    const area = r.area * f * f;
    if (!candidato(x, {...r,capa:fuentes?.get(r.capa)?.capa??r.capa}, fuentes?false:tecnico) || !Number.isFinite(area) || area < 0.25 || !r.centro.every(Number.isFinite)) return;
    const nombre = r.etiqueta ?? `Recinto ${i + 1}`;
    const uso = x.ia?.recintos.find((u) => u.etiqueta === r.etiqueta)?.uso ?? null;
    const pts = contornoDe(x, r);
    if (!pts) return;
    let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
    for (const [px, py] of pts) {
      xmin = Math.min(xmin, px); xmax = Math.max(xmax, px);
      ymin = Math.min(ymin, py); ymax = Math.max(ymax, py);
    }
    if (Math.min(xmax - xmin, ymax - ymin) * f < 0.2) return;
    aceptados.push(r);
    const ptsIfc = pts.map(([px, py]) => w.agregar(`IFCCARTESIANPOINT((${num(m(px, py)[0])},${num(m(px, py)[1])}))`));
    const poli = w.agregar(`IFCPOLYLINE((${[...ptsIfc, ptsIfc[0]].join(",")}))`);
    const perfil = w.agregar(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,${texto(nombre)},${poli})`);
    const solido = w.agregar(`IFCEXTRUDEDAREASOLID(${perfil},${ubicacionBase},${ejeZ},${num(ALTURA_PISO)})`);
    const forma = w.agregar(`IFCSHAPEREPRESENTATION(${cuerpo},'Body','SweptSolid',(${solido}))`);
    const rep = w.agregar(`IFCPRODUCTDEFINITIONSHAPE($,$,(${forma}))`);
    const esp = w.agregar(`IFCSPACE(${g(`esp-${i}`)},$,${texto(nombre)},${texto(uso)},$,${colocar(lPiso)},${rep},${texto(nombre)},.ELEMENT.,.INTERNAL.,$)`);
    espacios.push(esp);
    pset(`esp-${i}`, "Koji_Recinto", [esp], [
      ["Area", `IFCAREAMEASURE(${num(area)})`],
      ["AlturaDeReferencia", `IFCLENGTHMEASURE(${num(ALTURA_PISO)})`],
      ["Capa", etiqueta(fuentes?.get(r.capa)?.capa??r.capa)],
      ...(uso ? ([["Uso", etiqueta(uso)]] as [string, string][]) : []),
    ]);
  });
  if (espacios.length) w.agregar(`IFCRELAGGREGATES(${g("r-espacios")},$,$,$,${piso},(${espacios.join(",")}))`);

  // Muros de estructura: contornos cerrados en capas de muro, extruidos a la altura de referencia.
  // El mismo contorno repetido en otra capa (arquitectura y estructura) se exporta una vez.
  const muros: string[] = [];
  const vistos = new Set<string>();
  for (const e of x.entidades) {
    if (muros.length >= 2000) break;
    if (!esMuro(e.c) || e.geo?.k !== "p" || !e.geo.cerrada || e.geo.p.length < 6) continue;
    if (e.geo.p.length % 2 || !e.geo.p.every(Number.isFinite)) continue;
    const pts: [number, number][] = [];
    for (let i = 0; i < e.geo.p.length; i += 2) {
      const q = m(e.geo.p[i], e.geo.p[i + 1]);
      const ant = pts[pts.length - 1];
      if (!ant || ant[0] !== q[0] || ant[1] !== q[1]) pts.push(q);
    }
    if (pts.length > 3 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop();
    if (pts.length < 3) continue;
    // Un muro es angosto: el doble del área sobre el perímetro es su espesor medio. Un contorno más
    // ancho en capa de muro es un recinto dibujado ahí, no un muro.
    let area2 = 0, perimetro = 0;
    pts.forEach(([a1, b1], i) => {
      const [a2, b2] = pts[(i + 1) % pts.length];
      area2 += a1 * b2 - a2 * b1;
      perimetro += Math.hypot(a2 - a1, b2 - b1);
    });
    if (!perimetro || Math.abs(area2) / perimetro > 0.6) continue;
    const huella = pts.map(([a, b]) => `${a.toFixed(2)},${b.toFixed(2)}`).sort().join(";");
    if (vistos.has(huella)) continue;
    vistos.add(huella);
    const n = muros.length;
    const ids = pts.map(([a, b]) => w.agregar(`IFCCARTESIANPOINT((${num(a)},${num(b)}))`));
    const poli = w.agregar(`IFCPOLYLINE((${[...ids, ids[0]].join(",")}))`);
    const perfil = w.agregar(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,${poli})`);
    const solido = w.agregar(`IFCEXTRUDEDAREASOLID(${perfil},${ubicacionBase},${ejeZ},${num(ALTURA_PISO)})`);
    const forma = w.agregar(`IFCSHAPEREPRESENTATION(${cuerpo},'Body','SweptSolid',(${solido}))`);
    const rep = w.agregar(`IFCPRODUCTDEFINITIONSHAPE($,$,(${forma}))`);
    const capa = fuentes?.get(e.c)?.capa ?? e.c;
    const muro = w.agregar(`IFCWALL(${g(`muro-${n}`)},$,${texto(`Muro ${n + 1}`)},${texto(`Capa ${capa}`)},$,${colocar(lPiso)},${rep},${texto(e.h)},.SOLIDWALL.)`);
    muros.push(muro);
    pset(`muro-${n}`, "Koji_Muro", [muro], [
      ["Capa", etiqueta(capa)],
      ["Handle", etiqueta(e.h)],
      ["AlturaDeReferencia", `IFCLENGTHMEASURE(${num(ALTURA_PISO)})`],
    ]);
  }
  if (muros.length) w.agregar(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g("r-muros")},$,$,$,(${muros.join(",")}),${piso})`);

  // Preservar trazos CAD eléctricos como referencias, sin inventar sólidos.
  const referencias: string[] = [];
  const capas = new Map<string, string[]>();
  let vertices = 0;
  for (const e of x.entidades) {
    const cota = cotaInstalacion(e.c);
    if (!fuentes && !categoriaElectrica(e.c) && cota === null) continue;
    const geos = e.t === "INSERT" ? e.partes ?? [] : e.geo ? [e.geo] : [];
    for (const geo of geos) {
      if (geo.k !== "l" && geo.k !== "p") continue;
      if (geo.p.length < 4 || geo.p.length % 2 || !geo.p.every(Number.isFinite)) continue;
      vertices += geo.p.length / 2;
      if (vertices > 100_000) throw new ErrorPlanoIfc("Demasiados vértices CAD para un IFC. Divide el plano por sectores.");
      const puntos: string[] = [];
      for (let i = 0; i < geo.p.length; i += 2) {
        const punto = m(geo.p[i], geo.p[i + 1]).map(num).join(",");
        if (puntos[puntos.length - 1] !== punto) puntos.push(punto);
      }
      if (puntos.length < 2) continue;
      const ids = puntos.map(p => w.agregar(`IFCCARTESIANPOINT((${p},${num(cota ?? 0)}))`));
      if (geo.k === "p" && geo.cerrada && puntos[0] !== puntos[puntos.length - 1]) ids.push(ids[0]);
      const curvas = capas.get(e.c) ?? [];
      curvas.push(w.agregar(`IFCPOLYLINE((${ids.join(",")}))`));
      capas.set(e.c, curvas);
    }
  }
  for (const [capa, curvas] of capas) {
    const forma = w.agregar(`IFCSHAPEREPRESENTATION(${contexto},'Annotation','Curve3D',(${curvas.join(",")}))`);
    const rep = w.agregar(`IFCPRODUCTDEFINITIONSHAPE($,$,(${forma}))`);
    const clave = "cad-" + capa;
    const fuente=fuentes?.get(capa);
    const nombre=fuente ? [fuente.archivo,fuente.base,fuente.capa].join(" / ").slice(0,255) : capa;
    const ref = w.agregar(`IFCANNOTATION(${g(clave)},$,${texto(nombre)},'Referencia CAD 2D, sin altura verificada',$,${colocar(lPiso)},${rep})`);
    referencias.push(ref);
    if(fuente) {
      pset(clave,"Koji_ReferenciaCAD",[ref],[
        ["Archivo",textoLargo(fuente.archivo)],["Version",etiqueta(fuente.version)],
        ["Base",etiqueta(fuente.base)],["Capa",etiqueta(fuente.capa)],
        ["Handles",textoLargo([...fuente.handles].join(", "))],
        ["Altimetria",etiqueta("Proyección XY sin cota verificada")],
      ]);
    } else {
      const cota = cotaInstalacion(capa);
      pset(clave, "Koji_ReferenciaCAD", [ref], [
        ["ClaseSugerida", etiqueta(categoriaElectrica(capa) ?? (cota === 0.3 ? "IfcPipeSegment" : "IfcCableCarrierSegment"))],
        ...(cota !== null ? ([["CotaDeReferencia", `IFCLENGTHMEASURE(${num(cota)})`]] as [string, string][]) : []),
      ]);
    }
  }
  if(fuentes) {
    for(const [indice,id] of rev.version_ids!.entries()) {
      const ids=referencias.filter((_,i)=>fuentes!.get([...capas.keys()][i])?.version===id);
      if(!ids.length)throw new ErrorPlanoIfc("Un plano no aporta trazos válidos al IFC.");
      const grupo=w.agregar(`IFCGROUP(${g("fuente-"+id)},$,${texto(rev.archivos?.[indice]??id)},$,$)`);
      w.agregar(`IFCRELASSIGNSTOGROUP(${g("r-fuente-"+id)},$,$,$,(${ids.join(",")}),$,${grupo})`);
    }
  }
  if (referencias.length) w.agregar(`IFCRELCONTAINEDINSPATIALSTRUCTURE(${g("r-cad")},$,$,$,(${referencias.join(",")}),${piso})`);

  // Observaciones
  pset("control", "Koji_ControlIFC", [proy], [
    ["UnidadOriginal", etiqueta(x.unidades)],
    ["RecintosExportados", `IFCINTEGER(${espacios.length})`],
    ["CandidatosOmitidos", `IFCINTEGER(${x.recintos.length - espacios.length})`],
    ["MurosExportados", `IFCINTEGER(${muros.length})`],
  ]);
  const filtrado = { ...x, recintos: aceptados };
  const anotaciones = new Map<string, string>();
  rev.observaciones.forEach((o) => {
    const [px, py] = posicion(o, filtrado);
    const an = w.agregar(
      `IFCANNOTATION(${g(`obs-${o.id}`)},$,${texto(`${o.id} ${o.titulo}`)},${texto(o.detalle)},${texto(`Observación ${DEF_ROL[o.rol].nombre}`)},${colocar(lPiso, ...m(px, py), ALTURA_PISO)},$)`,
    );
    anotaciones.set(o.id, an);
    const d = decisiones.find(d => d.observacion === o.id);
    if (d) pset("decision-" + o.id, "Muzubi_Decision", [an], [
      ["Id", textoLargo(d.id)], ["Decision", textoLargo(d.decision)], ["Motivo", textoLargo(d.motivo)],
      ["Resultado", textoLargo("Sin cambio geométrico. Requiere modelo 3D.")],
    ]);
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

  return [ ...cabecera(rev),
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

export function estructura(rev:{id:string,plano:string},proyecto:string, superiores: {nombre:string; z:number}[] = []){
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

  const proy = w.agregar(`IFCPROJECT(${g("proyecto")},$,${texto(proyecto)},${texto(`Koji ${rev.id}`)},$,$,$,(${contexto}),${unidades})`);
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
  const niveles = [{piso,lPiso}, ...superiores.map(({nombre,z},i) => {
    const ubicacion = colocar(lEdificio,0,0,z);
    const nivel = w.agregar(`IFCBUILDINGSTOREY(${g("nivel-"+i)},$,${texto(nombre)},$,$,${ubicacion},$,$,.ELEMENT.,${num(z)})`);
    return {piso:nivel,lPiso:ubicacion};
  })];
  w.agregar(`IFCRELAGGREGATES(${g("r-edif")},$,$,$,${edificio},(${niveles.map(n=>n.piso).join(",")}))`);

  const pset = (clave: string, nombre: string, objetos: string[], props: [string, string][]) => {
    const ps = props.map(([n, v]) => w.agregar(`IFCPROPERTYSINGLEVALUE(${texto(n)},$,${v},$)`));
    const set = w.agregar(`IFCPROPERTYSET(${g(`ps-${clave}`)},$,${texto(nombre)},$,(${ps.join(",")}))`);
    w.agregar(`IFCRELDEFINESBYPROPERTIES(${g(`rp-${clave}`)},$,$,$,(${objetos.join(",")}),${set})`);
  };
  const etiqueta = (s: string) => `IFCLABEL(${texto(s.slice(0, 255))})`;
  const textoLargo = (s: string) => `IFCTEXT(${texto(s)})`;

return {w,g,contexto,cuerpo,proy,piso,lPiso,colocar,pset,etiqueta,textoLargo,ubicacionBase,ejeZ,niveles};
}
export function cabecera(rev:{id:string,terminado_en?:string|null}){
  const fecha = (rev.terminado_en ?? new Date().toISOString()).slice(0, 19);
  return [
    "ISO-10303-21;",
    "HEADER;",
    "FILE_DESCRIPTION(('ViewDefinition [ReferenceView_V1.2]'),'2;1');",
    `FILE_NAME(${texto(`koji-${rev.id}.ifc`)},'${fecha}',('Koji AI'),('Koji AI'),'','Koji AI','');`,
    "FILE_SCHEMA(('IFC4'));",
    "ENDSEC;",
    "DATA;",
];
}
