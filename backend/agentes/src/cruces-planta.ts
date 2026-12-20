import type { Tramo } from "./modelo-3d";
import type { Resultado } from "../../../frontend/web/src/lib/clasificar-3d";
import type { Pieza } from "../../../frontend/web/src/lib/solapes-3d";

type Cruce = { a: Tramo; b: Tramo; ha: string[]; hb: string[]; x: number; y: number; nivel: number };
const red = (a: Tramo) => a.doc.rol === "agua" || a.doc.rol === "alcantarillado";
const clave = (a: Tramo | Pieza, n: number) => JSON.stringify([n, a.doc.id, a.h]);
const par = (a: Tramo | Pieza, b: Tramo | Pieza, n: number) => JSON.stringify([clave(a, n), clave(b, n)].sort());
const min = (a: Tramo) => Math.min(a.x, a.u);
const max = (a: Tramo) => Math.max(a.x, a.u);
function interseccion(a: Tramo, b: Tramo) {
  const dx = a.u - a.x,
    dy = a.v - a.y,
    ex = b.u - b.x,
    ey = b.v - b.y;
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-10) return;
  const t = ((b.x - a.x) * ey - (b.y - a.y) * ex) / det;
  const s = ((b.x - a.x) * dy - (b.y - a.y) * dx) / det;
  // Los extremos compartidos pueden representar conexiones.
  if (t > 0 && t < 1 && s > 0 && s < 1) return { x: a.x + t * dx, y: a.y + t * dy };
}
// No asociar una polilínea completa con el sólido de un tramo lejano.
function cubre(p: Pieza, punto: { x: number; y: number }) {
  const dx = p.u - p.x,
    dy = p.v - p.y;
  const f = Math.max(0, Math.min(1, ((punto.x - p.x) * dx + (punto.y - p.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x + f * dx - punto.x, p.y + f * dy - punto.y) <= p.ancho / 2 + 0.001;
}
// Una cara o eje del CAD puede cambiar de handle al consolidar sólidos.
// Exigir coincidencia longitudinal y transversal, además del documento y la capa.
const tolerancia = 0.001;
function equivalente(t: Tramo, p: Pieza, q: { x: number; y: number }, contornos: Tramo[]) {
  const misma = t.doc.id === p.doc.id && t.capa === p.capa;
  const estructura =
    t.doc.rol === "arquitectura" && p.doc.rol === "estructura" && p.clase === "IFCWALL" && !/viga|beam/i.test(t.capa);
  if (!misma && !estructura) return false;
  const tx = t.u - t.x,
    ty = t.v - t.y,
    l = Math.hypot(tx, ty);
  if (!l) return false;
  if (red(t) && p.clase === "IFCPIPEFITTING") {
    // El accesorio reemplaza el eje recortado. Verificar el centro y una boca sobre el trazo.
    return (
      Math.hypot(q.x - p.x, q.y - p.y) <= tolerancia &&
      p.puertos?.some(([x, y]) => {
        const f = ((x - t.x) * tx + (y - t.y) * ty) / (l * l);
        return (
          f >= 0 &&
          f <= 1 &&
          Math.hypot(x - q.x, y - q.y) > tolerancia &&
          Math.abs((x - t.x) * ty - (y - t.y) * tx) / l <= tolerancia
        );
      })
    );
  }
  if (p.clase !== (red(t) ? "IFCPIPESEGMENT" : /viga|beam/i.test(t.capa) ? "IFCBEAM" : "IFCWALL")) return false;
  const dx = p.u - p.x,
    dy = p.v - p.y,
    d = Math.hypot(dx, dy);
  if (!d || Math.abs(tx * dy - ty * dx) / l / d > 0.001) return false;
  const s = ((q.x - p.x) * dx + (q.y - p.y) * dy) / d;
  if (s < -tolerancia || s > d + tolerancia) return false;
  const distancia = Math.abs((q.x - p.x) * dy - (q.y - p.y) * dx) / d;
  if (red(t)) return distancia <= tolerancia;
  if (t.anchoCAD && t.anchoCAD > p.ancho + tolerancia) return false;
  if (distancia <= tolerancia || Math.abs(distancia - p.ancho / 2) <= tolerancia) return true;
  // Una envolvente mayor puede contener otro contorno estructural medido.
  // La cara interior debe coincidir con ese contorno, nunca solo caer dentro del muro.
  return (
    estructura &&
    contornos.some((c) => {
      if (
        c.doc.id !== p.doc.id ||
        !c.anchoCAD ||
        c.anchoCAD >= p.ancho ||
        Math.abs(distancia - c.anchoCAD / 2) > tolerancia
      )
        return false;
      const eje = (x: number, y: number) => Math.abs((x - p.x) * dy - (y - p.y) * dx) / d;
      const proy = (x: number, y: number) => ((x - p.x) * dx + (y - p.y) * dy) / d;
      const a = proy(c.x, c.y),
        b = proy(c.u, c.v);
      return eje(c.x, c.y) <= tolerancia && eje(c.u, c.v) <= tolerancia && Math.min(a, b) <= s && s <= Math.max(a, b);
    })
  );
}
export function cruzarPlantas(plantas: Tramo[][], piezas: Pieza[], resultados: Resultado[]) {
  const pendientes: Cruce[] = [],
    coincidencias = new Set<Resultado>();
  const indice = new Map<string, Pieza[]>(),
    pares = new Map<string, Resultado[]>();
  for (const p of piezas) {
    const k = clave(p, p.nivel);
    if (!indice.has(k)) indice.set(k, []);
    indice.get(k)!.push(p);
  }
  for (const r of resultados) {
    if (r.a.nivel !== r.b.nivel) continue;
    const k = par(r.a, r.b, r.a.nivel);
    if (!pares.has(k)) pares.set(k, []);
    pares.get(k)!.push(r);
  }
  const niveles = new Map<number, Pieza[]>();
  for (const p of piezas) {
    if (!niveles.has(p.nivel)) niveles.set(p.nivel, []);
    niveles.get(p.nivel)!.push(p);
  }
  const porGuid = new Map(resultados.map((r) => [JSON.stringify([r.a.guid, r.b.guid].sort()), r]));
  const verificados = new Map<string, boolean>();
  const grupos = new Map<string, Cruce>();
  let parcial = false;
  for (const [nivel, tramos] of plantas.entries()) {
    const contornos = tramos.filter((t) => t.doc.rol === "estructura" && t.anchoCAD && !/viga|beam/i.test(t.capa));
    const orden = [...tramos].sort((a, b) => min(a) - min(b));
    for (const [i, a] of orden.entries()) {
      for (let j = i + 1; j < orden.length && min(orden[j]) <= max(a); j++) {
        const b = orden[j];
        if (a.doc.id === b.doc.id || (!red(a) && !red(b))) continue;
        const xy = interseccion(a, b);
        if (!xy) continue;
        const k = par(a, b, nivel);
        const hit = pares
          .get(k)
          ?.filter(
            (r) =>
              r.posicion &&
              Math.hypot(r.posicion[0] - xy.x, r.posicion[1] - xy.y) <= Math.max(r.a.ancho, r.b.ancho) + 0.01,
          );
        if (hit?.length) {
          for (const r of hit) coincidencias.add(r);
          continue;
        }
        const pa = indice.get(clave(a, nivel)),
          pb = indice.get(clave(b, nivel));
        // Si ambos sólidos existen, el resultado 3D es definitivo, incluso sin choque.
        if (pa?.some((p) => cubre(p, xy)) && pb?.some((p) => cubre(p, xy))) continue;
        const [primero, segundo] = a.doc.id < b.doc.id ? [a, b] : [b, a];
        const id = JSON.stringify([
          nivel,
          primero.doc.id,
          segundo.doc.id,
          Math.round(xy.x * 1000),
          Math.round(xy.y * 1000),
        ]);
        const resolver = (t: Tramo, directas: Pieza[] | undefined) => {
          const originales = directas?.filter((p) => cubre(p, xy)) ?? [];
          if (originales.length) return originales;
          return niveles.get(nivel)?.filter((p) => equivalente(t, p, xy, contornos)) ?? [];
        };
        const aa = resolver(a, pa),
          bb = resolver(b, pb);
        if (aa.length === 1 && bb.length === 1) {
          const r = porGuid.get(JSON.stringify([aa[0].guid, bb[0].guid].sort()));
          const local =
            !!r?.posicion &&
            Math.hypot(r.posicion[0] - xy.x, r.posicion[1] - xy.y) <= Math.max(r.a.ancho, r.b.ancho) + 0.01;
          if (local) coincidencias.add(r!);
          if (verificados.size < 2000 || verificados.has(id)) verificados.set(id, local || !!verificados.get(id));
          else parcial = true;
          continue;
        }
        const previo = grupos.get(id);
        if (previo) {
          if (!previo.ha.includes(primero.h)) previo.ha.push(primero.h);
          if (!previo.hb.includes(segundo.h)) previo.hb.push(segundo.h);
          continue;
        }
        if (grupos.size >= 2000) {
          parcial = true;
          continue;
        }
        const cruce = { a: primero, b: segundo, ha: [primero.h], hb: [segundo.h], nivel, ...xy };
        grupos.set(id, cruce);
        pendientes.push(cruce);
      }
    }
  }
  for (const id of grupos.keys()) verificados.delete(id);
  return {
    coincidencias,
    recuperados: { total: verificados.size, conSolape: [...verificados.values()].filter(Boolean).length },
    parcial,
    sinModelo: pendientes.map(({ a, b, ha, hb, nivel, x, y }) => ({
      docs: [a.doc.id, b.doc.id],
      handles: [ha, hb],
      nivel,
      x,
      y,
    })),
  };
}
