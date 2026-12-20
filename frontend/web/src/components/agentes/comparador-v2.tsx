"use client";

import { useId, useMemo, useRef, useState } from "react";

import type { Observacion } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";
import { cx } from "@/components/ui";
import { type MarcaV2, marcasV2, moverDeslizador, resumenV2 } from "./marcas-v2";
import { cajaMinimapa, proyector, trazosFondo } from "./proyeccion-v2";

/**
 * PROTOTIPO: comparador antes/después. El mismo plano dos veces, superpuesto: a la izquierda de la
 * línea la v1 tal como se emitió (los pines de las observaciones), a la derecha la v2 proyectada (las
 * correcciones decididas o sugeridas dibujadas en menta, lo resuelto atenuado y lo que sigue abierto
 * con su gravedad). La línea se arrastra con mouse o dedo, o con ←/→ desde el teclado.
 */

const ANCHO = 680;
const ALTO = 420;
const PIN = 12;
const GRAVEDAD: Record<Observacion["severidad"], string> = { alta: "fill-peligro", media: "fill-aviso", baja: "fill-texto-3" };

function Plano({ marcas, ex, version, titulo }: { marcas: MarcaV2[]; ex: PlanoExtraccion | undefined; version: "v1" | "v2"; titulo: string }) {
  const id = useId();
  const dibujo = useMemo(() => {
    const caja = cajaMinimapa(marcas, ex?.limites ?? null);
    if (!caja) return null;
    const a = proyector(caja, ANCHO, ALTO, 24);
    const trazos = trazosFondo(ex).map((t) => t.reduce<string[]>((acc, v, k) => (k % 2 ? (acc.push(a(t[k - 1], v).join(",")), acc) : acc), []).join(" "));
    return { a, trazos };
  }, [marcas, ex]);
  if (!dibujo) return null;
  const { a, trazos } = dibujo;
  return (
    <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} className="block h-auto w-full bg-lienzo" role="img" aria-labelledby={`${id}-t`}>
      <title id={`${id}-t`}>{titulo}</title>
      <g className="fill-none stroke-texto-3" strokeWidth={1} opacity={0.45}>
        {trazos.map((p, i) => <polyline key={i} points={p} vectorEffect="non-scaling-stroke" />)}
      </g>
      {marcas.map((m) => {
        const [x, y] = a(m.x, m.y);
        const corregida = version === "v2" && m.estado !== "abierta";
        const punteada = m.estado === "sugerida" ? "4 3" : undefined;
        return (
          <g key={m.id}>
            {corregida && (m.tipo === "pasada" ? (
              // Manguito en el cruce: el anillo de la pasada y las dos caras del muro atravesado.
              <g className="fill-none stroke-acento" strokeWidth={1.6} strokeDasharray={punteada}>
                <circle cx={x} cy={y} r={14} />
                <path d={`M${x - 20} ${y - 6} h40 M${x - 20} ${y + 6} h40`} />
              </g>
            ) : (
              <circle cx={x} cy={y} r={15} className="fill-lienzo stroke-acento" strokeWidth={1.6} strokeDasharray={punteada} />
            ))}
            <rect x={x - PIN / 2} y={y - PIN / 2} width={PIN} height={PIN} className={GRAVEDAD[m.severidad]} opacity={corregida ? 0.3 : 1} />
            {corregida && <path d={`M${x - 4} ${y} l3 3 5-6`} className="fill-none stroke-acento" strokeWidth={2} strokeLinecap="square" />}
            <text x={x + 19} y={y - 8} className={cx("font-mono", corregida ? "fill-acento" : "fill-texto-2")} style={{ fontSize: 12 }}>
              {m.id}{corregida && m.rotulo ? ` · ${m.rotulo}` : ""}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function ComparadorV2({ obs, ex, version }: { obs: Observacion[]; ex: PlanoExtraccion | undefined; version: number }) {
  const marcas = useMemo(() => marcasV2(obs), [obs]);
  const r = resumenV2(marcas);
  const [pos, setPos] = useState(50);
  const [arrastrando, setArrastrando] = useState(false);
  const marco = useRef<HTMLDivElement>(null);
  if (!marcas.length) return null;

  const desde = (clientX: number) => {
    const c = marco.current?.getBoundingClientRect();
    if (c && c.width) setPos(Math.round(Math.min(100, Math.max(0, ((clientX - c.left) / c.width) * 100))));
  };
  const v1 = `v${version - 1}`, v2 = `v${version}`;
  const transicion = arrastrando ? "" : "motion-safe:transition-[clip-path,left] motion-safe:duration-(--dur-corto)";

  return (
    <figure className="space-y-2">
      <div ref={marco} className="relative touch-none select-none overflow-hidden border border-borde"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setArrastrando(true); desde(e.clientX); }}
        onPointerMove={(e) => { if (arrastrando) desde(e.clientX); }}
        onPointerUp={() => setArrastrando(false)} onPointerCancel={() => setArrastrando(false)}>
        <Plano marcas={marcas} ex={ex} version="v1" titulo={`${v1}, emisión actual: ${marcas.length} observaciones sobre el plano`} />
        <div className={cx("absolute inset-0", transicion)} style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
          <Plano marcas={marcas} ex={ex} version="v2"
            titulo={`${v2} proyectada: ${r.decididas} corregidas, ${r.sugeridas} con corrección propuesta, ${r.abiertas} abiertas`} />
        </div>
        <span className="pointer-events-none absolute left-2 top-2 bg-superficie/90 px-1.5 py-0.5 font-mono text-rotulo text-texto-2">{v1} · emisión actual</span>
        <span className="pointer-events-none absolute right-2 top-2 bg-superficie/90 px-1.5 py-0.5 font-mono text-rotulo text-acento">{v2} · proyectada (PROTOTIPO)</span>
        <div role="slider" tabIndex={0} aria-label={`Comparar ${v1} y ${v2}`} aria-orientation="horizontal"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={pos} aria-valuetext={`${pos} % de ${v1} a la vista`}
          onKeyDown={(e) => { const n = moverDeslizador(pos, e.key, e.shiftKey); if (n != null) { e.preventDefault(); setPos(n); } }}
          className={cx("absolute inset-y-0 -ml-3 w-6 cursor-ew-resize outline-none", transicion)} style={{ left: `${pos}%` }}>
          <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-acento" aria-hidden />
          <span className="absolute left-1/2 top-1/2 flex h-8 w-4 -translate-x-1/2 -translate-y-1/2 items-center justify-center border border-acento bg-superficie" aria-hidden>
            <svg viewBox="0 0 8 12" className="h-3 w-2 text-acento" fill="none" stroke="currentColor" strokeWidth="1.3"><path d="M3 2 0.8 6 3 10M5 2l2.2 4L5 10" /></svg>
          </span>
        </div>
      </div>
      <figcaption className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-texto-3">
        <span>Arrastra la línea o usa ←/→ para comparar.</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full border-[1.5px] border-acento" aria-hidden />corregida en la {v2} ({r.decididas})</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-full border-[1.5px] border-dashed border-acento" aria-hidden />sugerida, sin decidir ({r.sugeridas})</span>
        <span className="flex items-center gap-1.5"><span className="size-2.5 bg-peligro" aria-hidden />sin corrección{r.graves ? ` · ${r.graves} ${r.graves === 1 ? "grave" : "graves"}` : ""} ({r.abiertas})</span>
      </figcaption>
    </figure>
  );
}
