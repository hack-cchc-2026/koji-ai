import type { Observacion } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";

/**
 * Cálculos del prototipo "Ver cómo será" (la v2 del plano): dónde va cada pin en el minimapa y qué
 * verificaría Muzubi en la v2 según la decisión. Funciones puras, probadas en test/proyeccion-v2.test.ts.
 */

export type Caja = [number, number, number, number];

/** Pin de una observación con ubicación, en coordenadas del dibujo (y hacia arriba). */
export interface Pin { id: string; x: number; y: number; o: Observacion }

export function pinesDe(obs: Observacion[]): Pin[] {
  return obs.flatMap((o) => (o.ubicacion?.x != null && o.ubicacion?.y != null ? [{ id: o.id, x: o.ubicacion.x, y: o.ubicacion.y, o }] : []));
}

/**
 * La caja que se dibuja: los límites del plano si los hay y contienen a los pines; si no, la caja de
 * los pines con un margen del 15 % (y al menos 1 unidad, para que un solo pin no quede en un punto).
 */
export function cajaMinimapa(pines: { x: number; y: number }[], limites?: Caja | null): Caja | null {
  const dentro = (c: Caja) => pines.every((p) => p.x >= c[0] && p.x <= c[2] && p.y >= c[1] && p.y <= c[3]);
  if (limites && limites[2] > limites[0] && limites[3] > limites[1] && dentro(limites)) return limites;
  if (!pines.length) return null;
  const xs = pines.map((p) => p.x), ys = pines.map((p) => p.y);
  const c: Caja = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const mx = Math.max((c[2] - c[0]) * 0.15, 1), my = Math.max((c[3] - c[1]) * 0.15, 1);
  return [c[0] - mx, c[1] - my, c[2] + mx, c[3] + my];
}

/**
 * Lleva un punto del dibujo al minimapa de `ancho`×`alto` (con `margen`), manteniendo la proporción
 * del plano y dando vuelta la y (en el dibujo crece hacia arriba; en SVG, hacia abajo).
 */
export function proyector(caja: Caja, ancho: number, alto: number, margen = 12) {
  const w = caja[2] - caja[0], h = caja[3] - caja[1];
  const escala = Math.min((ancho - 2 * margen) / w, (alto - 2 * margen) / h);
  const ox = (ancho - w * escala) / 2, oy = (alto - h * escala) / 2;
  return (x: number, y: number): [number, number] => [ox + (x - caja[0]) * escala, oy + (caja[3] - y) * escala];
}

/**
 * El dibujo de fondo del minimapa: líneas y polilíneas del plano, de las capas de arquitectura si las
 * hay (muros y recintos; lo que orienta), hasta `max` trazos. Sin geometría, nada: el minimapa queda
 * con la grilla y los pines.
 */
export function trazosFondo(ex: PlanoExtraccion | undefined, max = 1200): number[][] {
  if (!ex) return [];
  const dibujables = ex.entidades.filter((e) => e.geo && (e.geo.k === "l" || e.geo.k === "p"));
  const arq = dibujables.filter((e) => /arq|muro|tabiq|recint|a-wall|wall/i.test(e.c));
  return (arq.length ? arq : dibujables).slice(0, max).map((e) => {
    const g = e.geo!;
    if (g.k === "l") return [...g.p];
    if (g.k === "p") return g.cerrada ? [...g.p, g.p[0], g.p[1]] : [...g.p];
    return [];
  }).filter((p) => p.length >= 4);
}

/** "Estar-comedor" → "el estar-comedor"; "Logia" → "la logia". */
export function conArticulo(recinto: string): string {
  const r = recinto.trim();
  const primera = r.split(/[\s-]+/)[0].toLowerCase();
  const femenino = /a$/.test(primera) && !/^(?:sistema|clima|tema|esquema|programa)$/.test(primera);
  return `${femenino ? "la" : "el"} ${r.charAt(0).toLowerCase()}${r.slice(1)}`;
}

/** Qué se mide o revisa en la v2, según de qué trata la decisión (o la observación, si no hay texto). */
const VERIFICA: [RegExp, string][] = [
  [/cielo|altura|alto\b/i, "se mide la altura de cielo"],
  [/ventilaci|celos[ií]a|ducto|extracci/i, "se revisa el ducto de ventilación"],
  [/puerta|giro/i, "se revisa el giro de la puerta"],
  [/enchufe|toma(?:corriente)?s?\b/i, "se revisa la posición del enchufe"],
  [/canalizaci/i, "se revisa el recorrido de la canalización eléctrica"],
  [/tablero/i, "se revisa el acceso al tablero"],
  [/ca[ñn]er[ií]a|tuber[ií]a|descarga|desag/i, "se revisa el recorrido de la cañería"],
  [/pasada|manguito|shaft/i, "se revisa la pasada en el muro"],
  [/calef[oó]n|gas\b/i, "se revisa la instalación de gas"],
  [/ancho|angost|pasillo|hall/i, "se mide el ancho de paso"],
];

/** "Subir el cielo del estar a 2,40 m" + recinto Estar-comedor → "se mide la altura de cielo en el estar-comedor". */
export function verificacionV2(decision: string | null, o: Pick<Observacion, "titulo" | "detalle" | "ubicacion">): string {
  const lugar = o.ubicacion?.recinto ? ` en ${conArticulo(o.ubicacion.recinto)}` : "";
  for (const fuente of [decision, o.titulo, o.detalle]) {
    if (!fuente) continue;
    const regla = VERIFICA.find(([re]) => re.test(fuente));
    if (regla) return `${regla[1]}${lugar}`;
  }
  return `se verifica que se aplicó${lugar}`;
}
