"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { NOMBRE } from "@/api/agentes";
import type { Autor, Observacion, Postura, Revision } from "@/api/agentes-tipos";
import { useBusquedaNormas } from "@/hooks/use-archivos";
import { articuloCitado } from "@/lib/cad";
import { cx } from "@/components/ui";
import { COLOR, SEVERIDAD } from "./estado";
import { POSTURA } from "./mesa-revision";
import type { Linea } from "./reproduccion";

/** Piezas de una observación: su tarjeta, su estado (simulado), su norma verificable y su exportación. */

export function Punto({ autor, className }: { autor: Autor; className?: string }) {
  return <span className={cx("inline-block size-2 shrink-0 rounded-full", COLOR[autor], className)} aria-hidden />;
}

export function TarjetaObservacion({ o, activa, t, linea, alElegir, estado, alCambiarEstado, pid, alVerTraza }: {
  o: Observacion; activa: boolean; t: number; linea: Linea; alElegir: () => void; estado: EstadoObs; alCambiarEstado: (e: EstadoObs) => void;
  pid: string; alVerTraza: () => void;
}) {
  const fila = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // Desplaza solo la lista que la contiene, nunca la página: si la observación se eligió desde el
    // visor 3D, el modelo debe quedar a la vista.
    const li = fila.current;
    if (!activa || !li) return;
    let caja = li.parentElement;
    while (caja && !/(auto|scroll)/.test(getComputedStyle(caja).overflowY)) caja = caja.parentElement;
    if (!caja || caja === document.documentElement || caja === document.body) return;
    const r = li.getBoundingClientRect(), c = caja.getBoundingClientRect();
    if (r.top < c.top) caja.scrollBy({ top: r.top - c.top, behavior: "smooth" });
    else if (r.bottom > c.bottom) caja.scrollBy({ top: r.bottom - c.bottom, behavior: "smooth" });
  }, [activa]);
  // En la reproducción, una respuesta aparece cuando llega su mensaje.
  const respuestas = o.respuestas.filter((x) => linea.pasos.some((p) => p.m.tipo === "respuesta" && p.obs?.id === o.id && p.m.de === x.rol && p.t <= t));
  return (
    <li ref={fila} onClick={alElegir} className={cx("cursor-pointer space-y-1.5 border-l-2 px-4 py-3", activa ? "border-acento bg-acento-fondo" : "border-transparent hover:bg-superficie-2")}>
      <div className="flex flex-wrap items-center gap-2">
        <Punto autor={o.rol} />
        <span className="font-mono text-meta text-texto-3">{o.id}</span>
        <span className={cx("px-1.5 py-0.5 font-mono text-rotulo font-medium uppercase ring-1 ring-inset", SEVERIDAD[o.severidad])}>{o.severidad}</span>
        {o.ubicacion?.recinto && <span className="text-meta text-texto-2">{o.ubicacion.recinto}</span>}
      </div>
      <p className="text-cuerpo font-semibold text-texto">{o.titulo}</p>
      <p className="max-w-prose text-cuerpo text-texto-2">{o.detalle}</p>
      {o.norma && <p className="text-meta text-texto-2">Norma: <NormaCitada pid={pid} norma={o.norma} /></p>}
      {o.respuestas.length === 0 && t >= linea.dur - 0.01 && <SinContraste />}
      {o.decision && (
        <p className="flex items-center gap-2 text-meta text-texto-2">
          <span className="rotulo border border-borde-fuerte px-1.5 py-px text-texto">Decisión del coordinador</span>
          <span className="font-mono">{o.decision}</span>
        </p>
      )}
      {respuestas.length > 0 && (
        <ul className="mt-1 space-y-1 border-l border-borde-fuerte pl-3">
          {respuestas.map((r, i) => (
            <li key={i} className="text-meta text-texto-2">
              <Punto autor={r.rol} className="mr-1.5" />
              <span className="font-medium text-texto">{NOMBRE[r.rol]}</span>{" "}
              <span className={cx("font-medium", r.postura === "objeta" ? "text-peligro" : r.postura === "interferencia" ? "text-aviso" : "text-ok")}>
                {POSTURA[r.postura]}
              </span>
              : {r.texto}
            </li>
          ))}
        </ul>
      )}
      {/* Simulado: el estado todavía no existe en el servidor; vive en este navegador. */}
      <div className="flex flex-wrap items-center gap-2 pt-1" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={alVerTraza} className="mr-auto text-meta text-acento hover:underline">Ver traza ↓</button>
        <EstadoSegmentado titulo={o.titulo} estado={estado} alCambiar={alCambiarEstado} />
      </div>
    </li>
  );
}

export type EstadoObs = "abierta" | "aceptada" | "descartada";
export const ESTADO_OBS: Record<EstadoObs, string> = { abierta: "Abierta", aceptada: "Aceptada", descartada: "Descartada" };

/** Estado de cada observación, simulado en localStorage hasta que el backend lo guarde. */
export function useEstadosSimulados(rid: string) {
  const clave = `koji-estados-${rid}`;
  const [valor, setValor] = useState<Record<string, EstadoObs>>(() => {
    if (typeof window === "undefined") return {};
    try {
      return JSON.parse(localStorage.getItem(clave) ?? "{}") as Record<string, EstadoObs>;
    } catch {
      return {};
    }
  });
  const poner = (id: string, e: EstadoObs) =>
    setValor((v) => {
      const n = { ...v, [id]: e };
      try {
        localStorage.setItem(clave, JSON.stringify(n));
      } catch {}
      return n;
    });
  return { valor, poner };
}

/** Las observaciones en una planilla (CSV con ; y BOM, para que Excel en español la abra bien). */
export function exportarCsv(rev: Revision, estados: Record<string, EstadoObs>) {
  const celda = (x: string | null | undefined) => `"${(x ?? "").replace(/"/g, '""')}"`;
  const filas = [
    ["id", "especialidad", "gravedad", "recinto", "título", "detalle", "norma", "respuestas", "estado (simulado)"],
    ...rev.observaciones.map((o) => [
      o.id, NOMBRE[o.rol], o.severidad, o.ubicacion?.recinto ?? "", o.titulo, o.detalle, o.norma ?? "",
      o.respuestas.map((r) => `${NOMBRE[r.rol]}: ${POSTURA[r.postura]} — ${r.texto}`).join(" | "),
      ESTADO_OBS[estados[o.id] ?? "abierta"],
    ]),
  ];
  const csv = "\uFEFF" + filas.map((f) => f.map(celda).join(";")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `observaciones-${rev.plano || rev.id}.csv` });
  a.click();
  URL.revokeObjectURL(url);
}

export const TINTA_POSTURA: Record<Postura, string> = { de_acuerdo: "bg-ok", objeta: "bg-peligro", interferencia: "bg-aviso" };

/** Una observación que ningún otro especialista revisó se ve distinta de una contrastada. */
export function SinContraste() {
  return (
    <p className="mt-1 inline-flex items-center gap-1.5 text-meta text-aviso" title="Ningún otro especialista respondió a esta observación: revísala tú antes de aceptarla">
      <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="M6 1.5 11 10.5H1z" /><path d="M6 5v2.5M6 9v.01" /></svg>
      Sin confirmar por otra especialidad
    </p>
  );
}

/** La cita de norma abre el párrafo exacto del documento cargado en el proyecto, para verificar en segundos. */
export function NormaCitada({ pid, norma }: { pid: string; norma: string }) {
  const [abierta, setAbierta] = useState(false);
  const art = articuloCitado(norma);
  const { data, isLoading } = useBusquedaNormas(pid, abierta ? art ?? norma : "");
  const hit = data?.[0];
  return (
    <span className="inline">
      <button type="button" onClick={(e) => { e.stopPropagation(); setAbierta((v) => !v); }} aria-expanded={abierta}
        className="text-left font-mono text-acento underline decoration-acento-borde underline-offset-2 hover:decoration-acento">
        {norma}
      </button>
      {abierta && (
        <span className="mt-2 block border-l-2 border-acento bg-fondo p-3 text-left" onClick={(e) => e.stopPropagation()}>
          {isLoading ? (
            <span className="text-meta text-texto-3">Buscando el artículo en las normas del proyecto…</span>
          ) : hit ? (
            <>
              <span className="rotulo block">{hit.documento.nombre} v{hit.version}{hit.fragmento.titulo ? ` · ${hit.fragmento.titulo}` : ""}</span>
              <span className="mt-1 block whitespace-pre-wrap font-sans text-cuerpo text-texto">{hit.fragmento.texto}</span>
              <Link href={`/proyectos/${pid}/documentos/${hit.documento.id}`} className="mt-2 inline-block font-sans text-meta text-acento hover:underline">Abrir la norma completa →</Link>
            </>
          ) : (
            <span className="font-sans text-meta text-aviso">Esta norma no está cargada en el proyecto: no se puede verificar desde aquí. Súbela para que la cita quede enlazada.</span>
          )}
        </span>
      )}
    </span>
  );
}

/** El estado de una observación: el mismo control en la tarjeta y en la tabla. */
export function EstadoSegmentado({ titulo, estado, alCambiar }: { titulo: string; estado: EstadoObs; alCambiar: (e: EstadoObs) => void }) {
  return (
    <span className="inline-flex" role="group" aria-label={`Estado de «${titulo}» (simulado)`}>
      {(Object.keys(ESTADO_OBS) as EstadoObs[]).map((e) => (
        <button key={e} type="button" aria-pressed={estado === e} onClick={() => alCambiar(e)}
          className={cx("-ml-px whitespace-nowrap border px-2 py-0.5 text-meta first:ml-0", estado === e ? "relative z-10 border-acento-borde bg-acento-fondo text-acento" : "border-borde-fuerte text-texto-2 hover:text-texto")}>
          {ESTADO_OBS[e]}
        </button>
      ))}
    </span>
  );
}
