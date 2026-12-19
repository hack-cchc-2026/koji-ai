// Maqueta 3D de un plano 2D, para el panel de ver_plano. Puro.
// Los DWG/DXF no traen alturas: cada capa se pone en el nivel de su disciplina y el panel levanta
// muros y cuerpos cerrados a una altura fija. Las coordenadas van relativas al centro del dibujo
// (en coordenadas UTM los float32 de la GPU pierden precisión) y redondeadas.
// La misma caja que la vista SVG del plano: sin las entidades perdidas lejos del resto.
import { cajaDeEntidades } from "../../files/src/svg";
import type { EntidadPlano, Geo, PlanoExtraccion } from "./archivos";
import { detectarChoques, disciplinaDe, ORDEN_NIVEL } from "./choques";
import { type CapaMaqueta, type ChoqueMaqueta, type Maqueta, NIVELES } from "./maqueta-tipos";

export type { Maqueta } from "./maqueta-tipos";

/** Tope de números (coordenadas) de la maqueta: ~2 MB de JSON. Lo que pase se corta. */
export const MAX_NUMEROS = 250_000;
const MAX_CHOQUES = 200;
const TRAMOS_CIRCULO = 32;
/** Altura de piso a cielo en metros; se pasa a unidades del dibujo. */
const ALTURA_M = 2.4;
const METROS: Record<string, number> = { mm: 0.001, cm: 0.01, dm: 0.1, m: 1, km: 1000, pulgadas: 0.0254, pies: 0.3048 };

export function armarMaqueta(plano: PlanoExtraccion, max = MAX_NUMEROS): Maqueta {
  const caja = cajaDeEntidades(plano.entidades);
  const centro: [number, number] = caja ? [(caja[0] + caja[2]) / 2, (caja[1] + caja[3]) / 2] : [0, 0];
  const tamano = caja ? Math.max(caja[2] - caja[0], caja[3] - caja[1]) || 1 : 1;
  // Lo que cae lejos de la caja (una línea perdida a kilómetros) no se dibuja.
  const lejos = (b: EntidadPlano["b"]) =>
    !!b && !!caja && ((b[0] + b[2]) / 2 < caja[0] - tamano || (b[0] + b[2]) / 2 > caja[2] + tamano ||
      (b[1] + b[3]) / 2 < caja[1] - tamano || (b[1] + b[3]) / 2 > caja[3] + tamano);
  // 2,4 m en las unidades del plano, acotado a lo que se ve bien: hay planos con las unidades
  // mal declaradas (un edificio de "925 mm") y otros de kilómetros donde 2,4 m no se vería.
  const metros = METROS[plano.unidades];
  const altura = Math.min(Math.max(metros ? ALTURA_M / metros : tamano * 0.03, tamano * 0.01), tamano * 0.08);
  // Redondeo relativo al tamaño: no se ve y achica el JSON.
  const paso = 10 ** Math.floor(Math.log10(tamano / 1e5));
  const r = (v: number, c: number) => Math.round((v - c) / paso) * paso;
  const rx = (v: number) => limpiar(r(v, centro[0]));
  const ry = (v: number) => limpiar(r(v, centro[1]));

  const porCapa = new Map<string, CapaMaqueta>();
  // Primero las capas de más abajo: si hay que cortar, se pierden instalaciones sueltas, no los muros.
  const orden = [...plano.entidades].sort(
    (a, b) => NIVELES.indexOf(disciplinaDe(a.c)) - NIVELES.indexOf(disciplinaDe(b.c)),
  );
  let numeros = 0;
  let omitidas = 0;
  for (const e of orden) {
    const geos = e.partes ?? (e.geo ? [e.geo] : []);
    if (!geos.length) continue;
    if (lejos(e.b)) {
      omitidas++;
      continue;
    }
    const lineas: number[] = [];
    const cuerpos: number[][] = [];
    for (const g of geos) agregar(g, lineas, cuerpos, rx, ry);
    const n = lineas.length + cuerpos.reduce((s, c) => s + c.length, 0);
    if (!n) continue;
    if (numeros + n > max) {
      omitidas++;
      continue;
    }
    numeros += n;
    let capa = porCapa.get(e.c);
    if (!capa) porCapa.set(e.c, (capa = { nombre: e.c, disciplina: disciplinaDe(e.c), lineas: [], cuerpos: [] }));
    for (const v of lineas) capa.lineas.push(v);
    capa.cuerpos.push(...cuerpos);
  }

  return {
    unidades: plano.unidades,
    centro,
    tamano,
    altura,
    capas: [...porCapa.values()],
    choques: choquesDe(plano.entidades, rx, ry),
    omitidas,
  };
}

function choquesDe(entidades: EntidadPlano[], rx: (v: number) => number, ry: (v: number) => number): ChoqueMaqueta[] {
  let grupos;
  try {
    grupos = detectarChoques(entidades).grupos;
  } catch (error) {
    // Sin choques la maqueta igual sirve.
    console.error("maqueta: choques", error);
    return [];
  }
  return grupos
    .sort((a, b) => ORDEN_NIVEL[a.nivel] - ORDEN_NIVEL[b.nivel])
    .slice(0, MAX_CHOQUES)
    .map((g) => ({
      nivel: g.nivel,
      punto: [rx(g.punto[0]), ry(g.punto[1])],
      a: g.a.capa,
      b: g.b.capa,
      ...(g.area !== undefined ? { area: Math.round(g.area * 100) / 100 } : {}),
    }));
}

function agregar(g: Geo, lineas: number[], cuerpos: number[][], rx: (v: number) => number, ry: (v: number) => number) {
  const segmentos = (pts: number[], cerrar: boolean) => {
    const n = pts.length / 2;
    for (let i = 0; i < n - 1 + (cerrar ? 1 : 0); i++) {
      const j = (i + 1) % n;
      lineas.push(rx(pts[2 * i]), ry(pts[2 * i + 1]), rx(pts[2 * j]), ry(pts[2 * j + 1]));
    }
  };
  switch (g.k) {
    case "l":
      lineas.push(rx(g.p[0]), ry(g.p[1]), rx(g.p[2]), ry(g.p[3]));
      return;
    case "p":
      if (g.cerrada && g.p.length >= 6) cuerpos.push(g.p.map((v, i) => (i % 2 ? ry(v) : rx(v))));
      else if (g.p.length >= 4) segmentos(g.p, g.cerrada);
      return;
    case "c":
      cuerpos.push(arco(g.c, g.r, 0, 360, false).map((v, i) => (i % 2 ? ry(v) : rx(v))));
      return;
    case "a":
      segmentos(arco(g.c, g.r, g.a0, g.a1, true), false);
      return;
    case "t":
      return; // Los textos no van en la maqueta.
  }
}

/** Puntos de un arco (grados, antihorario). Con `incluirFin`, termina en el ángulo final. */
function arco(c: [number, number], r: number, a0: number, a1: number, incluirFin: boolean): number[] {
  let barrido = a1 - a0;
  if (barrido <= 0) barrido += 360;
  const tramos = Math.max(4, Math.ceil((TRAMOS_CIRCULO * barrido) / 360));
  const pts: number[] = [];
  for (let i = 0; i < tramos + (incluirFin ? 1 : 0); i++) {
    const a = ((a0 + (barrido * i) / tramos) * Math.PI) / 180;
    pts.push(c[0] + r * Math.cos(a), c[1] + r * Math.sin(a));
  }
  return pts;
}

/** Quita el ruido del redondeo en coma flotante (0.30000000000000004). */
const limpiar = (v: number) => Number(v.toPrecision(12));
