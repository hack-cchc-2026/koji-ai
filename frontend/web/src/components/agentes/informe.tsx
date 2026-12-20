"use client";

import { motion } from "motion/react";
import { Fragment, useState } from "react";

import { NOMBRE } from "@/api/agentes";
import type { Observacion, Postura, Revision, Rol } from "@/api/agentes-tipos";
import { numero } from "@/lib/formato";
import { DUR, EASE } from "@/lib/movimiento";
import { boton, cx, Tarjeta } from "@/components/ui";
import { SEVERIDAD } from "./estado";
import { POSTURA } from "./mesa-revision";
import { FormularioDecision, SelloDecision, textoDecision } from "./decision";
import { exportarCsv, NormaCitada, SinContraste, TINTA_POSTURA } from "./observaciones";
import type { HastaAhora, Linea } from "./reproduccion";

// ---------- Informe: el resultado, sin animación ----------

export const ROLES_INF: Rol[] = ["arquitecto", "electrico", "sanitario", "gas"];
export const ABREV: Record<Rol, string> = { arquitecto: "Arq.", electrico: "Eléc.", sanitario: "San.", gas: "Gas" };
/** Cifras como tablero de instrumentos; suben a medida que llegan los mensajes. */
export function Cifras({ ahora, alReproducir, jugando }: { ahora: HastaAhora; alReproducir: () => void; jugando: boolean }) {
  const { obs, respuestas, cuenta, fin } = ahora;
  const objeciones = respuestas.filter((r) => r.postura === "objeta").length;
  // Interferencia = choque entre especialidades: lo que nombra dos elementos o lo dice en su título,
  // más las respuestas que señalaron una. Así la cifra no contradice al plano ni al modelo 3D.
  const choques = new Set([
    ...obs.filter((o) => (o.elementos?.length ?? 0) >= 2 || /interferen|atravies|choca|cruza/i.test(o.titulo)).map((o) => o.id),
    ...respuestas.filter((r) => r.postura === "interferencia").map((r) => r.obs),
  ]);
  const interferencias = choques.size;
  return (
    <div className="grid border border-borde bg-superficie sm:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
      {([
        ["Observaciones", obs.length, "text-texto", "Problemas que un especialista encontró al revisar el plano contra la norma."],
        ["Gravedad alta", cuenta.alta, cuenta.alta ? "text-peligro" : "text-texto", "Observaciones de gravedad alta: incumplen la norma o impiden construir."],
        ["Media · baja", `${cuenta.media} · ${cuenta.baja}`, "text-texto", "Observaciones de gravedad media o baja: conviene corregirlas, pero no bloquean."],
        ["Discrepancias", objeciones, objeciones ? "text-peligro" : "text-texto", "Veces que un especialista no estuvo de acuerdo con la observación de otro."],
        ["Interferencias", interferencias, interferencias ? "text-aviso" : "text-texto", "Observaciones donde dos especialidades chocan (por ejemplo, una cañería que atraviesa un muro)."],
      ] as const).map(([k, v, c, ayuda]) => (
        <div key={k} className="border-b border-borde px-4 py-3 sm:border-b-0 sm:border-r" title={ayuda}>
          <p className="rotulo cursor-help">{k}</p>
          <motion.p key={String(v)} initial={{ opacity: 0.3, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DUR.medio, ease: EASE.enfasis }}
            className={cx("font-mono text-titulo", c)}>{v}</motion.p>
        </div>
      ))}
      <div className="flex items-center px-4 py-3">
        {jugando ? (
          <span className="flex items-center gap-2 text-meta text-acento"><span className="size-1.5 bg-acento" aria-hidden />Reproduciendo…</span>
        ) : (
          <button type="button" onClick={alReproducir} className={cx(boton.secundario, "flex items-center gap-2 whitespace-nowrap")}>
            <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden><path d="M2 1v8l7-4z" fill="currentColor" /></svg>
            {fin ? "Ver cómo llegaron a esto" : "Seguir reproduciendo"}
          </button>
        )}
      </div>
    </div>
  );
}

/** La síntesis del orquestador: va arriba, junto a las cifras, porque es el veredicto. */
export function Conclusion({ ahora, rev }: { ahora: HastaAhora; rev: Revision }) {
  if (!ahora.fin || !rev.resumen) return null;
  return (
    <section className="border border-borde bg-superficie px-4 py-3">
      <h2 className="rotulo mb-1">Conclusión del orquestador</h2>
      <p className="max-w-prose whitespace-pre-wrap text-cuerpo text-texto">{rev.resumen}</p>
    </section>
  );
}

/** Debajo de la escena: la tabla de observaciones con su trazabilidad y, plegado, quién respondió a quién. */
export function InformeDetalle({ ahora, rev, linea, t, alVer, alIr, plano, pid, abierta, setAbierta, ejemplo, alDecidir }: {
  ahora: HastaAhora; rev: Revision; linea: Linea; t: number; alVer: (obs?: string) => void;
  pid: string; abierta: string | null; setAbierta: (id: string | null) => void;
  alIr: (t: number) => void; plano: string; ejemplo: boolean; alDecidir: (r: Revision) => void;
}) {
  const [severidad, setSeveridad] = useState<Observacion["severidad"] | null>(null);
  const [rol, setRol] = useState<Rol | null>(null);
  const { obs, respuestas, cuenta, fin } = ahora;
  const [pendientes, setPendientes] = useState(false);
  const lista = obs.filter((o) => (!severidad || o.severidad === severidad) && (!rol || o.rol === rol) && (!pendientes || !o.decision));
  const sinDecidir = obs.filter((o) => !o.decision).length;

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
        <div className="overflow-x-auto">
          <table className="w-full min-w-200 border-collapse text-meta">
            <thead>
              <tr className="border-b border-borde">
                {["", "Gravedad", "Especialidad", "Recinto", "Observación", "Respuestas", "Decisión", ""].map((h, i) => (
                  <th key={i} className="rotulo px-4 py-2 text-left font-medium">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {lista.map((o) => (<Fragment key={o.id}>
                <tr id={`traza-${o.id}`} className={cx("cursor-pointer scroll-mt-20 align-top hover:bg-superficie-2", abierta === o.id && "bg-superficie-2")} onClick={() => setAbierta(abierta === o.id ? null : o.id)}>
                  <td className="py-2 pl-3">
                    <button type="button" aria-expanded={abierta === o.id} aria-label={`${abierta === o.id ? "Ocultar" : "Ver"} la traza de ${o.titulo}`}
                      onClick={(e) => { e.stopPropagation(); setAbierta(abierta === o.id ? null : o.id); }} className="grid size-6 place-items-center hover:bg-superficie-2">
                    <svg viewBox="0 0 10 10" className={cx("mt-1 size-2.5 text-texto-3 transition-transform duration-(--dur-corto)", abierta !== o.id && "-rotate-90")} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 3.5 3 3 3-3" /></svg>
                    </button>
                  </td>
                  <td className="px-4 py-2.5"><span className={cx("px-1.5 py-0.5 font-mono text-rotulo font-medium uppercase ring-1 ring-inset", SEVERIDAD[o.severidad])}>{o.severidad}</span></td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-texto"><span className="mr-2 inline-block size-2" style={{ background: `var(--color-agente-${o.rol})` }} aria-hidden />{NOMBRE[o.rol]}</td>
                  <td className="px-4 py-2.5 text-texto-2">{o.ubicacion?.recinto ?? "—"}</td>
                  <td className="max-w-md px-4 py-2.5">
                    <p className="text-cuerpo text-texto">{o.titulo}</p>
                    {o.norma && <p className="font-mono text-texto-3">{o.norma}</p>}
                    {fin && o.respuestas.length === 0 && <SinContraste />}
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="flex flex-wrap gap-1">
                      {respuestas.filter((x) => x.obs === o.id).length === 0 ? <span className="text-texto-3">—</span> : respuestas.filter((x) => x.obs === o.id).map((r, i) => (
                        <span key={i} className="flex items-center gap-1 text-texto-2" title={`${NOMBRE[r.rol]}: ${r.texto}`}>
                          <span className="size-2" style={{ background: `var(--color-agente-${r.rol})` }} aria-hidden />{NOMBRE[r.rol]}
                          <span className={cx(r.postura === "objeta" ? "text-peligro" : r.postura === "interferencia" ? "text-aviso" : "text-ok")}>· {POSTURA[r.postura].toLowerCase()}</span>
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="block max-w-56"><SelloDecision rev={rev} o={o} /></span>
                  </td>
                  <td className="px-4 py-2.5 text-right"><button type="button" onClick={(e) => { e.stopPropagation(); alVer(o.id); }} className="whitespace-nowrap text-acento hover:underline">Ubicar ↑</button></td>
                </tr>
                {abierta === o.id && (
                  <tr className="bg-superficie-2">
                    <td colSpan={8} className="px-4 pb-4 pt-1">
                      <div className="space-y-3">
                        <Traza rev={rev} o={o} linea={linea} t={t} plano={plano} alIr={alIr} pid={pid} />
                        <FormularioDecision key={o.decision ?? "nueva"} rev={rev} o={o} ejemplo={ejemplo} alDecidir={alDecidir} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>))}
            </tbody>
          </table>
        </div>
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

/**
 * La cadena de una observación, para que quien coordina compruebe que quedó bien hecha:
 * qué se leyó, contra qué norma, quién la levantó, quién respondió, qué decidió el coordinador
 * y qué decidió una persona. Cada paso lleva a su momento en la reproducción.
 */
export function Traza({ rev, o, linea, t, plano, alIr, pid }: { rev: Revision; o: Observacion; linea: Linea; t: number; plano: string; alIr: (t: number) => void; pid: string }) {
  const pasoObs = linea.pasos.find((p) => p.m.tipo === "observacion" && p.obs?.id === o.id);
  const pasosResp = linea.pasos.filter((p) => p.m.tipo === "respuesta" && p.obs?.id === o.id);
  const pasoResumen = linea.pasos.find((p) => p.m.tipo === "resumen");
  const enResumen = !!pasoResumen && (pasoResumen.m.texto.includes(o.id) || pasoResumen.m.texto.toLowerCase().includes(o.titulo.toLowerCase().split(" ").slice(0, 3).join(" ")));
  const xy = o.ubicacion && o.ubicacion.x != null && o.ubicacion.y != null ? `x ${numero(o.ubicacion.x, 2)} · y ${numero(o.ubicacion.y, 2)}` : null;

  const pasos: { rotulo: string; texto: React.ReactNode; detalle?: React.ReactNode; t?: number; estado: "ok" | "pendiente" | "falta" }[] = [
    { rotulo: "1 · Leyó", texto: plano, detalle: [o.ubicacion?.recinto, xy].filter(Boolean).join(" · ") || "sin ubicación en el plano", estado: o.ubicacion ? "ok" : "falta" },
    { rotulo: "2 · Norma", texto: o.norma ? <NormaCitada pid={pid} norma={o.norma} /> : "Sin norma citada", detalle: o.norma ? "clic para ver el párrafo exacto" : "conviene pedir la fuente", estado: o.norma ? "ok" : "falta" },
    { rotulo: "3 · Observó", texto: NOMBRE[o.rol], detalle: pasoObs ? `ronda ${pasoObs.ronda}` : undefined, t: pasoObs?.t, estado: pasoObs && pasoObs.t <= t ? "ok" : "pendiente" },
    {
      rotulo: "4 · Respondieron",
      texto: pasosResp.length === 0 ? "Nadie" : `${pasosResp.length} ${pasosResp.length === 1 ? "especialista" : "especialistas"}`,
      detalle: pasosResp.length === 0 ? "sin contraste de otra especialidad" : (
        <span className="flex flex-wrap gap-x-2">
          {pasosResp.map((p, i) => (
            <span key={i} className="flex items-center gap-1"><span className={cx("size-2", p.postura && TINTA_POSTURA[p.postura])} />{NOMBRE[p.m.de as Rol]}</span>
          ))}
        </span>
      ),
      t: pasosResp[0]?.t,
      estado: pasosResp.length === 0 ? "falta" : pasosResp.every((p) => p.t <= t) ? "ok" : "pendiente",
    },
    {
      rotulo: "5 · Orquestador",
      texto: enResumen ? "La incluyó en la conclusión" : "Consolidó",
      t: pasoResumen?.t,
      estado: pasoResumen && pasoResumen.t <= t ? "ok" : "pendiente",
    },
    { rotulo: "6 · Coordinador", texto: o.decision ? "Decidió" : "Sin decisión", detalle: o.decision ? textoDecision(rev, o) ?? o.decision : "falta tu decisión", estado: o.decision ? "ok" : "pendiente" },
  ];

  return (
    <ol className="grid gap-px border border-borde bg-borde sm:grid-cols-3 xl:grid-cols-6">
      {pasos.map((p) => {
        const contenido = (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="rotulo">{p.rotulo}</span>
              <span className={cx("size-1.5", p.estado === "ok" ? "bg-ok" : p.estado === "falta" ? "bg-aviso" : "bg-texto-3")} title={p.estado === "ok" ? "Hecho" : p.estado === "falta" ? "Falta o es débil" : "Aún no ocurre en la reproducción"} aria-hidden />
            </span>
            <span className="text-cuerpo text-texto">{p.texto}</span>
            {p.detalle && <span className="text-meta text-texto-2">{p.detalle}</span>}
            {p.t != null && <span className="mt-auto pt-1 text-meta text-acento group-hover:underline">Ver ese momento</span>}
          </>
        );
        return (
          <li key={p.rotulo} className="flex bg-superficie">
            {p.t != null ? (
              <button type="button" onClick={() => alIr(p.t! + 0.3)} className="group flex w-full flex-col items-start gap-1 p-3 text-left hover:bg-acento-fondo">{contenido}</button>
            ) : (
              <div className="flex w-full flex-col gap-1 p-3">{contenido}</div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
