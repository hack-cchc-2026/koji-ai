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

const ORDEN_SEV: Record<Observacion["severidad"], number> = { alta: 0, media: 1, baja: 2 };
export const ROLES_INF: Rol[] = ["arquitecto", "electrico", "sanitario", "gas"];
export const ABREV: Record<Rol, string> = { arquitecto: "Arq.", electrico: "Eléc.", sanitario: "San.", gas: "Gas" };
/** Cifras como tablero de instrumentos; suben a medida que llegan los mensajes. */
export function Cifras({ ahora, alReproducir, jugando, alVerInterferencia }: { ahora: HastaAhora; alReproducir: () => void; jugando: boolean; alVerInterferencia?: (id: string) => void }) {
  const { obs, respuestas, cuenta, fin } = ahora;
  const objeciones = respuestas.filter((r) => r.postura === "objeta").length;
  // Una opinión o un título del CAD no acredita volumen compartido.
  const choques = new Set(obs.filter(o => o.categoria3d === "Conflictos 3D" && (o.elementos?.length ?? 0) >= 2).map(o=>o.id));
  const interferencias = choques.size;
  // La primera interferencia por gravedad: a ella lleva el clic en la cifra.
  const primera = obs.filter((o) => choques.has(o.id)).sort((a, b) => ORDEN_SEV[a.severidad] - ORDEN_SEV[b.severidad])[0]?.id;
  return (
    <div className="grid border border-borde bg-superficie sm:grid-cols-[repeat(5,minmax(0,1fr))_auto]">
      {/* Lo que vende va primero: interferencias, luego lo grave y las discrepancias. Las cifras en 0 se atenúan. */}
      {([
        ["Conflictos 3D", interferencias, "text-aviso", "Solapes clasificados por el motor 3D. Los pendientes de verificación se cuentan solo en observaciones."],
        ["Gravedad alta", cuenta.alta, "text-peligro", "Observaciones de gravedad alta: incumplen la norma o impiden construir."],
        ["Discrepancias", objeciones, "text-peligro", "Veces que un especialista no estuvo de acuerdo con la observación de otro."],
        ["Observaciones", obs.length, "text-texto", "Problemas que un especialista encontró al revisar el plano contra la norma."],
        ["Media · baja", `${cuenta.media} · ${cuenta.baja}`, "text-texto", "Observaciones de gravedad media o baja: conviene corregirlas, pero no bloquean."],
      ] as const).map(([k, v, c, ayuda]) => {
        const vacia = v === 0;
        const enlace = k === "Conflictos 3D" && primera && alVerInterferencia;
        const cuerpo = (<>
          <p className="rotulo cursor-help">{k}</p>
          <motion.p key={String(v)} initial={{ opacity: 0.3, y: -4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DUR.medio, ease: EASE.enfasis }}
            className={cx("font-mono text-titulo", vacia ? "text-texto-3" : c)}>{v}</motion.p>
        </>);
        const marco = "border-b border-borde px-4 py-3 text-left sm:border-b-0 sm:border-r";
        return enlace ? (
          <button key={k} type="button" title={ayuda} onClick={() => alVerInterferencia(primera)}
            className={cx(marco, "hover:bg-superficie-2 focus-visible:outline-acento")}>{cuerpo}</button>
        ) : (
          <div key={k} className={marco} title={ayuda}>{cuerpo}</div>
        );
      })}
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
  if (!ahora.fin || !rev.resumen) return null;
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
    <section className="border border-borde bg-superficie px-4 py-3">
      <h2 className="rotulo mb-2">Conclusión del orquestador</h2>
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
        <button type="button" onClick={() => setCompleta((c) => !c)} className="mt-2 text-meta text-acento hover:underline">
          {completa ? "Ver menos" : `Ver la conclusión completa · ${items} puntos`}
        </button>
      )}
    </section>
  );
}

/** Debajo de la escena: la tabla de observaciones con su trazabilidad y, plegado, quién respondió a quién. */
export function InformeDetalle({ ahora, rev, linea, t, alVer, alIr, plano, pid, abierta, setAbierta, ejemplo, alDecidir, pedido, alAtender }: {
  ahora: HastaAhora; rev: Revision; linea: Linea; t: number; alVer: (obs?: string) => void;
  pid: string; abierta: string | null; setAbierta: (id: string | null) => void;
  alIr: (t: number) => void; plano: string; ejemplo: boolean; alDecidir: (r: Revision) => void;
  /** Pedido de decidir una observación desde la lista lateral (`n` distingue pedidos repetidos). */
  pedido?: { id: string; n: number } | null; alAtender?: () => void;
}) {
  const [severidad, setSeveridad] = useState<Observacion["severidad"] | null>(null);
  const [rol, setRol] = useState<Rol | null>(null);
  const { obs, respuestas, cuenta, fin } = ahora;
  const [pendientes, setPendientes] = useState(false);
  // Las de baja gravedad (casi siempre "falta el plano de la otra especialidad") van plegadas
  // si hay algo más importante: así lo primero que se lee son las interferencias y lo grave.
  const [verBajas, setVerBajas] = useState(false);
  const plegarBajas = !verBajas && severidad !== "baja" && cuenta.baja > 0 && cuenta.alta + cuenta.media > 0;
  // La observación abierta nunca se esconde por un filtro: si se pidió decidirla, su formulario debe existir.
  const lista = obs.filter((o) => o.id === abierta || (!severidad || o.severidad === severidad) && (!rol || o.rol === rol) && (!pendientes || !o.decision) && !(plegarBajas && o.severidad === "baja"));
  const bajasOcultas = plegarBajas ? obs.filter((o) => o.severidad === "baja" && (!rol || o.rol === rol) && (!pendientes || !o.decision)).length : 0;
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
                        <FormularioDecision key={o.decision ?? "nueva"} rev={rev} o={o} ejemplo={ejemplo} alDecidir={alDecidir}
                          pedido={pedido?.id === o.id ? pedido.n : undefined} alAtender={alAtender} />
                      </div>
                    </td>
                  </tr>
                )}
              </Fragment>))}
            </tbody>
          </table>
        </div>
        {(bajasOcultas > 0 || (verBajas && cuenta.baja > 0 && severidad !== "baja")) && (
          <button type="button" onClick={() => setVerBajas(!verBajas)}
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
