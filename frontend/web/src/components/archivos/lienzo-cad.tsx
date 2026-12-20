"use client";

import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { EntidadPlano, Geo, GrupoChoque, NivelChoque, PlanoExtraccion, ZonaCambio } from "@/api/archivos-tipos";
import { cx } from "@/components/ui";
import { numero } from "@/lib/formato";
import { recto } from "@/lib/cad";
import { curva, DUR, EASE, movimientoReducido } from "@/lib/movimiento";

/**
 * Lienzo CAD: dibuja las entidades del plano en un <canvas>, desde la extracción (no desde una
 * imagen). Así las líneas quedan nítidas a cualquier zoom, cada capa lleva su color del DWG y se
 * puede prender o apagar, los textos aparecen cuando el zoom los hace legibles, y se puede
 * seleccionar una entidad, ver sus propiedades y medir con imanes a extremos, medios y centros.
 *
 * Coordenadas: "mundo" = las del dibujo (y hacia arriba). La vista guarda el centro en mundo y
 * `s` = píxeles CSS por unidad de dibujo.
 */

type Caja = [number, number, number, number];
type Vista = { cx: number; cy: number; s: number };
type Punto = [number, number];

/** Cómo se pinta un grupo de entidades. En un plano hay uno por capa; en la comparación, uno por tipo de cambio. */
export interface Estilo {
  id: string;
  color: string;
  ancho?: number; // múltiplo de 1 px
  guion?: boolean;
}

export interface CapaLienzo {
  nombre: string;
  color: string;
  entidades: number;
}

interface Props {
  entidades: EntidadPlano[];
  capas: CapaLienzo[];
  /** Estilo de cada entidad. Por defecto, el de su capa. */
  estiloDe?: (e: EntidadPlano) => Estilo;
  estilosOcultos?: string[];
  recintos?: PlanoExtraccion["recintos"];
  unidades: string;
  titulo: string;
  zonas?: ZonaCambio[];
  elegida?: number | null;
  alElegir?: (i: number) => void;
  alto?: string;
  /** El panel de capas parte abierto (plano) o cerrado (comparación, que ya tiene su lista). */
  capasAbiertas?: boolean;
  /** Choques del plano (de la API de archivos). Se dibujan como miras con su nivel. */
  choques?: GrupoChoque[];
  /** Mientras se calculan los choques. */
  cargandoChoques?: boolean;
  /** Total de choques si `choques` viene recortado (la API manda hasta 200, graves primero). */
  totalChoques?: number;
  /** Conteo real de cada nivel, aunque `choques` venga recortado. */
  choquesPorNivel?: Record<NivelChoque, number>;
  /**
   * Capa de interfaz sobre el plano (p. ej. los agentes de una revisión). Recibe cómo pasar
   * coordenadas del dibujo a píxeles del lienzo y se vuelve a dibujar con cada cambio de vista.
   */
  capa?: (aPantalla: (x: number, y: number) => [number, number], tam: { w: number; h: number }) => ReactNode;
  /** Solo el dibujo, sin herramientas, barra de estado, panel ni mapa (vista chica). */
  compacto?: boolean;
  /** El mapa del plano parte abierto o cerrado (por defecto, para no tapar el encuadre inicial). */
  mapaAbierto?: boolean;
  /**
   * Zona del lienzo tapada por un panel fijo (en píxeles, medida desde la esquina inferior izquierda).
   * Al encuadrar, el dibujo se ajusta al espacio libre: el panel no se mueve, el plano le deja lugar.
   */
  reserva?: { izquierda: number; abajo: number; ancho: number; alto: number };
  /**
   * Capas que se repintan encima con otro color y opacidad moderada (p. ej. las de la disciplina
   * de un agente que está trabajando). Pásalo memorizado: cada cambio redibuja el plano.
   */
  resaltes?: { capas: ReadonlySet<string>; color: string }[];
  /** Margen en píxeles al encuadrar el dibujo completo (en vez del 4 % de aire). */
  margen?: number;
  /**
   * Pedido de encuadre desde afuera (animado; sin animación con movimiento reducido). Cambia `n`
   * para volver a pedirlo. Sin `punto`, encuadra el dibujo completo. Con `punto` (coordenadas del
   * dibujo), lo lleva a la vista solo si está fuera de ella o tapado por `evitar` (rectángulo en
   * coordenadas de la ventana, p. ej. un panel flotante). Con `acercar` (veces la escala del dibujo
   * completo), centra el punto y acerca siempre, esté o no a la vista.
   */
  foco?: { n: number; punto?: [number, number]; evitar?: () => DOMRect | null | undefined; acercar?: number } | null;
}

// ---------- Colores ACI (AutoCAD Color Index) ----------
const ACI_BASE: Record<number, string> = {
  1: "#ff3b30", 2: "#ffe600", 3: "#2bd94a", 4: "#00e5ff", 5: "#4d6bff", 6: "#ff3df2", 7: "#e8e8e8", 8: "#8a8a8a", 9: "#c0c0c0",
};
export function colorAci(i: number | null | undefined): string {
  if (i == null || i <= 0 || i === 7 || i === 256) return ACI_BASE[7];
  if (ACI_BASE[i]) return ACI_BASE[i];
  if (i >= 250) return `hsl(0 0% ${[20, 36, 52, 68, 84, 100][i - 250]}%)`;
  const h = (Math.floor(i / 10) - 1) * 15;
  const d = i % 10;
  const v = [100, 100, 80, 80, 60, 60, 50, 50, 30, 30][d];
  const sat = d % 2 ? 50 : 100;
  // HSV → HSL
  const l = (v * (1 - sat / 200)) / 100;
  const sl = l === 0 || l === 1 ? 0 : (v / 100 - l) / Math.min(l, 1 - l);
  return `hsl(${h} ${Math.round(sl * 100)}% ${Math.max(Math.round(l * 100), 42)}%)`;
}

// ---------- Geometría ----------
/**
 * Caja del dibujo sin puntos sueltos lejanos: toma los centros entre el percentil 2 y el 98 y les
 * suma un margen (fracción del rango). Para encuadrar basta un margen chico; el índice de búsqueda
 * usa uno amplio para que lo que queda en el borde siga pudiendo elegirse.
 */
function cajaRobusta(es: EntidadPlano[], margen = 0.08): Caja | null {
  const cs = es.map((e) => e.b).filter((b): b is Caja => !!b);
  if (!cs.length) return null;
  const rango = (v: number[]): [number, number] => {
    v.sort((a, b) => a - b);
    const lo = v[Math.floor(v.length * 0.02)];
    const hi = v[Math.max(0, Math.ceil(v.length * 0.98) - 1)];
    const extra = Math.max(hi - lo, 1e-9) * margen;
    return [lo - extra, hi + extra];
  };
  const [x0, x1] = rango(cs.map((b) => (b[0] + b[2]) / 2));
  const [y0, y1] = rango(cs.map((b) => (b[1] + b[3]) / 2));
  let c: Caja | null = null;
  for (const b of cs) {
    const mx = (b[0] + b[2]) / 2;
    const my = (b[1] + b[3]) / 2;
    if (mx < x0 || mx > x1 || my < y0 || my > y1) continue;
    c = c ? [Math.min(c[0], b[0]), Math.min(c[1], b[1]), Math.max(c[2], b[2]), Math.max(c[3], b[3])] : [...b];
  }
  return c;
}

const geos = (e: EntidadPlano): Geo[] => e.partes ?? (e.geo ? [e.geo] : []);

function trazar(p: Path2D, g: Geo) {
  switch (g.k) {
    case "l":
      p.moveTo(g.p[0], g.p[1]);
      p.lineTo(g.p[2], g.p[3]);
      break;
    case "p":
      if (g.p.length < 4) break;
      p.moveTo(g.p[0], g.p[1]);
      for (let i = 2; i < g.p.length; i += 2) p.lineTo(g.p[i], g.p[i + 1]);
      if (g.cerrada) p.closePath();
      break;
    case "c":
      p.moveTo(g.c[0] + g.r, g.c[1]);
      p.arc(g.c[0], g.c[1], g.r, 0, Math.PI * 2);
      break;
    case "a": {
      const a1 = g.a1 > g.a0 ? g.a1 : g.a1 + Math.PI * 2;
      p.moveTo(g.c[0] + g.r * Math.cos(g.a0), g.c[1] + g.r * Math.sin(g.a0));
      p.arc(g.c[0], g.c[1], g.r, g.a0, a1);
      break;
    }
  }
}

function distSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}

function distancia(g: Geo, x: number, y: number): number {
  switch (g.k) {
    case "l":
      return distSeg(x, y, g.p[0], g.p[1], g.p[2], g.p[3]);
    case "p": {
      let d = Infinity;
      const n = g.p.length;
      for (let i = 0; i + 3 < n; i += 2) d = Math.min(d, distSeg(x, y, g.p[i], g.p[i + 1], g.p[i + 2], g.p[i + 3]));
      if (g.cerrada && n >= 4) d = Math.min(d, distSeg(x, y, g.p[n - 2], g.p[n - 1], g.p[0], g.p[1]));
      return d;
    }
    case "c":
    case "a":
      return Math.abs(Math.hypot(x - g.c[0], y - g.c[1]) - g.r);
    case "t":
      return Math.hypot(x - g.p[0], y - g.p[1]);
  }
}

type Iman = { p: Punto; tipo: "extremo" | "medio" | "centro" | "insercion" };
function imanes(g: Geo): Iman[] {
  switch (g.k) {
    case "l":
      return [
        { p: [g.p[0], g.p[1]], tipo: "extremo" },
        { p: [g.p[2], g.p[3]], tipo: "extremo" },
        { p: [(g.p[0] + g.p[2]) / 2, (g.p[1] + g.p[3]) / 2], tipo: "medio" },
      ];
    case "p": {
      const r: Iman[] = [];
      for (let i = 0; i + 1 < g.p.length; i += 2) {
        r.push({ p: [g.p[i], g.p[i + 1]], tipo: "extremo" });
        if (i + 3 < g.p.length) r.push({ p: [(g.p[i] + g.p[i + 2]) / 2, (g.p[i + 1] + g.p[i + 3]) / 2], tipo: "medio" });
      }
      return r;
    }
    case "c":
      return [{ p: g.c, tipo: "centro" }];
    case "a":
      return [
        { p: g.c, tipo: "centro" },
        { p: [g.c[0] + g.r * Math.cos(g.a0), g.c[1] + g.r * Math.sin(g.a0)], tipo: "extremo" },
        { p: [g.c[0] + g.r * Math.cos(g.a1), g.c[1] + g.r * Math.sin(g.a1)], tipo: "extremo" },
      ];
    case "t":
      return [{ p: g.p, tipo: "insercion" }];
  }
}

function largo(g: Geo): number | null {
  if (g.k === "l") return Math.hypot(g.p[2] - g.p[0], g.p[3] - g.p[1]);
  if (g.k === "p") {
    let L = 0;
    for (let i = 0; i + 3 < g.p.length; i += 2) L += Math.hypot(g.p[i + 2] - g.p[i], g.p[i + 3] - g.p[i + 1]);
    if (g.cerrada && g.p.length >= 4) L += Math.hypot(g.p[0] - g.p[g.p.length - 2], g.p[1] - g.p[g.p.length - 1]);
    return L;
  }
  if (g.k === "c") return 2 * Math.PI * g.r;
  return null;
}
function area(g: Geo): number | null {
  if (g.k === "c") return Math.PI * g.r * g.r;
  if (g.k !== "p" || !g.cerrada) return null;
  let a = 0;
  const n = g.p.length;
  for (let i = 0; i < n; i += 2) a += g.p[i] * g.p[(i + 3) % n] - g.p[(i + 2) % n] * g.p[i + 1];
  return Math.abs(a / 2);
}

const NOMBRE_TIPO: Record<string, string> = {
  LINE: "Línea", LWPOLYLINE: "Polilínea", POLYLINE2D: "Polilínea", POLYLINE3D: "Polilínea 3D", CIRCLE: "Círculo", ARC: "Arco",
  TEXT: "Texto", MTEXT: "Texto", INSERT: "Bloque", DIMENSION: "Cota", HATCH: "Achurado", SPLINE: "Curva", ELLIPSE: "Elipse",
};

// ---------- Índice espacial ----------
const CELDAS = 96;
function indice(es: EntidadPlano[], c: Caja) {
  const w = (c[2] - c[0]) / CELDAS || 1;
  const h = (c[3] - c[1]) / CELDAS || 1;
  const celdas = new Map<number, number[]>();
  es.forEach((e, i) => {
    if (!e.b || !(e.geo || e.partes)) return;
    const i0 = Math.max(0, Math.floor((e.b[0] - c[0]) / w));
    const i1 = Math.min(CELDAS - 1, Math.floor((e.b[2] - c[0]) / w));
    const j0 = Math.max(0, Math.floor((e.b[1] - c[1]) / h));
    const j1 = Math.min(CELDAS - 1, Math.floor((e.b[3] - c[1]) / h));
    if (i1 < 0 || j1 < 0 || i0 >= CELDAS || j0 >= CELDAS) return;
    // entidades enormes (marcos, ejes largos) se buscan aparte para no llenar todas las celdas
    if ((i1 - i0 + 1) * (j1 - j0 + 1) > 400) return void (celdas.get(-1) ?? celdas.set(-1, []).get(-1)!).push(i);
    for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) (celdas.get(a * CELDAS + b) ?? celdas.set(a * CELDAS + b, []).get(a * CELDAS + b)!).push(i);
  });
  return (x: number, y: number, r: number): number[] => {
    const out = new Set<number>(celdas.get(-1) ?? []);
    const i0 = Math.floor((x - r - c[0]) / w), i1 = Math.floor((x + r - c[0]) / w);
    const j0 = Math.floor((y - r - c[1]) / h), j1 = Math.floor((y + r - c[1]) / h);
    for (let a = Math.max(0, i0); a <= Math.min(CELDAS - 1, i1); a++)
      for (let b = Math.max(0, j0); b <= Math.min(CELDAS - 1, j1); b++) celdas.get(a * CELDAS + b)?.forEach((k) => out.add(k));
    return [...out];
  };
}

/** Tokens de cada nivel (DESIGN.md): rojo para grave, ámbar de conflicto para medio, gris para leve. */
const TOKEN_NIVEL: Record<NivelChoque, string> = { grave: "--color-peligro", medio: "--color-aviso", agudo: "--color-texto-2" };
const TEXTO_NIVEL: Record<NivelChoque, string> = { grave: "text-peligro", medio: "text-aviso", agudo: "text-texto-2" };
const FONDO_NIVEL: Record<NivelChoque, string> = { grave: "bg-peligro", medio: "bg-aviso", agudo: "bg-texto-2" };
const BORDE_NIVEL: Record<NivelChoque, string> = { grave: "border-peligro", medio: "border-aviso", agudo: "border-texto-2" };
/** "agudo" se leía como más grave que "medio": en pantalla es "leve". La API sigue diciendo "agudo". */
export const NOMBRE_NIVEL: Record<NivelChoque, string> = { grave: "grave", medio: "medio", agudo: "leve" };
const ORDEN: Record<NivelChoque, number> = { grave: 0, medio: 1, agudo: 2 };
const DISCIPLINA: Record<string, string> = {
  estructura: "Estructura", sanitaria: "Sanitaria", electrica: "Eléctrica", clima: "Clima", gas: "Gas", arquitectura: "Arquitectura", otra: "Sin disciplina",
};

function PanelChoques({
  choques, porNivel, total, unidades, cargando, nivelesOff, alCambiarNivel, elegido, alElegir,
}: {
  unidades: string;
  choques?: GrupoChoque[];
  /** Conteo real por nivel: `choques` viene recortado a 200. */
  porNivel?: Record<NivelChoque, number>;
  total?: number;
  cargando: boolean;
  nivelesOff: Set<NivelChoque>;
  alCambiarNivel: (n: NivelChoque) => void;
  elegido: number | null;
  alElegir: (i: number) => void;
}) {
  if (!choques) {
    return <p className="px-3 py-4 text-meta text-texto-2">{cargando ? "Buscando interferencias en el plano…" : "No se pudieron calcular las interferencias."}</p>;
  }
  const cuenta = (n: NivelChoque) => porNivel?.[n] ?? choques.filter((g) => g.nivel === n).length;
  const recortado = total != null && total > choques.length;
  const lista = choques.map((g, i) => ({ g, i })).filter(({ g }) => !nivelesOff.has(g.nivel));
  const pos = elegido == null ? -1 : lista.findIndex((x) => x.i === elegido);
  const ir = (d: number) => lista.length && alElegir(lista[(pos + d + lista.length) % lista.length].i);
  return (
    <>
      <div className="flex gap-1 border-b border-borde px-2 py-2" role="group" aria-label="Niveles de interferencia visibles">
        {(["grave", "medio", "agudo"] as const).map((n) => {
          const on = !nivelesOff.has(n);
          return (
            <button
              key={n}
              type="button"
              aria-pressed={on}
              onClick={() => alCambiarNivel(n)}
              className={cx("flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap border px-1.5 py-1 font-mono text-rotulo uppercase", on ? "border-borde-fuerte text-texto" : "border-borde text-texto-3 line-through")}
            >
              <span className={cx("size-2 shrink-0 border", BORDE_NIVEL[n], on && FONDO_NIVEL[n])} aria-hidden />
              {NOMBRE_NIVEL[n]} {numero(cuenta(n))}
            </button>
          );
        })}
      </div>
      {recortado && (
        <p className="border-b border-borde px-3 py-1.5 text-rotulo text-texto-3">
          Se listan los {numero(choques.length)} más graves de {numero(total)}.
        </p>
      )}
      {lista.length === 0 ? (
        <p className="px-3 py-4 text-meta text-texto-2">{choques.length ? "Ninguna interferencia con los niveles elegidos." : "No se encontraron interferencias en este plano."}</p>
      ) : (
        <ol className="flex-1 divide-y divide-borde overflow-auto">
          {lista.slice(0, 200).map(({ g, i }) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => alElegir(i)}
                aria-current={elegido === i}
                className={cx("block w-full border-l-2 px-3 py-2 text-left hover:bg-superficie-2", elegido === i ? "border-acento bg-superficie-2" : "border-transparent")}
              >
                <span className={cx("flex items-center gap-1.5 font-mono text-rotulo font-bold uppercase", TEXTO_NIVEL[g.nivel])}>
                  {NOMBRE_NIVEL[g.nivel]}
                  {g.choques > 1 && <span className="font-normal normal-case text-texto-3">· {numero(g.choques)} piezas</span>}
                  {g.area != null && <span className="ml-auto font-normal normal-case text-texto-3">{numero(g.area, 2)} {unidades}²</span>}
                </span>
                <span className="block truncate font-mono text-rotulo text-texto" title={g.a.capa}>{g.a.capa}</span>
                <span className="block truncate font-mono text-rotulo text-texto-2" title={g.b.capa}>× {g.b.capa}{g.a.capa === g.b.capa && <span className="text-texto-3"> (misma capa)</span>}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
      <div className="flex items-center justify-between border-t border-borde px-1 py-1">
        <button type="button" className="px-2 py-1 text-meta text-texto-2 hover:text-texto" onClick={() => ir(-1)} title="Interferencia anterior (K)">← Anterior</button>
        <span className="font-mono text-rotulo text-texto-3">{pos < 0 ? "—" : pos + 1} de {lista.length}</span>
        <button type="button" className="px-2 py-1 text-meta text-texto-2 hover:text-texto" onClick={() => ir(1)}>Siguiente →</button>
      </div>
    </>
  );
}

const TONO_ZONA = (z: ZonaCambio) =>
  z.modificadas >= z.agregadas && z.modificadas >= z.eliminadas ? "bg-diff-modificado" : z.eliminadas >= z.agregadas ? "bg-diff-eliminado" : "bg-diff-agregado";

/** Zonas con cambios (comparación): lista con anterior y siguiente. N y Shift+N también recorren. */
function PanelZonas({ zonas, elegida, alElegir }: { zonas: ZonaCambio[]; elegida: number | null; alElegir: (i: number) => void }) {
  const ir = (d: number) => alElegir(elegida == null ? (d > 0 ? 0 : zonas.length - 1) : (elegida + d + zonas.length) % zonas.length);
  return (
    <>
      <ol className="flex-1 divide-y divide-borde overflow-auto">
        {zonas.map((z, i) => (
          <li key={i}>
            <button
              type="button"
              onClick={() => alElegir(i)}
              aria-current={elegida === i}
              className={cx("flex w-full gap-3 border-l-2 px-3 py-2.5 text-left hover:bg-superficie-2", elegida === i ? "border-acento bg-superficie-2" : "border-transparent")}
            >
              <span className={cx("mt-0.5 grid size-6 shrink-0 place-items-center font-mono text-rotulo font-semibold text-sobre-claro", TONO_ZONA(z))}>{i + 1}</span>
              <span className="min-w-0 flex-1">
                {/* En palabras: «1 modificado», no «~1» */}
                <span className="flex flex-wrap gap-x-2 text-meta">
                  {z.eliminadas > 0 && <span className="text-diff-eliminado">{numero(z.eliminadas)} {z.eliminadas === 1 ? "eliminado" : "eliminados"}</span>}
                  {z.modificadas > 0 && <span className="text-diff-modificado">{numero(z.modificadas)} {z.modificadas === 1 ? "modificado" : "modificados"}</span>}
                  {z.agregadas > 0 && <span className="text-diff-agregado">{numero(z.agregadas)} {z.agregadas === 1 ? "agregado" : "agregados"}</span>}
                </span>
                <span className="block truncate text-meta text-texto-3" title={z.capas.join(" · ")}>
                  {z.capas.length === 1 ? "en la capa " : "en las capas "}<span className="font-mono">{z.capas.join(" · ")}</span>
                </span>
              </span>
            </button>
          </li>
        ))}
      </ol>
      <div className="flex items-center justify-between border-t border-borde px-1 py-1">
        <button type="button" className="px-2 py-1 text-meta text-texto-2 hover:text-texto" onClick={() => ir(-1)} title="Zona anterior (Shift+N)">← Anterior</button>
        <span className="font-mono text-rotulo text-texto-3">{elegida == null ? `${zonas.length} ${zonas.length === 1 ? "zona" : "zonas"}` : `${elegida + 1} de ${zonas.length}`}</span>
        <button type="button" className="px-2 py-1 text-meta text-texto-2 hover:text-texto" onClick={() => ir(1)} title="Zona siguiente (N)">Siguiente →</button>
      </div>
    </>
  );
}

type Herramienta = "mover" | "seleccionar" | "medir";
type Pestana = "zonas" | "choques" | "capas";

/** El canvas no entiende var(): las familias se leen ya resueltas del CSS. */
function familias(el: Element) {
  const cs = getComputedStyle(el);
  return {
    mono: cs.getPropertyValue("--font-mono").trim() || "ui-monospace, monospace",
    sans: cs.getPropertyValue("--font-sans").trim() || "system-ui, sans-serif",
  };
}

/** Elementos de interfaz sobre el lienzo (tarjetas, mapa, marcas): no seleccionan ni mueven el dibujo. */
const SOBRE_LIENZO = "[data-sobre-lienzo], button, a, input";
const esInterfaz = (t: EventTarget | null) => t instanceof Element && !!t.closest(SOBRE_LIENZO);

export function LienzoCad({
  entidades, capas, estiloDe, estilosOcultos = [], recintos = [], unidades, titulo, zonas = [], elegida = null, alElegir, alto = "h-[calc(100dvh-17rem)] min-h-[440px]", capasAbiertas = true, choques, cargandoChoques = false, totalChoques, choquesPorNivel, capa, compacto = false, mapaAbierto = false, reserva, resaltes, margen, foco,
}: Props) {
  const marco = useRef<HTMLDivElement>(null);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const [vistaUsuario, setVista] = useState<Vista | null>(null);
  const [herramienta, setHerramienta] = useState<Herramienta>("seleccionar");
  const [apagadas, setApagadas] = useState<Set<string>>(new Set());
  const [textos, setTextos] = useState(true);
  const [verRecintos, setVerRecintos] = useState(false);
  const conZonas = zonas.length > 0;
  const conChoques = choques !== undefined || cargandoChoques;
  const [panelCapas, setPanelCapas] = useState(capasAbiertas || conChoques || conZonas);
  // Con varios lienzos en la página (p. ej. uno compacto), solo el grande escucha el teclado.
  const [pestana, setPestana] = useState<Pestana>(conZonas ? "zonas" : conChoques ? "choques" : "capas");
  const [verMapa, setVerMapa] = useState(mapaAbierto);
  const [nivelesOff, setNivelesOff] = useState<Set<NivelChoque>>(new Set());
  const [choqueSel, setChoqueSel] = useState<number | null>(null);
  const [filtroCapa, setFiltroCapa] = useState("");
  const [cursor, setCursor] = useState<Punto | null>(null);
  const [sobre, setSobre] = useState<number | null>(null);
  const [elegidaEnt, setElegidaEnt] = useState<number | null>(null);
  const [iman, setIman] = useState<Iman | null>(null);
  const [medida, setMedida] = useState<{ a: Punto; b: Punto | null } | null>(null);
  // Shift: medir solo en horizontal o vertical, como el «orto» de AutoCAD.
  const [orto, setOrto] = useState(false);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === "Shift" && setOrto(e.type === "keydown");
    window.addEventListener("keydown", tecla);
    window.addEventListener("keyup", tecla);
    return () => {
      window.removeEventListener("keydown", tecla);
      window.removeEventListener("keyup", tecla);
    };
  }, []);
  const arrastre = useRef<{ x: number; y: number; v: Vista; movio: boolean } | null>(null);

  // ---- preparación (una vez por plano) ----
  const caja = useMemo(() => cajaRobusta(entidades), [entidades]);
  const colorCapa = useMemo(() => new Map(capas.map((c) => [c.nombre, c.color])), [capas]);
  const estilo = useCallback(
    (e: EntidadPlano): Estilo => estiloDe?.(e) ?? { id: e.c, color: colorCapa.get(e.c) ?? ACI_BASE[7] },
    [estiloDe, colorCapa],
  );
  const lotes = useMemo(() => {
    // Un Path2D por (estilo, capa): pocas llamadas a stroke() aunque haya decenas de miles de entidades.
    const m = new Map<string, { capa: string; est: Estilo; path: Path2D; textos: { x: number; y: number; h: number; s: string }[] }>();
    for (const e of entidades) {
      const est = estilo(e);
      const k = `${est.id}\u0000${e.c}`;
      let l = m.get(k);
      if (!l) m.set(k, (l = { capa: e.c, est, path: new Path2D(), textos: [] }));
      for (const g of geos(e)) {
        if (g.k === "t") {
          if (g.s) l.textos.push({ x: g.p[0], y: g.p[1], h: g.h || 0, s: g.s });
        } else trazar(l.path, g);
      }
    }
    return [...m.values()];
  }, [entidades, estilo]);
  const cajaIndice = useMemo(() => cajaRobusta(entidades, 0.5), [entidades]);
  const buscar = useMemo(() => (cajaIndice ? indice(entidades, cajaIndice) : null), [entidades, cajaIndice]);
  const porHandle = useMemo(() => {
    const m = new Map<string, number>();
    entidades.forEach((e, i) => m.set(e.h, i));
    return m;
  }, [entidades]);
  const visiblesChoque = useMemo(
    () => (choques ?? []).map((g, i) => ({ g, i })).filter(({ g }) => !nivelesOff.has(g.nivel)),
    [choques, nivelesOff],
  );

  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTam({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const encuadrar = useCallback(
    (c: Caja, aire = 1.1): Vista | null => {
      if (!caja || !tam.w) return null;
      const ext = Math.max(caja[2] - caja[0], caja[3] - caja[1]);
      const w = Math.max(c[2] - c[0], ext * 0.03);
      const h = Math.max(c[3] - c[1], ext * 0.03);
      const centro = { cx: (c[0] + c[2]) / 2, cy: (c[1] + c[3]) / 2 };
      if (!reserva) return { ...centro, s: Math.min(tam.w / (w * aire), tam.h / (h * aire)) };
      // Dos espacios libres posibles: a la derecha del panel o encima de él. Se usa el que deja el dibujo más grande.
      const separacion = 8; // px entre el panel y el dibujo
      const minimo = 80; // px: un espacio más angosto no sirve para mostrar el plano
      const libres = [
        { x0: reserva.izquierda + reserva.ancho + separacion, y0: 0, x1: tam.w, y1: tam.h },
        { x0: 0, y0: 0, x1: tam.w, y1: tam.h - (reserva.abajo + reserva.alto + separacion) },
      ].filter((l) => l.x1 - l.x0 > minimo && l.y1 - l.y0 > minimo);
      if (!libres.length) return { ...centro, s: Math.min(tam.w / (w * aire), tam.h / (h * aire)) };
      const mejor = libres
        .map((l) => ({ l, s: Math.min((l.x1 - l.x0) / (w * aire), (l.y1 - l.y0) / (h * aire)) }))
        .reduce((a, b) => (b.s > a.s ? b : a));
      const { l, s: esc } = mejor;
      // Centrar el dibujo en el espacio libre, no en el lienzo completo.
      return { cx: centro.cx - ((l.x0 + l.x1) / 2 - tam.w / 2) / esc, cy: centro.cy + ((l.y0 + l.y1) / 2 - tam.h / 2) / esc, s: esc };
    },
    [caja, tam, reserva],
  );
  /** El dibujo completo: con `margen`, ocupa el lienzo dejando esos píxeles a cada lado. */
  const completo = useCallback((): Vista | null => {
    if (!caja || !tam.w) return null;
    if (margen == null) return encuadrar(caja, 1.04);
    const w = Math.max(caja[2] - caja[0], 1e-9);
    const h = Math.max(caja[3] - caja[1], 1e-9);
    const s = Math.min(Math.max(tam.w - 2 * margen, 40) / w, Math.max(tam.h - 2 * margen, 40) / h);
    return { cx: (caja[0] + caja[2]) / 2, cy: (caja[1] + caja[3]) / 2, s };
  }, [caja, tam, margen, encuadrar]);
  const sTodo = caja && tam.w ? Math.min(tam.w / (caja[2] - caja[0]), tam.h / (caja[3] - caja[1])) / 1.04 : 1;

  const inicial = useMemo(() => {
    if (!caja || !tam.w) return null;
    if (zonas.length) {
      const u = zonas.map((z) => z.caja).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
      if (((u[2] - u[0]) * (u[3] - u[1])) / ((caja[2] - caja[0]) * (caja[3] - caja[1])) < 0.33) return encuadrar(u, 1.6);
    }
    return completo();
  }, [caja, tam.w, zonas, encuadrar, completo]);
  const vista = vistaUsuario ?? inicial;

  const [elegidaPrevia, setElegidaPrevia] = useState(elegida);
  if (elegida !== elegidaPrevia) {
    setElegidaPrevia(elegida);
    if (elegida != null && zonas[elegida]) setVista(encuadrar(zonas[elegida].caja, 2.4));
  }

  const aMundo = useCallback((px: number, py: number, v: Vista): Punto => [(px - tam.w / 2) / v.s + v.cx, -((py - tam.h / 2) / v.s) + v.cy], [tam]);
  const aPantalla = useCallback((x: number, y: number, v: Vista): Punto => [(x - v.cx) * v.s + tam.w / 2, -(y - v.cy) * v.s + tam.h / 2], [tam]);

  const zoomEn = useCallback(
    (f: number, px = tam.w / 2, py = tam.h / 2) =>
      setVista((prev) => {
        const v = prev ?? inicial;
        if (!v) return prev;
        const s = Math.min(sTodo * 400, Math.max(sTodo * 0.4, v.s * f));
        const [wx, wy] = [(px - tam.w / 2) / v.s + v.cx, -((py - tam.h / 2) / v.s) + v.cy];
        return { s, cx: wx - (px - tam.w / 2) / s, cy: wy + (py - tam.h / 2) / s };
      }),
    [tam, inicial, sTodo],
  );
  const verTodo = useCallback(() => {
    const v = completo();
    if (v) setVista(v);
  }, [completo]);
  const elegirChoque = useCallback(
    (i: number) => {
      const g = choques?.[i];
      if (!g) return;
      setChoqueSel(i);
      setElegidaEnt(null);
      const ext = caja ? Math.max(caja[2] - caja[0], caja[3] - caja[1]) * 0.02 : 1;
      setVista(encuadrar([g.punto[0] - ext, g.punto[1] - ext, g.punto[0] + ext, g.punto[1] + ext], 1));
    },
    [choques, caja, encuadrar],
  );

  // ---- encuadre pedido desde afuera (animado) ----
  const animacion = useRef(0);
  const vistaActual = useRef(vista);
  useEffect(() => {
    vistaActual.current = vista;
  });
  const animarA = useCallback((destino: Vista) => {
    cancelAnimationFrame(animacion.current);
    const desde = vistaActual.current;
    if (!desde || movimientoReducido()) return setVista(destino);
    const t0 = performance.now();
    const dur = DUR.largo * 1000;
    const suave = curva(EASE.estandar);
    const paso = (ahora: number) => {
      const k = suave(Math.min(1, (ahora - t0) / dur));
      // La escala se interpola en logaritmo: el acercamiento se siente parejo.
      const s = Math.exp(Math.log(desde.s) + (Math.log(destino.s) - Math.log(desde.s)) * k);
      setVista({ cx: desde.cx + (destino.cx - desde.cx) * k, cy: desde.cy + (destino.cy - desde.cy) * k, s });
      if (k < 1) animacion.current = requestAnimationFrame(paso);
    };
    animacion.current = requestAnimationFrame(paso);
  }, []);
  useEffect(() => () => cancelAnimationFrame(animacion.current), []);
  const focoPrevio = useRef(foco?.n);
  useEffect(() => {
    if (!foco || foco.n === focoPrevio.current || !tam.w) return;
    focoPrevio.current = foco.n;
    const v = vistaActual.current;
    const todo = completo();
    if (!v || !todo) return;
    if (!foco.punto) return animarA(todo);
    if (foco.acercar) return animarA({ s: todo.s * foco.acercar, cx: foco.punto[0], cy: foco.punto[1] });
    // Zona segura: lejos de los bordes (título arriba, controles abajo) y fuera del panel a evitar.
    const seguro = { x0: 24, y0: 64, x1: tam.w - 48, y1: tam.h - 64 };
    const m = marco.current?.getBoundingClientRect();
    const r = foco.evitar?.();
    const tapa = m && r && r.width > 0 ? { x0: r.left - m.left - 40, y0: r.top - m.top - 16, x1: r.right - m.left + 16, y1: r.bottom - m.top + 40 } : null;
    const s = Math.max(v.s, todo.s);
    const [px, py] = aPantalla(foco.punto[0], foco.punto[1], { ...v, s });
    const dentro = px >= seguro.x0 && px <= seguro.x1 && py >= seguro.y0 && py <= seguro.y1;
    const tapado = tapa && px >= tapa.x0 && px <= tapa.x1 && py >= tapa.y0 && py <= tapa.y1;
    if (dentro && !tapado && s <= v.s * 1.001) return;
    // Destino: el centro de la zona segura; si el panel lo tapa, el centro del espacio a su derecha o encima.
    let [ox, oy] = [(seguro.x0 + seguro.x1) / 2, (seguro.y0 + seguro.y1) / 2];
    if (tapa && ox >= tapa.x0 && ox <= tapa.x1 && oy >= tapa.y0 && oy <= tapa.y1) {
      if (seguro.x1 - tapa.x1 > 80) ox = (tapa.x1 + seguro.x1) / 2;
      else oy = (seguro.y0 + Math.max(seguro.y0 + 40, tapa.y0)) / 2;
    }
    animarA({ s, cx: foco.punto[0] - (ox - tam.w / 2) / s, cy: foco.punto[1] + (oy - tam.h / 2) / s });
  }, [foco, tam, completo, aPantalla, animarA]);

  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const rueda = (e: WheelEvent) => {
      // Sobre lo que flota encima del plano, la rueda solo desplaza si eso se puede desplazar; nunca la página.
      const sobre = e.target instanceof Element ? e.target.closest("[data-sobre-lienzo]") : null;
      if (sobre && !sobre.hasAttribute("data-pin")) {
        for (let n = e.target as Element | null; n && n !== el; n = n.parentElement) {
          if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;
        }
        e.preventDefault();
        return;
      }
      e.preventDefault();
      cancelAnimationFrame(animacion.current);
      const r = el.getBoundingClientRect();
      zoomEn(Math.exp(-e.deltaY * 0.0018), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", rueda, { passive: false });
    return () => el.removeEventListener("wheel", rueda);
  }, [zoomEn]);

  // ---- dibujo ----
  const ocultosEst = useMemo(() => new Set(estilosOcultos), [estilosOcultos]);
  useEffect(() => {
    const cv = lienzo.current;
    if (!cv || !vista || !tam.w) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(tam.w * dpr);
    cv.height = Math.round(tam.h * dpr);
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, cv.width, cv.height);
    const tx = dpr * (tam.w / 2 - vista.cx * vista.s);
    const ty = dpr * (tam.h / 2 + vista.cy * vista.s);
    const mundo = () => ctx.setTransform(dpr * vista.s, 0, 0, -dpr * vista.s, tx, ty);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const fam = familias(cv);
    const css = getComputedStyle(cv);
    const colorNivel = (n: NivelChoque) => css.getPropertyValue(TOKEN_NIVEL[n]).trim();
    // Un estilo puede traer un token (`var(--color-…)`): el canvas necesita el valor resuelto.
    const resolver = (c: string) => (c.startsWith("var(") ? css.getPropertyValue(c.slice(4, -1).split(",")[0].trim()).trim() : c);

    for (const l of lotes) {
      if (apagadas.has(l.capa) || ocultosEst.has(l.est.id)) continue;
      mundo();
      ctx.strokeStyle = resolver(l.est.color);
      ctx.lineWidth = (l.est.ancho ?? 1) / vista.s;
      ctx.setLineDash(l.est.guion ? [6 / vista.s, 4 / vista.s] : []);
      ctx.stroke(l.path);
    }
    ctx.setLineDash([]);

    // Capas resaltadas: encima del gris, con el color pedido y opacidad moderada.
    if (resaltes?.length) {
      mundo();
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = 1.5 / vista.s;
      for (const r of resaltes) {
        ctx.strokeStyle = resolver(r.color);
        for (const l of lotes) if (r.capas.has(l.capa) && !apagadas.has(l.capa) && !ocultosEst.has(l.est.id)) ctx.stroke(l.path);
      }
      ctx.globalAlpha = 1;
    }

    // Textos: solo los que se leen (≥ 5 px), como hace CAD al alejarse.
    if (textos) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textBaseline = "alphabetic";
      for (const l of lotes) {
        if (apagadas.has(l.capa) || ocultosEst.has(l.est.id) || !l.textos.length) continue;
        ctx.fillStyle = resolver(l.est.color);
        for (const t of l.textos) {
          const px = t.h * vista.s;
          if (px < 5) continue;
          const [x, y] = [(t.x - vista.cx) * vista.s + tam.w / 2, -(t.y - vista.cy) * vista.s + tam.h / 2];
          if (x < -400 || x > tam.w + 50 || y < -50 || y > tam.h + px) continue;
          ctx.font = `${px}px ${fam.mono}`;
          const lineas = t.s.split("\n");
          lineas.forEach((ln, i) => ctx.fillText(ln, x, y + i * px * 1.25));
        }
      }
    }

    // Resaltes: entidad bajo el cursor y la elegida.
    const resaltar = (i: number | null, color: string, ancho: number) => {
      if (i == null) return;
      const p = new Path2D();
      geos(entidades[i]).forEach((g) => (g.k === "t" ? p.rect(g.p[0], g.p[1], (g.h || 1) * g.s.length * 0.6, g.h || 1) : trazar(p, g)));
      mundo();
      ctx.strokeStyle = color;
      ctx.lineWidth = ancho / vista.s;
      ctx.stroke(p);
    };
    const acento = css.getPropertyValue("--color-acento").trim();
    resaltar(sobre, acento, 2);
    resaltar(elegidaEnt, acento, 3);
    const sel = choqueSel != null ? choques?.[choqueSel] : null;
    if (sel) for (const h of [...sel.a.handles, ...sel.b.handles]) resaltar(porHandle.get(h) ?? null, colorNivel(sel.nivel), 3);

    // Miras de choques: tamaño fijo en pantalla; etiqueta solo si no hay demasiadas a la vista.
    if (visiblesChoque.length) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const enVista = visiblesChoque
        .map(({ g, i }) => ({ g, i, x: (g.punto[0] - vista.cx) * vista.s + tam.w / 2, y: -(g.punto[1] - vista.cy) * vista.s + tam.h / 2 }))
        .filter((m) => m.x > -20 && m.y > -20 && m.x < tam.w + 20 && m.y < tam.h + 20);
      const etiquetas = enVista.length <= 40;
      // agudos primero: los graves quedan encima
      enVista.sort((a, b) => ORDEN[b.g.nivel] - ORDEN[a.g.nivel]);
      for (const { g, i, x, y } of enVista) {
        const c = colorNivel(g.nivel);
        const r = g.nivel === "agudo" ? 5 : 8;
        ctx.strokeStyle = c;
        ctx.lineWidth = i === choqueSel ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.moveTo(x - r - 5, y);
        ctx.lineTo(x - r + 3, y);
        ctx.moveTo(x + r - 3, y);
        ctx.lineTo(x + r + 5, y);
        ctx.moveTo(x, y - r - 5);
        ctx.lineTo(x, y - r + 3);
        ctx.moveTo(x, y + r - 3);
        ctx.lineTo(x, y + r + 5);
        ctx.stroke();
        if (etiquetas && g.nivel !== "agudo") {
          ctx.font = `700 11px ${fam.mono}`;
          ctx.fillStyle = c;
          ctx.fillText(NOMBRE_NIVEL[g.nivel].toUpperCase(), x + r + 7, y - r - 1);
        }
      }
    }

    // Recintos: etiqueta y área en su centro.
    if (verRecintos) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.textAlign = "center";
      for (const r of recintos) {
        const lado = Math.sqrt(r.area) * vista.s;
        if (lado < 46) continue;
        const [x, y] = [(r.centro[0] - vista.cx) * vista.s + tam.w / 2, -(r.centro[1] - vista.cy) * vista.s + tam.h / 2];
        if (x < 0 || y < 0 || x > tam.w || y > tam.h) continue;
        const etiqueta = r.etiqueta ?? "Recinto";
        const medida = `${numero(r.area, 2)} ${unidades}²`;
        ctx.font = `600 13px ${fam.sans}`;
        const ancho = Math.max(ctx.measureText(etiqueta).width, (ctx.font = `11px ${fam.mono}`, ctx.measureText(medida).width)) + 16;
        ctx.fillStyle = css.getPropertyValue("--color-acento-fondo").trim();
        ctx.fillRect(x - ancho / 2, y - 18, ancho, 34);
        ctx.fillStyle = acento;
        ctx.font = `600 13px ${fam.sans}`;
        ctx.fillText(etiqueta, x, y - 3);
        ctx.font = `11px ${fam.mono}`;
        ctx.fillText(medida, x, y + 11);
      }
      ctx.textAlign = "start";
    }
  }, [lotes, vista, tam, apagadas, ocultosEst, textos, sobre, elegidaEnt, verRecintos, recintos, entidades, unidades, visiblesChoque, choqueSel, choques, porHandle, resaltes]);

  // ---- interacción ----
  const cercana = useCallback(
    (x: number, y: number, v: Vista): number | null => {
      if (!buscar) return null;
      const r = 7 / v.s;
      let mejor: number | null = null;
      let dmin = r;
      for (const i of buscar(x, y, r)) {
        const e = entidades[i];
        if (apagadas.has(e.c) || ocultosEst.has(estilo(e).id)) continue;
        for (const g of geos(e)) {
          const d = g.k === "t" ? (e.b && x >= e.b[0] && x <= e.b[2] && y >= e.b[1] && y <= e.b[3] ? 0 : Infinity) : distancia(g, x, y);
          if (d < dmin) {
            dmin = d;
            mejor = i;
          }
        }
      }
      return mejor;
    },
    [buscar, entidades, apagadas, ocultosEst, estilo],
  );
  const imanCerca = useCallback(
    (x: number, y: number, v: Vista): Iman | null => {
      if (!buscar) return null;
      const r = 12 / v.s;
      let mejor: Iman | null = null;
      let dmin = r;
      for (const i of buscar(x, y, r)) {
        const e = entidades[i];
        if (apagadas.has(e.c)) continue;
        for (const g of geos(e))
          for (const m of imanes(g)) {
            const d = Math.hypot(m.p[0] - x, m.p[1] - y);
            if (d < dmin) {
              dmin = d;
              mejor = m;
            }
          }
      }
      return mejor;
    },
    [buscar, entidades, apagadas],
  );

  useEffect(() => {
    if (compacto) return;
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, [contenteditable]")) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") {
        setMedida(null);
        setElegidaEnt(null);
        setChoqueSel(null);
      } else if (e.key === "f" || e.key === "F") verTodo();
      else if (e.key === "m" || e.key === "M") setHerramienta("medir");
      else if (e.key === "v" || e.key === "V") setHerramienta("seleccionar");
      else if (e.key === "h" || e.key === "H") setHerramienta("mover");
      else if ((e.key === "n" || e.key === "N") && zonas.length && alElegir) {
        // N siguiente zona, Shift+N la anterior, como DWG Compare.
        const d = e.shiftKey ? -1 : 1;
        alElegir(elegida == null ? (d > 0 ? 0 : zonas.length - 1) : (elegida + d + zonas.length) % zonas.length);
        setPestana("zonas");
      } else if ((e.key === "j" || e.key === "k") && visiblesChoque.length) {
        // J siguiente choque, K el anterior, dentro de los niveles visibles.
        const pos = visiblesChoque.findIndex((x) => x.i === choqueSel);
        const d = e.key === "j" ? 1 : -1;
        const sig = pos < 0 ? (d > 0 ? 0 : visiblesChoque.length - 1) : (pos + d + visiblesChoque.length) % visiblesChoque.length;
        elegirChoque(visiblesChoque[sig].i);
        setPestana("choques");
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [compacto, verTodo, zonas.length, alElegir, elegida, visiblesChoque, choqueSel, elegirChoque]);

  // Marcas de zonas (comparación): tamaño fijo, agrupadas si quedan a menos de 30 px.
  const marcas = useMemo(() => {
    if (!vista) return [];
    const gs: { x: number; y: number; idx: number[] }[] = [];
    zonas.forEach((z, i) => {
      const [x0, y0] = aPantalla(z.caja[2], z.caja[3], vista);
      const [x, y] = [x0 + 14, y0 - 14];
      const g = gs.find((g) => Math.hypot(g.x - x, g.y - y) < 30);
      if (g) g.idx.push(i);
      else gs.push({ x, y, idx: [i] });
    });
    return gs;
  }, [zonas, vista, aPantalla]);

  const ent = elegidaEnt != null ? entidades[elegidaEnt] : null;
  const capasFiltradas = capas.filter((c) => c.nombre.toLowerCase().includes(filtroCapa.toLowerCase()));
  const pinta = (p: Punto) => (vista ? aPantalla(p[0], p[1], vista) : [0, 0]);
  const herr = (activo: boolean) =>
    cx(
      "relative grid size-8 place-items-center text-meta",
      // Nombre de la herramienta al instante, a la derecha, sin esperar el tooltip del navegador
      "after:pointer-events-none after:absolute after:left-full after:top-1/2 after:z-40 after:ml-2 after:hidden after:-translate-y-1/2 after:whitespace-nowrap after:border after:border-borde-fuerte after:bg-superficie after:px-2 after:py-1 after:font-sans after:text-meta after:font-normal after:text-texto after:content-[attr(data-tip)] hover:after:block focus-visible:after:block",
      activo ? "bg-acento-fondo text-acento" : "text-texto-2 hover:bg-superficie-2 hover:text-texto",
    );
  const u = unidades;

  if (!caja) return <p className="border border-borde p-4 text-cuerpo text-texto-2">El plano no tiene geometría para dibujar.</p>;

  return (
    <div className={cx("flex border border-borde bg-superficie", alto)}>
      {/* Herramientas */}
      {!compacto && <div className="flex w-10 shrink-0 flex-col items-center gap-1 border-r border-borde py-2" role="toolbar" aria-label="Herramientas del plano">
        <button type="button" className={herr(herramienta === "seleccionar")} onClick={() => setHerramienta("seleccionar")} data-tip="Seleccionar (V)" aria-label="Seleccionar" aria-pressed={herramienta === "seleccionar"}>
          <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden><path d="M3 1.5v12l3.2-3 2.2 4.8 1.8-.8-2.2-4.7H12z" /></svg>
        </button>
        <button type="button" className={herr(herramienta === "mover")} onClick={() => setHerramienta("mover")} data-tip="Mover (H)" aria-label="Mover" aria-pressed={herramienta === "mover"}>
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="M8 1v14M1 8h14M8 1 6 3m2-2 2 2M8 15l-2-2m2 2 2-2M1 8l2-2M1 8l2 2m12-2-2-2m2 2-2 2" /></svg>
        </button>
        <button type="button" className={herr(herramienta === "medir")} onClick={() => setHerramienta("medir")} data-tip="Medir distancia (M)" aria-label="Medir" aria-pressed={herramienta === "medir"}>
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="m1.5 11 9.5-9.5 3.5 3.5L5 14.5zM4 8.5l1.5 1.5M6.5 6l1.5 1.5M9 3.5 10.5 5" /></svg>
        </button>
        <span className="my-1 h-px w-6 bg-borde" aria-hidden />
        <button type="button" className={herr(false)} onClick={() => zoomEn(1.6)} data-tip="Acercar" aria-label="Acercar">＋</button>
        <button type="button" className={herr(false)} onClick={() => zoomEn(1 / 1.6)} data-tip="Alejar" aria-label="Alejar">−</button>
        <button type="button" className={herr(false)} onClick={verTodo} data-tip="Ver todo el plano (F)" aria-label="Ver todo el plano">
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="M1 5V1h4M11 1h4v4M15 11v4h-4M5 15H1v-4" /></svg>
        </button>
        <span className="my-1 h-px w-6 bg-borde" aria-hidden />
        <button type="button" className={cx(herr(textos), "font-semibold")} onClick={() => setTextos((t) => !t)} aria-pressed={textos} data-tip="Textos del plano" aria-label="Textos del plano">Aa</button>
        {recintos.length > 0 && (
          <button type="button" className={herr(verRecintos)} onClick={() => setVerRecintos((r) => !r)} aria-pressed={verRecintos} data-tip="Recintos que leyó el agente" aria-label="Recintos que leyó el agente">
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="M1.5 1.5h13v13h-13zM1.5 8h6v6.5M7.5 1.5V5" /></svg>
          </button>
        )}
        <button type="button" className={herr(verMapa)} onClick={() => setVerMapa((m) => !m)} aria-pressed={verMapa} data-tip="Mapa del plano" aria-label="Mapa del plano">
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="M1.5 3.5h13v9h-13zM8.5 7.5h4v3h-4z" /></svg>
        </button>
        <button type="button" className={herr(panelCapas)} onClick={() => setPanelCapas((p) => !p)} aria-pressed={panelCapas} data-tip={conZonas ? "Panel de zonas, interferencias y capas" : "Panel de capas"} aria-label="Panel lateral">
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="m8 1.5 6.5 3.2L8 8 1.5 4.7zM1.5 8 8 11.3 14.5 8M1.5 11.3 8 14.5l6.5-3.2" /></svg>
        </button>
      </div>}

      <div className="flex min-w-0 flex-1 flex-col">
        <div
          ref={marco}
          className={cx(
            "lienzo relative min-h-0 flex-1 touch-none select-none overflow-hidden",
            herramienta === "mover" ? "cursor-grab active:cursor-grabbing" : "cursor-none",
          )}
          onPointerDown={(e) => {
            if (esInterfaz(e.target)) return;
            cancelAnimationFrame(animacion.current);
            e.currentTarget.setPointerCapture(e.pointerId);
            if (vista) arrastre.current = { x: e.clientX, y: e.clientY, v: vista, movio: false };
          }}
          onPointerMove={(e) => {
            if (!vista) return;
            const r = e.currentTarget.getBoundingClientRect();
            const [px, py] = [e.clientX - r.left, e.clientY - r.top];
            const a = arrastre.current;
            if (!a && esInterfaz(e.target)) {
              setCursor(null);
              setSobre(null);
              setIman(null);
              return;
            }
            if (a && (a.movio || Math.hypot(e.clientX - a.x, e.clientY - a.y) > 3)) {
              a.movio = true;
              setVista({ ...a.v, cx: a.v.cx - (e.clientX - a.x) / a.v.s, cy: a.v.cy + (e.clientY - a.y) / a.v.s });
              return;
            }
            const w = aMundo(px, py, vista);
            setCursor(w);
            setOrto(e.shiftKey);
            if (herramienta === "medir") setIman(imanCerca(w[0], w[1], vista));
            else setSobre(herramienta === "seleccionar" ? cercana(w[0], w[1], vista) : null);
          }}
          onPointerUp={(e) => {
            const a = arrastre.current;
            arrastre.current = null;
            if (!vista || !a || a.movio) return;
            const r = e.currentTarget.getBoundingClientRect();
            const w = aMundo(e.clientX - r.left, e.clientY - r.top, vista);
            if (herramienta === "seleccionar") {
              const px = e.clientX - r.left;
              const py = e.clientY - r.top;
              const mira = visiblesChoque.find(({ g }) => Math.hypot((g.punto[0] - vista.cx) * vista.s + tam.w / 2 - px, -(g.punto[1] - vista.cy) * vista.s + tam.h / 2 - py) < 11);
              if (mira) {
                setChoqueSel(mira.i);
                setElegidaEnt(null);
              } else {
                setChoqueSel(null);
                setElegidaEnt(cercana(w[0], w[1], vista));
              }
            }
            if (herramienta === "medir") {
              const libre = imanCerca(w[0], w[1], vista)?.p ?? w;
              setMedida((m) => (!m || m.b ? { a: libre, b: null } : { ...m, b: e.shiftKey ? recto(m.a, libre) : libre }));
            }
          }}
          onPointerLeave={() => {
            setCursor(null);
            setSobre(null);
            setIman(null);
          }}
          onDoubleClick={(e) => {
            if (esInterfaz(e.target)) return;
            const r = e.currentTarget.getBoundingClientRect();
            zoomEn(2, e.clientX - r.left, e.clientY - r.top);
          }}
        >
          <canvas ref={lienzo} className="absolute inset-0 h-full w-full" aria-label={titulo} role="img" />

          {/* Cruz del cursor, como en CAD */}
          {cursor && vista && herramienta !== "mover" && (() => {
            const [x, y] = iman ? pinta(iman.p) : aPantalla(cursor[0], cursor[1], vista);
            return (
              <>
                <span className="pointer-events-none absolute inset-x-0 h-px bg-texto/35" style={{ top: y }} />
                <span className="pointer-events-none absolute inset-y-0 w-px bg-texto/35" style={{ left: x }} />
                <span className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 border border-texto" style={{ left: x, top: y }} />
              </>
            );
          })()}

          {/* Imán activo */}
          {iman && vista && (() => {
            const [x, y] = pinta(iman.p);
            return (
              <span className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2" style={{ left: x, top: y }}>
                <span className={cx("block size-4 border-2 border-aviso", iman.tipo === "centro" && "rounded-full", iman.tipo === "medio" && "rotate-45")} />
                <span className="absolute left-5 top-0 whitespace-nowrap bg-superficie px-1.5 font-mono text-rotulo uppercase text-aviso">{iman.tipo}</span>
              </span>
            );
          })()}

          {/* Medida: mientras se mide, una línea fina; al terminar, una cota con marcas en los extremos */}
          {medida && vista && (() => {
            const suelto = medida.b ?? (iman?.p ?? cursor);
            if (!suelto) return null;
            const b = !medida.b && orto ? recto(medida.a, suelto) : suelto;
            const [x1, y1] = pinta(medida.a);
            const [x2, y2] = pinta(b);
            const d = Math.hypot(b[0] - medida.a[0], b[1] - medida.a[1]);
            const largo = Math.hypot(x2 - x1, y2 - y1) || 1;
            // Normal a la línea, para las marcas de extremo y para despegar la etiqueta
            const nx = -(y2 - y1) / largo;
            const ny = (x2 - x1) / largo;
            const lista = !!medida.b;
            return (
              <>
                <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
                  <line x1={x1} y1={y1} x2={x2} y2={y2} className={lista ? "stroke-texto" : "stroke-texto-2"} strokeWidth={1} />
                  {[[x1, y1], [x2, y2]].map(([x, y], i) => (lista || i === 0) && (
                    <line key={i} x1={x - nx * 6} y1={y - ny * 6} x2={x + nx * 6} y2={y + ny * 6} className="stroke-texto" strokeWidth={1} />
                  ))}
                </svg>
                <span
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 whitespace-nowrap border border-borde-fuerte bg-superficie px-2 py-0.5 font-mono text-meta text-texto"
                  style={{ left: (x1 + x2) / 2 + nx * 16, top: (y1 + y2) / 2 + ny * 16 }}
                >
                  {numero(d, 2)} {u}
                  {Math.abs(b[0] - medida.a[0]) > 1e-9 && Math.abs(b[1] - medida.a[1]) > 1e-9 && (
                    <span className="ml-2 text-texto-3">dx {numero(Math.abs(b[0] - medida.a[0]), 2)} · dy {numero(Math.abs(b[1] - medida.a[1]), 2)}</span>
                  )}
                  {orto && !lista && <span className="ml-2 text-acento">recto</span>}
                </span>
              </>
            );
          })()}

          {/* Zonas de cambio */}
          {marcas.map((g) => {
            const una = g.idx.length === 1;
            const activa = una && g.idx[0] === elegida;
            return (
              <button
                key={g.idx.join("-")}
                type="button"
                className={cx(
                  // Cuadradas, como los pines de la revisión: una sola forma para «aquí pasó algo».
                  "absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center font-mono text-rotulo font-semibold text-sobre-claro ring-1",
                  una ? cx("size-6", TONO_ZONA(zonas[g.idx[0]])) : "h-6 min-w-8 bg-texto px-1",
                  activa ? "ring-2 ring-acento ring-offset-2 ring-offset-lienzo" : "ring-lienzo",
                )}
                style={{ left: g.x, top: g.y }}
                onClick={() => {
                  if (una) alElegir?.(g.idx[0]);
                  else {
                    const cs = g.idx.map((i) => zonas[i].caja);
                    setVista(encuadrar([Math.min(...cs.map((c) => c[0])), Math.min(...cs.map((c) => c[1])), Math.max(...cs.map((c) => c[2])), Math.max(...cs.map((c) => c[3]))], 1.6));
                  }
                }}
                aria-label={una ? `Ir al cambio ${g.idx[0] + 1}` : `Acercar ${g.idx.length} zonas con cambios`}
              >
                {una ? g.idx[0] + 1 : `+${g.idx.length}`}
              </button>
            );
          })}

          <p className="pointer-events-none absolute left-3 top-2 bg-superficie px-2 py-0.5 font-mono text-rotulo uppercase tracking-wide text-texto-2">{titulo}</p>

          {vista && capa?.((x, y) => aPantalla(x, y, vista), tam)}

          {/* Choque elegido */}
          {choqueSel != null && choques?.[choqueSel] && (() => {
            const g = choques[choqueSel];
            return (
              <div data-sobre-lienzo className="absolute left-3 top-10 w-72 cursor-default border border-borde bg-superficie text-meta">
                <div className="flex items-center justify-between border-b border-borde px-3 py-1.5">
                  <span className={cx("font-mono text-rotulo font-bold uppercase tracking-wide", TEXTO_NIVEL[g.nivel])}>
                    Choque {NOMBRE_NIVEL[g.nivel]}
                  </span>
                  <button type="button" className="grid size-6 place-items-center text-texto-3 hover:text-texto" onClick={() => setChoqueSel(null)} aria-label="Cerrar interferencia">✕</button>
                </div>
                <div className="space-y-2 px-3 py-2">
                  {[g.a, g.b].map((l, k) => (
                    <p key={k} className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-mono text-texto" title={l.capa}>{l.capa}</span>
                      <span className="shrink-0 text-texto-3">{DISCIPLINA[l.disciplina] ?? l.disciplina} · {l.elementos}</span>
                    </p>
                  ))}
                  <p className="border-t border-borde pt-2 text-texto-2">
                    {g.regla === "fierro_tuberia" ? "Un fierro cruza o entra en una tubería." : g.regla === "tuberia_muro" ? (g.pasada ? "La tubería cruza el muro por una pasada dibujada." : "La tubería cruza el muro sin pasada.") : "Los dos elementos comparten área en planta."}
                    {g.area != null && <> Superposición <span className="font-mono text-texto">{numero(g.area, 3)} {unidades}²</span>.</>}
                  </p>
                  <p className="text-rotulo text-texto-3">Plano 2D: si chocan en altura lo confirma el especialista.</p>
                </div>
              </div>
            );
          })()}

          {/* Propiedades de la entidad elegida */}
          {ent && (
            <div data-sobre-lienzo className="absolute left-3 top-10 w-64 cursor-default select-text border border-borde bg-superficie text-meta">
              <div className="flex items-center justify-between border-b border-borde px-3 py-1.5">
                <span className="rotulo">Propiedades</span>
                <button type="button" className="grid size-6 place-items-center text-texto-3 hover:text-texto" onClick={() => setElegidaEnt(null)} aria-label="Cerrar propiedades">✕</button>
              </div>
              <dl className="grid grid-cols-[88px_1fr] gap-x-2 gap-y-1 px-3 py-2">
                <dt className="text-texto-3">Tipo</dt>
                <dd className="text-texto">{NOMBRE_TIPO[ent.t] ?? ent.t}</dd>
                <dt className="text-texto-3">Capa</dt>
                <dd className="flex items-center gap-1.5 truncate font-mono text-texto" title={ent.c}>
                  <span className="size-2.5 shrink-0" style={{ background: colorCapa.get(ent.c) }} />
                  {ent.c}
                </dd>
                <dt className="text-texto-3">Identificador</dt>
                <dd className="font-mono text-texto-2">{ent.h}</dd>
                {(() => {
                  const g = geos(ent);
                  const L = g.map(largo).filter((v): v is number => v != null);
                  const A = g.map(area).filter((v): v is number => v != null);
                  const t = ent.geo?.k === "t" ? ent.geo : null;
                  return (
                    <>
                      {t && (<><dt className="text-texto-3">Texto</dt><dd className="break-words text-texto">{t.s}</dd><dt className="text-texto-3">Altura</dt><dd className="font-mono text-texto">{numero(t.h, 3)} {u}</dd></>)}
                      {ent.geo?.k === "c" || ent.geo?.k === "a" ? (<><dt className="text-texto-3">Radio</dt><dd className="font-mono text-texto">{numero(ent.geo.r, 3)} {u}</dd></>) : null}
                      {L.length > 0 && !t && (<><dt className="text-texto-3">Largo</dt><dd className="font-mono text-texto">{numero(L.reduce((a, b) => a + b, 0), 3)} {u}</dd></>)}
                      {A.length > 0 && (<><dt className="text-texto-3">Área</dt><dd className="font-mono text-texto">{numero(A.reduce((a, b) => a + b, 0), 3)} {u}²</dd></>)}
                      {ent.partes && (<><dt className="text-texto-3">Partes</dt><dd className="font-mono text-texto">{ent.partes.length}</dd></>)}
                    </>
                  );
                })()}
              </dl>
            </div>
          )}

          {/* Mapa del plano */}
          {!compacto && verMapa && tam.w >= 560 && (
            <MapaPlano lotes={lotes} caja={caja} vista={vista} tam={tam} apagadas={apagadas} alIr={(x, y) => vista && setVista({ ...vista, cx: x, cy: y })} alCerrar={() => setVerMapa(false)} />
          )}
        </div>

        {/* Barra de estado */}
        {!compacto && <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-borde px-3 py-1.5 font-mono text-rotulo text-texto-3">
          <span>
            X <span className="text-texto-2">{cursor ? numero(cursor[0], 3) : "—"}</span> Y{" "}
            <span className="text-texto-2">{cursor ? numero(cursor[1], 3) : "—"}</span> {u}
          </span>
          <span>Zoom <span className="text-texto-2">{numero(vista ? Math.round((vista.s / sTodo) * 100) : 100)} %</span></span>
          <span>Entidades <span className="text-texto-2">{numero(entidades.length)}</span></span>
          <span>Capas <span className="text-texto-2">{capas.length - apagadas.size}/{capas.length}</span></span>
          {choques && <span>Interferencias <span className="text-texto-2">{numero(totalChoques ?? choques.length)}</span></span>}
          <span className={herramienta === "medir" ? "text-aviso" : ""}>Imán <span className={herramienta === "medir" ? "" : "text-texto-2"}>{herramienta === "medir" ? "activo" : "—"}</span></span>
          <span className="ml-auto hidden lg:inline">
            {herramienta === "medir"
              ? medida?.b ? "Clic para medir otra · Esc para salir" : medida ? "Clic en el segundo punto · Shift para medir recto" : "Clic en el primer punto · se pega a extremos, medios y centros"
              : `V seleccionar · H mover · M medir · F ver todo${zonas.length ? " · N zonas" : ""}${visiblesChoque.length ? " · J/K interferencias" : ""} · rueda para acercar`}
          </span>
        </div>}
      </div>

      {/* Panel derecho: capas y choques */}
      {panelCapas && !compacto && (
        <aside className="flex min-h-0 w-64 shrink-0 flex-col border-l border-borde" aria-label="Zonas, interferencias y capas del plano">
          {(conChoques || conZonas) && (
            <div className="flex border-b border-borde" role="tablist" aria-label="Contenido del panel">
              {([...(conZonas ? ["zonas"] : []), ...(conChoques ? ["choques"] : []), "capas"] as Pestana[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={pestana === t}
                  onClick={() => setPestana(t)}
                  className={cx("flex-1 whitespace-nowrap border-b-2 px-2 py-2 text-left rotulo", pestana === t ? "border-acento text-texto" : "border-transparent text-texto-3 hover:text-texto-2")}
                >
                  {t === "zonas" ? `Zonas · ${zonas.length}` : t === "choques" ? `Interferencias · ${choques ? numero(totalChoques ?? choques.length) : "…"}` : `Capas · ${capas.length}`}
                </button>
              ))}
            </div>
          )}
          {pestana === "zonas" && conZonas ? (
            <PanelZonas zonas={zonas} elegida={elegida} alElegir={(i) => alElegir?.(i)} />
          ) : pestana === "choques" && conChoques ? (
            <PanelChoques
              unidades={unidades}
              porNivel={choquesPorNivel}
              total={totalChoques}
              choques={choques}
              cargando={cargandoChoques}
              nivelesOff={nivelesOff}
              alCambiarNivel={(n) => setNivelesOff((o) => { const x = new Set(o); if (x.has(n)) x.delete(n); else x.add(n); return x; })}
              elegido={choqueSel}
              alElegir={elegirChoque}
            />
          ) : (
            <>
          <div className="flex items-center justify-between border-b border-borde px-3 py-2">
              <span className="rotulo">Capas · {capas.length}</span>
              <button type="button" className="enlace text-meta" disabled={apagadas.size === 0} onClick={() => setApagadas(new Set())}>Prender todas</button>
            </div>
            <input
              value={filtroCapa}
              onChange={(e) => setFiltroCapa(e.target.value)}
              placeholder="Buscar capa"
              aria-label="Buscar capa"
              className="mx-2 my-2 border border-borde-fuerte bg-fondo px-2 py-1 font-mono text-meta text-texto placeholder:text-texto-3 focus:border-acento focus:outline-none"
            />
            <ul className="flex-1 overflow-auto pb-2">
              {capasFiltradas.map((c) => {
                const visible = !apagadas.has(c.nombre);
                return (
                  <li key={c.nombre} className="group flex items-center gap-2 px-3 py-1 hover:bg-superficie-2">
                    <button
                      type="button"
                      onClick={() => setApagadas((a) => { const n = new Set(a); if (visible) n.add(c.nombre); else n.delete(c.nombre); return n; })}
                      aria-pressed={visible}
                      aria-label={`${visible ? "Apagar" : "Prender"} capa ${c.nombre}`}
                      className="grid size-6 shrink-0 place-items-center"
                    >
                      <span className={cx("size-3.5 border", visible ? "border-transparent" : "border-borde-fuerte")} style={visible ? { background: c.color } : undefined} />
                    </button>
                    <button
                      type="button"
                      className={cx("min-w-0 flex-1 truncate text-left font-mono text-rotulo", visible ? "text-texto" : "text-texto-3 line-through")}
                      title={`${c.nombre} · clic para ver solo esta capa`}
                      onClick={() => setApagadas(new Set(capas.map((x) => x.nombre).filter((n) => n !== c.nombre)))}
                    >
                      {c.nombre}
                    </button>
                    <span className="font-mono text-rotulo text-texto-3">{numero(c.entidades)}</span>
                  </li>
                );
              })}
            </ul>
            </>
          )}
        </aside>
      )}
    </div>
  );
}

/** Mapa del plano completo, dibujado una vez en chico; el rectángulo es lo que se ve. */
function MapaPlano({
  lotes, caja, vista, tam, apagadas, alIr, alCerrar,
}: {
  alCerrar: () => void;
  lotes: { capa: string; est: Estilo; path: Path2D }[];
  caja: Caja;
  vista: Vista | null;
  tam: { w: number; h: number };
  apagadas: Set<string>;
  alIr: (x: number, y: number) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = 176;
  const H = Math.max(60, Math.min(150, (W * (caja[3] - caja[1])) / (caja[2] - caja[0])));
  const s = Math.min(W / (caja[2] - caja[0]), H / (caja[3] - caja[1]));
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = W * dpr;
    cv.height = H * dpr;
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr * s, 0, 0, -dpr * s, dpr * (W / 2 - ((caja[0] + caja[2]) / 2) * s), dpr * (H / 2 + ((caja[1] + caja[3]) / 2) * s));
    ctx.lineWidth = 1 / s;
    ctx.globalAlpha = 0.75;
    const css = getComputedStyle(cv);
    for (const l of lotes) {
      if (apagadas.has(l.capa)) continue;
      const c = l.est.color;
      ctx.strokeStyle = c.startsWith("var(") ? css.getPropertyValue(c.slice(4, -1).split(",")[0].trim()).trim() : c;
      ctx.stroke(l.path);
    }
  }, [lotes, caja, s, H, apagadas]);
  const rect =
    vista &&
    (() => {
      const x0 = W / 2 + (vista.cx - tam.w / 2 / vista.s - (caja[0] + caja[2]) / 2) * s;
      const y0 = H / 2 - (vista.cy + tam.h / 2 / vista.s - (caja[1] + caja[3]) / 2) * s;
      const w = (tam.w / vista.s) * s;
      const h = (tam.h / vista.s) * s;
      const cl = (v: number, m: number) => Math.min(m, Math.max(0, v));
      return { left: cl(x0, W), top: cl(y0, H), width: cl(x0 + w, W) - cl(x0, W), height: cl(y0 + h, H) - cl(y0, H) };
    })();
  return (
    <div data-sobre-lienzo className="absolute bottom-3 right-3 cursor-default border border-borde bg-superficie p-1.5">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-mono text-rotulo uppercase tracking-wide text-texto-3">Mapa del plano</span>
        <button type="button" className="grid size-5 place-items-center text-texto-3 hover:text-texto" onClick={alCerrar} aria-label="Ocultar mapa del plano" title="Ocultar mapa">✕</button>
      </div>
      <button
        type="button"
        className="lienzo relative block"
        style={{ width: W, height: H }}
        aria-label="Mapa del plano: haz clic para ir a esa parte"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const px = e.clientX - r.left;
          const py = e.clientY - r.top;
          alIr((caja[0] + caja[2]) / 2 + (px - W / 2) / s, (caja[1] + caja[3]) / 2 - (py - H / 2) / s);
        }}
      >
        <canvas ref={ref} style={{ width: W, height: H }} className="absolute inset-0" />
        {rect && <span className="absolute border border-acento bg-acento/15" style={rect} />}
      </button>
    </div>
  );
}
