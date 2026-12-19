"use client";

import { motion } from "motion/react";
import { Fragment, useState } from "react";

import { NOMBRE } from "@/api/agentes";
import type { Observacion, Postura, Revision, Rol } from "@/api/agentes-tipos";
import { numero } from "@/lib/formato";
import { DUR, EASE } from "@/lib/movimiento";
import { boton, cx, Tarjeta } from "@/components/ui";
import { COLOR, SEVERIDAD } from "./estado";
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
  const interferencias = respuestas.filter((r) => r.postura === "interferencia").length;
  return (
    <div className="grid border border-borde bg-superficie sm:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
      {([
        ["Observaciones", obs.length, "text-texto", "Problemas que un especialista encontró al revisar el plano contra la norma."],
        ["Gravedad alta", cuenta.alta, cuenta.alta ? "text-peligro" : "text-texto", "Observaciones de gravedad alta: incumplen la norma o impiden construir."],
        ["Media · baja", `${cuenta.media} · ${cuenta.baja}`, "text-texto", "Observaciones de gravedad media o baja: conviene corregirlas, pero no bloquean."],
        ["Objeciones", objeciones, objeciones ? "text-peligro" : "text-texto", "Veces que un especialista no estuvo de acuerdo con la observación de otro."],
        ["Interferencias", interferencias, interferencias ? "text-aviso" : "text-texto", "Veces que la solución de una especialidad choca con otra (por ejemplo, un ducto por donde pasa el gas)."],
      ] as const).map(([k, v, c, ayuda]) => (
        <div key={k} className="border-b border-borde px-4 py-3 sm:border-b-0 sm:border-r" title={ayuda}>
          <p className="rotulo cursor-help underline decoration-dotted decoration-texto-3 underline-offset-4">{k}<span className="sr-only">: {ayuda}</span></p>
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

/** Quién respondió a quién: filas responden a columnas; se llena en la ronda 2. Va en la escena. */
export function MatrizRespuestas({ ahora }: { ahora: HastaAhora }) {
  const { respuestas } = ahora;
  return (
    <Tarjeta titulo="Quién respondió a quién">
      <div className="p-4">
        <table className="w-full border-collapse text-meta">
          <thead>
            <tr>
              <th className="rotulo pb-2 text-left font-medium">Responde ↓ · a →</th>
              {ROLES_INF.map((c) => (
                <th key={c} className="pb-2 text-center font-medium">
                  <span className={cx("mx-auto block size-2", COLOR[c])} aria-hidden />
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
    </Tarjeta>
  );
}

/**
 * El resultado de la revisión: la síntesis del orquestador y una sola tabla de observaciones.
 * Cada fila se abre en su traza y en la decisión del coordinador.
 */
export function InformeDetalle({ ahora, rev, linea, t, alVer, alIr, plano, pid, abierta, setAbierta, ejemplo, alDecidir }: {
  ahora: HastaAhora; rev: Revision; linea: Linea; t: number; alVer: (obs?: string) => void;
  pid: string; abierta: string | null; setAbierta: (id: string | null) => void;
  alIr: (t: number) => void; plano: string; ejemplo: boolean; alDecidir: (r: Revision) => void;
}) {
  const [severidad, setSeveridad] = useState<Observacion["severidad"] | null>(null);
  const [rol, setRol] = useState<Rol | null>(null);
  const [pendientes, setPendientes] = useState(false);
  const { obs, respuestas, cuenta, fin } = ahora;
  const lista = obs.filter((o) => (!severidad || o.severidad === severidad) && (!rol || o.rol === rol) && (!pendientes || !o.decision));
  const sinDecidir = obs.filter((o) => !o.decision).length;

  return (
    <div className="space-y-5">
      <Tarjeta titulo="Síntesis del orquestador">
        {fin && rev.resumen ? (
          <p className="max-w-prose whitespace-pre-wrap p-4 text-cuerpo text-texto">{rev.resumen}</p>
        ) : (
          <p className="p-4 text-cuerpo text-texto-3">El orquestador consolida cuando los especialistas terminan de responderse.</p>
        )}
      </Tarjeta>

      <Tarjeta
        titulo={`Observaciones · ${lista.length}${lista.length !== obs.length ? ` de ${obs.length}` : ""} · ${sinDecidir === 0 ? "todas decididas" : `${sinDecidir} sin decidir`}`}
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
              <span className={cx("size-2", COLOR[r])} aria-hidden />{NOMBRE[r]}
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
                  <td className="whitespace-nowrap px-4 py-2.5 text-texto"><span className={cx("mr-2 inline-block size-2", COLOR[o.rol])} aria-hidden />{NOMBRE[o.rol]}</td>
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
                          <span className={cx("size-2", COLOR[r.rol])} aria-hidden />{NOMBRE[r.rol]}
                          <span className={cx(r.postura === "objeta" ? "text-peligro" : r.postura === "interferencia" ? "text-aviso" : "text-ok")}>· {POSTURA[r.postura].toLowerCase()}</span>
                        </span>
                      ))}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="block max-w-56"><SelloDecision rev={rev} o={o} /></span>
                  </td>
                  <td className="px-4 py-2.5 text-right"><button type="button" onClick={(e) => { e.stopPropagation(); alVer(o.id); }} className="whitespace-nowrap text-acento hover:underline">Ver en el plano</button></td>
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
      <p className="text-meta text-texto-3">
        {linea.pasos.length} mensajes entre {rev.agentes.length} especialistas y el orquestador, en {rev.max_rondas} rondas.
      </p>
    </div>
  );
}

/**
 * La cadena de una observación, para que quien coordina compruebe que quedó bien hecha:
 * qué se leyó, contra qué norma, quién la levantó, quién respondió, cómo la consolidó el
 * orquestador y qué decidió el coordinador. Cada paso lleva a su momento en la reproducción.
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
      texto: enResumen ? "La incluyó en la síntesis" : "Consolidó",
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
