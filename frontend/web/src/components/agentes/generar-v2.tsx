"use client";

import dynamic from "next/dynamic";
import { useEffect, useId, useMemo, useState } from "react";

import { generarPlanV2, urlIfc } from "@/api/agentes";
import type { FormaV2, Observacion, PasoV2, PlanV2, Revision } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";
import { colorAci, LienzoCad } from "@/components/archivos/lienzo-cad";
import { unidadesReales } from "@/components/archivos/panel-agente";
import { boton, cx } from "@/components/ui";
import { aplicables, cambios3d, duracionCorreccion, estadoCorreccion, formaDe, fuenteV2, inicioPaso, MAX_OBSERVACIONES_V2, metrosPorUnidad, planEjemplo, TIEMPO } from "@/lib/generar-v2";
import { movimientoReducido } from "@/lib/movimiento";
import { Prototipo } from "./correccion";
import { pinesDe } from "./proyeccion-v2";

/**
 * "Generar v2 con IA" a pantalla completa. Un agente planificador (backend: planificador-v2.ts, en el
 * orquestador de la revisión) propone un paso por decisión y el código lo valida; aquí se reproduce
 * sobre el plano de la revisión (el mismo LienzoCad) y, si hay modelo, en el visor 3D: la cámara va a
 * cada cambio y un reproductor permite volver a verlo. La revisión de ejemplo sigue un guion local y
 * no gasta tokens. Todavía no se escribe el DXF de la v2: lo que se ve es el plan validado.
 */

const VisorIfc = dynamic(() => import("./visor-ifc").then((m) => m.VisorIfc), {
  ssr: false,
  loading: () => <p className="absolute inset-0 grid place-items-center text-meta text-texto-3">Cargando el modelo 3D…</p>,
});

const PIN = 12;
const ACERCAR = 3;
const MAX_PLANES = 3;
const VELOCIDADES = [1, 2, 4] as const;
const GRAVEDAD: Record<Observacion["severidad"], string> = { alta: "fill-peligro", media: "fill-aviso", baja: "fill-texto-3" };
const gris = () => ({ id: "base", color: "var(--color-texto-3)" });

type Etapa = "listo" | "pidiendo" | "corriendo";

/** Radial de marcas finas (DESIGN.md): avanza a saltos, 12 por segundo; quieto con movimiento reducido. */
function Anillo() {
  const [paso, setPaso] = useState(0);
  useEffect(() => {
    if (movimientoReducido()) return;
    const id = setInterval(() => setPaso((p) => p + 1), 1000 / 12);
    return () => clearInterval(id);
  }, []);
  return (
    <svg viewBox="0 0 28 28" className="size-7 shrink-0" aria-hidden>
      {Array.from({ length: 36 }, (_, i) => {
        const ang = (i / 36) * Math.PI * 2 - Math.PI / 2;
        const encendida = (i - (paso % 36) + 36) % 36 < 8;
        return <line key={i} x1={14 + 10 * Math.cos(ang)} y1={14 + 10 * Math.sin(ang)} x2={14 + 13 * Math.cos(ang)} y2={14 + 13 * Math.sin(ang)}
          className={encendida ? "stroke-acento" : "stroke-borde"} strokeWidth={1.2} />;
      })}
    </svg>
  );
}

/** Lo agregado en planta, con la misma forma que en 3D: ducto, pasada, cámara, tabique, tramo, artefacto o marca. */
function IconoAgregado({ forma, x, y }: { forma: FormaV2; x: number; y: number }) {
  const trazo = { className: "fill-none stroke-diff-agregado", strokeWidth: 2 };
  if (forma === "ducto") return <circle cx={x} cy={y} r={10} {...trazo} />;
  if (forma === "pasada") return <><rect x={x - 12} y={y - 4} width={24} height={8} {...trazo} /><path d={`M${x} ${y - 10} V${y + 10}`} {...trazo} /></>;
  if (forma === "camara") return <><rect x={x - 9} y={y - 9} width={18} height={18} {...trazo} /><path d={`M${x - 9} ${y - 9} L${x + 9} ${y + 9} M${x + 9} ${y - 9} L${x - 9} ${y + 9}`} {...trazo} /></>;
  if (forma === "tabique") return <rect x={x - 20} y={y - 3} width={40} height={6} className="fill-diff-agregado" />;
  if (forma === "trazado") return <><path d={`M${x} ${y} H${x + 40}`} {...trazo} strokeDasharray="6 3" /><circle cx={x} cy={y} r={3} className="fill-diff-agregado" /></>;
  if (forma === "artefacto") return <rect x={x - 8} y={y - 10} width={16} height={20} {...trazo} />;
  return <path d={`M${x} ${y - 9} L${x + 9} ${y} L${x} ${y + 9} L${x - 9} ${y} Z`} {...trazo} />;
}

/** Lo que se dibuja sobre el plano: pines y los cambios aplicados hasta ahora. */
function CapaCorreccion({ aPantalla, tam, obs, pasos, hechos, actual, alturaTexto }: {
  aPantalla: (x: number, y: number) => [number, number]; tam: { w: number; h: number };
  obs: Observacion[]; pasos: PasoV2[]; hechos: number; actual: number | null;
  /** Alto (en unidades del plano) del texto que se reemplaza, para taparlo con el mismo tamaño. */
  alturaTexto: (p: PasoV2) => number | null;
}) {
  const hecho = new Map(pasos.slice(0, hechos).map((p) => [p.id, p]));
  const enCurso = actual != null ? pasos[actual]?.id : null;
  return (
    <svg className="pointer-events-none absolute inset-0" width={tam.w} height={tam.h} aria-hidden>
      {[...hecho.values()].map((p) => {
        const [x, y] = aPantalla(p.x, p.y);
        const d = p.dibujo;
        return (
          <g key={`c-${p.id}`} className="pin-cae">
            {d.k === "nube" && <ellipse cx={x} cy={y} rx={30} ry={21} className="fill-none stroke-acento" strokeWidth={1.5} strokeDasharray="6 4" />}
            {d.k === "agregar" && (() => {
              const [ax, ay] = aPantalla(d.x, d.y);
              return (
                <>
                  <IconoAgregado forma={d.forma ?? formaDe(d.rotulo, p.capa)} x={ax} y={ay} />
                  <text x={ax + 14} y={ay + 20} className="fill-diff-agregado font-mono text-meta">{d.rotulo}</text>
                </>
              );
            })()}
            {d.k === "texto" && (() => {
              const [tx, ty] = aPantalla(d.x, d.y);
              const h = alturaTexto(p);
              const px = Math.max(10, h ? Math.abs(aPantalla(d.x, d.y + h)[1] - ty) : 12);
              return (
                <>
                  {/* Tapa el texto original del plano y escribe el nuevo encima. */}
                  <rect x={tx - 2} y={ty - px - 2} width={d.antes.length * px * 0.62 + 4} height={px + 5} className="fill-lienzo" />
                  <text x={tx} y={ty} className="fill-diff-modificado font-mono" style={{ fontSize: px }}>{d.despues}</text>
                </>
              );
            })()}
            {d.k === "mover" && (() => {
              const [x0, y0] = aPantalla(d.x0, d.y0);
              const [nx, ny] = aPantalla(d.x, d.y);
              return (
                <>
                  <circle cx={x0} cy={y0} r={7} className="fill-none stroke-diff-eliminado" strokeWidth={1.5} strokeDasharray="2.5 2" />
                  <path d={`M${x0} ${y0} L${nx} ${ny}`} className="fill-none stroke-diff-agregado" strokeWidth={1.2} strokeDasharray="5 4" />
                  <circle cx={nx} cy={ny} r={7} className="fill-none stroke-diff-agregado" strokeWidth={2} />
                  <text x={nx + 14} y={ny + 20} className="fill-diff-agregado font-mono text-meta">{d.rotulo}</text>
                </>
              );
            })()}
          </g>
        );
      })}
      {pinesDe(obs).map((p) => {
        const [x, y] = aPantalla(p.x, p.y);
        const resuelta = !!hecho.get(p.id)?.aplicado;
        return (
          <g key={p.id}>
            {enCurso === p.id && <rect key={`m-${hechos}`} x={x - 13} y={y - 13} width={26} height={26} className="pin-cae fill-none stroke-acento" strokeWidth={1.5} />}
            <rect x={x - PIN / 2} y={y - PIN / 2} width={PIN} height={PIN} className={GRAVEDAD[p.o.severidad]} opacity={resuelta ? 0.3 : 1} />
            {resuelta && <path d={`M${x - 4} ${y} l3 3 5-6`} className="pin-cae fill-none stroke-acento" strokeWidth={2} strokeLinecap="square" />}
            <text x={x + 10} y={y - 10} className={cx("font-mono text-meta", resuelta ? "fill-acento" : "fill-texto-2")}>{p.id}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** Play, paso siguiente, velocidad y la línea de tiempo con una marca por cambio. */
function Reproductor({ t, dur, jugando, vel, pasos, alJugar, alPausar, alIr, alVel }: {
  t: number; dur: number; jugando: boolean; vel: number; pasos: number[];
  alJugar: () => void; alPausar: () => void; alIr: (t: number) => void; alVel: (v: number) => void;
}) {
  const siguiente = pasos.find((p) => p > t + 0.01);
  const reloj = (s: number) => `00:${String(Math.floor(s)).padStart(2, "0")}`;
  return (
    <div className="flex h-11 shrink-0 items-stretch divide-x divide-borde border-t border-borde bg-superficie">
      <button type="button" onClick={jugando ? alPausar : alJugar} aria-label={jugando ? "Pausar" : "Reproducir la corrección"}
        className="grid w-11 place-items-center text-texto hover:bg-superficie-2">
        <svg viewBox="0 0 10 10" className="size-3" aria-hidden>{jugando ? <path d="M2 1h2v8H2zM6 1h2v8H6z" fill="currentColor" /> : <path d="M2 1v8l7-4z" fill="currentColor" />}</svg>
      </button>
      <button type="button" onClick={() => siguiente != null && alIr(siguiente)} disabled={siguiente == null} aria-label="Ir al cambio siguiente"
        className="grid w-11 place-items-center text-texto hover:bg-superficie-2 disabled:opacity-40">
        <svg viewBox="0 0 10 10" className="size-3" aria-hidden><path d="M1 1v8l6-4zM7.5 1h1.5v8H7.5z" fill="currentColor" /></svg>
      </button>
      <div className="flex" role="group" aria-label="Velocidad">
        {VELOCIDADES.map((v) => (
          <button key={v} type="button" aria-pressed={vel === v} onClick={() => alVel(v)}
            className={cx("px-2.5 font-mono text-meta", vel === v ? "text-texto" : "text-texto-3 hover:text-texto-2")}>{v}×</button>
        ))}
      </div>
      <div className="relative flex min-w-0 flex-1 items-center px-4">
        {pasos.map((p, i) => (
          <span key={i} aria-hidden className={cx("absolute top-3 h-5 w-px", p <= t ? "bg-acento" : "bg-borde-fuerte")}
            style={{ left: `calc(1rem + (100% - 2rem) * ${p / dur})` }} />
        ))}
        <input type="range" min={0} max={dur} step={0.01} value={t} onChange={(e) => alIr(Number(e.target.value))}
          aria-label="Momento de la corrección" aria-valuetext={`${t.toFixed(1)} de ${dur.toFixed(1)} segundos`}
          className="relative w-full accent-acento" />
      </div>
      <span className="flex items-center px-4 font-mono text-meta text-texto-2">{reloj(t)} / {reloj(dur)}</span>
    </div>
  );
}

export function ModoCorreccion({ rev, ex, version, alCerrar }: {
  rev: Revision; ex: PlanoExtraccion | undefined; version: number; alCerrar: () => void;
}) {
  const ejemplo = rev.id === "ejemplo";
  const [plan, setPlan] = useState<PlanV2 | null>(rev.planV2 ?? null);
  const [usados, setUsados] = useState(rev.planesV2 ?? 0);
  const [error, setError] = useState<string | null>(null);
  const pasos = useMemo(() => (ejemplo ? planEjemplo(rev.observaciones) : plan?.pasos ?? []), [ejemplo, rev.observaciones, plan]);
  // Con al menos una decisión se aplica solo lo decidido; sin ninguna, las sugerencias de los agentes
  // (modo demo, rotulado "sin decisión humana"). La misma regla que el backend.
  const dibujables = aplicables(rev.observaciones);
  const nDecididas = dibujables.filter((o) => o.decision).length;
  const nSugeridas = dibujables.length - nDecididas;
  const sinNada = rev.observaciones.filter((o) => !fuenteV2(o)).length;
  const sinUbicacion = rev.observaciones.length - sinNada - dibujables.length;
  const conUbicacion = Math.min(dibujables.length, MAX_OBSERVACIONES_V2);
  const fueraDelTope = dibujables.length - conUbicacion;
  const pasosSugeridos = pasos.filter((p) => p.origen === "sugerencia").length;
  const obsTexto = (n: number) => `${n} ${n === 1 ? "observación" : "observaciones"}`;
  const quedan = Math.max(0, MAX_PLANES - usados);
  const dur = duracionCorreccion(pasos.length);
  const marcas = useMemo(() => pasos.map((_, k) => inicioPaso(k) + TIEMPO.camara), [pasos]);
  const [etapa, setEtapa] = useState<Etapa>("listo");

  const [t, setT] = useState(0);
  const [jugando, setJugando] = useState(false);
  const [vel, setVel] = useState(1);
  // En una revisión real abre en el modelo 3D: es el momento protagonista. El ejemplo no tiene IFC.
  const [vista, setVista] = useState<"plano" | "modelo">(ejemplo ? "plano" : "modelo");
  const [elegida3d, setElegida3d] = useState<string | null>(null);
  const titulo = useId();
  const v = `v${version}`;
  const con3d = !ejemplo;
  const ultimaCorreccion = rev.auditoriaCAD?.slice().reverse().find((a) => a.cambios?.length);
  const enlaceIfc = urlIfc(rev.id) + (ultimaCorreccion ? "?cad=" + encodeURIComponent(ultimaCorreccion.fecha) : "");

  // Bajo el modo, la página no se desplaza; Esc lo cierra.
  useEffect(() => {
    const previo = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") alCerrar(); };
    window.addEventListener("keydown", tecla);
    return () => { document.body.style.overflow = previo; window.removeEventListener("keydown", tecla); };
  }, [alCerrar]);

  // El reloj de la corrección: avanza mientras se reproduce y se detiene al final.
  useEffect(() => {
    if (!jugando) return;
    let ultimo = performance.now();
    let id = 0;
    const paso = (ahora: number) => {
      const dt = (ahora - ultimo) / 1000;
      ultimo = ahora;
      setT((x) => {
        const n = Math.min(dur, x + dt * vel);
        if (n >= dur) setJugando(false);
        return n;
      });
      id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [jugando, vel, dur]);

  /** Reproduce el plan desde `desde` (el guion parte pensando; un plan real ya esperó al modelo). */
  const reproducir = (n: number, desde: number) => {
    setEtapa("corriendo");
    if (movimientoReducido()) { setT(duracionCorreccion(n)); return; }
    setT(desde);
    setJugando(true);
  };
  const generar = async () => {
    setError(null);
    if (ejemplo) return reproducir(pasos.length, 0);
    setEtapa("pidiendo");
    try {
      const nuevo = await generarPlanV2(rev.id);
      setPlan(nuevo);
      setUsados(nuevo.n);
      reproducir(nuevo.pasos.length, TIEMPO.pensar);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo generar el plan.");
      setEtapa("listo");
    }
  };
  const ir = (x: number) => { setJugando(false); setT(Math.max(0, Math.min(dur, x))); };
  const jugar = () => { if (t >= dur - 0.01) setT(ejemplo ? 0 : TIEMPO.pensar); setJugando(true); };
  const volver = () => { setJugando(false); setT(0); setEtapa("listo"); };

  const est = etapa === "corriendo" ? estadoCorreccion(t, pasos.length) : { pensando: false, actual: null, hechos: 0 };
  const fin = etapa === "corriendo" && t >= dur - 0.01;
  const actual = etapa === "corriendo" ? est.actual : null;
  // El encuadre: cada valor de `n` es un pedido distinto (LienzoCad lo anima una vez por cambio de `n`).
  const pasoActual = actual != null ? pasos[actual] : null;
  const foco = pasoActual
    ? { n: 10 + actual!, punto: [pasoActual.x, pasoActual.y] as [number, number], acercar: ACERCAR }
    : etapa === "corriendo" ? { n: 2 } : null;
  // La capa del cambio en curso, repintada en menta (memorizado: cada cambio redibuja el plano).
  const capaActual = pasoActual?.capa ?? null;
  const resaltes = useMemo(
    () => (capaActual && ex?.capas.some((k) => k.nombre === capaActual) ? [{ capas: new Set([capaActual]), color: "var(--color-acento)" }] : undefined),
    [capaActual, ex],
  );
  const alturaTexto = (p: PasoV2) => {
    const d = p.dibujo;
    if (d.k !== "texto") return null;
    const e = ex?.entidades.find((x) => x.geo?.k === "t" && x.geo.s === d.antes && x.geo.p[0] === d.x && x.geo.p[1] === d.y);
    return e?.geo?.k === "t" ? e.geo.h : null;
  };
  // En 3D: la cámara va a la observación del paso en curso; los pines de lo ya aplicado se apagan.
  const claveAplicadas = pasos.slice(0, est.hechos).filter((p) => p.aplicado).map((p) => p.id).join(",");
  const pendientes3d = useMemo(() => {
    const aplicadas = new Set(claveAplicadas.split(","));
    return rev.observaciones.filter((o) => !aplicadas.has(o.id));
  }, [rev.observaciones, claveAplicadas]);
  // Lo ya hecho, en metros y relativo a cada pin: el visor 3D lo hace aparecer animado.
  const hechos = est.hechos;
  const escala = metrosPorUnidad(rev.unidad_ifc ?? ex?.unidades);
  const cambios = useMemo(() => cambios3d(pasos, hechos, escala), [pasos, hechos, escala]);

  return (
    <div role="dialog" aria-modal aria-labelledby={titulo} className="fixed inset-0 z-50 flex flex-col bg-fondo">
      <header className="flex h-12 shrink-0 items-stretch divide-x divide-borde border-b border-borde bg-superficie">
        <h2 id={titulo} className="flex items-center gap-3 px-4 text-cuerpo font-semibold text-texto">
          <span className="font-mono text-texto-2">v{version - 1} → {v}</span> Generar con IA
        </h2>
        <span className="flex items-center gap-3 px-4">
          <Prototipo />
          <span className="text-meta text-texto-3">{ejemplo ? "guion de ejemplo, sin IA" : "el plan no escribe el DXF todavía"}</span>
        </span>
        <span className="hidden min-w-0 items-center px-4 text-meta text-texto-2 md:flex"><span className="truncate">{rev.plano}</span></span>
        <button type="button" onClick={alCerrar} autoFocus className="ml-auto px-4 text-meta text-texto-2 hover:bg-superficie-2 hover:text-texto">
          Cerrar <span className="font-mono text-texto-3">Esc</span>
        </button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[380px_minmax(0,1fr)]">
        <aside className="min-h-0 space-y-5 overflow-y-auto border-b border-borde p-5 lg:border-b-0 lg:border-r" aria-label="Plan del agente">
          {etapa === "listo" && (
            <>
              <p className="text-cuerpo text-texto-2">
                Un agente planificador ordena las observaciones y propone un cambio por cada una en el plano de la v{version - 1}: con tu decisión si la tomaste y, si no, con la sugerencia de los agentes. Cada cambio se valida antes de aplicarlo; lo que no pasa queda como nube para el proyectista.
              </p>
              {nSugeridas > 0 && (
                <p className="border border-aviso-borde bg-aviso-fondo px-3 py-2 text-meta text-aviso">
                  {obsTexto(nSugeridas)} sin decidir: el plan aplica lo que sugirieron los agentes, sin decisión humana. Cada paso lo indica.
                </p>
              )}
              <dl className="grid grid-cols-[3rem_minmax(0,1fr)] border-x border-b border-borde text-meta">
                <dt className="border-t border-borde px-3 py-2 font-mono text-texto">{nDecididas}</dt>
                <dd className="border-t border-borde px-3 py-2 text-texto">con tu decisión</dd>
                <dt className="border-t border-borde px-3 py-2 font-mono text-texto">{nSugeridas}</dt>
                <dd className="border-t border-borde px-3 py-2 text-texto">sin decidir: con la sugerencia de los agentes</dd>
                {sinNada > 0 && <>
                  <dt className="border-t border-borde px-3 py-2 font-mono text-texto-3">{sinNada}</dt>
                  <dd className="border-t border-borde px-3 py-2 text-texto-2">sin decisión ni sugerencia: no se tocan</dd>
                </>}
                {sinUbicacion > 0 && <>
                  <dt className="border-t border-borde px-3 py-2 font-mono text-texto-3">{sinUbicacion}</dt>
                  <dd className="border-t border-borde px-3 py-2 text-texto-2">sin ubicación en el plano: no se pueden dibujar</dd>
                </>}
                {fueraDelTope > 0 && <>
                  <dt className="border-t border-borde px-3 py-2 font-mono text-texto-3">{fueraDelTope}</dt>
                  <dd className="border-t border-borde px-3 py-2 text-texto-2">fuera del plan: entran {MAX_OBSERVACIONES_V2}, primero las decididas y las graves</dd>
                </>}
              </dl>
              <div className="space-y-1 text-meta text-texto-2">
                <p><span className="rotulo mr-2">Hace</span>agregar elementos · desplazar hasta 1 m · cambiar textos y cotas · nubes y notas</p>
                <p><span className="rotulo mr-2">No hace</span>rediseñar recorridos ni tocar lo que no tiene decisión ni sugerencia</p>
              </div>
              <div className="space-y-2">
                <button type="button" onClick={generar} disabled={!conUbicacion || !ex || (!ejemplo && !quedan)} className={cx(boton.primario, "w-full")}>
                  Generar {v} con IA
                </button>
                {!ejemplo && plan && (
                  <button type="button" onClick={() => reproducir(plan.pasos.length, TIEMPO.pensar)} className={cx(boton.secundario, "w-full")}>
                    Ver el último plan ({plan.pasos.length} {plan.pasos.length === 1 ? "cambio" : "cambios"})
                  </button>
                )}
                <p className="text-meta text-texto-3">
                  {ejemplo ? "En el ejemplo corre un guion: no consulta al modelo."
                    : quedan ? `Cada generación consulta al modelo: ${quedan === 1 ? "queda 1" : `quedan ${quedan}`} de ${MAX_PLANES} en esta revisión.`
                    : `Esta revisión ya usó sus ${MAX_PLANES} generaciones.`}
                </p>
              </div>
              {!conUbicacion && <p className="text-meta text-texto-3">No hay decisiones ni sugerencias con ubicación en el plano: no hay nada que dibujar en la {v}.</p>}
              {error && <p role="alert" className="border border-peligro-borde bg-peligro-fondo px-3 py-2 text-meta text-peligro">{error}</p>}
            </>
          )}

          {etapa === "pidiendo" && (
            <div className="flex items-center gap-3" role="status">
              <Anillo />
              <div>
                <p className="text-cuerpo font-semibold text-texto">El planificador ordena {obsTexto(conUbicacion)}</p>
                <p className="text-meta text-texto-2">La IA propone; el código valida cada cambio. Puede tardar hasta un minuto.</p>
              </div>
            </div>
          )}

          {etapa === "corriendo" && (
            <>
              <div className="flex items-center gap-3">
                {est.pensando && <Anillo />}
                <div>
                  <p className="text-cuerpo font-semibold text-texto">
                    {est.pensando ? `El planificador ordena ${obsTexto(pasos.length)}` : fin ? `${v} generada` : "Aplicando cambios"}
                  </p>
                  <p className="text-meta text-texto-2">
                    {est.pensando ? "La IA propone el orden y los cambios; el código valida cada uno" : `${est.hechos} de ${pasos.length} cambios procesados`}
                    {!ejemplo && plan && !est.pensando && <> · plan {plan.n} de {MAX_PLANES}</>}
                    {!est.pensando && pasosSugeridos > 0 && <> · {pasosSugeridos} por sugerencia, sin decisión humana</>}
                  </p>
                </div>
              </div>
              {!est.pensando && (
                <ol aria-live="polite">
                  {pasos.map((p, k) => {
                    const hecho = k < est.hechos;
                    const enCurso = k === est.actual && !hecho;
                    return (
                      <li key={p.id} className="ficha-linea border-t border-borde" style={{ animationDelay: `${k * 30}ms` }}>
                        <button type="button" onClick={() => ir(inicioPaso(k) + TIEMPO.camara)} aria-current={k === est.actual ? "step" : undefined}
                          className={cx("grid w-full grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 py-2.5 text-left text-meta hover:bg-superficie-2", k === est.actual && "bg-acento-fondo")}>
                          <span className={cx("font-mono", hecho ? (p.aplicado ? "text-acento" : "text-aviso") : enCurso ? "text-acento" : "text-texto-3")} aria-hidden>
                            {hecho ? (p.aplicado ? "✓" : "!") : enCurso ? "▶" : k + 1}
                          </span>
                          <span className="min-w-0">
                            <span className="block"><span className="font-mono text-texto">{p.id}</span> <span className={hecho || enCurso ? "text-texto" : "text-texto-2"}>{p.accion}</span></span>
                            {p.origen === "sugerencia" && <span className="rotulo block text-aviso">sugerencia de los agentes · sin decisión humana</span>}
                            <span className="block font-mono text-rotulo text-texto-3">{p.capa}</span>
                            {p.porque && <span className="block text-texto-3">{p.porque}</span>}
                            {hecho && <span className={cx("block", p.aplicado ? "text-acento" : "text-aviso")}>{p.aplicado ? "validado y aplicado" : `rechazado: ${p.motivo}`}</span>}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              )}
              {con3d && vista === "modelo" && (
                <p className="text-meta text-texto-3">
                  En 3D lo agregado sube, lo desplazado se desliza desde su posición anterior y lo que queda para el proyectista se marca con un anillo. Es la propuesta dibujada sobre el modelo, no el IFC de la {v}.
                </p>
              )}
              {fin && (
                <p className="text-meta text-texto-3">
                  La {v} es una propuesta: el proyectista la revisa y la aprueba en su CAD. Escribir el DXF de la {v} viene después.
                </p>
              )}
              <button type="button" onClick={volver} className="enlace text-meta">Volver</button>
            </>
          )}
        </aside>

        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="lienzo relative isolate min-h-105 flex-1 overflow-hidden">
            {con3d && vista === "modelo" ? (
              <div className="absolute inset-0">
                <VisorIfc key={enlaceIfc} url={enlaceIfc} plano={rev.plano} alto="h-full"
                  observaciones={pendientes3d} todas={rev.observaciones} cambios={etapa === "corriendo" ? cambios : []}
                  seleccion={actual != null ? pasos[actual].id : elegida3d} onSeleccion={setElegida3d} />
              </div>
            ) : ex ? (
              <LienzoCad
                entidades={ex.entidades}
                capas={ex.capas.map((c) => ({ nombre: c.nombre, color: colorAci(c.color), entidades: c.entidades }))}
                estiloDe={gris}
                recintos={ex.recintos}
                unidades={unidadesReales(ex)}
                titulo={etapa === "corriendo" ? `${v} · ${fin ? "generada" : "en construcción"}` : `v${version - 1} · emisión actual`}
                capasAbiertas={false}
                alto="h-full border-0"
                mapaAbierto={false}
                margen={48}
                foco={foco}
                resaltes={resaltes}
                capa={(aPantalla, tam) => (
                  <CapaCorreccion aPantalla={aPantalla} tam={tam} obs={rev.observaciones} pasos={pasos} hechos={est.hechos} actual={actual} alturaTexto={alturaTexto} />
                )}
              />
            ) : (
              <p className="absolute inset-0 grid place-items-center text-meta text-texto-3">El plano de esta revisión no está disponible: no hay dónde dibujar la {v}.</p>
            )}
            {con3d && (
              <div className="absolute right-3 top-2 z-30 flex border border-borde-fuerte bg-lienzo" role="group" aria-label="Qué ver en grande">
                {(["plano", "modelo"] as const).map((x) => (
                  <button key={x} type="button" aria-pressed={vista === x} onClick={() => setVista(x)}
                    className={cx("rotulo px-3 py-1.5", vista === x ? "bg-acento-fondo text-acento" : "hover:text-texto")}>
                    {x === "modelo" ? "Modelo 3D" : "Plano 2D"}
                  </button>
                ))}
              </div>
            )}
            {etapa === "corriendo" && vista === "plano" && (
              <div className={cx("pointer-events-none absolute flex flex-wrap gap-x-4 gap-y-1 bg-superficie/90 px-2 py-1 text-meta text-texto-3", con3d ? "bottom-10 right-3" : "right-3 top-2")}>
                <span className="flex items-center gap-1.5"><span className="size-2.5 border border-diff-agregado" aria-hidden />agregado</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 bg-diff-modificado" aria-hidden />modificado</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 border border-dashed border-diff-eliminado" aria-hidden />posición anterior</span>
                <span className="flex items-center gap-1.5"><span className="size-2.5 border border-dashed border-acento" aria-hidden />nube de revisión</span>
              </div>
            )}
          </div>
          {etapa === "corriendo" && (
            <Reproductor t={t} dur={dur} jugando={jugando} vel={vel} pasos={marcas}
              alJugar={jugar} alPausar={() => setJugando(false)} alIr={ir} alVel={setVel} />
          )}
        </div>
      </div>
    </div>
  );
}
