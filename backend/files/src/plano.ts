// Convierte la base de datos que entrega LibreDWG (función `convert`) en un PlanoExtraccion.
// Es puro: no toca WebAssembly, D1 ni R2, así que se prueba con objetos armados a mano.
import {
  areaConSigno, cajaContienePunto, cajaDeArco, cajaDePuntos, centroide, huella, perimetro,
  puntoEnPoligono, redondear, unirCajas, type Punto,
} from "./geometria";
import { limpiarMtext, limpiarTexto } from "./texto-cad";
import type { Caja, EntidadPlano, Geo, PlanoExtraccion } from "./tipos";

/* eslint-disable @typescript-eslint/no-explicit-any */
// LibreDWG entrega objetos con muchos campos opcionales según el tipo; se leen con cuidado.
export type EntidadDwg = { type: string; handle: string; layer: string; [k: string]: any };
export interface BaseDwg {
  header?: Record<string, any>;
  tables?: { LAYER?: { entries: { name: string; colorIndex?: number; off?: boolean; frozen?: boolean }[] } };
  entities: EntidadDwg[];
}

// Versiones de AutoCAD según la firma del archivo (primeros 6 bytes del DWG o $ACADVER del DXF).
const VERSIONES_CAD: Record<string, string> = {
  AC1009: "R11/R12", AC1012: "R13", AC1014: "R14", AC1015: "AutoCAD 2000", AC1018: "AutoCAD 2004",
  AC1021: "AutoCAD 2007", AC1024: "AutoCAD 2010", AC1027: "AutoCAD 2013", AC1032: "AutoCAD 2018",
};

export function nombreVersionCad(firma: string | null): string {
  if (!firma) return "desconocida";
  return VERSIONES_CAD[firma] ? `${firma} (${VERSIONES_CAD[firma]})` : firma;
}

/** Firma de versión: en DWG son los primeros 6 bytes; en DXF, el valor de $ACADVER. */
export function firmaVersion(bytes: Uint8Array, formato: "dwg" | "dxf"): string | null {
  if (formato === "dwg") return new TextDecoder().decode(bytes.subarray(0, 6));
  const cabeza = new TextDecoder().decode(bytes.subarray(0, 4096));
  return /\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d{4})/.exec(cabeza)?.[1] ?? null;
}

// Unidades según la variable INSUNITS y su factor a metros (para mostrar áreas en m²).
const UNIDADES: Record<number, [string, number | null]> = {
  0: ["sin especificar", null], 1: ["pulgadas", 0.0254], 2: ["pies", 0.3048], 3: ["millas", 1609.344],
  4: ["mm", 0.001], 5: ["cm", 0.01], 6: ["m", 1], 7: ["km", 1000], 14: ["dm", 0.1],
};

// Campos que no describen al dibujo (identificadores internos) y se excluyen de la huella.
const NO_HUELLA = new Set([
  "handle", "ownerBlockRecordSoftId", "ownerDictionaryHardId", "ownerDictionarySoftId", "xdata",
  "sabBytes", "plotStyleHardId", "materialObjectHardId", "isInPaperSpace",
]);
// Campos con x/y que son vectores (no posiciones) o coordenadas locales: no van a la caja.
const NO_SON_PUNTOS = /direction|extrusion|tangent|axis|normal|vector|pixel|size|scale|offset|clipping|sab|xdata/i;
const TIPOS_INFINITOS = new Set(["XLINE", "RAY"]);

function canonico(v: unknown, prof = 0): string {
  if (typeof v === "number") return String(redondear(v));
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (prof > 6) return "…";
  if (Array.isArray(v)) return "[" + v.map((x) => canonico(x, prof + 1)).join(",") + "]";
  const claves = Object.keys(v)
    .filter((k) => !NO_HUELLA.has(k) && !/(Id|Handle)$/.test(k))
    .sort();
  return "{" + claves.map((k) => k + ":" + canonico((v as Record<string, unknown>)[k], prof + 1)).join(",") + "}";
}

/** Huella de la geometría y propiedades: cambia si cambia algo visible, no si solo cambian ids. */
export function huellaEntidad(e: EntidadDwg): string {
  return huella(canonico(e));
}

function juntarPuntos(o: Record<string, any>, pts: Punto[], prof = 0): void {
  if (prof > 4) return;
  for (const [k, v] of Object.entries(o)) {
    if (!v || typeof v !== "object" || NO_SON_PUNTOS.test(k)) continue;
    for (const it of Array.isArray(v) ? v : [v]) {
      if (!it || typeof it !== "object") continue;
      if (Number.isFinite(it.x) && Number.isFinite(it.y)) pts.push([it.x, it.y]);
      juntarPuntos(it, pts, prof + 1);
    }
  }
}

const xy = (p: { x: number; y: number }): Punto => [p.x, p.y];

/** Vértices de una polilínea (sin el vértice de cierre repetido). */
function verticesPolilinea(e: EntidadDwg): Punto[] {
  const v: Punto[] = (e.vertices ?? []).filter((p: any) => Number.isFinite(p?.x)).map(xy);
  if (v.length > 1) {
    const [a, b] = [v[0], v[v.length - 1]];
    if (a[0] === b[0] && a[1] === b[1]) v.pop();
  }
  return v;
}

/** LibreDWG entrega la bandera de LWPOLYLINE como en DWG (512 = cerrada), aun leyendo DXF. */
export function esCerrada(e: EntidadDwg): boolean {
  return e.type === "LWPOLYLINE" ? (e.flag & 512) !== 0 : (e.flag & 1) !== 0;
}

function esPolilineaPlana(e: EntidadDwg): boolean {
  if (e.type === "LWPOLYLINE") return true;
  // POLYLINE2D con bandera 16 (malla) o 64 (polifaz) no es un contorno.
  return e.type === "POLYLINE2D" && (e.flag & (16 | 64)) === 0;
}

interface Dibujo { geo?: Geo; b: Caja | null }

function textoDe(e: EntidadDwg): { s: string; p: Punto; h: number } | null {
  if (e.type === "TEXT") {
    const alineado = (e.halign || e.valign) && e.endPoint && (e.endPoint.x || e.endPoint.y);
    return { s: limpiarTexto(e.text ?? ""), p: xy(alineado ? e.endPoint : e.startPoint), h: e.textHeight ?? 0 };
  }
  if (e.type === "MTEXT") return { s: limpiarMtext(e.text ?? ""), p: xy(e.insertionPoint), h: e.textHeight ?? 0 };
  // Valor de atributo de bloque: el texto va anidado en `text`.
  if (e.type === "ATTRIB" && e.text?.startPoint) return { s: limpiarTexto(e.text.text ?? ""), p: xy(e.text.startPoint), h: e.text.textHeight ?? 0 };
  return null;
}

function dibujar(e: EntidadDwg): Dibujo {
  switch (e.type) {
    case "LINE": {
      const p: [number, number, number, number] = [e.startPoint.x, e.startPoint.y, e.endPoint.x, e.endPoint.y];
      return { geo: { k: "l", p }, b: cajaDePuntos([[p[0], p[1]], [p[2], p[3]]]) };
    }
    case "LWPOLYLINE":
    case "POLYLINE2D":
    case "POLYLINE3D": {
      const v = verticesPolilinea(e);
      if (!esPolilineaPlana(e) && e.type !== "POLYLINE3D") return { b: cajaDePuntos(v) };
      return { geo: { k: "p", p: v.flat(), cerrada: esCerrada(e) }, b: cajaDePuntos(v) };
    }
    case "CIRCLE": {
      const { x, y } = e.center;
      return { geo: { k: "c", c: [x, y], r: e.radius }, b: [x - e.radius, y - e.radius, x + e.radius, y + e.radius] };
    }
    case "ARC": {
      const { x, y } = e.center;
      return {
        geo: { k: "a", c: [x, y], r: e.radius, a0: e.startAngle, a1: e.endAngle },
        b: cajaDeArco(x, y, e.radius, e.startAngle, e.endAngle),
      };
    }
    case "ELLIPSE": {
      // Se dibuja como polilínea de 48 tramos.
      const { x: cx, y: cy } = e.center;
      const { x: mx, y: my } = e.majorAxisEndPoint;
      const ratio = e.axisRatio ?? 1;
      let a1 = e.endAngle ?? Math.PI * 2;
      const a0 = e.startAngle ?? 0;
      if (a1 <= a0) a1 += Math.PI * 2;
      const pts: Punto[] = [];
      for (let i = 0; i <= 48; i++) {
        const t = a0 + ((a1 - a0) * i) / 48;
        pts.push([cx + mx * Math.cos(t) - my * ratio * Math.sin(t), cy + my * Math.cos(t) + mx * ratio * Math.sin(t)]);
      }
      const completa = Math.abs(a1 - a0 - Math.PI * 2) < 1e-6;
      if (completa) pts.pop();
      return { geo: { k: "p", p: pts.flat(), cerrada: completa }, b: cajaDePuntos(pts) };
    }
    case "SPLINE": {
      // Aproximación: polilínea por los puntos de ajuste (o de control si no hay).
      const fuente = e.fitPoints?.length ? e.fitPoints : e.controlPoints ?? [];
      const pts: Punto[] = fuente.map(xy);
      return { geo: pts.length > 1 ? { k: "p", p: pts.flat(), cerrada: (e.flag & 1) === 1 } : undefined, b: cajaDePuntos(pts) };
    }
    case "TEXT":
    case "MTEXT":
    case "ATTRIB": {
      const t = textoDe(e);
      if (!t) return { b: null };
      const ancho = Math.max(...t.s.split("\n").map((l) => l.length)) * t.h * 0.6;
      const alto = t.s.split("\n").length * t.h;
      return { geo: { k: "t", p: t.p, s: t.s, h: t.h }, b: [t.p[0], t.p[1] - (e.type === "MTEXT" ? alto : 0), t.p[0] + ancho, t.p[1] + (e.type === "MTEXT" ? 0 : t.h)] };
    }
    case "INSERT": {
      const p = xy(e.insertionPoint);
      return { b: [p[0], p[1], p[0], p[1]] };
    }
    default: {
      if (TIPOS_INFINITOS.has(e.type)) return { b: null };
      const pts: Punto[] = [];
      juntarPuntos(e, pts);
      return { b: cajaDePuntos(pts) };
    }
  }
}

const fmt = (n: number, d = 2) => {
  const s = n.toFixed(d);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
};

export function extraerPlano(base: BaseDwg, formato: "dwg" | "dxf", versionCad: string): PlanoExtraccion {
  const advertencias: string[] = [];
  const conteo: Record<string, number> = {};
  const porCapa = new Map<string, number>();
  const entidades: EntidadPlano[] = [];
  const textos: PlanoExtraccion["textos"] = [];
  const cotas: PlanoExtraccion["cotas"] = [];
  const bloques = new Map<string, PlanoExtraccion["bloques"][number]>();
  const contornos: { capa: string; pts: Punto[]; b: Caja }[] = [];
  let limites: Caja | null = null;
  let enPapel = 0;
  let conArcos = 0;

  // LibreDWG lista los ATTRIB también como entidades sueltas; los de INSERT.attribs que ya
  // aparecen sueltos no se cuentan dos veces.
  const sueltas = new Set((base.entities ?? []).map((e) => e.handle));

  for (const e of base.entities ?? []) {
    if (e.isInPaperSpace || e.type === "VIEWPORT") {
      enPapel++;
      continue;
    }
    const capa = e.layer ?? "0";
    conteo[e.type] = (conteo[e.type] ?? 0) + 1;
    porCapa.set(capa, (porCapa.get(capa) ?? 0) + 1);

    let dibujo: Dibujo;
    try {
      dibujo = dibujar(e);
    } catch {
      dibujo = { b: null }; // entidad incompleta: se cuenta pero no se dibuja
    }
    const ent: EntidadPlano = { h: e.handle, t: e.type, c: capa, g: huellaEntidad(e), b: dibujo.b };
    if (dibujo.geo) ent.geo = dibujo.geo;
    entidades.push(ent);
    limites = unirCajas(limites, dibujo.b);

    const t = textoDe(e);
    if (t && t.s) textos.push({ texto: t.s, capa, x: t.p[0], y: t.p[1], altura: t.h || null });

    if (e.type === "INSERT") {
      for (const at of e.attribs ?? []) {
        if (sueltas.has(at?.handle)) continue;
        const s = limpiarTexto(at?.text?.text ?? "");
        if (s && at.text.startPoint) {
          textos.push({ texto: s, capa: at.layer ?? capa, x: at.text.startPoint.x, y: at.text.startPoint.y, altura: at.text.textHeight || null });
        }
      }
      const bl = bloques.get(e.name) ?? { nombre: e.name as string, cantidad: 0, ejemplos: [] as { x: number; y: number; capa: string }[] };
      bl.cantidad++;
      if (bl.ejemplos.length < 5) bl.ejemplos.push({ x: e.insertionPoint.x, y: e.insertionPoint.y, capa });
      bloques.set(e.name, bl);
    }

    if (e.type === "DIMENSION") {
      const texto = limpiarMtext(e.text ?? "");
      const p = e.textPoint ?? e.definitionPoint;
      cotas.push({ valor: Number.isFinite(e.measurement) ? e.measurement : null, texto: texto && texto !== "<>" ? texto : null, capa, x: p?.x ?? 0, y: p?.y ?? 0 });
    }

    if ((e.type === "LWPOLYLINE" || e.type === "POLYLINE2D") && esPolilineaPlana(e) && esCerrada(e)) {
      const pts = verticesPolilinea(e);
      if ((e.vertices ?? []).some((v: any) => v.bulge)) conArcos++;
      if (pts.length >= 3 && Math.abs(areaConSigno(pts)) > 0) contornos.push({ capa, pts, b: cajaDePuntos(pts)! });
    }
  }

  // Recintos: cada texto se asigna al contorno más chico que lo contiene; la etiqueta del
  // recinto es el texto asignado más cercano a su centro.
  const recintos: PlanoExtraccion["recintos"] = contornos.map((r) => ({
    capa: r.capa, area: Math.abs(areaConSigno(r.pts)), perimetro: perimetro(r.pts), vertices: r.pts.length,
    centro: centroide(r.pts), etiqueta: null,
  }));
  if (contornos.length && textos.length) {
    if (contornos.length * textos.length > 20_000_000) {
      advertencias.push("Demasiados recintos y textos para asignar etiquetas; los recintos quedaron sin etiqueta.");
    } else {
      const mejor = new Map<number, { d: number; s: string }>();
      for (const t of textos) {
        const p: Punto = [t.x, t.y];
        let elegido = -1;
        for (let i = 0; i < contornos.length; i++) {
          if (!cajaContienePunto(contornos[i].b, p) || !puntoEnPoligono(p, contornos[i].pts)) continue;
          if (elegido < 0 || recintos[i].area < recintos[elegido].area) elegido = i;
        }
        if (elegido < 0) continue;
        const [cx, cy] = recintos[elegido].centro;
        const d = Math.hypot(t.x - cx, t.y - cy);
        const actual = mejor.get(elegido);
        if (!actual || d < actual.d) mejor.set(elegido, { d, s: t.texto.split("\n")[0].slice(0, 80) });
      }
      for (const [i, { s }] of mejor) recintos[i].etiqueta = s;
    }
  }

  // Capas: las de la tabla más las que aparecen en entidades sin estar en la tabla.
  const capas: PlanoExtraccion["capas"] = (base.tables?.LAYER?.entries ?? []).map((l) => ({
    nombre: l.name, entidades: porCapa.get(l.name) ?? 0,
    color: Number.isFinite(l.colorIndex) ? Math.abs(l.colorIndex!) : null, apagada: Boolean(l.off || l.frozen),
  }));
  for (const [nombre, n] of porCapa) {
    if (!capas.some((c) => c.nombre === nombre)) capas.push({ nombre, entidades: n, color: null, apagada: false });
  }

  const insunits = base.header?.INSUNITS;
  const [unidades, aMetros] = UNIDADES[insunits as number] ?? [insunits == null ? "sin especificar" : `código ${insunits}`, null];
  if (aMetros === null) advertencias.push("El plano no declara unidades (INSUNITS); las áreas van en unidades de dibujo al cuadrado.");
  if (enPapel) advertencias.push(`Se omitieron ${enPapel} entidades del espacio papel (solo se lee el espacio modelo).`);
  if (conArcos) advertencias.push(`${conArcos} contornos cerrados tienen tramos curvos; su área se aproximó con tramos rectos.`);
  if (!entidades.length) advertencias.push("El plano no tiene entidades en el espacio modelo.");
  const sinGeo = entidades.filter((e) => !e.geo).length;
  if (conteo.INSERT) advertencias.push(`Los bloques (INSERT) se muestran solo como su punto de inserción; su contenido no se expande.`);

  const extraccion: PlanoExtraccion = {
    tipo: "plano", formato, version_cad: versionCad, unidades, limites, capas, conteo_por_tipo: conteo,
    textos, cotas, bloques: [...bloques.values()].sort((a, b) => b.cantidad - a.cantidad), recintos, entidades,
    resumen_md: "", advertencias,
  };
  extraccion.resumen_md = resumenPlano(extraccion, aMetros, sinGeo);
  return extraccion;
}

function resumenPlano(x: PlanoExtraccion, aMetros: number | null, sinGeo: number): string {
  const l: string[] = [];
  const area = (a: number) => (aMetros ? `${fmt(a * aMetros * aMetros)} m²` : `${fmt(a)} u²`);
  const largo = (a: number) => (aMetros ? `${fmt(a * aMetros)} m` : `${fmt(a)} u`);
  l.push(`# Plano ${x.formato.toUpperCase()} (${x.version_cad})`, "");
  l.push(`- Unidades: ${x.unidades}`);
  if (x.limites) {
    const [a, b, c, d] = x.limites;
    l.push(`- Extensión: x ${fmt(a)} a ${fmt(c)}, y ${fmt(b)} a ${fmt(d)} (${largo(c - a)} × ${largo(d - b)})`);
  }
  const tipos = Object.entries(x.conteo_por_tipo).sort((a, b) => b[1] - a[1]);
  l.push(`- Entidades: ${x.entidades.length} (${tipos.slice(0, 10).map(([t, n]) => `${t} ${n}`).join(", ")}${tipos.length > 10 ? ", …" : ""})`);
  if (sinGeo) l.push(`- ${sinGeo} entidades no tienen geometría dibujable en esta extracción (bloques, cotas, sombreados, etc.)`);

  const capas = [...x.capas].sort((a, b) => b.entidades - a.entidades);
  l.push("", `## Capas (${capas.length})`, "", "| Capa | Entidades | Estado |", "|---|---|---|");
  for (const c of capas.slice(0, 40)) l.push(`| ${celda(c.nombre)} | ${c.entidades} | ${c.apagada ? "apagada" : "visible"} |`);
  if (capas.length > 40) l.push(`| … ${capas.length - 40} capas más | | |`);

  if (x.recintos.length) {
    const rec = [...x.recintos].sort((a, b) => b.area - a.area);
    l.push("", `## Recintos cerrados (${rec.length})`, "", "| Etiqueta | Capa | Área | Perímetro | Centro |", "|---|---|---|---|---|");
    for (const r of rec.slice(0, 30)) {
      l.push(`| ${celda(r.etiqueta ?? "(sin etiqueta)")} | ${celda(r.capa)} | ${area(r.area)} | ${largo(r.perimetro)} | ${fmt(r.centro[0])}, ${fmt(r.centro[1])} |`);
    }
    if (rec.length > 30) l.push(`| … ${rec.length - 30} recintos más | | | | |`);
  }

  if (x.textos.length) {
    // Primero los textos más grandes (títulos, nombres de recintos), sin repetir.
    const vistos = new Set<string>();
    const textos = [...x.textos].sort((a, b) => (b.altura ?? 0) - (a.altura ?? 0)).filter((t) => {
      const k = t.texto.replace(/\s+/g, " ");
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
    l.push("", `## Textos (${x.textos.length}; los ${Math.min(40, textos.length)} más grandes)`, "");
    for (const t of textos.slice(0, 40)) l.push(`- "${t.texto.replace(/\s+/g, " ").slice(0, 160)}" (capa ${t.capa}, en ${fmt(t.x)}, ${fmt(t.y)})`);
  }

  if (x.cotas.length) {
    l.push("", `## Cotas (${x.cotas.length})`, "");
    l.push(x.cotas.slice(0, 30).map((c) => c.texto ?? (c.valor !== null ? fmt(c.valor) : "?")).join(", ") + (x.cotas.length > 30 ? ", …" : ""));
  }

  if (x.bloques.length) {
    l.push("", `## Bloques (${x.bloques.length} distintos)`, "");
    for (const b of x.bloques.slice(0, 25)) l.push(`- ${b.nombre}: ${b.cantidad}`);
    if (x.bloques.length > 25) l.push(`- … ${x.bloques.length - 25} bloques más`);
  }

  if (x.advertencias.length) {
    l.push("", "## Advertencias", "");
    for (const a of x.advertencias) l.push(`- ${a}`);
  }
  return l.join("\n") + "\n";
}

const celda = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
