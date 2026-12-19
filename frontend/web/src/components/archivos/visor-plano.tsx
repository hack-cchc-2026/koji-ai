"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { ZonaCambio } from "@/api/archivos-tipos";
import { cx } from "@/components/ui";
import { numero } from "@/lib/formato";

/**
 * Visor de planos al estilo CAD: arrastrar para mover, rueda para acercar, "Ver todo el plano",
 * mapa del plano completo y barra de estado con las coordenadas del cursor. El SVG del backend
 * se muestra siempre como imagen (data URL), nunca como HTML.
 *
 * Si recibe `zonas` (comparación), dibuja una marca de tamaño fijo por zona, agrupa las que
 * quedan muy juntas en pantalla ("+2") y abre encuadrado en los cambios si están juntos.
 */

type Caja = [number, number, number, number]; // en coordenadas del SVG: x0, y0, x1, y1 (y hacia abajo)
type Vista = { cx: number; cy: number; s: number }; // centro en coordenadas del SVG; s = px por unidad

const ZOOM_MAX = 60; // respecto de "ver todo"
const RADIO_GRUPO = 30; // px: marcas más cercanas que esto se agrupan

export const svgComoDataUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

function leerViewBox(svg: string): Caja | null {
  const m = svg.match(/viewBox="([^"]+)"/);
  if (!m) return null;
  const [x, y, w, h] = m[1].split(/[\s,]+/).map(Number);
  return [x, y, x + w, y + h].some((v) => !Number.isFinite(v)) ? null : [x, y, x + w, y + h];
}

/** Agrega al SVG reglas para ocultar grupos (`data-capa`) y, si se pide, los textos. */
function conFiltros(svg: string, ocultas: string[], sinTextos: boolean): string {
  const reglas = [...ocultas.map((c) => `[data-capa="${c}"]`), ...(sinTextos ? ["text"] : [])];
  if (reglas.length === 0) return svg;
  return svg.replace(/(<svg[^>]*>)/, `$1<style>${reglas.join(",")}{display:none}</style>`);
}

/** Caja de una zona (dibujo, y hacia arriba) en coordenadas del SVG (y hacia abajo). */
export const cajaZona = (z: ZonaCambio): Caja => [z.caja[0], -z.caja[3], z.caja[2], -z.caja[1]];

const unir = (cs: Caja[]): Caja =>
  cs.reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);

const TONO_ZONA = (z: ZonaCambio) =>
  z.modificadas >= z.agregadas && z.modificadas >= z.eliminadas
    ? "bg-diff-modificado"
    : z.eliminadas >= z.agregadas
      ? "bg-diff-eliminado"
      : "bg-diff-agregado";

export interface PropsVisor {
  svg: string;
  titulo: string;
  unidades?: string;
  ocultas?: string[];
  zonas?: ZonaCambio[];
  elegida?: number | null;
  alElegir?: (i: number) => void;
  className?: string;
}

export function VisorPlano({ svg, titulo, unidades, ocultas = [], zonas = [], elegida = null, alElegir, className }: PropsVisor) {
  const marco = useRef<HTMLDivElement>(null);
  const [tam, setTam] = useState({ w: 0, h: 0 });
  const [vistaUsuario, setVista] = useState<Vista | null>(null);
  const [cursor, setCursor] = useState<[number, number] | null>(null);
  const [textos, setTextos] = useState(true);
  const arrastre = useRef<{ x: number; y: number; v: Vista; movio: boolean } | null>(null);

  const vb = useMemo(() => leerViewBox(svg), [svg]);
  const src = useMemo(() => svgComoDataUrl(conFiltros(svg, ocultas, !textos)), [svg, ocultas, textos]);
  const srcMapa = useMemo(() => svgComoDataUrl(conFiltros(svg, [], true)), [svg]);

  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTam({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const encuadrar = useCallback(
    (c: Caja, aire = 1.15): Vista | null => {
      if (!vb || tam.w === 0) return null;
      const ext = Math.max(vb[2] - vb[0], vb[3] - vb[1]);
      // una zona chiquita no debe acercar al infinito: mínimo 4 % del plano
      const w = Math.max(c[2] - c[0], ext * 0.04);
      const h = Math.max(c[3] - c[1], ext * 0.04);
      return { cx: (c[0] + c[2]) / 2, cy: (c[1] + c[3]) / 2, s: Math.min(tam.w / (w * aire), tam.h / (h * aire)) };
    },
    [vb, tam],
  );
  const sTodo = vb && tam.w ? Math.min(tam.w / (vb[2] - vb[0]), tam.h / (vb[3] - vb[1])) : 1;
  const verTodo = useCallback(() => vb && setVista(encuadrar(vb, 1)), [vb, encuadrar]);

  // Encuadre inicial: en los cambios si están juntos (menos de un tercio del plano); si no, todo.
  const inicial = useMemo(() => {
    if (!vb || tam.w === 0) return null;
    if (zonas.length) {
      const u = unir(zonas.map(cajaZona));
      const frac = ((u[2] - u[0]) * (u[3] - u[1])) / ((vb[2] - vb[0]) * (vb[3] - vb[1]));
      if (frac < 0.33) return encuadrar(u, 1.6);
    }
    return encuadrar(vb, 1);
  }, [vb, tam.w, zonas, encuadrar]);
  const vista = vistaUsuario ?? inicial;

  // Al elegir una zona desde la lista, la vista viaja a ella.
  const [elegidaPrevia, setElegidaPrevia] = useState(elegida);
  if (elegida !== elegidaPrevia) {
    setElegidaPrevia(elegida);
    if (elegida != null && zonas[elegida]) setVista(encuadrar(cajaZona(zonas[elegida]), 2.4));
  }

  const acotar = useCallback((s: number) => Math.min(sTodo * ZOOM_MAX, Math.max(sTodo * 0.5, s)), [sTodo]);
  const zoomEn = useCallback(
    (f: number, px = tam.w / 2, py = tam.h / 2) =>
      setVista((previa) => {
        const v = previa ?? inicial;
        if (!v) return previa;
        const s = acotar(v.s * f);
        // el punto bajo el cursor queda fijo
        const wx = (px - tam.w / 2) / v.s + v.cx;
        const wy = (py - tam.h / 2) / v.s + v.cy;
        return { s, cx: wx - (px - tam.w / 2) / s, cy: wy - (py - tam.h / 2) / s };
      }),
    [acotar, tam, inicial],
  );

  // La rueda acerca (como en CAD). Escucha no pasiva para que la página no se desplace.
  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const rueda = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomEn(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener("wheel", rueda, { passive: false });
    return () => el.removeEventListener("wheel", rueda);
  }, [zoomEn]);

  const aPantalla = (x: number, y: number, v: Vista) => [(x - v.cx) * v.s + tam.w / 2, (y - v.cy) * v.s + tam.h / 2];

  // Marcas de tamaño fijo, agrupadas si quedan a menos de RADIO_GRUPO px entre sí.
  const marcas = useMemo(() => {
    if (!vista) return [];
    const grupos: { x: number; y: number; idx: number[] }[] = [];
    zonas.forEach((z, i) => {
      const c = cajaZona(z);
      // la marca va sobre la esquina superior derecha de la zona, para no tapar el cambio
      const [x0, y0] = aPantalla(c[2], c[1], vista);
      const x = x0 + 14;
      const y = y0 - 14;
      const g = grupos.find((g) => Math.hypot(g.x - x, g.y - y) < RADIO_GRUPO);
      if (g) g.idx.push(i);
      else grupos.push({ x, y, idx: [i] });
    });
    return grupos;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- aPantalla depende de vista y tam
  }, [zonas, vista, tam]);

  if (!vb) return <p className="p-4 text-cuerpo text-texto-2">No se pudo leer el dibujo.</p>;

  const img = vista && {
    left: (vb[0] - vista.cx) * vista.s + tam.w / 2,
    top: (vb[1] - vista.cy) * vista.s + tam.h / 2,
    width: (vb[2] - vb[0]) * vista.s,
    height: (vb[3] - vb[1]) * vista.s,
  };
  // Rectángulo de lo que se ve, en el mapa (proporciones del viewBox).
  const mapa =
    vista &&
    (() => {
      const W = vb[2] - vb[0];
      const H = vb[3] - vb[1];
      const x0 = (vista.cx - tam.w / 2 / vista.s - vb[0]) / W;
      const y0 = (vista.cy - tam.h / 2 / vista.s - vb[1]) / H;
      const w = tam.w / vista.s / W;
      const h = tam.h / vista.s / H;
      const c = (v: number) => Math.min(1, Math.max(0, v));
      return { left: c(x0), top: c(y0), width: c(x0 + w) - c(x0), height: c(y0 + h) - c(y0) };
    })();
  const proporcion = (vb[2] - vb[0]) / (vb[3] - vb[1]);
  const herramienta = "grid size-8 place-items-center text-meta text-texto-2 hover:bg-superficie-2 hover:text-texto";

  return (
    <div className={cx("flex border border-borde bg-superficie", className)}>
      {/* Barra de herramientas, como en CAD */}
      <div className="flex w-10 shrink-0 flex-col items-center gap-1 border-r border-borde py-2" role="toolbar" aria-label="Herramientas del plano">
        <span className={cx(herramienta, "bg-acento-fondo text-acento")} title="Mover: arrastra el plano" aria-label="Mover">
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="M8 1v14M1 8h14M8 1 6 3m2-2 2 2M8 15l-2-2m2 2 2-2M1 8l2-2M1 8l2 2m12-2-2-2m2 2-2 2" /></svg>
        </span>
        <button type="button" className={herramienta} onClick={() => zoomEn(1.5)} title="Acercar" aria-label="Acercar">＋</button>
        <button type="button" className={herramienta} onClick={() => zoomEn(1 / 1.5)} title="Alejar" aria-label="Alejar">−</button>
        <button type="button" className={herramienta} onClick={verTodo} title="Ver todo el plano" aria-label="Ver todo el plano">
          <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="M1 5V1h4M11 1h4v4M15 11v4h-4M5 15H1v-4" /></svg>
        </button>
        <span className="my-1 h-px w-6 bg-borde" aria-hidden />
        <button
          type="button"
          className={cx(herramienta, "font-semibold", textos && "text-texto")}
          onClick={() => setTextos((t) => !t)}
          aria-pressed={textos}
          title={textos ? "Ocultar textos del plano" : "Mostrar textos del plano"}
        >
          Aa
        </button>
      </div>

      <div className="flex min-w-0 flex-1 flex-col">
        <div
          ref={marco}
          className="lienzo relative h-[62vh] min-h-[420px] cursor-grab touch-none select-none overflow-hidden active:cursor-grabbing"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            if (vista) arrastre.current = { x: e.clientX, y: e.clientY, v: vista, movio: false };
          }}
          onPointerMove={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            if (vista) setCursor([(e.clientX - r.left - tam.w / 2) / vista.s + vista.cx, -((e.clientY - r.top - tam.h / 2) / vista.s + vista.cy)]);
            const a = arrastre.current;
            if (!a) return;
            a.movio = true;
            setVista({ ...a.v, cx: a.v.cx - (e.clientX - a.x) / a.v.s, cy: a.v.cy - (e.clientY - a.y) / a.v.s });
          }}
          onPointerUp={() => (arrastre.current = null)}
          onPointerLeave={() => setCursor(null)}
          onDoubleClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect();
            zoomEn(2, e.clientX - r.left, e.clientY - r.top);
          }}
        >
          {img && (
            // eslint-disable-next-line @next/next/no-img-element -- SVG generado por el backend, sin optimizar
            <img src={src} alt={titulo} draggable={false} className="pointer-events-none absolute max-w-none" style={img} />
          )}

          {vista &&
            marcas.map((g) => {
              const una = g.idx.length === 1;
              const z = zonas[g.idx[0]];
              const activa = una && g.idx[0] === elegida;
              return (
                <button
                  key={g.idx.join("-")}
                  type="button"
                  className={cx(
                    "absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full font-mono font-semibold text-sobre-claro ring-2",
                    una ? cx("size-7 text-meta", TONO_ZONA(z)) : "size-9 bg-texto text-meta",
                    activa ? "ring-acento ring-offset-2 ring-offset-lienzo" : "ring-lienzo",
                  )}
                  style={{ left: g.x, top: g.y }}
                  onClick={() => {
                    if (una) alElegir?.(g.idx[0]);
                    else setVista(encuadrar(unir(g.idx.map((i) => cajaZona(zonas[i]))), 1.6));
                  }}
                  title={una ? `Cambio ${g.idx[0] + 1}` : `${g.idx.length} zonas con cambios: acercar`}
                  aria-label={una ? `Ir al cambio ${g.idx[0] + 1}` : `Acercar ${g.idx.length} zonas con cambios`}
                >
                  {una ? g.idx[0] + 1 : `+${g.idx.length}`}
                </button>
              );
            })}

          <p className="pointer-events-none absolute left-3 top-2 bg-superficie/90 px-2 py-0.5 font-mono text-rotulo uppercase tracking-wide text-texto-2">
            {titulo}
          </p>
          <button
            type="button"
            onClick={verTodo}
            className="absolute right-3 top-2 inline-flex items-center gap-1.5 border border-borde bg-superficie px-2.5 py-1 text-meta font-medium text-acento hover:bg-superficie-2"
          >
            Ver todo el plano
          </button>

          {/* Mapa del plano: el rectángulo es lo que se ve; tocarlo centra ahí */}
          <button
            type="button"
            className="absolute bottom-3 right-3 border border-borde bg-superficie p-1.5 text-left"
            style={{ width: 168 }}
            aria-label="Mapa del plano: toca para ir a esa parte"
            onClick={(e) => {
              const r = e.currentTarget.querySelector("[data-mapa]")!.getBoundingClientRect();
              const fx = (e.clientX - r.left) / r.width;
              const fy = (e.clientY - r.top) / r.height;
              setVista(vista && { ...vista, cx: vb[0] + fx * (vb[2] - vb[0]), cy: vb[1] + fy * (vb[3] - vb[1]) });
            }}
          >
            <span className="mb-1 block font-mono text-rotulo uppercase tracking-wide text-texto-3">Mapa del plano</span>
            <span data-mapa className="lienzo relative block w-full" style={{ aspectRatio: proporcion }}>
              {/* eslint-disable-next-line @next/next/no-img-element -- mismo SVG, en chico */}
              <img src={srcMapa} alt="" className="absolute inset-0 h-full w-full opacity-70" draggable={false} />
              {zonas.map((z, i) => {
                const c = cajaZona(z);
                return (
                  <span
                    key={i}
                    className={cx("absolute size-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full", TONO_ZONA(z))}
                    style={{ left: `${(((c[0] + c[2]) / 2 - vb[0]) / (vb[2] - vb[0])) * 100}%`, top: `${(((c[1] + c[3]) / 2 - vb[1]) / (vb[3] - vb[1])) * 100}%` }}
                  />
                );
              })}
              {mapa && (
                <span
                  className="absolute border border-acento"
                  style={{ left: `${mapa.left * 100}%`, top: `${mapa.top * 100}%`, width: `${mapa.width * 100}%`, height: `${mapa.height * 100}%` }}
                />
              )}
            </span>
          </button>
        </div>

        {/* Barra de estado */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-borde px-3 py-1.5 font-mono text-rotulo text-texto-3">
          <span>
            X <span className="text-texto-2">{cursor ? numero(cursor[0], 0) : "—"}</span> Y{" "}
            <span className="text-texto-2">{cursor ? numero(cursor[1], 0) : "—"}</span> {unidades}
          </span>
          <span>
            Zoom <span className="text-texto-2">{vista ? Math.round((vista.s / sTodo) * 100) : 100} %</span>
          </span>
          <span>
            Espacio <span className="text-texto-2">Modelo</span>
          </span>
          <span className="ml-auto hidden sm:inline">Arrastra para mover · rueda o doble clic para acercar</span>
        </div>
      </div>
    </div>
  );
}

/** Para la vista de una versión: trae el SVG por URL y lo muestra en el visor. */
export function VisorPlanoUrl({ url, ...resto }: Omit<PropsVisor, "svg"> & { url: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let vivo = true;
    fetch(url)
      .then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status)))))
      .then((t) => vivo && setSvg(t))
      .catch(() => vivo && setError(true));
    return () => {
      vivo = false;
    };
  }, [url]);
  if (error) return <p className="border border-borde p-4 text-cuerpo text-texto-2">No se pudo cargar la vista del plano.</p>;
  if (!svg) return <div className="lienzo h-[62vh] min-h-[420px] animate-pulse border border-borde" />;
  return <VisorPlano svg={svg} {...resto} />;
}
