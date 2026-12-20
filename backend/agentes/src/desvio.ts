import type { Pieza } from "../../../frontend/web/src/lib/solapes-3d";
import { medirPaso } from "./paso-muro";
import { modelo3d } from "./modelo-3d";
import { lecturaModelo } from "./relectura-cad";
import { analizarSolidos } from "./patrones-3d";
import { distancia, type Ruta, type XY } from "./ruta-agua";
import { ErrorPlanoIfc } from "./ifc";
import type { Revision, PlanoExtraccion } from "./tipos";

type Leer = (v: string) => Promise<PlanoExtraccion>;
export type Propuesta = {
  id: string;
  observacion: string;
  ruta: Ruta;
  reubicado?: number[];
  libres: number;
  nivel: number;
  z: number;
  diametro: number;
  longitud: number;
  antes: number;
  despues: number;
  eliminados: number;
  aviso: string;
};
export type Aprobacion = Omit<Propuesta, "ruta"> & {
  ruta: { guid: string; puntos: number[][] };
  usuario: string;
  fecha: string;
};

export function alternativas(t: Pieza, m: Pieza, ps: Pieza[]): XY[][] {
  const a: XY = [t.x, t.y],
    b: XY = [t.u, t.v],
    l = distancia(a, b);
  if (!l || t.z !== t.zFin || t.doc.rol !== "agua" || t.clase !== "IFCPIPESEGMENT" || m.clase !== "IFCWALL") return [];
  const nx = (a[1] - b[1]) / l,
    ny = (b[0] - a[0]) / l;
  const margen = m.ancho / 2 + 2 * t.ancho + 0.05;
  const limites = ps.filter((p) => p.clase === "IFCWALL" && p.nivel === t.nivel);
  const xs = limites.flatMap((p) => [p.x, p.u]),
    ys = limites.flatMap((p) => [p.y, p.v]);
  const dentro = ([x, y]: XY) =>
    x >= Math.min(...xs) && x <= Math.max(...xs) && y >= Math.min(...ys) && y <= Math.max(...ys);
  const rutas: XY[][] = [];
  for (const d of [(m.x - a[0]) * nx + (m.y - a[1]) * ny, (m.u - a[0]) * nx + (m.v - a[1]) * ny].sort(
    (x, y) => Math.abs(x) - Math.abs(y),
  )) {
    for (const extra of [0, 0.15, 0.4, 0.8]) {
      const offset = d + (Math.sign(d) || 1) * (margen + extra);
      const desplazar = ([x, y]: XY): XY => [x + offset * nx, y + offset * ny];
      const c = desplazar(a),
        e = desplazar(b);
      if (Math.abs(offset) >= 3 * t.ancho && dentro(c) && dentro(e)) rutas.push([a, c, e, b]);
    }
  }
  return rutas;
}

export function generar(rev: Revision, leer: Leer, geometria: boolean, ruta?: Ruta | Ruta[]) {
  const m = rev.modelo3d!;
  return modelo3d(
    rev.proyecto_id,
    rev.plano,
    m.docs,
    lecturaModelo(leer, m),
    rev.unidad_ifc,
    m.altura,
    new Map(Object.entries(m.anclas)),
    geometria,
    m.contornosEstructurales === true,
    ruta,
  );
}
const clave = (r: { a: Pieza; b: Pieza }) => [r.a.guid, r.b.guid].sort().join("/");
export async function proponer(
  rev: Revision,
  observacion: string,
  leer: Leer,
  permitirReubicacion = false,
  previas: Ruta[] = [],
): Promise<Propuesta> {
  const o = rev.observaciones.find((o) => o.id === observacion);
  if (!rev.modelo3d || !o?.elementos || o.decision) throw new ErrorPlanoIfc("Selecciona una interferencia abierta.");
  const cache = new Map<string, Promise<PlanoExtraccion>>();
  const fuente: Leer = (id) => {
    if (!cache.has(id)) cache.set(id, leer(id));
    return cache.get(id)!;
  };
  const original = await analizarSolidos(generar(rev, fuente, true, previas));
  const ps = original.piezas;
  const par = ps.filter((p) => o.elementos!.some((e) => e.guid === p.guid));
  const t = par.find((p) => p.clase === "IFCPIPESEGMENT" && p.doc.rol === "agua"),
    m = par.find((p) => p.clase === "IFCWALL");
  if (!t || !m || !original.resultados.some((r) => clave(r) === clave({ a: t, b: m }) && !r.soloPlanta && r.mm > 0))
    throw new ErrorPlanoIfc("Se requiere un cruce volumétrico entre agua y muro.");
  if (rev.observaciones.some((x) => x.decision && x.elementos?.some((e) => e.guid === t.guid)))
    throw new ErrorPlanoIfc("El tramo tiene una decisión registrada.");
  const anteriores = new Set(original.resultados.map(clave));
  const puntosFijos = ps
    .filter((p) => p !== t)
    .flatMap((p) => (p.puertos ?? []).map(([x, y, z]) => [x, y, z + p.base]));
  const conectado = ([x, y]: XY) =>
    puntosFijos.some((q) => Math.hypot(q[0] - x, q[1] - y, q[2] - t.base - t.z) < 0.005);
  const libres = Number(!conectado([t.x, t.y])) + Number(!conectado([t.u, t.v]));
  const rutas = alternativas(t, m, ps);
  const fijas = rutas.length;
  if (permitirReubicacion) {
    const cambio = (r: XY[]) => distancia(r[0], [t.x, t.y]) + distancia(r[r.length - 1], [t.u, t.v]);
    rutas.push(...reubicar(t, m, ps).sort((a, b) => cambio(a) - cambio(b)));
  }
  for (const [indice, puntos] of rutas.entries()) {
    // Descartar invasiones evidentes de muros antes de reconstruir el IFC completo.
    if (
      puntos.slice(1).some(([u, v], i) => {
        const [x, y] = puntos[i];
        const tramo = { ...t, x, y, u, v };
        return ps.some((p) => p.clase === "IFCWALL" && (medirPaso(tramo, p)?.longitud ?? 0) > 0);
      })
    )
      continue;
    const ruta = { guid: t.guid, puntos };
    const nuevo = await analizarSolidos(generar(rev, fuente, true, [...previas, ruta]));
    const previos = new Set(ps.map((p) => p.guid));
    const nuevas = nuevo.piezas.filter((p) => !previos.has(p.guid));
    if (nuevas.length !== puntos.length * 2 - 3 || nuevo.piezas.some((p) => p.guid === t.guid)) continue;
    // No crear empalmes accidentales ni perder conexiones acreditadas.
    if (
      nuevas.some((p) =>
        p.puertos?.some(
          ([x, y, z]) =>
            puntosFijos.some((q) => Math.hypot(q[0] - x, q[1] - y, q[2] - z - p.base) < 0.005) &&
            Math.min(distancia([x, y], [t.x, t.y]), distancia([x, y], [t.u, t.v])) > 0.00001,
        ),
      )
    )
      continue;
    const adicionales = nuevo.resultados.filter((r) => !anteriores.has(clave(r)));

    if (adicionales.some((r) => r.estado !== "Conexión directa" || !nuevas.includes(r.a) || !nuevas.includes(r.b)))
      continue;
    const restantes = new Set(nuevo.resultados.map(clave));
    const reubicado =
      indice < fijas
        ? undefined
        : distancia(puntos[0], [t.x, t.y]) > 1e-6
          ? [t.x, t.y, ...puntos[0]]
          : [t.u, t.v, ...puntos[puntos.length - 1]];
    const base = {
      observacion,
      ruta,
      reubicado,
      libres,
      nivel: t.nivel + 1,
      z: t.base + t.z,
      diametro: t.ancho,
      longitud: puntos.slice(1).reduce((s, p, i) => s + distancia(p, puntos[i]), 0),
      antes: anteriores.size,
      despues: restantes.size,
      eliminados: original.resultados.filter((r) => !restantes.has(clave(r))).length,
      aviso:
        (reubicado
          ? "Cambia el destino de un extremo sin conexión modelada. Validar su función y nueva ubicación antes de aprobar. "
          : "") +
        (libres ? libres + " extremos sin conexión acreditada. " : "") +
        "Verificar presión, cotas, espacio de montaje y conexiones en obra.",
    };
    const bytes = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify([rev.id, base, nuevo.piezas])),
    );
    return { ...base, id: Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("") };
  }
  throw new ErrorPlanoIfc(
    permitirReubicacion
      ? "Ninguna alternativa ensayada pasó el control geométrico. El hallazgo sigue abierto."
      : "No se encontró un desvío horizontal libre manteniendo ambos extremos dentro de la planta. Extremos sin conexión acreditada: " +
        libres +
        ". El hallazgo sigue abierto.",
  );
}

// Opción independiente. Solo para extremos sin conexión ni terminal atribuible,
// previa solicitud de explorar otro destino. Mantiene la longitud del eje.
export function reubicar(t: Pieza, m: Pieza, ps: Pieza[]): XY[][] {
  if (
    t.clase !== "IFCPIPESEGMENT" ||
    t.doc.rol !== "agua" ||
    m.clase !== "IFCWALL" ||
    t.z !== t.zFin ||
    t.puertos?.length !== 2
  )
    return [];
  const a: XY = [t.x, t.y],
    b: XY = [t.u, t.v],
    l = distancia(a, b);
  if (l < 6 * t.ancho) return [];
  const muros = ps.filter((p) => p.clase === "IFCWALL" && p.nivel === t.nivel);
  const xs = muros.flatMap((p) => [p.x, p.u]),
    ys = muros.flatMap((p) => [p.y, p.v]);
  const dentro = ([x, y]: XY) =>
    x > Math.min(...xs) && x < Math.max(...xs) && y > Math.min(...ys) && y < Math.max(...ys);
  const rutas: XY[][] = [];
  for (const inicio of [true, false]) {
    const [fijo, libre] = inicio ? [a, b] : [b, a];
    if (
      ps.some(
        (p) =>
          p !== t &&
          (p.puertos?.some((q) => Math.hypot(q[0] - libre[0], q[1] - libre[1], q[2] + p.base - t.z - t.base) < 0.005) ||
            (p.clase === "IFCSANITARYTERMINAL" &&
              p.nivel === t.nivel &&
              libre[0] >= p.x - 0.05 &&
              libre[0] <= p.u + 0.05 &&
              libre[1] >= p.y - 0.05 &&
              libre[1] <= p.v + 0.05)),
      )
    )
      continue;
    const dx = (libre[0] - fijo[0]) / l,
      dy = (libre[1] - fijo[1]) / l;
    for (const signo of [1, -1]) {
      const giro: XY = [fijo[0] - (signo * dy * l) / 2, fijo[1] + (signo * dx * l) / 2];
      const fin: XY = [giro[0] - (dx * l) / 2, giro[1] - (dy * l) / 2];
      if (dentro(giro) && dentro(fin)) rutas.push(inicio ? [fijo, giro, fin] : [fin, giro, fijo]);
    }
    for (const largo of [l * 0.4, l * 0.2, Math.max(0.08, t.ancho * 3.2)]) {
      if (largo < 3 * t.ancho || l - largo < 3 * t.ancho) continue;
      const giro: XY = [fijo[0] + largo * dx, fijo[1] + largo * dy];
      for (const signo of [1, -1]) {
        const fin: XY = [giro[0] - signo * dy * (l - largo), giro[1] + signo * dx * (l - largo)];
        if (dentro(giro) && dentro(fin)) rutas.push(inicio ? [fijo, giro, fin] : [fin, giro, fijo]);
      }
    }
  }
  return rutas;
}
