"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { NOMBRE, ROLES, consultarModelo, revisarPlanoCAD } from "@/api/agentes";
import type { Autor, Observacion, Postura, Revision, Rol, Severidad } from "@/api/agentes-tipos";
import { useBusquedaNormas } from "@/hooks/use-archivos";
import { articuloCitado } from "@/lib/cad";
import { numero } from "@/lib/formato";
import { campo, cx } from "@/components/ui";
import { movimientoReducido } from "@/lib/movimiento";
import { CicloObs } from "./ciclo";
import { CorreccionPropuesta } from "./correccion";
import { describirId, NOMBRE_ESPECIALIDAD } from "./disciplinas";
import { conObs } from "./enlace-revision";
import { IconoEspecialidad } from "./icono-especialidad";
import { AccionesDecision, RESUELTO, ResumenDecision, textoDecision, useDatosDecision, useRecienDecidida } from "./decision";
import { COLOR, SEVERIDAD } from "./estado";
import { POSTURA } from "./mesa-revision";
import type { Linea, Ubicada } from "./reproduccion";

/** Piezas de una observación: su tarjeta, su norma verificable y su exportación. */

export function Punto({ autor, className }: { autor: Autor; className?: string }) {
  return <span className={cx("inline-block size-2 shrink-0", COLOR[autor], className)} aria-hidden />;
}

/**
 * Una observación en la lista junto al plano, que es la lista principal. Plegada: quién, gravedad,
 * título y su paso del ciclo. Elegida (una a la vez, la misma que el pin del plano): se abre con el
 * detalle, la norma, la discusión y su traza.
 */
export function TarjetaObservacion({ rev, o, activa, t, linea, alElegir, pid, alDecidir, alConsultar, plano, alIr, ubicada }: {
  rev: Revision; o: Observacion; activa: boolean; t: number; linea: Linea; alElegir: () => void; pid: string;
  /** Abre el panel de decisión de esta observación; recibe el botón que lo abrió (vuelve ahí el foco). */
  alDecidir: (desde: HTMLElement) => void;
  alConsultar?: (r:Revision)=>void;
  /** Plano y versión revisados, para la traza. */
  plano: string;
  /** Lleva la reproducción a un instante (pasos de la traza). */
  alIr: (t: number) => void;
  /** Dónde quedó en el plano (null: en ningún lado). Sin plano cargado, no se dice nada. */
  ubicada?: Ubicada | null;
}) {
  const [consultando,setConsultando]=useState(false);
  const [aviso,setAviso]=useState("");
  const recien = useRecienDecidida(!!o.decision);
  async function consultar(soloCAD=false){
    setConsultando(true);
    setAviso("");
    try {
      const nueva=await (soloCAD?revisarPlanoCAD:consultarModelo)(rev.id,o.id);
      alConsultar?.(nueva);
      const vigente = nueva.observaciones.find(x => x.id === o.id);
      if (!soloCAD && vigente && vigente.respuestas.length < 2) setAviso("Consulta incompleta. Revisa el registro antes de reintentar.");
    } catch(e) {setAviso(e instanceof Error?e.message:"No se pudo consultar la mesa.");}
    finally {setConsultando(false);}
  }
  const fila = useRef<HTMLLIElement>(null);
  useEffect(() => {
    // Al abrirse, la lista (nunca la página) se desplaza para dejar su cabecera arriba si no se ve
    // entera. Si la observación se eligió desde el visor 3D, el modelo debe quedar a la vista.
    const li = fila.current;
    if (!activa || !li) return;
    let caja = li.parentElement;
    while (caja && !/(auto|scroll)/.test(getComputedStyle(caja).overflowY)) caja = caja.parentElement;
    if (!caja || caja === document.documentElement || caja === document.body) return;
    const r = li.getBoundingClientRect(), c = caja.getBoundingClientRect();
    if (r.top < c.top || r.bottom > c.bottom) caja.scrollBy({ top: r.top - c.top, behavior: movimientoReducido() ? "auto" : "smooth" });
  }, [activa]);
  // En la reproducción, una respuesta aparece cuando llega su mensaje.
  const respuestas = o.categoria3d ? o.respuestas : o.respuestas.filter((x) => linea.pasos.some((p) => p.m.tipo === "respuesta" && p.obs?.id === o.id && p.m.de === x.rol && p.t <= t));
  return (
    // Abierta, el menta la rodea entera (1 px, los cuatro lados). Va en un ::after que pisa la línea
    // divisoria de arriba y la propia de abajo, así nada se corre un píxel al abrir o cerrar.
    <li ref={fila} id={`obs-${o.id}`} className={cx("relative border-b border-borde last:border-b-0",
      activa ? "bg-acento-fondo after:pointer-events-none after:absolute after:inset-x-0 after:-top-px after:-bottom-px after:border after:border-acento first:after:top-0 last:after:bottom-0"
        : o.decision ? cx(RESUELTO.fondo, "hover:bg-superficie-2") : "hover:bg-superficie-2")}>
      {/* Recién decidida: el borde destella menta una vez (opacidad de una capa, no el borde mismo). */}
      {recien > 0 && <span key={recien} aria-hidden className="destello pointer-events-none absolute inset-0 z-10 border border-acento" />}
      <button type="button" onClick={alElegir} aria-expanded={activa} aria-controls={`obs-detalle-${o.id}`}
        className={cx("block w-full space-y-1.5 px-4 text-left focus-visible:-outline-offset-2", activa ? "pb-3 pt-4" : "pb-2 pt-3")}>
        <span className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5" title={describirId(o.id, o.titulo, o.rol)}>
            <IconoEspecialidad esp={o.rol} />
            <span className="font-mono text-meta text-texto-2">{o.id}</span>
            <span className="text-meta text-texto-3">{NOMBRE_ESPECIALIDAD[o.rol]}</span>
          </span>
          <span className={cx("px-1.5 py-0.5 font-mono text-rotulo font-medium uppercase ring-1 ring-inset", SEVERIDAD[o.severidad])}>{o.severidad}</span>
          {ubicada?.aprox ? (
            <span className="text-meta text-texto-2" title="No trae coordenadas: el pin va al centro del recinto que nombra">{ubicada.recinto} · <span className="text-texto-3">aprox.</span></span>
          ) : ubicada === null ? (
            <span className="text-meta text-texto-3">{o.ubicacion?.recinto ? `${o.ubicacion.recinto} · ` : ""}sin ubicación en el plano</span>
          ) : o.ubicacion?.recinto && <span className="text-meta text-texto-2">{o.ubicacion.recinto}</span>}
          <svg viewBox="0 0 10 10" className={cx("ml-auto size-2.5 shrink-0 text-texto-3 transition-transform duration-(--dur-corto) motion-reduce:transition-none", !activa && "-rotate-90")} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 3.5 3 3 3-3" /></svg>
        </span>
        <span className="block text-cuerpo font-semibold text-texto">{o.titulo}</span>
      </button>
      {activa && (
        <div id={`obs-detalle-${o.id}`} className="space-y-4 px-4 pb-2">
          <div className="space-y-3">
            <p className="max-w-prose text-cuerpo text-texto-2">{o.detalle}</p>
            {o.norma && <p className="text-meta text-texto-2">Norma: <NormaCitada pid={pid} norma={o.norma} /></p>}
            {!o.categoria3d && o.respuestas.length === 0 && t >= linea.dur - 0.01 && <SinContraste />}
          </div>
          {o.categoria3d && !o.decision && alConsultar && <div className="space-y-1 text-meta">
            <button type="button" className="block font-medium text-acento hover:underline" disabled={consultando} onClick={()=>consultar(true)}>Revisar CAD y recalcular</button>
            {o.respuestas.length<2 && <button type="button" className="font-medium text-acento hover:underline" disabled={consultando} onClick={()=>consultar()}>
              {consultando?"Consultando…":"Consultar a arquitectura y sanitaria"}
            </button>}
            <p>La revisión CAD se hace sin consumir tokens. Solo la consulta a especialistas usa el presupuesto de agentes.</p>
            {aviso && <p role="status">{aviso}</p>}
          </div>}
          {respuestas.length > 0 && (
            <ul className="space-y-1.5 border-l border-borde-fuerte pl-3">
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
          <CorreccionPropuesta o={o} />
          <Traza rev={rev} o={o} linea={linea} t={t} plano={plano} alIr={alIr} pid={pid} compacta />
          <CopiarEnlace id={o.id} />
          {o.decision && <ResumenDecision rev={rev} o={o} recien={recien} />}
        </div>
      )}
      <div className={cx("flex items-center justify-between gap-3 px-4", activa ? "pb-4 pt-3" : "pb-3 pt-2")}>
        <CicloObs o={o} recien={recien} />
        <AccionesDecision rev={rev} o={o} alDecidir={alDecidir} alActualizar={alConsultar} />
      </div>
    </li>
  );
}

/** Copia el enlace directo a esta observación (la misma página con ?obs=) y lo confirma 1,5 s. */
function CopiarEnlace({ id }: { id: string }) {
  const [copiado, setCopiado] = useState(false);
  const reloj = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(reloj.current), []);
  const copiar = async () => {
    const { origin, pathname, search } = window.location;
    try {
      await navigator.clipboard.writeText(`${origin}${pathname}${conObs(search, id)}`);
    } catch {
      return;
    }
    setCopiado(true);
    clearTimeout(reloj.current);
    reloj.current = setTimeout(() => setCopiado(false), 1500);
  };
  return (
    <button type="button" onClick={copiar} className="enlace text-meta font-medium" aria-live="polite">
      {copiado ? "Copiado" : "Copiar enlace"}
    </button>
  );
}

/** Las observaciones en una planilla (CSV con ; y BOM, para que Excel en español la abra bien). */
export function exportarCsv(rev: Revision) {
  const celda = (x: string | null | undefined) => `"${(x ?? "").replace(/"/g, '""')}"`;
  const filas = [
    ["id", "especialidad", "gravedad", "recinto", "título", "detalle", "norma", "respuestas", "decisión del coordinador"],
    ...rev.observaciones.map((o) => [
      o.id, NOMBRE[o.rol], o.severidad, o.ubicacion?.recinto ?? "", o.titulo, o.detalle, o.norma ?? "",
      o.respuestas.map((r) => `${NOMBRE[r.rol]}: ${POSTURA[r.postura]} — ${r.texto}`).join(" | "),
      textoDecision(rev, o) ?? (o.decision ? "Decidida" : ""),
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

/**
 * La cadena de una observación, para que quien coordina compruebe que quedó bien hecha:
 * qué se leyó, contra qué norma, quién la levantó, quién respondió, qué decidió el coordinador
 * y qué decidió una persona. Cada paso lleva a su momento en la reproducción.
 */
export function Traza({ rev, o, linea, t, plano, alIr, pid, compacta = false }: {
  rev: Revision; o: Observacion; linea: Linea; t: number; plano: string; alIr: (t: number) => void; pid: string;
  /** En la lista lateral (columna angosta): una línea por paso; clic abre el detalle de ese paso. */
  compacta?: boolean;
}) {
  const [abierto, setAbierto] = useState<number | null>(null);
  const decidida = useDatosDecision(rev, o);
  const pasoObs = linea.pasos.find((p) => p.m.tipo === "observacion" && p.obs?.id === o.id);
  const pasosResp = linea.pasos.filter((p) => p.m.tipo === "respuesta" && p.obs?.id === o.id);
  const pasoResumen = linea.pasos.find((p) => p.m.tipo === "resumen");
  const enResumen = !!pasoResumen && (pasoResumen.m.texto.includes(o.id) || pasoResumen.m.texto.toLowerCase().includes(o.titulo.toLowerCase().split(" ").slice(0, 3).join(" ")));
  const xy = o.ubicacion && o.ubicacion.x != null && o.ubicacion.y != null ? `x ${numero(o.ubicacion.x, 2)} · y ${numero(o.ubicacion.y, 2)}` : null;

  const nombresResp = pasosResp.map((p) => NOMBRE[p.m.de as Rol]).join(", ");
  const detalleDecision = decidida ? [decidida.texto, decidida.cuando].filter(Boolean).join(" · ") || "Decidida" : "falta tu decisión";
  /** `linea`: el paso en texto plano, para la versión de una línea (se trunca; el title lleva el texto completo). */
  const pasos: { rotulo: string; texto: React.ReactNode; detalle?: React.ReactNode; linea: string; t?: number; estado: "ok" | "pendiente" | "falta" }[] = [
    { rotulo: "1 · Leyó", texto: plano, detalle: [o.ubicacion?.recinto, xy].filter(Boolean).join(" · ") || "sin ubicación en el plano", linea: `${plano} — ${[o.ubicacion?.recinto, xy].filter(Boolean).join(" · ") || "sin ubicación en el plano"}`, estado: o.ubicacion ? "ok" : "falta" },
    { rotulo: "2 · Norma", texto: o.norma ? <NormaCitada pid={pid} norma={o.norma} /> : "Sin norma citada", detalle: o.norma ? "clic para ver el párrafo exacto" : "conviene pedir la fuente", linea: o.norma ? o.norma : "Sin norma citada — conviene pedir la fuente", estado: o.norma ? "ok" : "falta" },
    { rotulo: "3 · Observó", texto: NOMBRE[o.rol], detalle: pasoObs ? `ronda ${pasoObs.ronda}` : undefined, linea: `${NOMBRE[o.rol]}${pasoObs ? ` — ronda ${pasoObs.ronda}` : ""}`, t: pasoObs?.t, estado: pasoObs && pasoObs.t <= t ? "ok" : "pendiente" },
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
      linea: pasosResp.length === 0 ? "Nadie — sin contraste de otra especialidad" : `${pasosResp.length} — ${nombresResp}`,
      t: pasosResp[0]?.t,
      estado: pasosResp.length === 0 ? "falta" : pasosResp.every((p) => p.t <= t) ? "ok" : "pendiente",
    },
    {
      rotulo: "5 · Orquestador",
      texto: enResumen ? "La incluyó en la conclusión" : "Consolidó",
      linea: enResumen ? "La incluyó en la conclusión" : "Consolidó",
      t: pasoResumen?.t,
      estado: pasoResumen && pasoResumen.t <= t ? "ok" : "pendiente",
    },
    { rotulo: "6 · Coordinador", texto: decidida ? `Decidió ${decidida.quien}` : "Sin decisión", detalle: detalleDecision, linea: `${decidida ? `Decidió ${decidida.quien}` : "Sin decisión"} — ${detalleDecision}`, estado: o.decision ? "ok" : "pendiente" },
  ];

  const tituloEstado = (e: "ok" | "pendiente" | "falta") => e === "ok" ? "Hecho" : e === "falta" ? "Falta o es débil" : "Aún no ocurre en la reproducción";
  const tintaEstado = (e: "ok" | "pendiente" | "falta") => e === "ok" ? "bg-ok" : e === "falta" ? "bg-aviso" : "bg-texto-3";

  if (compacta) {
    return (
      <ol className="border border-borde bg-superficie" aria-label={`Traza de ${o.id}`}>
        {pasos.map((p, i) => {
          const abiertoEste = abierto === i;
          const [num, nombre] = p.rotulo.split(" · ");
          return (
            <li key={p.rotulo} className={cx("border-b border-borde last:border-b-0", p.estado === "falta" && "border-l-2 border-l-aviso bg-aviso-fondo")}>
              <div className="flex min-w-0 items-center">
                <button type="button" onClick={(e) => { e.stopPropagation(); setAbierto(abiertoEste ? null : i); }} aria-expanded={abiertoEste}
                  title={`${p.rotulo}: ${p.linea} (${tituloEstado(p.estado)})`}
                  className="flex min-w-0 flex-1 items-center gap-2 px-2.5 py-1.5 text-left text-meta hover:bg-acento-fondo">
                  <span className={cx("size-1.5 shrink-0", tintaEstado(p.estado))} aria-hidden />
                  <span className="rotulo w-[6.5rem] shrink-0 truncate"><span className="tabular-nums">{num}</span> · {nombre}</span>
                  <span className={cx("min-w-0 flex-1 truncate", p.estado === "falta" ? "text-aviso" : "text-texto-2")}>{p.linea}</span>
                  <span className="sr-only">{tituloEstado(p.estado)}</span>
                </button>
                {p.t != null && (
                  <button type="button" className="enlace shrink-0 px-2.5 py-1.5 text-meta" onClick={(e) => { e.stopPropagation(); alIr(p.t! + 0.3); }} aria-label={`Ver ese momento: ${p.rotulo}`} title="Ver ese momento en la reproducción">Ver</button>
                )}
              </div>
              {abiertoEste && (
                <div className="flex flex-col gap-1 border-t border-borde bg-fondo px-2.5 py-2 pl-6 text-meta">
                  <span className="break-words font-medium text-texto">{p.texto}</span>
                  {p.detalle && <span className="break-words text-texto-2">{p.detalle}</span>}
                  <span className={cx(p.estado === "falta" ? "text-aviso" : "text-texto-3")}>{tituloEstado(p.estado)}</span>
                </div>
              )}
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <ol className="grid gap-px border border-borde bg-borde sm:grid-cols-3 xl:grid-cols-6" aria-label={`Traza de ${o.id}`}>
      {pasos.map((p) => {
        const contenido = (
          <>
            <span className="flex items-center justify-between gap-2">
              <span className="rotulo">{p.rotulo}</span>
              <span className={cx("size-1.5", tintaEstado(p.estado))} title={tituloEstado(p.estado)} aria-hidden />
            </span>
            <span className="min-w-0 break-words text-cuerpo text-texto">{p.texto}</span>
            {p.detalle && <span className="min-w-0 break-words text-meta text-texto-2">{p.detalle}</span>}
            {p.t != null && <span className="enlace mt-auto pt-1 text-meta group-hover:underline">Ver ese momento</span>}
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

// ── Filtros de la lista de observaciones ──

export type EstadoFiltro = "pendientes" | "decididas" | "todas";
export type FiltroObs = {
  /** Texto libre: título, cuerpo, ID, recinto, norma o GUID. Sin importar mayúsculas ni tildes. */
  texto: string;
  /** Especialidad (la misma que se elige en la mesa); null: todas. */
  rol: Autor | null;
  /** Gravedades marcadas; vacío: todas. */
  gravedad: Severidad[];
  estado: EstadoFiltro;
};
export const SIN_FILTRO: FiltroObs = { texto: "", rol: null, gravedad: [], estado: "todas" };

const plano = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** ¿Hay algún filtro puesto? */
export const filtrando = (f: FiltroObs) => !!f.texto.trim() || !!f.rol || f.gravedad.length > 0 || f.estado !== "todas";

/**
 * Las observaciones que calzan con el filtro, en el mismo orden. La búsqueda exige todas las
 * palabras (en cualquier campo), así "baño gas" encuentra lo del gas en el baño.
 */
export function filtrarObservaciones(obs: Observacion[], f: FiltroObs): Observacion[] {
  const terminos = plano(f.texto).split(/\s+/).filter(Boolean);
  return obs.filter((o) => {
    if (f.rol && o.rol !== f.rol) return false;
    if (f.gravedad.length && !f.gravedad.includes(o.severidad)) return false;
    if (f.estado === "pendientes" && o.decision) return false;
    if (f.estado === "decididas" && !o.decision) return false;
    if (!terminos.length) return true;
    const pajar = plano([o.id, o.titulo, o.detalle, o.ubicacion?.recinto, o.norma, ...(o.elementos ?? []).map((e) => e.guid)].filter(Boolean).join(" "));
    return terminos.every((t) => pajar.includes(t));
  });
}

const GRAVEDADES: Severidad[] = ["alta", "media", "baja"];
const ESTADOS: [EstadoFiltro, string][] = [["pendientes", "Sin decidir"], ["decididas", "Decididas"], ["todas", "Todas"]];
/** Chip de filtro: el mismo en la lista junto al plano y en la tabla de observaciones. */
export const chipFiltro = (on: boolean) => cx("flex items-center gap-1.5 border px-2 py-0.5 text-meta", on ? "border-acento-borde bg-acento-fondo text-acento" : "border-borde-fuerte text-texto-2 hover:text-texto");

/**
 * Barra compacta arriba de la lista: búsqueda, especialidad (con su color), gravedad y estado,
 * y cuántas quedan de cuántas. Vive fuera de la zona que se desplaza: filtrar no mueve el scroll.
 */
export function BarraFiltros({ f, alCambiar, roles, n, total, placeholder }: {
  f: FiltroObs; alCambiar: (f: FiltroObs) => void; roles: Rol[]; n: number; total: number; placeholder?: string;
}) {
  const conRoles = ROLES.filter((r) => roles.includes(r));
  return (
    <div className="space-y-2 border-b border-borde px-4 py-3" role="search" aria-label="Filtrar observaciones">
      <div className="flex items-center gap-3">
        <input type="search" value={f.texto} onChange={(e) => alCambiar({ ...f, texto: e.target.value })} aria-label="Buscar observaciones"
          placeholder={placeholder ?? "Buscar por título, texto, ID o recinto"}
          className={cx(campo, "min-w-0 flex-1 px-2 py-1 text-meta")} />
        <span className="shrink-0 font-mono text-meta tabular-nums text-texto-2" aria-live="polite">
          {n === total ? total : <><span className="text-texto">{n}</span> de {total}</>}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Especialidad">
        {conRoles.map((r) => (
          <button key={r} type="button" aria-pressed={f.rol === r} onClick={() => alCambiar({ ...f, rol: f.rol === r ? null : r })} className={chipFiltro(f.rol === r)}>
            <IconoEspecialidad esp={r} />{NOMBRE[r]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="flex gap-1.5" role="group" aria-label="Gravedad">
          {GRAVEDADES.map((g) => {
            const on = f.gravedad.includes(g);
            return (
              <button key={g} type="button" aria-pressed={on} className={cx(chipFiltro(on), "font-mono text-rotulo uppercase")}
                onClick={() => alCambiar({ ...f, gravedad: on ? f.gravedad.filter((x) => x !== g) : [...f.gravedad, g] })}>
                {g}
              </button>
            );
          })}
        </div>
        <div className="flex border border-borde-fuerte" role="radiogroup" aria-label="Estado">
          {ESTADOS.map(([e, txt]) => (
            <button key={e} type="button" role="radio" aria-checked={f.estado === e} onClick={() => alCambiar({ ...f, estado: e })}
              className={cx("px-2 py-0.5 text-meta", f.estado === e ? "bg-superficie-2 text-texto" : "text-texto-2 hover:text-texto")}>
              {txt}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
