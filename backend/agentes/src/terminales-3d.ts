import { capaArtefactos } from "./capas-sanitarias";
import type { Planta } from "./evidencia-3d";
import type { PlanoExtraccion } from "./tipos";
import type { Documento3d, Tramo } from "./modelo-3d";
import type { Pieza } from "./solidos-ifc";
import { ErrorPlanoIfc } from "./federacion";
export type Artefacto = Tramo & { nombre: string; contorno?: boolean };
// Un rectángulo de la capa de aparatos permite estimar la envolvente, no el tipo ni las bocas.
export function registrarContorno(pl: Planta, doc: Documento3d, capa: string, h: string, p: number[], f: number) {
  if (!capaArtefactos.test(capa) || /cota|texto|detalle|simbolog|elect/i.test(capa)) return;
  if (p.length !== 8 && p.length !== 10) return;
  const puntos = Array.from({ length: p.length / 2 }, (_, j) => [(p[2 * j] - pl.x) * f, (p[2 * j + 1] - pl.y) * f]);
  if (puntos.length === 5) {
    const ultimo = puntos.pop()!;
    if (Math.hypot(ultimo[0] - puntos[0][0], ultimo[1] - puntos[0][1]) > 0.001) return;
  }
  const xs = puntos.map((q) => q[0]),
    ys = puntos.map((q) => q[1]);
  const x = Math.min(...xs),
    u = Math.max(...xs),
    y = Math.min(...ys),
    v = Math.max(...ys);
  if (
    x < -0.05 ||
    y < -0.05 ||
    u > pl.ancho + 0.05 ||
    v > pl.fondo + 0.05 ||
    Math.min(u - x, v - y) < 0.22 ||
    Math.max(u - x, v - y) > 2.3
  )
    return;
  if (
    !puntos.every(([a, b], i) => {
      const [c, d] = puntos[(i + 1) % 4];
      return (Math.abs(a - c) < 0.001 && Math.abs(b - d) > 0.2) || (Math.abs(b - d) < 0.001 && Math.abs(a - c) > 0.2);
    }) ||
    new Set(puntos.map(([a, b]) => [a < (x + u) / 2, b < (y + v) / 2].join())).size !== 4
  )
    return;
  const lista = (pl.artefactos ??= []);
  if (lista.some((q) => Math.max(Math.abs(q.x - x), Math.abs(q.u - u), Math.abs(q.y - y), Math.abs(q.v - v)) < 0.005))
    return;
  if (lista.length >= 500) throw new ErrorPlanoIfc("Demasiados artefactos. Divide por sectores.");
  lista.push({ doc, capa, h, x, y, u, v, nombre: "Aparato sanitario", contorno: true });
}
export function leerArtefactos(pl: Planta, cad: PlanoExtraccion, doc: Documento3d, f: number) {
  const salida: Artefacto[] = [];
  for (const e of cad.entidades) {
    if (!e.bloqueCad || !e.b || !/artefact|aparato|sanitar|fixture|plumb/i.test(e.c)) continue;
    const [x, y, u, v] = e.b.map((q, i) => (q - (i % 2 ? pl.y : pl.x)) * f);
    if (
      x < -0.05 ||
      y < -0.05 ||
      u > pl.ancho + 0.05 ||
      v > pl.fondo + 0.05 ||
      Math.min(u - x, v - y) < 0.22 ||
      Math.max(u - x, v - y) > 2.3
    )
      continue;
    salida.push({ doc, x, y, u, v, h: e.h, capa: e.c, nombre: e.bloqueCad.nombre });
  }
  if (salida.length > 500) throw new ErrorPlanoIfc("Demasiados artefactos. Divide por sectores.");
  return salida;
}
const alturas = { TOILETPAN: 0.45, WASHHANDBASIN: 0.85, BATH: 0.6, SINK: 0.9, NOTDEFINED: 0.6 };
function reconocer(a: Artefacto, pl: Planta) {
  if (a.contorno) return "NOTDEFINED";
  const nombre = a.nombre.toLowerCase();
  if (/^(wc|inodoro|toilet)\b/.test(nombre)) return "TOILETPAN";
  if (/^(lm|lavamanos|lavabo|washbasin)\b/.test(nombre)) return "WASHHANDBASIN";
  if (/^(tn|tina|bañera|bathtub)\b/.test(nombre)) return "BATH";
  if (/^(lpd|lavaplatos|sink|fregadero)\b/.test(nombre)) return "SINK";
  // Bloques anónimos: requerir rótulo sanitario alineado y dimensiones compatibles.
  const ancho = a.u - a.x,
    fondo = a.v - a.y;
  if (
    !/^(?:a\$|\*u|an[oó]nim)/i.test(nombre) ||
    Math.min(ancho, fondo) > 0.55 ||
    Math.max(ancho, fondo) > 0.85 ||
    Math.max(ancho, fondo) < 0.5
  )
    return;
  const wc = pl.rotulos.filter(
    (r) =>
      r.rol === "alcantarillado" &&
      /^(w\.?c\.?|inodoro)$/i.test(r.texto.trim()) &&
      Math.max(a.x - r.x, r.x - a.u, a.y - r.y, r.y - a.v) <= 0.7 &&
      ((r.y >= a.y && r.y <= a.v) || (r.x >= a.x && r.x <= a.u)),
  );
  if (wc.length === 1) return "TOILETPAN";
}
type Boca = { p: Pieza; q: [number, number, number]; i: number };
export function conectarArtefactos(plantas: Planta[], listas: Pieza[][], altura: number) {
  const grupos = new Map<string, Boca[]>();
  for (const [i, lista] of listas.entries())
    for (const p of lista)
      for (const q of p.puertos ?? []) {
        const k = [p.color, ...[q[0], q[1], q[2] + i * altura].map((n) => Math.round(n * 1e5))].join("/");
        const g = grupos.get(k) ?? [];
        g.push({ p, q, i });
        grupos.set(k, g);
      }
  for (const [i, pl] of plantas.entries()) {
    const terminales: Pieza[] = [];
    for (const a of pl.artefactos ?? []) {
      const tipo = reconocer(a, pl);
      if (!tipo) continue;
      const w = a.u - a.x,
        d = a.v - a.y;
      terminales.push({
        ...a,
        clase: "IFCSANITARYTERMINAL",
        tipo,
        z: 0,
        alto: alturas[tipo],
        ancho: w,
        perfil: [
          [0, 0],
          [w, 0],
          [w, d],
          [0, d],
        ],
        color: "terminal",
        redes: [],
        criterio: a.contorno
          ? "Contorno sanitario cerrado. Tipo desconocido y altura estimada."
          : "Envolvente del bloque " + a.nombre + ". Tipo inferido y altura estimada.",
      });
    }
    const candidatos = new Map<Pieza, Map<string, { b: Boca; dist: number }[]>>();
    for (const grupo of grupos.values()) {
      if (grupo.length !== 1) continue;
      const b = grupo[0],
        {
          p,
          q: [x, y, z],
        } = b;
      if (b.i !== i || p.clase !== "IFCPIPESEGMENT" || Math.abs(p.zFin! - p.z) > 1 || z < -0.6) continue;
      const opciones = terminales.filter(
        (a) =>
          a.tipo !== "NOTDEFINED" &&
          !(a.tipo === "TOILETPAN" && p.color === "caliente") &&
          x >= a.x &&
          x <= a.u &&
          y >= a.y &&
          y <= a.v &&
          z <= a.alto,
      );
      if (opciones.length !== 1) continue;
      const a = opciones[0],
        dist = Math.hypot(x - (a.x + a.u) / 2, y - (a.y + a.v) / 2);
      if (!candidatos.has(a)) candidatos.set(a, new Map());
      const porRed = candidatos.get(a)!;
      const lista = porRed.get(p.color) ?? [];
      lista.push({ b, dist });
      porRed.set(p.color, lista);
    }
    for (const a of terminales) {
      for (const [red, lista] of candidatos.get(a) ?? []) {
        lista.sort((a: { dist: number }, b: { dist: number }) => a.dist - b.dist);
        if (lista.length > 1 && lista[1].dist - lista[0].dist < 0.04) continue;
        const { p, q } = lista[0].b as Boca;
        const [x, y, z] = q;
        let boca = q;
        if (z < -0.002 && red === "saneamiento") {
          boca = [x, y, 0];
          listas[i].push({
            ...p,
            x,
            y,
            u: x,
            v: y,
            z,
            zFin: 0,
            alto: -z,
            puertos: [q, boca],
            criterio: "Conexión vertical inferida al artefacto " + a.h + ". Cota estimada.",
          });
        } else if (z < 0) continue;
        (a.puertos ??= []).push(boca);
        a.redes!.push(red);
      }
      if (a.puertos) a.criterio += " Conexiones inferidas por extremos libres en huella: " + a.redes!.join(", ") + ".";
      listas[i].push(a);
    }
  }
}
