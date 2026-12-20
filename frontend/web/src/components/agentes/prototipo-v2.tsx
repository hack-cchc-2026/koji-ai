"use client";

import { useId } from "react";

import { NOMBRE } from "@/api/agentes";
import type { Observacion, Revision } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";
import { cx } from "@/components/ui";
import { ComparadorV2 } from "./comparador-v2";
import { anclas, chocan, type Caja as CajaRotulo } from "./colocar-rotulos";
import { Prototipo } from "./correccion";
import { useDatosDecision } from "./decision";
import { IconoEspecialidad } from "./icono-especialidad";
import { cajaMinimapa, type Pin, pinesDe, proyector, trazosFondo, verificacionV2 } from "./proyeccion-v2";

/**
 * PROTOTIPO, rotulado en pantalla: cómo sería la v2 del plano. Dos minimapas con los pines reales
 * de la revisión (v1 tal como está; v2 con lo decidido ya corregido) y la lista de lo que cambiaría,
 * decisión por decisión. Muzubi todavía no genera la v2: esto muestra lo que haría.
 */

const ANCHO = 340;
const ALTO = 230;
/** Verde de "resuelto" (el mismo de decision.tsx, RESUELTO): lo decidido, distinto del menta de selección. */
const VERDE = "var(--color-agente-arquitecto)";
const GRAVEDAD: Record<Observacion["severidad"], string> = { alta: "fill-peligro", media: "fill-aviso", baja: "fill-texto-3" };
const PIN = 11;

/** Rótulos de los pines sin chocar entre ellos ni con los pines; el que no cabe, no se dibuja. */
function rotular(puntos: { id: string; p: [number, number] }[]) {
  // Cada pin reserva también el anillo de la marca de corrección (radio 11).
  const pines: CajaRotulo[] = puntos.map(({ p }) => ({ x: p[0] - 12, y: p[1] - 12, w: 24, h: 24 }));
  const puestos: CajaRotulo[] = [];
  const marco: CajaRotulo = { x: 2, y: 2, w: ANCHO - 4, h: ALTO - 4 };
  const dentro = (c: CajaRotulo) => c.x >= marco.x && c.y >= marco.y && c.x + c.w <= marco.x + marco.w && c.y + c.h <= marco.y + marco.h;
  return puntos.map(({ id, p }) => {
    const medida = { w: id.length * 6.6 + 4, h: 13 };
    const caja = [...anclas(p, medida, 4), ...anclas(p, medida, 18)].find((c) => dentro(c) && !pines.some((q) => chocan(c, q, 1)) && !puestos.some((q) => chocan(c, q, 1))) ?? null;
    if (caja) puestos.push(caja);
    return caja;
  });
}

function Minimapa({ pines, ex, decididas, version, titulo }: {
  pines: Pin[]; ex: PlanoExtraccion | undefined; decididas: Set<string>; version: "v1" | "v2"; titulo: string;
}) {
  const id = useId();
  const caja = cajaMinimapa(pines, ex?.limites ?? null);
  if (!caja) return null;
  const a = proyector(caja, ANCHO, ALTO, 16);
  const trazos = trazosFondo(ex);
  const puntos = pines.map((p) => ({ id: p.id, p: a(p.x, p.y) }));
  const rotulos = rotular(puntos);
  return (
    <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} className="block h-auto w-full bg-lienzo" role="img" aria-labelledby={`${id}-t`}>
      <title id={`${id}-t`}>{titulo}</title>
      {/* El plano de fondo, tenue: solo orienta. */}
      <g className="fill-none stroke-texto-3" strokeWidth={1} opacity={0.45}>
        {trazos.map((t, i) => (
          <polyline key={i} points={t.reduce<string[]>((acc, v, k) => (k % 2 ? (acc.push(a(t[k - 1], v).join(",")), acc) : acc), []).join(" ")} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
      {pines.map((p, i) => {
        const [x, y] = puntos[i].p;
        const resuelta = version === "v2" && decididas.has(p.id);
        return (
          <g key={p.id}>
            {resuelta ? (
              <>
                {/* La marca que Muzubi dejaría en el DXF, y el ✓ de corregida. */}
                <circle cx={x} cy={y} r={11} fill="none" stroke={VERDE} strokeDasharray="3 2.5" />
                <rect x={x - PIN / 2} y={y - PIN / 2} width={PIN} height={PIN} fill="var(--color-lienzo)" stroke={VERDE} strokeWidth={1.5} />
                <path d={`M${x - 3} ${y} l2.2 2.3 4-4.6`} fill="none" stroke={VERDE} strokeWidth={1.6} strokeLinecap="square" />
              </>
            ) : (
              <rect x={x - PIN / 2} y={y - PIN / 2} width={PIN} height={PIN} className={GRAVEDAD[p.o.severidad]} />
            )}
            {rotulos[i] && (
              <text x={rotulos[i]!.x + 2} y={rotulos[i]!.y + 10} className={cx("font-mono", resuelta ? "" : "fill-texto-2")} fill={resuelta ? VERDE : undefined} style={{ fontSize: 11 }}>{p.id}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Una decisión real y lo que Muzubi verificaría en la v2. */
function Cambio({ rev, o }: { rev: Revision; o: Observacion }) {
  const d = useDatosDecision(rev, o);
  // Sin texto registrado (p. ej. una cesión del ejemplo), se dice quién cede, si el id lo trae.
  const cesion = o.decision?.match(/^cesion-([a-z]+)-([a-z]+)$/);
  const quien = (r: string) => (r in NOMBRE ? NOMBRE[r as keyof typeof NOMBRE] : r);
  const texto = d?.texto ?? (cesion ? `Cede ${quien(cesion[1])} ante ${quien(cesion[2])}` : null);
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 border-t border-borde py-3 first:border-t-0 first:pt-0">
      <span className="pt-0.5"><IconoEspecialidad esp={o.rol} /></span>
      <div className="min-w-0 space-y-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-meta">
          <span className="font-mono text-texto">{o.id}</span>
          <span className="text-texto-3">{NOMBRE[o.rol]}{o.ubicacion?.recinto ? ` · ${o.ubicacion.recinto}` : ""}</span>
        </p>
        <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-meta">
          <dt className="rotulo pt-px">Decidiste</dt>
          <dd className={texto ? "text-texto" : "text-texto-3"}>{texto ?? "decisión registrada, sin texto"}</dd>
          <dt className="rotulo pt-px" style={{ color: VERDE }}>En la v2</dt>
          <dd className="text-texto-2">{verificacionV2(d?.texto ?? null, o)}</dd>
        </dl>
      </div>
    </li>
  );
}

export function PrototipoV2({ rev, ex, version, id, alCerrar }: {
  rev: Revision; ex: PlanoExtraccion | undefined; version: number; id: string; alCerrar: () => void;
}) {
  const decididas = rev.observaciones.filter((o) => o.decision);
  const abiertas = rev.observaciones.filter((o) => !o.decision);
  const ids = new Set(decididas.map((o) => o.id));
  const pines = pinesDe(rev.observaciones);
  const sinUbicar = rev.observaciones.length - pines.length;
  const graves = abiertas.filter((o) => o.severidad === "alta").length;

  return (
    <section id={id} aria-label={`Cómo sería la v${version} del plano (prototipo)`} className="border border-borde bg-superficie">
      <header className="flex flex-wrap items-center gap-3 border-b border-borde px-4 py-3">
        <h3 className="rotulo text-texto-2">v{version - 1} → v{version} propuesta</h3>
        <Prototipo />
        <button type="button" onClick={alCerrar} className="ml-auto text-meta text-texto-2 hover:text-texto hover:underline">Cerrar</button>
      </header>

      <div className="grid gap-x-8 gap-y-6 p-4 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <div className="space-y-3">
          {pines.length > 0 ? (
            <div className="grid grid-cols-2 gap-3">
              <figure className="space-y-2">
                <Minimapa pines={pines} ex={ex} decididas={ids} version="v1"
                  titulo={`v${version - 1} actual: ${pines.length} observaciones abiertas sobre el plano`} />
                <figcaption className="flex items-baseline justify-between gap-2 text-meta">
                  <span className="font-mono text-texto">v{version - 1} · actual</span>
                  <span className="text-texto-3">{rev.observaciones.length} abiertas</span>
                </figcaption>
              </figure>
              <figure className="space-y-2">
                <Minimapa pines={pines} ex={ex} decididas={ids} version="v2"
                  titulo={`v${version} propuesta: ${decididas.length} corregidas, ${abiertas.length} aún abiertas`} />
                <figcaption className="flex items-baseline justify-between gap-2 text-meta">
                  <span className="font-mono text-texto">v{version} · propuesta</span>
                  <span className="text-texto-3"><span style={{ color: VERDE }}>{decididas.length} {decididas.length === 1 ? "corregida" : "corregidas"}</span> · {abiertas.length} abiertas</span>
                </figcaption>
              </figure>
            </div>
          ) : (
            <p className="text-meta text-texto-3">Las observaciones de esta revisión no traen ubicación en el plano: no hay pines que dibujar.</p>
          )}
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-meta text-texto-3">
            <span className="flex items-center gap-1.5"><span className="size-2.5 bg-peligro" aria-hidden />grave</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 bg-aviso" aria-hidden />media</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 bg-texto-3" aria-hidden />baja</span>
            <span className="flex items-center gap-1.5"><span className="size-2.5 border-[1.5px]" style={{ borderColor: VERDE }} aria-hidden />corregida en la v{version}</span>
            {sinUbicar > 0 && <span>· {sinUbicar} sin ubicación en el plano</span>}
          </p>
        </div>

        <div className="min-w-0 space-y-3">
          <h4 className="rotulo">Qué cambiaría · {decididas.length} {decididas.length === 1 ? "decisión" : "decisiones"}</h4>
          {decididas.length > 0 ? (
            <ol className="max-w-[60ch]">
              {decididas.map((o) => <Cambio key={o.id} rev={rev} o={o} />)}
            </ol>
          ) : (
            <p className="text-meta text-texto-2">Todavía no decides ninguna observación: cada decisión aparece aquí con lo que Muzubi verificaría en la v{version}.</p>
          )}
          {abiertas.length > 0 && (
            <p className="border-t border-borde pt-3 text-meta text-texto-2">
              Quedan abiertas en la v{version}: <span className="font-mono text-texto">{abiertas.map((o) => o.id).join(", ")}</span>
              {graves > 0 && <span className="text-peligro"> · {graves} {graves === 1 ? "grave" : "graves"}</span>}
            </p>
          )}
        </div>
      </div>

      <div className="border-t border-borde p-4"><ComparadorV2 obs={rev.observaciones} ex={ex} version={version} /></div>

      <p className="border-t border-borde px-4 py-3 text-meta text-texto-3">
        Muzubi dibujaría estas correcciones como marcas en el DXF; el proyectista las aprueba en su CAD (vía MCP) y Muzubi verifica la v{version}.
      </p>
    </section>
  );
}
