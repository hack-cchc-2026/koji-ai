"use client";

import { motion } from "motion/react";
import { Fragment, useLayoutEffect, useRef, useState } from "react";

import { enCurso, NOMBRE } from "@/api/agentes";
import type { Observacion, Postura, Revision, Rol } from "@/api/agentes-tipos";
import { DUR, EASE } from "@/lib/movimiento";
import { campo, cx, Tarjeta } from "@/components/ui";
import { SEVERIDAD } from "./estado";
import { POSTURA } from "./mesa-revision";
import { AccionesDecision, ResumenDecision, SelloDecision } from "./decision";
import { describirId, especialidadDeId } from "./disciplinas";
import { estructurarConclusion, type LineaConclusion } from "./conclusion-estructurada";
import { IconoEspecialidad } from "./icono-especialidad";
import { chipFiltro, exportarCsv, filtrarObservaciones, SIN_FILTRO, SinContraste, TINTA_POSTURA, Traza } from "./observaciones";
import { type HastaAhora, type Linea, ORDEN_GRAVEDAD } from "./reproduccion";

// ---------- Informe: el resultado, sin animación ----------

export const ROLES_INF: Rol[] = ["arquitecto", "electrico", "sanitario", "gas"];
export const ABREV: Record<Rol, string> = { arquitecto: "Arq.", electrico: "Eléc.", sanitario: "San.", gas: "Gas" };
// ---------- Conclusión: el Markdown del orquestador, legible y enlazado ----------

type Bloque = { tipo: "titulo" | "numerado" | "vineta" | "parrafo"; texto: string };

/**
 * Corta el Markdown del orquestador en bloques. Solo lo que escribe: títulos, listas y párrafos.
 * A veces la lista llega pegada en una sola línea ("1. **A.** … 2. **B.** …"): se separa por " N. **".
 */
export function bloquesConclusion(md: string): Bloque[] {
  const bloques: Bloque[] = [];
  const separado = md
    .replace(/[ \t]+(\d+[.)]\s+\*\*)/g, "\n$1")
    .replace(/([.;:])[ \t]+([-•]\s+\*\*)/g, "$1\n$2");
  for (const cruda of separado.split("\n")) {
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

const ID_OBS = /\b[A-Za-z]{2,4}-\d+\b/g;

/** El orquestador escribe los IDs como código (`san-1`): en pantalla van sin las comillas invertidas. */
export const sinCodigo = (texto: string) => texto.replace(/`([^`\n]+)`/g, "$1");

/** Un ítem de la conclusión, partido para leerlo de un vistazo: título, cuerpo y las observaciones que cita. */
export function partirItem(crudo: string): { titulo: string | null; cuerpo: string; ids: string[] } {
  const texto = sinCodigo(crudo);
  const ids = [...new Set(texto.match(ID_OBS) ?? [])];
  const t = texto.match(/^\*\*(.+?)\*\*\s*/);
  const titulo = t ? t[1].trim().replace(/[:.]$/, "") : null;
  const cuerpo = (t ? texto.slice(t[0].length) : texto)
    // La lista de IDs del final va como chips, no como texto.
    .replace(/\s*\bIDs?\s*:\s*(?:\*\*)?[A-Za-z]{2,4}-\d+(?:[\s,/y]*[A-Za-z]{2,4}-\d+)*(?:\*\*)?\.?\s*$/, "")
    // Una referencia en negrita dentro del cuerpo se lee como texto: el enlace está en los chips.
    .replace(/\*\*([A-Za-z]{2,4}-\d+(?:[\s,/y]*[A-Za-z]{2,4}-\d+)*)\*\*/g, "$1")
    .trim();
  return { titulo, cuerpo, ids };
}

/** Negritas dentro de una línea. */
function EnLinea({ texto }: { texto: string }) {
  const partes = texto.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {partes.map((p, i) => (p.startsWith("**") && p.endsWith("**")
        ? <strong key={i} className="font-semibold text-texto">{p.slice(2, -2)}</strong>
        : <Fragment key={i}>{p}</Fragment>))}
    </>
  );
}

/** Las observaciones que cita un ítem: chips que llevan a cada una en el plano y su traza. */
function ChipsIds({ lista, obs, alVer }: { lista: string[]; obs: Map<string, Observacion>; alVer?: (id: string) => void }) {
  if (!lista.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Observaciones citadas">
      {lista.map((id) => {
        const o = obs.get(id);
        const esp = o?.rol ?? especialidadDeId(id);
        const icono = esp && <IconoEspecialidad esp={esp} />;
        return (
          <li key={id}>
            {o && alVer ? (
              <button type="button" onClick={() => alVer(id)} title={`${describirId(id, o.titulo, o.rol)} · ver en el plano y su traza`}
                className="flex items-center gap-1.5 px-1.5 py-0.5 font-mono text-meta text-acento ring-1 ring-inset ring-acento-borde hover:bg-acento-fondo">{icono}{id}</button>
            ) : (
              <span className="flex items-center gap-1.5 px-1.5 py-0.5 font-mono text-meta text-texto-3 ring-1 ring-inset ring-borde" title={`${describirId(id)} · no está entre las observaciones de esta revisión`}>{icono}{id}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/**
 * El párrafo con que abre la conclusión: la primera oración ("5 observaciones, 3 graves.") pesa más
 * y la cifra de graves va en coral, el único acento del bloque. El resto, en texto secundario.
 */
export function partirResumen(texto: string): { primera: string; resto: string } {
  const m = texto.match(/^(.+?[.!?])(?:\s+|$)/);
  return m ? { primera: m[1], resto: texto.slice(m[0].length) } : { primera: texto, resto: "" };
}

function ParrafoResumen({ texto }: { texto: string }) {
  const { primera, resto } = partirResumen(texto);
  const partes = primera.split(/(\d+\s+graves?)/);
  return (
    <p className="text-cuerpo text-texto-2">
      <span className="font-medium text-texto">
        {partes.map((p, i) => (i % 2 ? <span key={i} className="text-peligro">{p}</span> : <EnLinea key={i} texto={p} />))}
      </span>
      {resto && <> <EnLinea texto={resto} /></>}
    </p>
  );
}

/** La cifra de graves en coral: el único acento del titular. */
function ConGraves({ texto }: { texto: string }) {
  const partes = texto.split(/(\d+\s+graves?)/);
  return <>{partes.map((p, i) => (i % 2 ? <span key={i} className="text-peligro">{p}</span> : <EnLinea key={i} texto={p} />))}</>;
}

const ROTULO_LINEA = "rotulo sm:pt-[0.3rem]";

/** Una línea con rótulo: el rótulo en su columna fija a la izquierda, el texto a la derecha. */
function LineaConRotulo({ l }: { l: Exclude<LineaConclusion, { tipo: "titular" }> }) {
  const rotulo = l.tipo === "urgente" ? <span className="text-peligro">Urgente</span>
    : l.tipo === "propuesta" ? <span className="inline-flex items-center gap-1.5"><IconoEspecialidad esp={l.rol} />Propuesta ({NOMBRE[l.rol]})</span>
    : l.tipo === "ademas" ? "Además" : null;
  return (
    <div className="grid gap-x-4 gap-y-1 sm:grid-cols-[10.5rem_minmax(0,1fr)]">
      <span className={cx(ROTULO_LINEA, !rotulo && "hidden sm:block")}>{rotulo}</span>
      <p className="text-cuerpo text-texto-2">
        {l.tipo === "urgente" && <span className="font-semibold text-texto">{l.tema}{l.texto && ":"}</span>}
        {l.tipo === "urgente" && l.texto && " "}
        <EnLinea texto={l.texto} />
      </p>
    </div>
  );
}

/** El resumen partido en líneas: titular con la cifra de graves y, debajo, urgente, propuesta y además. */
function ResumenEstructurado({ lineas }: { lineas: LineaConclusion[] }) {
  return (
    <div className="space-y-3">
      {lineas.map((l, i) => l.tipo === "titular"
        ? <p key={i} className="text-titulo-s font-semibold text-texto"><ConGraves texto={l.texto} /></p>
        : <LineaConRotulo key={i} l={l} />)}
    </div>
  );
}

/** El primer párrafo: en líneas con rótulo si las reglas lo reconocen; si no, como párrafo. */
function PrimerParrafo({ texto }: { texto: string }) {
  const lineas = estructurarConclusion(texto);
  return lineas ? <ResumenEstructurado lineas={lineas} /> : <ParrafoResumen texto={texto} />;
}

/** Un punto de la conclusión: número, título, dos líneas de cuerpo con "ver más" y los IDs. */
function ItemConclusion({ texto, numero, primera, obs, alVer }: {
  texto: string; numero: number | null; primera: boolean; obs: Map<string, Observacion>; alVer?: (id: string) => void;
}) {
  const { titulo, cuerpo, ids: citadas } = partirItem(texto);
  const [abierto, setAbierto] = useState(false);
  const [corta, setCorta] = useState(false);
  const ref = useRef<HTMLParagraphElement>(null);
  // "Ver más" solo si el cuerpo de verdad no cabe en dos líneas.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || abierto) return;
    const medir = () => setCorta(el.scrollHeight > el.clientHeight + 1);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [cuerpo, abierto]);
  return (
    <li className="grid grid-cols-[2.5rem_1fr] gap-x-3">
      <span className={cx("font-mono text-titulo-s leading-[1.4]", primera ? "text-acento" : "text-texto-3")} aria-hidden={numero == null}>
        {numero ?? "—"}
      </span>
      <div className="min-w-0 space-y-2">
        {titulo && <p className="text-cuerpo font-semibold text-texto">{titulo}</p>}
        {cuerpo && (
          <div>
            <p ref={ref} className={cx("text-cuerpo text-texto-2", !abierto && "line-clamp-2")}><EnLinea texto={cuerpo} /></p>
            {(corta || abierto) && (
              <button type="button" onClick={() => setAbierto((a) => !a)} aria-expanded={abierto} className="mt-1 text-meta text-acento hover:underline">
                {abierto ? "Ver menos" : "Ver más"}
              </button>
            )}
          </div>
        )}
        <ChipsIds lista={citadas} obs={obs} alVer={alVer} />
      </div>
    </li>
  );
}

/** Cuántos ítems se ven antes de "ver todo": lo primero que el coordinador tiene que leer. */
const ITEMS_VISIBLES = 3;

export function Conclusion({ ahora, rev, alVer }: { ahora: HastaAhora; rev: Revision; alVer?: (id: string) => void }) {
  const [completa, setCompleta] = useState(false);
  // Con la revisión terminada, la conclusión queda fija aunque se reproduzca: así nada salta debajo.
  if (!rev.resumen || (!ahora.fin && enCurso(rev.estado))) return null;
  const bloques = bloquesConclusion(rev.resumen);
  const obs = new Map(rev.observaciones.map((o) => [o.id, o]));
  const items = bloques.filter((b) => b.tipo === "numerado" || b.tipo === "vineta").length;
  // Plegada: los bloques hasta el tercer ítem. Así la evidencia queda a la vista sin bajar.
  let vistos = 0;
  const mostrados = completa ? bloques : bloques.filter((b) => {
    if (vistos >= ITEMS_VISIBLES) return false;
    if (b.tipo === "numerado" || b.tipo === "vineta") vistos++;
    return true;
  });
  // Agrupa los ítems seguidos en una lista; títulos y párrafos van sueltos.
  const grupos: (Bloque | Bloque[])[] = [];
  for (const b of mostrados) {
    const ultimo = grupos.at(-1);
    if (b.tipo === "numerado" || b.tipo === "vineta") {
      if (Array.isArray(ultimo)) ultimo.push(b);
      else grupos.push([b]);
    } else grupos.push(b);
  }
  let n = 0;
  return (
    <section className="space-y-4 border border-borde bg-superficie p-4">
      <h2 className="rotulo">Conclusión del orquestador</h2>
      <div className="max-w-[72ch] space-y-5">
        {grupos.map((g, i) => {
          if (!Array.isArray(g)) {
            if (g.tipo === "titulo") return <h3 key={i} className="rotulo pt-2 text-texto-2">{sinCodigo(g.texto)}</h3>;
            const { ids: citadas } = partirItem(g.texto);
            const limpio = sinCodigo(g.texto).replace(/\*\*([A-Za-z]{2,4}-\d+)\*\*/g, "$1");
            return (
              <div key={i} className="space-y-2">
                {i === 0 ? <PrimerParrafo texto={limpio} /> : <p className="text-cuerpo text-texto-2"><EnLinea texto={limpio} /></p>}
                <ChipsIds lista={citadas} obs={obs} alVer={alVer} />
              </div>
            );
          }
          return (
            <ol key={i} className="space-y-6">
              {g.map((b, j) => {
                const numero = b.tipo === "numerado" ? ++n : null;
                return <ItemConclusion key={j} texto={b.texto} numero={numero} primera={numero === 1} obs={obs} alVer={alVer} />;
              })}
            </ol>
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
export function InformeDetalle({ ahora, rev, linea, t, alVer, alIr, plano, pid, abierta, setAbierta, alAbrirDecision, alActualizar, enPlano }: {
  ahora: HastaAhora; rev: Revision; linea: Linea; t: number; alVer: (obs?: string) => void;
  pid: string; abierta: string | null; setAbierta: (id: string | null) => void;
  alIr: (t: number) => void; plano: string;
  /** Abre el panel de decisión; recibe el botón que lo abrió (vuelve ahí el foco). */
  alAbrirDecision: (id: string, desde: HTMLElement) => void;
  /** Recibe la revisión con la decisión deshecha (misma acción que en la lista). */
  alActualizar?: (r: Revision) => void;
  /** ¿Tiene pin en el plano? Sin ubicación, la fila lo dice en vez de ofrecer "Ver en el plano". */
  enPlano?: (o: Observacion) => boolean;
}) {
  const [severidad, setSeveridad] = useState<Observacion["severidad"] | null>(null);
  const [rol, setRol] = useState<Rol | null>(null);
  const { respuestas, fin } = ahora;
  // Al final, la tabla lista todas las observaciones de la revisión, también las que no aparecen
  // en la reproducción (p. ej. las que no tienen un mensaje propio en el hilo).
  const obs = fin && ahora.obs.length < rev.observaciones.length
    ? [...rev.observaciones].sort((a, b) => ORDEN_GRAVEDAD[a.severidad] - ORDEN_GRAVEDAD[b.severidad])
    : ahora.obs;
  const cuenta = { alta: 0, media: 0, baja: 0 };
  for (const o of obs) cuenta[o.severidad]++;
  const [pendientes, setPendientes] = useState(false);
  // Las de baja gravedad (casi siempre "falta el plano de la otra especialidad") van plegadas
  // si hay algo más importante: así lo primero que se lee son las interferencias y lo grave.
  // Parten a la vista: la tabla lista todas; plegarlas es opcional.
  const [verBajas, setVerBajas] = useState(true);
  // La misma búsqueda que la lista junto al plano (todas las palabras, sin tildes ni mayúsculas).
  const [texto, setTexto] = useState("");
  const buscadas = new Set(filtrarObservaciones(obs, { ...SIN_FILTRO, texto }).map((o) => o.id));
  const plegarBajas = !verBajas && severidad !== "baja" && cuenta.baja > 0 && cuenta.alta + cuenta.media > 0;
  // La observación abierta nunca se esconde por un filtro.
  const lista = obs.filter((o) => o.id === abierta || buscadas.has(o.id) && (!severidad || o.severidad === severidad) && (!rol || o.rol === rol) && (!pendientes || !o.decision) && !(plegarBajas && o.severidad === "baja"));
  const bajasOcultas = plegarBajas ? obs.filter((o) => o.severidad === "baja" && buscadas.has(o.id) && (!rol || o.rol === rol) && (!pendientes || !o.decision)).length : 0;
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
        <div className="border-b border-borde px-4 pt-3" role="search" aria-label="Buscar en la tabla">
          <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar observaciones"
            placeholder={rev.observaciones.some((o) => o.categoria3d) ? "Buscar por título, ID, recinto o GUID" : "Buscar por título, texto, ID o recinto"}
            className={cx(campo, "w-full max-w-md px-2 py-1 text-meta")} />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 border-b border-borde px-4 py-2">
          {(["alta", "media", "baja"] as const).map((sv) => (
            <button key={sv} type="button" aria-pressed={severidad === sv} disabled={cuenta[sv] === 0 && severidad !== sv} onClick={() => setSeveridad(severidad === sv ? null : sv)}
              className={cx(chipFiltro(severidad === sv), "font-mono text-rotulo uppercase disabled:opacity-40")}>
              {sv} <span className="tabular-nums">{cuenta[sv]}</span>
            </button>
          ))}
          <span className="mx-2 h-4 w-px bg-borde" aria-hidden />
          {ROLES_INF.map((r) => (
            <button key={r} type="button" aria-pressed={rol === r} onClick={() => setRol(rol === r ? null : r)}
              className={chipFiltro(rol === r)}>
              <IconoEspecialidad esp={r} />{NOMBRE[r]}
            </button>
          ))}
          <span className="mx-2 h-4 w-px bg-borde" aria-hidden />
          <button type="button" aria-pressed={pendientes} onClick={() => setPendientes(!pendientes)}
            className={chipFiltro(pendientes)}>
            Solo sin decidir
          </button>
        </div>
        {/* Ancha: tabla de anchos fijos (abrir una fila no mueve las columnas) y la observación con
            prioridad. Angosta (contenedor < 66rem): cada fila se apila como tarjeta en vez de comprimirse. */}
        <div className="@container [overflow-anchor:none]">
          <table className="block w-full border-collapse text-meta @min-[66rem]:table @min-[66rem]:table-fixed">
            <colgroup>
              {/* Lo que no es la observación tiene ancho fijo: la decisión en dos líneas y "Ver en el plano"
                  entero. La observación se lleva lo que sobra (al menos ~17rem en 66rem). */}
              {["w-10", "w-[4.75rem]", "w-[7.5rem]", "w-24", "", "w-40", "w-48", "w-[7.5rem]"].map((w, i) => <col key={i} className={w} />)}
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
                  <td className={cx(CELDA, "truncate whitespace-nowrap text-texto")} title={describirId(o.id, o.titulo, o.rol)}>
                    <span className="inline-flex items-center gap-1.5"><IconoEspecialidad esp={o.rol} />{NOMBRE[o.rol]}</span>
                    <span className="mt-0.5 hidden font-mono text-texto-3 @min-[66rem]:block">{o.id}</span>
                  </td>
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
                  <td className={cx(CELDA, "order-1 ml-auto text-right")}>{enPlano && !enPlano(o)
                    ? <span className="whitespace-nowrap text-texto-3" title="Esta observación no nombra un lugar que se pueda marcar en el plano">Sin ubicación</span>
                    : <button type="button" onClick={(e) => { e.stopPropagation(); alVer(o.id); }} className="whitespace-nowrap text-acento hover:underline" title="Ver en el plano, junto a la lista">Ver en el plano</button>}</td>
                </tr>
                {abierta === o.id && (
                  <tr className="block bg-superficie-2 @min-[66rem]:table-row">
                    <td colSpan={8} className="block px-4 pb-4 pt-2 @min-[66rem]:table-cell">
                      <div className="min-w-0 space-y-4">
                        <Traza rev={rev} o={o} linea={linea} t={t} plano={plano} alIr={alIr} pid={pid} />
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <ResumenDecision rev={rev} o={o} />
                          <AccionesDecision rev={rev} o={o} alDecidir={(desde) => alAbrirDecision(o.id, desde)} alActualizar={alActualizar} />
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
