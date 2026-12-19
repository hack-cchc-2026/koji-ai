// Dibuja entidades de un plano como SVG. Se usa para la vista de una versión y para la
// superposición de dos versiones en la comparación.
import { unirCajas } from "./geometria";
import type { Caja, EntidadPlano, Geo } from "./tipos";

export interface Capa {
  color: string;
  entidades: EntidadPlano[];
  clase?: string; // data-capa del grupo, para que la web lo muestre u oculte
  ancho?: number; // múltiplo del grosor base
  guion?: boolean; // trazo punteado (eliminado), para no depender solo del color
  prioridad?: number; // las de mayor prioridad entran primero al límite de tamaño
}

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * Caja de la vista: encierra las entidades, salvo las que están muy lejos del resto (un bloque
 * a escala absurda o una línea perdida achicarían todo el dibujo). Se toma el rango donde
 * están los centros del 2 % al 98 %, se amplía a la mitad de su ancho por lado, y se unen las
 * cajas de las entidades cuyo centro cae ahí.
 */
export function cajaDeEntidades(...listas: EntidadPlano[][]): Caja | null {
  const cajas = listas.flat().map((e) => e.b).filter((b): b is Caja => b !== null);
  if (cajas.length < 10) return cajas.reduce<Caja | null>((a, b) => unirCajas(a, b), null);
  const rango = (vals: number[]): [number, number] => {
    vals.sort((a, b) => a - b);
    const lo = vals[Math.floor(vals.length * 0.02)];
    const hi = vals[Math.ceil(vals.length * 0.98) - 1];
    const extra = Math.max(hi - lo, 1e-9) * 0.5;
    return [lo - extra, hi + extra];
  };
  const [x0, x1] = rango(cajas.map((b) => (b[0] + b[2]) / 2));
  const [y0, y1] = rango(cajas.map((b) => (b[1] + b[3]) / 2));
  let caja: Caja | null = null;
  for (const b of cajas) {
    const cx = (b[0] + b[2]) / 2;
    const cy = (b[1] + b[3]) / 2;
    if (cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1) caja = unirCajas(caja, b);
  }
  return caja;
}

/**
 * SVG con el eje Y invertido (en CAD y crece hacia arriba). Las capas se dibujan en orden, así
 * que la última queda encima. `maxBytes` corta el dibujo si se pasa de tamaño; las capas de
 * mayor `prioridad` ocupan ese espacio primero.
 */
export function dibujarSvg(capas: Capa[], caja: Caja | null, maxBytes = 2_000_000): { svg: string; omitidas: number } {
  const [x0, y0, x1, y1] = caja ?? [0, 0, 1, 1];
  const ext = Math.max(x1 - x0, y1 - y0, 1e-9);
  const margen = ext * 0.02;
  const decimales = Math.min(6, Math.max(0, 4 - Math.floor(Math.log10(ext))));
  const n = (v: number) => {
    const s = v.toFixed(decimales);
    return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
  };
  const X = (x: number) => n(x);
  const Y = (y: number) => n(-y);
  const trazo = ext / 1000;
  const minLetra = ext / 250; // solo para textos sin altura

  const vb = [x0 - margen, -(y1 + margen), x1 - x0 + 2 * margen, y1 - y0 + 2 * margen].map(n).join(" ");
  let total = 300;
  let omitidas = 0;
  const grupos: string[] = new Array(capas.length);
  const orden = capas.map((_, i) => i).sort((i, j) => (capas[j].prioridad ?? 0) - (capas[i].prioridad ?? 0));

  for (const i of orden) {
    const capa = capas[i];
    const partes: string[] = [];
    for (const e of capa.entidades) {
      const el = elemento(e, capa.color);
      if (!el) continue;
      if (total + el.length > maxBytes) {
        omitidas++;
        continue;
      }
      total += el.length + 1;
      partes.push(el);
    }
    grupos[i] =
      `<g data-capa="${capa.clase ?? ""}" stroke="${capa.color}" fill="none" stroke-width="${n(trazo * (capa.ancho ?? 1))}"` +
      (capa.guion ? ` stroke-dasharray="${n(trazo * 6)} ${n(trazo * 4)}"` : "") +
      ` stroke-linecap="round" stroke-linejoin="round">` +
      `${partes.join("\n")}</g>`;
  }

  function elemento(e: EntidadPlano, color: string): string | null {
    if (e.partes) return e.partes.map((g) => dibujo(g, color)).filter(Boolean).join("\n") || null;
    const g = e.geo;
    if (!g) {
      // Bloques sin geometría: una cruz chica en su punto de inserción.
      if (e.t === "INSERT" && e.b) {
        const [x, y] = [e.b[0], e.b[1]];
        const r = ext / 300;
        return `<path d="M${X(x - r)} ${Y(y)}H${X(x + r)}M${X(x)} ${Y(y - r)}V${Y(y + r)}"/>`;
      }
      return null;
    }
    return dibujo(g, color);
  }

  function dibujo(g: Geo, color: string): string | null {
    switch (g.k) {
      case "l":
        return `<path d="M${X(g.p[0])} ${Y(g.p[1])}L${X(g.p[2])} ${Y(g.p[3])}"/>`;
      case "p": {
        if (g.p.length < 4) return null;
        let d = `M${X(g.p[0])} ${Y(g.p[1])}`;
        for (let i = 2; i < g.p.length; i += 2) d += `L${X(g.p[i])} ${Y(g.p[i + 1])}`;
        return `<path d="${d}${g.cerrada ? "Z" : ""}"/>`;
      }
      case "c":
        return `<circle cx="${X(g.c[0])}" cy="${Y(g.c[1])}" r="${n(g.r)}"/>`;
      case "a": {
        // Arco antihorario en CAD; con Y invertida queda horario en pantalla (sweep-flag 0).
        const barrido = (((g.a1 - g.a0) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) || 2 * Math.PI;
        const [cx, cy] = g.c;
        const xa = cx + g.r * Math.cos(g.a0);
        const ya = cy + g.r * Math.sin(g.a0);
        const xb = cx + g.r * Math.cos(g.a0 + barrido);
        const yb = cy + g.r * Math.sin(g.a0 + barrido);
        return `<path d="M${X(xa)} ${Y(ya)}A${n(g.r)} ${n(g.r)} 0 ${barrido > Math.PI ? 1 : 0} 0 ${X(xb)} ${Y(yb)}"/>`;
      }
      case "t": {
        if (!g.s) return null;
        // Altura real del texto, como en CAD: así no se encima al ver el plano completo.
        const h = g.h > 0 ? g.h : minLetra;
        const lineas = g.s.split("\n");
        const cuerpo = lineas.length === 1
          ? escapar(lineas[0])
          : lineas.map((l, i) => `<tspan x="${X(g.p[0])}" dy="${i ? n(h * 1.25) : 0}">${escapar(l)}</tspan>`).join("");
        return `<text x="${X(g.p[0])}" y="${Y(g.p[1])}" font-size="${n(h)}" stroke="none" fill="${color}">${cuerpo}</text>`;
      }
    }
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}" font-family="sans-serif">` +
    grupos.join("\n") +
    `</svg>`;
  return { svg, omitidas };
}

/** Vista de una sola versión, para el lienzo oscuro: trazos en papel apagado, textos en papel. */
export function vistaPlano(entidades: EntidadPlano[], limites: Caja | null): string {
  const lineas = entidades.filter((e) => e.geo?.k !== "t");
  const textos = entidades.filter((e) => e.geo?.k === "t");
  const { svg } = dibujarSvg(
    [{ color: "#bdb9b0", entidades: lineas }, { color: "#ece8df", entidades: textos }],
    cajaDeEntidades(entidades) ?? limites,
    8_000_000,
  );
  return svg;
}
