"use client";

import { useEffect, useId, useRef, useState } from "react";

import type { Observacion } from "@/api/agentes-tipos";
import { cx } from "@/components/ui";
import { ALTO, ANCHO, esquemaCruce, type Especialidad, interferenciaDe } from "@/lib/correccion-propuesta";
import { numero } from "@/lib/formato";

/**
 * PROTOTIPO, rotulado como tal en pantalla: el "después" de una interferencia. Muzubi propone la
 * corrección dibujada (aquí, un esquema ilustrativo del cruce) y arma la v2 del plano para que el
 * proyectista la apruebe en su CAD. Nada de esto guarda ni exporta todavía.
 */

/** Rótulo "PROTOTIPO": borde punteado, texto tenue. */
export function Prototipo() {
  return <span className="shrink-0 border border-dashed border-borde-fuerte px-1.5 py-0.5 font-mono text-rotulo font-medium uppercase text-texto-3">Prototipo</span>;
}

function Chevron({ abierto }: { abierto: boolean }) {
  return (
    <svg viewBox="0 0 10 10" className={cx("size-2.5 shrink-0 text-texto-3 transition-transform duration-(--dur-corto) motion-reduce:transition-none", !abierto && "-rotate-90")} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
      <path d="m2 3.5 3 3 3-3" />
    </svg>
  );
}

const TRAZO: Record<Especialidad, string> = { sanitario: "stroke-agente-sanitario", gas: "stroke-agente-gas", electrico: "stroke-agente-electrico" };
const corto = (s: string, n = 18) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const PROXIMAMENTE = "Próximamente: Muzubi dibuja la corrección y el proyectista la aprueba en su CAD (vía MCP)";

/** Bloque plegado dentro de la observación abierta; solo para interferencias tubería × muro con ubicación. */
export function CorreccionPropuesta({ o }: { o: Observacion }) {
  const [abierta, setAbierta] = useState(false);
  const id = useId();
  const i = interferenciaDe(o);
  if (!i) return null;
  const e = esquemaCruce(i);
  const pasada = i.diametro ? `Ø${i.diametro + 50} mm` : "Ø+50 mm";
  const t = e.tuberia, m = e.pasada.manguito, s = e.desvio.shaft;
  const fuente = { fontSize: 11 } as const;

  return (
    <section className="border border-borde bg-superficie">
      <button type="button" onClick={() => setAbierta((v) => !v)} aria-expanded={abierta} aria-controls={`${id}-cuerpo`}
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-meta hover:bg-superficie-2 focus-visible:-outline-offset-2">
        <span className="font-medium text-texto">Corrección propuesta</span>
        <Prototipo />
        <span className="ml-auto"><Chevron abierto={abierta} /></span>
      </button>
      {abierta && (
        <div id={`${id}-cuerpo`} className="space-y-3 border-t border-borde px-3 pb-3 pt-3">
          <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} className="block h-auto w-full max-w-70 bg-fondo" role="img" aria-labelledby={`${id}-titulo`}>
            <title id={`${id}-titulo`}>{`Esquema del cruce ${i.id}: ${i.tuberia} atraviesa ${i.muro} sin pasada en ${e.cota}. Alternativa A, pasada ${pasada} con manguito; alternativa B, desvío por shaft.`}</title>
            {/* Muro: banda gris que no llega abajo; ahí va el shaft. */}
            <rect x={e.muro.x} y={e.muro.y} width={e.muro.w} height={e.muro.h} className="fill-borde stroke-borde-fuerte" />
            <text x={e.muro.x + e.muro.w + 6} y={e.muro.y + 10} className="fill-texto-3 font-mono" style={fuente}>{corto(i.muro, 17)}</text>
            {/* B · Desvío por shaft (menta punteado, debajo de lo demás). */}
            <rect x={s.x} y={s.y} width={s.w} height={s.h} className="fill-none stroke-acento" strokeDasharray="4 3" />
            <polyline points={e.desvio.puntos.map((p) => p.join(",")).join(" ")} className="fill-none stroke-acento" strokeWidth={1.5} strokeDasharray="4 3" />
            <text x={e.desvio.puntos[3][0] + 6} y={s.y + s.h / 2 + 4} className="fill-acento font-mono" style={fuente}>B · shaft</text>
            {/* La tubería, en el color de su especialidad; el tramo dentro del muro es la interferencia. */}
            <line x1={t.x1} y1={t.y} x2={e.choque.x1} y2={t.y} className={TRAZO[i.especialidad]} strokeWidth={2} />
            <line x1={e.choque.x2} y1={t.y} x2={t.x2} y2={t.y} className={TRAZO[i.especialidad]} strokeWidth={2} />
            <line x1={e.choque.x1} y1={t.y} x2={e.choque.x2} y2={t.y} className="stroke-peligro" strokeWidth={2.5} />
            <text x={t.x1} y={t.y - 8} className="fill-texto-2 font-mono" style={fuente}>{corto(`${i.tuberia}${i.diametro ? ` · Ø${i.diametro}` : ""}`, 17)}</text>
            {/* A · Pasada con manguito. */}
            <rect x={m.x} y={m.y} width={m.w} height={m.h} className="fill-none stroke-acento" strokeWidth={1.5} strokeDasharray="4 3" />
            <text x={m.x + m.w + 4} y={m.y - 2} className="fill-acento font-mono" style={fuente}>A · {e.pasada.rotulo}</text>
            {/* Cota del cruce en el plano (abajo a la izquierda, fuera de los recorridos). */}
            <text x={t.x1} y={ALTO - 10} className="fill-peligro font-mono" style={fuente}>{e.cota}</text>
          </svg>
          <ul className="space-y-1.5 text-meta">
            <li className="flex gap-2">
              <span className="mt-1.5 h-0 w-4 shrink-0 border-t-2 border-dashed border-acento" aria-hidden />
              <span><span className="font-medium text-texto">A · Pasada {pasada} con manguito.</span> <span className="text-texto-2">Se deja en el muro antes de hormigonar; el manguito la sella.</span></span>
            </li>
            <li className="flex gap-2">
              <span className="mt-1.5 h-0 w-4 shrink-0 border-t-2 border-dashed border-acento" aria-hidden />
              <span><span className="font-medium text-texto">B · Desvío por shaft.</span> <span className="text-texto-2">La tubería rodea el muro por el shaft y no lo perfora.</span></span>
            </li>
          </ul>
          <p className="text-meta text-texto-3">Esquema ilustrativo generado desde la interferencia; no reemplaza el cálculo del proyectista.</p>
          <div className="space-y-1.5 border-t border-borde pt-3">
            <div className="flex flex-wrap gap-2">
              {["Exportar marcas al CAD (DXF)", "Proponer v2 del plano"].map((txt) => (
                <button key={txt} type="button" aria-disabled title={PROXIMAMENTE} aria-describedby={`${id}-prox`}
                  className="cursor-not-allowed border border-borde px-2 py-1 text-meta text-texto-3">{txt}</button>
              ))}
            </div>
            <p id={`${id}-prox`} className="text-meta text-texto-3">{PROXIMAMENTE}.</p>
          </div>
        </div>
      )}
    </section>
  );
}

/**
 * Paso 5 del ciclo: cómo sería la v2 que arma Muzubi. Vista simbólica con el conteo real de
 * interferencias de la revisión como "a resolver"; se abre bajo la franja.
 */
export function VistaV2({ ids }: { ids: string[] }) {
  const n = ids.length;
  const [abierta, setAbierta] = useState(false);
  const id = useId();
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierta) return;
    const tecla = (ev: KeyboardEvent) => { if (ev.key === "Escape") setAbierta(false); };
    const fuera = (ev: PointerEvent) => { if (!caja.current?.contains(ev.target as Node)) setAbierta(false); };
    document.addEventListener("keydown", tecla);
    document.addEventListener("pointerdown", fuera);
    return () => { document.removeEventListener("keydown", tecla); document.removeEventListener("pointerdown", fuera); };
  }, [abierta]);

  // Marcas del esquema: una por interferencia, hasta 6 (el resto se dice con cifra).
  const marcas = Math.min(n, 6);
  const pos = Array.from({ length: marcas }, (_, k) => [10 + (k % 3) * 18, 16 + Math.floor(k / 3) * 18] as const);
  const hoja = (x: number, rotulo: string, resuelta: boolean) => (
    <g transform={`translate(${x} 0)`}>
      <rect x={0.5} y={8.5} width={72} height={48} className="fill-fondo stroke-borde-fuerte" />
      {pos.map(([px, py], k) => resuelta
        ? <rect key={k} x={px} y={py} width={8} height={8} className="fill-none stroke-acento" strokeDasharray="2 2" />
        : <rect key={k} x={px} y={py} width={8} height={8} className="fill-peligro" />)}
      <text x={0} y={70} className="fill-texto-3 font-mono" style={{ fontSize: 11 }}>{rotulo}</text>
    </g>
  );

  return (
    <div ref={caja} className="relative px-4 pb-3">
      <button type="button" onClick={() => setAbierta((v) => !v)} aria-expanded={abierta} aria-controls={`${id}-v2`}
        className="flex items-center gap-2 text-meta font-medium text-acento hover:underline">
        Ver cómo será <Chevron abierto={abierta} />
      </button>
      {abierta && (
        <div id={`${id}-v2`} role="region" aria-label="Versión 2 propuesta (prototipo)"
          className="absolute right-0 top-full z-10 mt-1 w-80 space-y-3 border border-borde-fuerte bg-superficie p-4 shadow-lg">
          <div className="flex items-center justify-between gap-2">
            <span className="rotulo">v1 → v2 propuesta</span>
            <Prototipo />
          </div>
          <svg viewBox="0 0 232 74" className="block h-auto w-full max-w-58" aria-hidden>
            {hoja(0, "v1 actual", false)}
            <path d="M86 32.5h44m-5-4 5 4-5 4" className="fill-none stroke-texto-3" />
            {hoja(146, "v2 propuesta", true)}
          </svg>
          {n > 0 ? (
            <p className="font-mono text-meta text-texto">
              {numero(n)} {n === 1 ? "interferencia resuelta" : "interferencias resueltas"} · 0 nuevas
              <span className="mt-1 block truncate text-texto-3" title={ids.join(", ")}>a resolver: {ids.join(", ")}</span>
            </p>
          ) : (
            <p className="text-meta text-texto">Esta revisión no tiene interferencias que resolver.</p>
          )}
          <p className="text-meta text-texto-3">
            Ilustrativo: Muzubi aún no genera la v2. Dibujaría las correcciones decididas y el proyectista la aprobaría en su CAD (vía MCP).
          </p>
        </div>
      )}
    </div>
  );
}
