// Geometría plana: áreas, perímetros, punto en polígono, cajas y huellas. Sin dependencias.
import type { Caja } from "./tipos";

export type Punto = [number, number];

/** Área con signo por la fórmula del cordón (shoelace). Positiva si los vértices van en sentido antihorario. */
export function areaConSigno(pts: Punto[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

export function perimetro(pts: Punto[], cerrada = true): number {
  let s = 0;
  const n = cerrada ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += Math.hypot(x2 - x1, y2 - y1);
  }
  return s;
}

/** Centroide de área del polígono; si el área es casi cero, el promedio de los vértices. */
export function centroide(pts: Punto[]): Punto {
  const a = areaConSigno(pts);
  if (Math.abs(a) < 1e-12) {
    const sx = pts.reduce((s, p) => s + p[0], 0);
    const sy = pts.reduce((s, p) => s + p[1], 0);
    return [sx / pts.length, sy / pts.length];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

/** Punto dentro del polígono por cruce de rayos (los bordes cuentan de forma arbitraria). */
export function puntoEnPoligono(p: Punto, pts: Punto[]): boolean {
  const [x, y] = p;
  let dentro = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i];
    const [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

export function cajaDePuntos(pts: Punto[]): Caja | null {
  if (pts.length === 0) return null;
  let [x0, y0] = pts[0];
  let [x1, y1] = pts[0];
  for (const [x, y] of pts) {
    if (x < x0) x0 = x;
    if (y < y0) y0 = y;
    if (x > x1) x1 = x;
    if (y > y1) y1 = y;
  }
  return [x0, y0, x1, y1];
}

export function unirCajas(a: Caja | null, b: Caja | null): Caja | null {
  if (!a) return b;
  if (!b) return a;
  return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
}

export function cajaContienePunto(b: Caja, [x, y]: Punto): boolean {
  return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3];
}

/** Caja de un arco antihorario de a0 a a1 (radianes): extremos más los cuadrantes que barre. */
export function cajaDeArco(cx: number, cy: number, r: number, a0: number, a1: number): Caja {
  const dosPi = Math.PI * 2;
  const barrido = (((a1 - a0) % dosPi) + dosPi) % dosPi || dosPi;
  const pts: Punto[] = [
    [cx + r * Math.cos(a0), cy + r * Math.sin(a0)],
    [cx + r * Math.cos(a0 + barrido), cy + r * Math.sin(a0 + barrido)],
  ];
  for (let k = 0; k < 4; k++) {
    const ang = (k * Math.PI) / 2;
    const rel = (((ang - a0) % dosPi) + dosPi) % dosPi;
    if (rel <= barrido) pts.push([cx + r * Math.cos(ang), cy + r * Math.sin(ang)]);
  }
  return cajaDePuntos(pts)!;
}

/** Redondea a 1e-6 para que la huella no cambie por ruido de punto flotante. */
export function redondear(n: number): number {
  const r = Math.round(n * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
}

/** Huella de 64 bits (dos FNV-1a de 32 bits) en hexadecimal. Estable y síncrona. */
export function huella(texto: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x5bd1e995;
  for (let i = 0; i < texto.length; i++) {
    const c = texto.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193);
    h2 = Math.imul(h2 ^ c, 0x5bd1e995);
    h2 ^= h2 >>> 15;
  }
  return (h1 >>> 0).toString(16).padStart(8, "0") + (h2 >>> 0).toString(16).padStart(8, "0");
}
