"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { detenerRevision, enCurso, NOMBRE, urlIfc } from "@/api/agentes";
import type { Autor, Observacion, Revision, Rol } from "@/api/agentes-tipos";
import type { Documento, PlanoExtraccion } from "@/api/archivos-tipos";
import { useContextos, useRevision } from "@/hooks/use-agentes";
import { useExtraccion, useProyecto } from "@/hooks/use-archivos";
import { hace, numero } from "@/lib/formato";
import { DUR, EASE, movimientoReducido } from "@/lib/movimiento";
import { PLANO_EJEMPLO, REVISION_EJEMPLO } from "@/lib/revision-ejemplo";
import { colorAci, LienzoCad } from "@/components/archivos/lienzo-cad";
import { Migas } from "@/components/archivos/migas";
import { MaterialPlano, unidadesReales } from "@/components/archivos/panel-agente";
import { boton, cx, FilasEsqueleto, MensajeError } from "@/components/ui";
import { COLOR, PildoraRevision, SEVERIDAD } from "./estado";
import { CapaAgentes, Hilo, LineaTiempo, Mesa, TarjetaContexto, useReproduccion } from "./mesa-revision";
import { Cifras, InformeDetalle, MatrizRespuestas } from "./informe";
import { TarjetaObservacion } from "./observaciones";
import { armarLinea, hastaAhora, ORDEN_GRAVEDAD } from "./reproduccion";

// three y web-ifc solo se descargan al pedir la vista 3D.
const VisorIfc = dynamic(() => import("./visor-ifc").then((m) => m.VisorIfc), {
  ssr: false,
  loading: () => <div className="lienzo h-full" />,
});

/**
 * Una revisión en dos modos. Resultado (por defecto si terminó): la síntesis y la tabla de
 * observaciones, donde el coordinador decide. Escena (por defecto en vivo): plano, mesa, hilo y
 * línea de tiempo para ver cómo llegaron. `rid = "ejemplo"` abre una revisión de ejemplo.
 */
export function VistaRevision({ pid, rid }: { pid: string; rid: string }) {
  const ejemplo = rid === "ejemplo";
  const { data: real, error, mutate } = useRevision(ejemplo ? null : rid);
  // El ejemplo guarda sus decisiones solo en esta página.
  const [revEjemplo, setRevEjemplo] = useState(REVISION_EJEMPLO);
  const rev = ejemplo ? revEjemplo : real;
  const { data: exReal } = useExtraccion(!ejemplo && rev ? rev.version_id : null, null);
  // La escena se arma solo en el navegador: el lienzo dibuja con Path2D, y las horas y los
  // ángulos de la mesa saldrían distintos en el servidor.
  const enNavegador = useSyncExternalStore(nada, () => true, () => false);
  const ex = ejemplo ? PLANO_EJEMPLO : exReal?.tipo === "plano" ? exReal : undefined;
  const { data: proyecto } = useProyecto(pid);

  if (error) {
    return (
      <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-6 sm:px-6">
        <MensajeError error={error} servicio="agentes">
          <Link href={`/proyectos/${pid}`} className="text-acento hover:underline">← Volver al proyecto</Link>
          <Link href={`/proyectos/${pid}/revisiones/ejemplo`} className="text-acento hover:underline">Ver una revisión de ejemplo</Link>
        </MensajeError>
      </main>
    );
  }
  if (!rev || !enNavegador) return <FilasEsqueleto filas={8} />;
  return <Escena pid={pid} rid={rid} rev={rev} ex={ex} ejemplo={ejemplo} proyecto={proyecto} alDetener={async () => mutate(await detenerRevision(rid), { revalidate: false })}
    alDecidir={(r) => (ejemplo ? setRevEjemplo(r) : mutate(r, { revalidate: false }))} />;
}

const nada = () => () => {};

function Escena({ pid, rid, rev, ex, ejemplo, proyecto, alDetener, alDecidir }: {
  pid: string; rid: string; rev: Revision; ex: PlanoExtraccion | undefined; ejemplo: boolean;
  proyecto: { nombre: string; documentos: Documento[] } | undefined; alDetener: () => void; alDecidir: (r: Revision) => void;
}) {
  const vivo = enCurso(rev.estado);
  const linea = useMemo(() => armarLinea(rev), [rev]);
  const r = useReproduccion(linea, vivo);
  // Lo que ya pasó en el instante actual: una sola vez por cuadro, para cifras e informe.
  const ahora = useMemo(() => hastaAhora(rev, linea, r.t), [rev, linea, r.t]);
  // El resultado muestra la revisión completa, sin importar dónde quedó la reproducción.
  const final = useMemo(() => hastaAhora(rev, linea, linea.dur), [rev, linea]);
  const [modo, setModo] = useState<"resultado" | "escena">(vivo ? "escena" : "resultado");
  const [ayuda, setAyuda] = useState(false);
  const [grande, setGrande] = useState<"plano" | "mesa" | "3d">("plano");
  // Con el plano en grande, la mesa chica se puede plegar a su barra para despejar el plano.
  // Parte plegada para no tapar el plano; se abre sola al reproducir.
  const [mesaPlegada, setMesaPlegada] = useState(true);
  // Terminada, lo primero son las observaciones (el entregable); en vivo, la conversación.
  const [pestana, setPestana] = useState<"hilo" | "observaciones">(vivo ? "hilo" : "observaciones");
  const [severidad, setSeveridad] = useState<Observacion["severidad"] | null>(null);
  // Qué traza está abierta en la tabla. La primera grave parte abierta: así se entiende sin explicarla.
  const [traza, setTraza] = useState<string | null>(() => rev.observaciones.find((o) => o.severidad === "alta")?.id ?? rev.observaciones[0]?.id ?? null);
  const verTraza = (id: string) => {
    setModo("resultado");
    setTraza(id);
    requestAnimationFrame(() => document.getElementById(`traza-${id}`)?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" }));
  };
  const [filtro, setFiltro] = useState<Autor | null>(null);
  const [elegida, setElegida] = useState<string | null>(null);
  const [ctx, setCtx] = useState<{ rol: Rol; x: number; y: number } | null>(null);
  const escena = useRef<HTMLDivElement>(null);
  const { data: contextos } = useContextos(ejemplo ? null : pid);
  const gris = useCallback(() => ({ id: "base", color: "var(--color-texto-3)" }), []);

  // Atajos: espacio reproduce o pausa; flechas avanzan de mensaje en mensaje.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select, button, [role=slider]")) return;
      if (e.key === "?") setAyuda((v) => !v);
      if (e.code === "Space") {
        e.preventDefault();
        if (r.jugando) r.pausar();
        else {
          setMesaPlegada(false);
          r.jugar();
        }
      }
      if (e.key === "Escape") {
        setCtx(null);
        setElegida(null);
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [r]);

  const aparecidas = rev.observaciones.filter((o) => linea.pasos.some((p) => p.obs?.id === o.id && p.m.tipo === "observacion" && p.t <= r.t));
  const visibles = aparecidas
    .filter((o) => (!filtro || o.rol === filtro) && (!severidad || o.severidad === severidad))
    .sort((a, b) => ORDEN_GRAVEDAD[a.severidad] - ORDEN_GRAVEDAD[b.severidad]);
  const porSeveridad = { alta: 0, media: 0, baja: 0 };
  for (const o of aparecidas) porSeveridad[o.severidad]++;

  // Contra qué se revisó: el plano y su versión, y las normas del proyecto.
  const docPlano = proyecto?.documentos.find((d) => d.tipo === "plano" && (d.ultima_version.id === rev.version_id || d.nombre === rev.plano));
  const vPlano = docPlano?.ultima_version.id === rev.version_id ? docPlano.ultima_version.numero : undefined;
  const normas = ejemplo
    ? NORMAS_EJEMPLO
    : (proyecto?.documentos ?? [])
        .filter((d) => d.tipo === "norma")
        .map((d) => ({ nombre: d.nombre, version: d.ultima_version.numero, posterior: !!rev.iniciado_en && d.ultima_version.subido_en > rev.iniciado_en }));
  const reproducir = () => {
    setMesaPlegada(false);
    r.jugar();
  };
  /** Lleva la escena al momento de una observación, o la reproduce desde el inicio. */
  const verComoLlegaron = (obs?: string) => {
    setModo("escena");
    requestAnimationFrame(() => escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" }));
    if (obs) {
      const paso = linea.pasos.find((p) => p.obs?.id === obs && p.m.tipo === "observacion");
      setElegida(obs);
      setPestana("observaciones");
      if (paso) r.ir(paso.t + 1.2);
      return;
    }
    r.ir(0);
    setMesaPlegada(false);
    requestAnimationFrame(() => r.jugar());
  };
  const conPlano = !!ex;
  const con3d = !vivo && !ejemplo;
  const capa = (aPantalla: (x: number, y: number) => [number, number], tam: { w: number; h: number }) => (
    <CapaAgentes rev={rev} linea={linea} t={r.t} ex={ex} aPantalla={aPantalla} tam={tam} elegida={elegida} alElegir={(id) => { setElegida(id); if (id) setPestana("observaciones"); }} />
  );
  const transicion = { duration: DUR.largo, ease: EASE.enfasis };

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <Migas
            items={[
              { texto: "Proyectos", href: "/" },
              { rotulo: "Proy.", texto: proyecto?.nombre ?? "…", href: `/proyectos/${pid}` },
              ...(docPlano ? [{ rotulo: "Plano", texto: `${docPlano.nombre}${vPlano ? ` v${vPlano}` : ""}`, href: `/proyectos/${pid}/documentos/${docPlano.id}?vista=revisiones` }] : []),
              { rotulo: "Rev.", texto: ejemplo ? "Ejemplo" : rev.iniciado_en ? new Date(rev.iniciado_en).toLocaleDateString("es-CL", { day: "numeric", month: "short" }) : `#${rev.id.slice(0, 6)}` },
            ]}
          />
          <h1 className="flex flex-wrap items-center gap-3 text-titulo-l font-bold tracking-tight text-texto">
            Revisión con agentes <PildoraRevision estado={rev.estado} />
          </h1>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-texto-2">
            <span>Revisó <span className="text-texto">{rev.plano}</span>{vPlano && <span className="font-mono text-texto"> v{vPlano}</span>}</span>
            <span aria-hidden>·</span>
            <span>
              contra {normas.length === 0 ? "ninguna norma cargada" : normas.map((n, i) => (
                <span key={n.nombre}>{i > 0 && ", "}<span className="text-texto">{n.nombre}</span>{n.version != null && <span className="font-mono"> v{n.version}</span>}{n.posterior && <span className="text-aviso" title="Esta versión se subió después de la revisión: la revisión usó una anterior"> (posterior)</span>}</span>
              ))}
            </span>
            <span aria-hidden>·</span>
            <span>{rev.creado_por ?? "Muzubi"}{rev.iniciado_en && <>, {hace(rev.iniciado_en)}</>}</span>
            {vivo && rev.vence_en && <Cuenta hasta={rev.vence_en} />}
            {ejemplo && <span className="text-aviso">· revisión y plano de ejemplo</span>}
            <details className="group relative">
              <summary className="cursor-pointer list-none text-texto-3 hover:text-texto-2">· Detalles</summary>
              <span className="absolute left-0 top-full z-40 mt-1 block w-64 border border-borde-fuerte bg-superficie p-3 shadow-lg">
                <span className="block">Ronda {rev.ronda} de {rev.max_rondas}</span>
                <span className="block font-mono">{numero(rev.tokens)} / {numero(rev.max_tokens)} tokens</span>
              </span>
            </details>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex border border-borde-fuerte" role="tablist" aria-label="Modo de la revisión">
            {([["resultado", "Resultado"], ["escena", "Cómo llegaron"]] as const).map(([v, texto]) => (
              <button key={v} type="button" role="tab" aria-selected={modo === v} onClick={() => setModo(v)}
                className={cx("px-3 py-1.5 text-cuerpo", modo === v ? "bg-acento-fondo font-medium text-acento" : "text-texto-2 hover:text-texto")}>
                {texto}
              </button>
            ))}
          </div>
          {docPlano && (
            <Link href={`/proyectos/${pid}/documentos/${docPlano.id}`} className={boton.secundario}>
              Abrir plano{vPlano ? ` v${vPlano}` : ""}
            </Link>
          )}
          {!ejemplo && (vivo ? (
            <button className={boton.secundario} onClick={alDetener}>Detener</button>
          ) : (
            <a className={boton.secundario} href={urlIfc(rid)} download title="Modelo IFC con las observaciones, para abrir en Bonsai, IfcClash o cualquier visor IFC">Descargar IFC</a>
          ))}
        </div>
      </div>

      {/* En la escena las cifras suben con la reproducción; en el resultado son las finales */}
      <Cifras ahora={modo === "escena" ? ahora : final} alReproducir={() => verComoLlegaron()} jugando={r.jugando} />

      {modo === "resultado" && (
        <InformeDetalle ahora={final} rev={rev} linea={linea} t={linea.dur} alVer={verComoLlegaron} pid={pid} abierta={traza} setAbierta={setTraza}
          plano={`${rev.plano}${vPlano ? ` v${vPlano}` : ""}`} ejemplo={ejemplo} alDecidir={alDecidir}
          alIr={(t) => { setModo("escena"); r.pausar(); r.ir(t); requestAnimationFrame(() => escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" })); }} />
      )}

      {modo === "resultado" && !ejemplo && !vivo && <MaterialPlano ruta={"/agentes/revisiones/" + rid + "/material"} titulo="Texto del plano preparado para cada especialista en esta revisión" />}

      {modo === "escena" && (<>
      <div className="grid border border-borde bg-superficie lg:h-160 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div ref={escena} className="lienzo relative min-h-120 overflow-hidden">
          {/* El plano: grande, o chico abajo a la derecha cuando la mesa está en grande */}
          {conPlano && (
            <motion.div layout transition={transicion}
              className={cx("absolute", grande === "plano" ? "inset-0" : "bottom-3 right-3 z-20 h-52 w-80 border border-borde-fuerte")}>
              <LienzoCad
                entidades={ex.entidades}
                capas={ex.capas.map((c) => ({ nombre: c.nombre, color: colorAci(c.color), entidades: c.entidades }))}
                estiloDe={gris}
                recintos={ex.recintos}
                unidades={unidadesReales(ex)}
                titulo="Plano · gris base · agentes en color"
                capasAbiertas={false}
                alto="h-full border-0"
                compacto={grande === "mesa"}
                mapaAbierto={false}
                capa={capa}
              />
            </motion.div>
          )}
          {/* La mesa: chica arriba a la izquierda, o en grande */}
          <motion.div layout transition={transicion}
            className={cx("absolute z-10 flex flex-col border-borde-fuerte bg-lienzo", !conPlano ? "inset-0 border-0 p-6" : grande === "mesa" ? "inset-0 border-0 px-6 pt-6 pb-58" : cx("bottom-11 left-12 w-76 border", !mesaPlegada && "h-64"))}>
            {grande === "plano" && conPlano && (
              <div className="flex items-center border-b border-borde">
                <button type="button" onClick={() => setMesaPlegada((v) => !v)} aria-expanded={!mesaPlegada}
                  className="rotulo flex flex-1 items-center gap-2 px-3 py-1.5 text-left hover:text-texto-2">
                  <svg viewBox="0 0 10 10" className={cx("size-2.5 transition-transform duration-(--dur-corto)", mesaPlegada && "-rotate-90")} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 3.5 3 3 3-3" /></svg>
                  Mesa · quién habla con quién
                </button>
                <button type="button" onClick={() => setGrande("mesa")} title="Ver la mesa en grande" aria-label="Ver la mesa en grande"
                  className="grid size-7 place-items-center text-texto-3 hover:text-texto">
                  <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="M7 1.5h3.5V5M5 10.5H1.5V7M10.5 1.5 7 5M1.5 10.5 5 7" /></svg>
                </button>
              </div>
            )}
            <div className={cx("min-h-0 flex-1", (grande === "mesa" || !conPlano) && "mx-auto w-full max-w-3xl", grande === "plano" && conPlano && mesaPlegada && "hidden")}>
              <Mesa rev={rev} linea={linea} t={r.t} pulso={r.pulso} filtro={filtro} alFiltrar={setFiltro}
                alContexto={(rol, x, y) => {
                  const b = escena.current?.getBoundingClientRect();
                  if (b) setCtx({ rol, x: Math.min(b.width - 330, Math.max(8, x - b.left + 10)), y: Math.min(b.height - 330, Math.max(8, y - b.top - 10)) });
                }} />
            </div>
          </motion.div>
          {!conPlano && grande === "plano" && <p className="absolute bottom-3 left-3 z-20 text-meta text-texto-3">Cargando el plano…</p>}
          {/* El modelo IFC de la revisión, en 3D: solo terminada y con su archivo real */}
          {grande === "3d" && con3d && (
            <div className="absolute inset-0 z-20">
              <VisorIfc url={urlIfc(rid)} className="h-full" plano={rev.plano} observaciones={filtro && filtro !== "orquestador" ? rev.observaciones.filter((o) => o.rol === filtro) : rev.observaciones}
                seleccion={elegida} onSeleccion={(id) => { setElegida(id); if (id) setPestana("observaciones"); }} />
            </div>
          )}
          {/* Qué va en grande: el plano (como en CAD), la mesa de agentes o el modelo 3D */}
          <div className="absolute right-3 top-3 z-30 flex border border-borde-fuerte bg-lienzo" role="group" aria-label="Qué ver en grande" data-sobre-lienzo>
            {(con3d ? (["plano", "mesa", "3d"] as const) : (["plano", "mesa"] as const)).map((v) => (
              <button key={v} type="button" aria-pressed={grande === v} onClick={() => setGrande(v)} disabled={v === "plano" && !conPlano}
                className={cx("rotulo px-3 py-1.5 disabled:opacity-40", grande === v ? "bg-acento-fondo text-acento" : "hover:text-texto")}>
                {v === "plano" ? "Sobre el plano" : v === "mesa" ? "Mesa de agentes" : "Modelo 3D"}
              </button>
            ))}
          </div>
          {/* Llamado claro a reproducir cuando la escena está quieta al final */}
          {grande !== "3d" && !r.jugando && r.t >= linea.dur - 0.01 && !vivo && (
            <button type="button" onClick={() => { r.ir(0); reproducir(); }} data-sobre-lienzo
              className="absolute bottom-14 right-4 z-30 flex items-center gap-3 border border-acento-borde bg-lienzo px-5 py-3 text-cuerpo font-medium text-texto hover:bg-acento-fondo">
              <span className="grid size-7 place-items-center bg-acento text-sobre-claro" aria-hidden>
                <svg viewBox="0 0 10 10" className="size-3"><path d="M2 1v8l7-4z" fill="currentColor" /></svg>
              </span>
              Reproducir la revisión
              <span className="font-mono text-meta text-texto-2">{Math.round(linea.dur / r.vel)} s a {r.vel}×</span>
            </button>
          )}
          <AnimatePresence>
            {ctx && (
              <TarjetaContexto key={ctx.rol} rol={ctx.rol} pid={pid} x={ctx.x} y={ctx.y}
                ctx={contextos?.find((c) => c.rol === ctx.rol)?.contexto} alCerrar={() => setCtx(null)} />
            )}
          </AnimatePresence>
        </div>

        <aside className="flex min-h-0 flex-col border-t border-borde lg:border-l lg:border-t-0" aria-label="Hilo y observaciones">
          <div className="flex border-b border-borde" role="tablist">
            {(["hilo", "observaciones"] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={pestana === v} onClick={() => setPestana(v)}
                className={cx("rotulo flex-1 border-b-2 px-3 py-2.5 text-left", pestana === v ? "border-acento text-texto" : "border-transparent text-texto-3 hover:text-texto-2")}>
                {v === "hilo" ? `Hilo · ${linea.pasos.filter((p) => p.t <= r.t).length}` : `Observaciones · ${visibles.length}`}
              </button>
            ))}
          </div>
          {pestana === "observaciones" && aparecidas.length > 0 && (
            <div className="flex items-center gap-1.5 border-b border-borde px-3 py-2">
              {(["alta", "media", "baja"] as const).map((sv) => (
                <button key={sv} type="button" aria-pressed={severidad === sv} disabled={porSeveridad[sv] === 0 && severidad !== sv}
                  onClick={() => setSeveridad(severidad === sv ? null : sv)}
                  className={cx("px-2 py-1 font-mono text-rotulo font-medium uppercase ring-1 ring-inset disabled:opacity-40", severidad === sv ? SEVERIDAD[sv] : "text-texto-2 ring-borde hover:ring-borde-fuerte")}>
                  {sv} {porSeveridad[sv]}
                </button>
              ))}
            </div>
          )}
          {filtro && (
            <div className="flex items-center justify-between border-b border-borde px-3 py-1.5 text-meta text-texto-2">
              <span className="flex items-center gap-2"><span className={cx("size-2", COLOR[filtro])} aria-hidden />Solo {NOMBRE[filtro]}</span>
              <button type="button" className="text-acento hover:underline" onClick={() => setFiltro(null)}>Ver todos</button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-auto">
            {pestana === "hilo" ? (
              <Hilo linea={linea} t={r.t} filtro={filtro} alIr={r.ir} />
            ) : visibles.length === 0 ? (
              <p className="px-4 py-8 text-center text-cuerpo text-texto-2">{vivo ? "Los especialistas están revisando…" : "Todavía no hay observaciones en este momento de la revisión."}</p>
            ) : (
              <ul className="divide-y divide-borde">
                {visibles.map((o) => (
                  <TarjetaObservacion key={o.id} rev={rev} o={o} activa={elegida === o.id} t={r.t} linea={linea} alElegir={() => setElegida(elegida === o.id ? null : o.id)}
                    pid={pid} alDecidir={() => verTraza(o.id)} />
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      <LineaTiempo linea={linea} r={{ ...r, jugar: reproducir }} vivo={vivo} />
      <div className="flex justify-end">
        <button type="button" onClick={() => setAyuda((v) => !v)} aria-expanded={ayuda} className="text-meta text-texto-3 hover:text-texto-2" title="Atajos de teclado (?)">
          ? Atajos
        </button>
      </div>
      {ayuda && (
        <p className="border border-borde bg-superficie px-4 py-2 text-meta text-texto-2">
          Tiempo comprimido: cada mensaje ocupa lo mismo, en el orden real. Espacio reproduce o pausa · flechas en la línea de tiempo avanzan de mensaje en mensaje · clic en un mensaje para ir a ese momento · ? muestra u oculta esta ayuda.
        </p>
      )}

      <MatrizRespuestas ahora={ahora} />
      </>)}
    </main>
  );
}

function Cuenta({ hasta }: { hasta: string }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((Date.parse(hasta) - ahora) / 1000));
  return (
    <span>
      {" "}· se cierra en <span className="font-mono">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>
    </span>
  );
}

const NORMAS_EJEMPLO = [
  { nombre: "Ordenanza Los Aromos", version: 2, posterior: false },
  { nombre: "NCh Elec. 4/2003", version: null, posterior: false },
  { nombre: "RIDAA", version: null, posterior: false },
  { nombre: "OGUC", version: null, posterior: false },
];
