"use client";

import { motion } from "motion/react";
import { Fragment, useLayoutEffect, useRef, useState } from "react";

import { enCurso, NOMBRE } from "@/api/agentes";
import type { Observacion, Postura, Revision, Rol } from "@/api/agentes-tipos";
import { DUR, EASE } from "@/lib/movimiento";
import { boton, cx, Tarjeta } from "@/components/ui";
import { SEVERIDAD } from "./estado";
import { POSTURA } from "./mesa-revision";
import { ResumenDecision, SelloDecision } from "./decision";
import { exportarCsv, SinContraste, TINTA_POSTURA, Traza } from "./observaciones";
import type { HastaAhora, Linea } from "./reproduccion";

// ---------- Informe: el resultado, sin animación ----------

export const ROLES_INF: Rol[] = ["arquitecto", "electrico", "sanitario", "gas"];
export const ABREV: Record<Rol, string> = { arquitecto: "Arq.", electrico: "Eléc.", sanitario: "San.", gas: "Gas" };
/** La síntesis del orquestador: va arriba, junto a las cifras, porque es el veredicto. */
// ---------- Conclusión: el Markdown del orquestador, legible y enlazado ----------

type Bloque = { tipo: "titulo" | "numerado" | "vineta" | "parrafo"; texto: string };

/** Corta el Markdown del orquestador en bloques. Solo lo que escribe: títulos, listas y párrafos. */
export function bloquesConclusion(md: string): Bloque[] {
  const bloques: Bloque[] = [];
  for (const cruda of md.split("\n")) {
    const linea = cruda.trim();
    if (!linea) continue;
    const titulo = linea.match(/^#{1,6}\s+(.*)$/);
    const numerado = linea.match(/^\d+[.)]\s+(.*)$/);
    const vineta = linea.match(/^[-*•]\s+(.*)$/);
    if (titulo) bloques.push({ tipo: "titulo", texto: titulo[1] });
    else if (numerado) bloques.push({ tipo: "numerado", texto: numerado[1] });
    else if (vineta) bloques.push({ tipo: "vineta", texto: vineta[1] });
    else {
      // Una línea suelta continúa el ítem o el párrafo anterior.
      const previo = bloques.at(-1);
      if (previo && previo.tipo !== "titulo") previo.texto += " " + linea;
      else bloques.push({ tipo: "parrafo", texto: linea });
    }
  }
  return bloques;
}

/** Negritas y referencias a observaciones ("san-3", "INT-01") dentro de una línea. */
function EnLinea({ texto, ids, alVer }: { texto: string; ids: Set<string>; alVer?: (id: string) => void }) {
  const partes = texto.split(/(\*\*[^*]+\*\*|\b[A-Za-z]{2,4}-\d+\b)/g);
  return (
    <>
      {partes.map((p, i) => {
        if (p.startsWith("**") && p.endsWith("**")) return <strong key={i} className="font-semibold text-texto">{p.slice(2, -2)}</strong>;
        if (ids.has(p) && alVer) {
          return (
            <button key={i} type="button" onClick={() => alVer(p)} title={`Ver la observación ${p} en el plano y su traza`}
              className="font-mono text-acento underline decoration-dotted underline-offset-2 hover:decoration-solid">{p}</button>
          );
        }
        return <Fragment key={i}>{p}</Fragment>;
      })}
    </>
  );
}

/** Cuántos ítems se ven antes de "ver todo": lo primero que el coordinador tiene que leer. */
const ITEMS_VISIBLES = 3;

export function Conclusion({ ahora, rev, alVer }: { ahora: HastaAhora; rev: Revision; alVer?: (id: string) => void }) {
  const [completa, setCompleta] = useState(false);
  // Con la revisión terminada, la conclusión queda fija aunque se reproduzca: así nada salta debajo.
  if (!rev.resumen || (!ahora.fin && enCurso(rev.estado))) return null;
  const bloques = bloquesConclusion(rev.resumen);
  const ids = new Set(rev.observaciones.map((o) => o.id));
  const items = bloques.filter((b) => b.tipo === "numerado" || b.tipo === "vineta").length;
  // Plegada: los bloques hasta el tercer ítem. Así la evidencia queda a la vista sin bajar.
  let vistos = 0;
  const mostrados = completa ? bloques : bloques.filter((b) => {
    if (vistos >= ITEMS_VISIBLES) return false;
    if (b.tipo === "numerado" || b.tipo === "vineta") vistos++;
    return true;
  });
  let n = 0;
  return (
    <section className="space-y-3 border border-borde bg-superficie p-4">
      <h2 className="rotulo">Conclusión del orquestador</h2>
      <div className="grid max-w-[80ch] gap-2 text-cuerpo text-texto-2">
        {mostrados.map((b, i) => {
          if (b.tipo === "titulo") return <h3 key={i} className="rotulo pt-1 text-texto">{b.texto}</h3>;
          if (b.tipo === "parrafo") return <p key={i}><EnLinea texto={b.texto} ids={ids} alVer={alVer} /></p>;
          const numero = b.tipo === "numerado" ? ++n : null;
          // La primera prioridad va marcada: es lo primero que hay que resolver.
          const primera = numero === 1;
          return (
            <div key={i} className={cx("grid grid-cols-[2rem_1fr] gap-2 border-l-2 pl-3", primera ? "border-acento" : "border-borde")}>
              <span className={cx("font-mono", primera ? "text-acento" : "text-texto-3")}>{numero ?? "·"}</span>
              <p><EnLinea texto={b.texto} ids={ids} alVer={alVer} /></p>
            </div>
          );
        })}
      </div>
      {items > ITEMS_VISIBLES && (
        <button type="button" onClick={() => setCompleta((c) => !c)} className="text-meta text-acento hover:underline">
          {completa ? "Ver menos" : `Ver la conclusión completa · ${items} puntos`}
        </button>
      )}
    </section>
  );
}

/** Celdas de la tabla de observaciones: bloque apilado en angosto, celda de tabla en ancho. */
const CELDA = "block @min-[66rem]:table-cell @min-[66rem]:px-2.5 @min-[66rem]:py-2.5";
/** Las columnas de contenido ocupan su propia línea cuando la fila se apila. */
const APILADA = "order-2 basis-full";
const POSTURA_CORTA: Record<Postura, string> = { de_acuerdo: "de acuerdo", objeta: "objeta", interferencia: "interfiere" };

/** Debajo de la escena: la tabla de observaciones con su trazabilidad y, plegado, quién respondió a quién. */
export function InformeDetalle({ ahora, rev, linea, t, alVer, alIr, plano, pid, abierta, setAbierta, alAbrirDecision }: {
  ahora: HastaAhora; rev: Revision; linea: Linea; t: number; alVer: (obs?: string) => void;
  pid: string; abierta: string | null; setAbierta: (id: string | null) => void;
  alIr: (t: number) => void; plano: string;
  /** Abre el panel de decisión; recibe el botón que lo abrió (vuelve ahí el foco). */
  alAbrirDecision: (id: string, desde: HTMLElement) => void;
}) {
  const [severidad, setSeveridad] = useState<Observacion["severidad"] | null>(null);
  const [rol, setRol] = useState<Rol | null>(null);
  const { obs, respuestas, cuenta, fin } = ahora;
  const [pendientes, setPendientes] = useState(false);
  // Las de baja gravedad (casi siempre "falta el plano de la otra especialidad") van plegadas
  // si hay algo más importante: así lo primero que se lee son las interferencias y lo grave.
  const [verBajas, setVerBajas] = useState(false);
  const plegarBajas = !verBajas && severidad !== "baja" && cuenta.baja > 0 && cuenta.alta + cuenta.media > 0;
  // La observación abierta nunca se esconde por un filtro.
  const lista = obs.filter((o) => o.id === abierta || (!severidad || o.severidad === severidad) && (!rol || o.rol === rol) && (!pendientes || !o.decision) && !(plegarBajas && o.severidad === "baja"));
  const bajasOcultas = plegarBajas ? obs.filter((o) => o.severidad === "baja" && (!rol || o.rol === rol) && (!pendientes || !o.decision)).length : 0;
  const sinDecidir = obs.filter((o) => !o.decision).length;
  // Abrir o plegar filas cambia la altura de lo que está arriba: se guarda dónde estaba lo que se
  // tocó y, ya con la tabla nueva, se corrige el scroll para que siga bajo el cursor.
  const ancla = useRef<{ el: HTMLElement; top: number } | null>(null);
  const fijar = (el: HTMLElement | null) => { ancla.current = el ? { el, top: el.getBoundingClientRect().top } : null; };
  const alternar = (id: string) => { fijar(document.getElementById(`traza-${id}`)); setAbierta(abierta === id ? null : id); };
  useLayoutEffect(() => {
    const a = ancla.current;
    ancla.current = null;
    if (!a?.el.isConnected) return;
    const d = a.el.getBoundingClientRect().top - a.top;
    if (Math.abs(d) < 1) return;
    let caja = a.el.parentElement;
    while (caja && !/(auto|scroll)/.test(getComputedStyle(caja).overflowY)) caja = caja.parentElement;
    if (caja && caja !== document.body && caja !== document.documentElement) caja.scrollBy({ top: d });
    else window.scrollBy({ top: d });
  }, [abierta, verBajas]);

  return (
    <div className="space-y-5">
      <Tarjeta
        titulo={`Observaciones y su trazabilidad · ${lista.length}${lista.length !== obs.length ? ` de ${obs.length}` : ""} · ${sinDecidir === 0 ? "todas decididas" : `${sinDecidir} sin decidir`}`}
        accion={<button type="button" onClick={() => exportarCsv(rev)} className="text-meta text-acento hover:underline">Exportar CSV</button>}
      >
        <div className="flex flex-wrap items-center gap-1.5 border-b border-borde px-4 py-2">
          {(["alta", "media", "baja"] as const).map((sv) => (
            <button key={sv} type="button" aria-pressed={severidad === sv} disabled={cuenta[sv] === 0 && severidad !== sv} onClick={() => setSeveridad(severidad === sv ? null : sv)}
              className={cx("px-2 py-1 font-mono text-rotulo font-medium uppercase ring-1 ring-inset disabled:opacity-40", severidad === sv ? SEVERIDAD[sv] : "text-texto-2 ring-borde hover:ring-borde-fuerte")}>
              {sv} {cuenta[sv]}
            </button>
          ))}
          <span className="mx-2 h-4 w-px bg-borde" aria-hidden />
          {ROLES_INF.map((r) => (
            <button key={r} type="button" aria-pressed={rol === r} onClick={() => setRol(rol === r ? null : r)}
              className={cx("flex items-center gap-1.5 px-2 py-1 text-meta ring-1 ring-inset", rol === r ? "bg-acento-fondo text-acento ring-acento-borde" : "text-texto-2 ring-borde hover:ring-borde-fuerte")}>
              <span className="size-2" style={{ background: `var(--color-agente-${r})` }} aria-hidden />{NOMBRE[r]}
            </button>
          ))}
          <span className="mx-2 h-4 w-px bg-borde" aria-hidden />
          <button type="button" aria-pressed={pendientes} onClick={() => setPendientes(!pendientes)}
            className={cx("px-2 py-1 text-meta ring-1 ring-inset", pendientes ? "bg-acento-fondo text-acento ring-acento-borde" : "text-texto-2 ring-borde hover:ring-borde-fuerte")}>
            Solo sin decidir
          </button>
        </div>
        {/* Ancha: tabla de anchos fijos (abrir una fila no mueve las columnas) y la observación con
            prioridad. Angosta (contenedor < 66rem): cada fila se apila como tarjeta en vez de comprimirse. */}
        <div className="@container [overflow-anchor:none]">
          <table className="block w-full border-collapse text-meta @min-[66rem]:table @min-[66rem]:table-fixed">
            <colgroup>
              {["w-10", "w-[4.75rem]", "w-[6.5rem]", "w-24", "", "w-36", "w-40", "w-20"].map((w, i) => <col key={i} className={w} />)}
            </colgroup>
            <thead className="hidden @min-[66rem]:table-header-group">
              <tr className="border-b border-borde">
                {["", "Gravedad", "Especialidad", "Recinto", "Observación", "Respuestas", "Decisión", ""].map((h, i) => (
                  <th key={i} className="rotulo px-2.5 py-2 text-left font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="block divide-y divide-borde @min-[66rem]:table-row-group">
              {lista.map((o) => {
                const suyas = respuestas.filter((x) => x.obs === o.id);
                return (<Fragment key={o.id}>
                <tr id={`traza-${o.id}`} onClick={() => alternar(o.id)}
                  className={cx("flex cursor-pointer scroll-mt-20 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 hover:bg-superficie-2 @min-[66rem]:table-row @min-[66rem]:p-0 @min-[66rem]:align-top", abierta === o.id && "bg-superficie-2")}>
                  <td className={cx(CELDA, "@min-[66rem]:py-2 @min-[66rem]:pl-2.5 @min-[66rem]:pr-0")}>
                    <button type="button" aria-expanded={abierta === o.id} aria-label={`${abierta === o.id ? "Ocultar" : "Ver"} la traza de ${o.titulo}`}
                      onClick={(e) => { e.stopPropagation(); alternar(o.id); }} className="grid size-6 place-items-center hover:bg-superficie-2">
                    <svg viewBox="0 0 10 10" className={cx("size-2.5 text-texto-3 transition-transform duration-(--dur-corto)", abierta !== o.id && "-rotate-90")} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 3.5 3 3 3-3" /></svg>
                    </button>
                  </td>
                  <td className={CELDA}><span className={cx("px-1.5 py-0.5 font-mono text-rotulo font-medium uppercase ring-1 ring-inset", SEVERIDAD[o.severidad])}>{o.severidad}</span></td>
                  <td className={cx(CELDA, "truncate whitespace-nowrap text-texto")} title={NOMBRE[o.rol]}><span className="mr-2 inline-block size-2" style={{ background: `var(--color-agente-${o.rol})` }} aria-hidden />{NOMBRE[o.rol]}</td>
                  <td className={cx(CELDA, "break-words text-texto-2")}>{o.ubicacion?.recinto ?? "—"}</td>
                  <td className={cx(CELDA, APILADA, "min-w-0")}>
                    <p className="text-cuerpo text-texto">{o.titulo}</p>
                    {o.norma && <p className="mt-0.5 font-mono text-texto-3">{o.norma}</p>}
                    {fin && o.respuestas.length === 0 && <SinContraste />}
                  </td>
                  <td className={cx(suyas.length === 0 ? CELDA.replace("block ", "hidden ") : CELDA, APILADA)}>
                    {suyas.length === 0 ? <span className="text-texto-3">—</span> : (
                      <ul className="flex flex-wrap gap-x-3 gap-y-0.5 @min-[66rem]:flex-col">
                        {suyas.map((r, i) => (
                          <li key={i} className="flex items-center gap-1.5 whitespace-nowrap text-texto-2" title={`${NOMBRE[r.rol]} · ${POSTURA[r.postura].toLowerCase()}: ${r.texto}`}>
                            <span className="size-2 shrink-0" style={{ background: `var(--color-agente-${r.rol})` }} aria-hidden />
                            {ABREV[r.rol]}
                            <span className={cx(r.postura === "objeta" ? "text-peligro" : r.postura === "interferencia" ? "text-aviso" : "text-ok")}>· {POSTURA_CORTA[r.postura]}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className={cx(CELDA, APILADA, "min-w-0 overflow-hidden")}>
                    <SelloDecision rev={rev} o={o} apilado />
                  </td>
                  <td className={cx(CELDA, "order-1 ml-auto text-right")}><button type="button" onClick={(e) => { e.stopPropagation(); alVer(o.id); }} className="whitespace-nowrap text-acento hover:underline" title="Ver en el plano, junto a la lista">Ver en el plano</button></td>
                </tr>
                {abierta === o.id && (
                  <tr className="block bg-superficie-2 @min-[66rem]:table-row">
                    <td colSpan={8} className="block px-4 pb-4 pt-2 @min-[66rem]:table-cell">
                      <div className="min-w-0 space-y-4">
                        <Traza rev={rev} o={o} linea={linea} t={t} plano={plano} alIr={alIr} pid={pid} />
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <ResumenDecision rev={rev} o={o} />
                          <button type="button" className={o.decision ? boton.secundario : boton.primario} onClick={(e) => alAbrirDecision(o.id, e.currentTarget)}>
                            {o.decision ? "Editar decisión" : "Decidir"}
                          </button>
                        </div>
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>);
              })}
            </tbody>
          </table>
        </div>
        {(bajasOcultas > 0 || (verBajas && cuenta.baja > 0 && severidad !== "baja")) && (
          <button type="button" onClick={(e) => { fijar(e.currentTarget); setVerBajas(!verBajas); }}
            className="flex w-full items-center gap-2 border-t border-borde px-4 py-2.5 text-left text-meta text-texto-2 hover:bg-superficie-2 hover:text-texto">
            <span className="font-mono text-acento" aria-hidden>{verBajas ? "−" : "+"}</span>
            {verBajas ? "Plegar las de baja gravedad" : `${bajasOcultas} de baja gravedad plegadas · casi siempre faltan datos de otra especialidad`}
          </button>
        )}
      </Tarjeta>
      {/* La matriz va al final y plegada: sirve para auditar, no para contar la historia. */}
      {respuestas.length > 0 && (
        <details className="group border border-borde bg-superficie">
          <summary className="rotulo flex cursor-pointer list-none items-center gap-2 px-4 py-3 hover:text-texto-2">
            <svg viewBox="0 0 10 10" className="size-2.5 -rotate-90 transition-transform duration-(--dur-corto) group-open:rotate-0" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 3.5 3 3 3-3" /></svg>
            Quién respondió a quién · {respuestas.length} respuestas en {rev.max_rondas} rondas
          </summary>
          <div className="max-w-xl border-t border-borde">
          <div className="p-4">
            <table className="w-full border-collapse text-meta">
              <thead>
                <tr>
                  <th className="rotulo pb-2 text-left font-medium">Responde ↓ · a →</th>
                  {ROLES_INF.map((c) => (
                    <th key={c} className="pb-2 text-center font-medium">
                      <span className="mx-auto block size-2" style={{ background: `var(--color-agente-${c})` }} aria-hidden />
                      <span className="rotulo">{ABREV[c]}</span>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROLES_INF.map((f) => (
                  <tr key={f}>
                    <th className="py-1 pr-2 text-left font-normal text-texto">{NOMBRE[f]}</th>
                    {ROLES_INF.map((c) => {
                      const celda = respuestas.filter((r) => r.rol === f && r.autor === c);
                      return (
                        <td key={c} className={cx("h-10 border border-borde text-center", f === c && "bg-superficie-2")}>
                          <span className="inline-flex gap-1" title={celda.map((r) => POSTURA[r.postura]).join(", ")}>
                            {celda.map((r, i) => (
                              <motion.span key={i} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ duration: DUR.medio, ease: EASE.enfasis }} className={cx("size-2.5", TINTA_POSTURA[r.postura])} />
                            ))}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-meta text-texto-2">
              {(Object.keys(POSTURA) as Postura[]).map((p) => (
                <span key={p} className="flex items-center gap-1.5"><span className={cx("size-2.5", TINTA_POSTURA[p])} />{POSTURA[p]}</span>
              ))}
            </p>
          </div>
        
          </div>
        </details>
      )}
    </div>
  );
}
