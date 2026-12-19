"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { detenerRevision, enCurso, NOMBRE, urlIfc } from "@/api/agentes";
import type { Autor, Observacion, Postura, Revision, Rol } from "@/api/agentes-tipos";
import type { Documento, PlanoExtraccion } from "@/api/archivos-tipos";
import { useContextos, useRevision } from "@/hooks/use-agentes";
import { useBusquedaNormas, useExtraccion, useProyecto } from "@/hooks/use-archivos";
import { hace, numero } from "@/lib/formato";
import { DUR, EASE, movimientoReducido } from "@/lib/movimiento";
import { PLANO_EJEMPLO, REVISION_EJEMPLO } from "@/lib/revision-ejemplo";
import { colorAci, LienzoCad } from "@/components/archivos/lienzo-cad";
import { Migas } from "@/components/archivos/migas";
import { unidadesReales } from "@/components/archivos/panel-agente";
import { boton, cx, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { COLOR, PildoraRevision, SEVERIDAD } from "./estado";
import { CapaAgentes, Hilo, LineaTiempo, Mesa, POSTURA, TarjetaContexto, TINTA, useReproduccion } from "./mesa-revision";
import { armarLinea, type Linea } from "./reproduccion";

// three y web-ifc solo se descargan al abrir una revisión terminada.
const VisorIfc = dynamic(() => import("./visor-ifc").then((m) => m.VisorIfc), {
  ssr: false,
  loading: () => <div className="lienzo h-120" />,
});

/**
 * Una revisión: la escena (mesa y plano, sincronizados), el hilo y las observaciones, y una línea
 * de tiempo para reproducirla. En vivo, el cabezal sigue al último mensaje. `rid = "ejemplo"`
 * abre una revisión de ejemplo con su propio plano.
 */
export function VistaRevision({ pid, rid }: { pid: string; rid: string }) {
  const ejemplo = rid === "ejemplo";
  const { data: real, error, mutate } = useRevision(ejemplo ? null : rid);
  const rev = ejemplo ? REVISION_EJEMPLO : real;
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
  return <Escena pid={pid} rid={rid} rev={rev} ex={ex} ejemplo={ejemplo} proyecto={proyecto} alDetener={async () => mutate(await detenerRevision(rid), { revalidate: false })} />;
}

const nada = () => () => {};

function Escena({ pid, rid, rev, ex, ejemplo, proyecto, alDetener }: {
  pid: string; rid: string; rev: Revision; ex: PlanoExtraccion | undefined; ejemplo: boolean;
  proyecto: { nombre: string; documentos: Documento[] } | undefined; alDetener: () => void;
}) {
  const vivo = enCurso(rev.estado);
  const linea = useMemo(() => armarLinea(rev), [rev]);
  const r = useReproduccion(linea, vivo);
  const [grande, setGrande] = useState<"plano" | "mesa">("plano");
  // Con el plano en grande, la mesa chica se puede plegar a su barra para despejar el plano.
  // Parte plegada para no tapar el plano; se abre sola al reproducir.
  const [mesaPlegada, setMesaPlegada] = useState(true);
  // Terminada, lo primero son las observaciones (el entregable); en vivo, la conversación.
  const [pestana, setPestana] = useState<"hilo" | "observaciones">(vivo ? "hilo" : "observaciones");
  const [severidad, setSeveridad] = useState<Observacion["severidad"] | null>(null);
  const estados = useEstadosSimulados(rid);
  // Qué traza está abierta en la tabla. La primera grave parte abierta: así se entiende sin explicarla.
  const [traza, setTraza] = useState<string | null>(() => rev.observaciones.find((o) => o.severidad === "alta")?.id ?? rev.observaciones[0]?.id ?? null);
  const verTraza = (id: string) => {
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
  const ORDEN = { alta: 0, media: 1, baja: 2 } as const;
  const visibles = aparecidas
    .filter((o) => (!filtro || o.rol === filtro) && (!severidad || o.severidad === severidad))
    .sort((a, b) => ORDEN[a.severidad] - ORDEN[b.severidad]);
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
    escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" });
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
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-texto-2">
            <span>Revisó <span className="text-texto">{rev.plano}</span>{vPlano && <span className="font-mono text-texto"> v{vPlano}</span>}</span>
            <span aria-hidden>·</span>
            <span>
              contra {normas.length === 0 ? "ninguna norma cargada" : normas.map((n, i) => (
                <span key={n.nombre}>{i > 0 && ", "}<span className="text-texto">{n.nombre}</span>{n.version != null && <span className="font-mono"> v{n.version}</span>}{n.posterior && <span className="text-aviso" title="Esta versión se subió después de la revisión: la revisión usó una anterior"> (posterior)</span>}</span>
              ))}
            </span>
            <span aria-hidden>·</span>
            <span>{rev.creado_por ?? "Muzubi"}{rev.iniciado_en && <>, {hace(rev.iniciado_en)}</>}</span>
            <span aria-hidden>·</span>
            <span>Ronda {rev.ronda} de {rev.max_rondas}</span>
            <span aria-hidden>·</span>
            <span className="font-mono" title="Tokens usados de este presupuesto de revisión">{numero(rev.tokens)} / {numero(rev.max_tokens)} tokens</span>
            {vivo && rev.vence_en && <Cuenta hasta={rev.vence_en} />}
            {ejemplo && <span className="text-aviso">· revisión y plano de ejemplo</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {docPlano && (
            <Link href={`/proyectos/${pid}/documentos/${docPlano.id}`} className={boton.secundario}>
              Abrir plano{vPlano ? ` v${vPlano}` : ""}
            </Link>
          )}
          {!ejemplo && (vivo ? (
            <button className={boton.secundario} onClick={alDetener}>Detener</button>
          ) : (
            <a className={boton.primario} href={urlIfc(rid)} download title="Modelo IFC con las observaciones, para abrir en Revit o Navisworks">Descargar IFC</a>
          ))}
        </div>
      </div>

      {/* El informe se arma mientras los agentes trabajan: las cifras suben con la reproducción */}
      <Cifras rev={rev} linea={linea} t={r.t} alReproducir={() => verComoLlegaron()} jugando={r.jugando} />

      <div className="flex items-baseline justify-between gap-3">
        <h2 className="rotulo">Cómo llegaron a esto · los agentes sobre el plano</h2>
        <p className="hidden text-meta text-texto-3 md:block">Cada observación de abajo tiene su traza; «Ver ese momento» trae aquí el paso exacto.</p>
      </div>
      <div className="-mt-2 grid border border-borde bg-superficie lg:h-[max(520px,calc(100vh-300px))] lg:grid-cols-[minmax(0,1fr)_360px]">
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
          {/* Qué va en grande: el plano (como en CAD) o la mesa de agentes */}
          <div className="absolute right-3 top-3 z-30 flex border border-borde-fuerte bg-lienzo" role="group" aria-label="Qué ver en grande" data-sobre-lienzo>
            {(["plano", "mesa"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={grande === v} onClick={() => setGrande(v)} disabled={v === "plano" && !conPlano}
                className={cx("rotulo px-3 py-1.5 disabled:opacity-40", grande === v ? "bg-acento-fondo text-acento" : "hover:text-texto")}>
                {v === "plano" ? "Sobre el plano" : "Mesa de agentes"}
              </button>
            ))}
          </div>
          {/* Llamado claro a reproducir cuando la escena está quieta al final */}
          {!r.jugando && r.t >= linea.dur - 0.01 && !vivo && (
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
              <button type="button" onClick={() => exportarCsv(rev, estados.valor)} className="ml-auto text-meta text-acento hover:underline" title="Descarga las observaciones en una planilla">
                Exportar CSV
              </button>
            </div>
          )}
          {filtro && (
            <div className="flex items-center justify-between border-b border-borde px-3 py-1.5 text-meta text-texto-2">
              <span className="flex items-center gap-2"><span className="size-2" style={{ background: TINTA[filtro] }} aria-hidden />Solo {filtro === "orquestador" ? "Coordinador" : NOMBRE[filtro]}</span>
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
                  <TarjetaObservacion key={o.id} o={o} activa={elegida === o.id} t={r.t} linea={linea} alElegir={() => setElegida(elegida === o.id ? null : o.id)}
                    estado={estados.valor[o.id] ?? "abierta"} alCambiarEstado={(e) => estados.poner(o.id, e)} pid={pid} alVerTraza={() => verTraza(o.id)} />
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      <LineaTiempo linea={linea} r={{ ...r, jugar: reproducir }} vivo={vivo} />
      <p className="text-meta text-texto-3">
        Tiempo comprimido: cada mensaje ocupa lo mismo, en el orden real. Espacio reproduce o pausa · flechas en la línea de tiempo avanzan de mensaje en mensaje · clic en un mensaje para ir a ese momento.
      </p>

      <InformeDetalle rev={rev} linea={linea} t={r.t} estados={estados} alVer={verComoLlegaron} pid={pid} abierta={traza} setAbierta={setTraza}
        plano={`${rev.plano}${vPlano ? ` v${vPlano}` : ""}`}
        alIr={(t) => { escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" }); r.pausar(); r.ir(t); }} />

      {!vivo && !ejemplo && (
        <Tarjeta titulo="Modelo IFC">
          <VisorIfc url={urlIfc(rid)} observaciones={filtro && filtro !== "orquestador" ? rev.observaciones.filter((o) => o.rol === filtro) : rev.observaciones}
            seleccion={elegida} onSeleccion={(id) => { setElegida(id); if (id) setPestana("observaciones"); }} />
        </Tarjeta>
      )}

    </main>
  );
}

function Punto({ autor, className }: { autor: Autor; className?: string }) {
  return <span className={cx("inline-block size-2 shrink-0 rounded-full", COLOR[autor], className)} aria-hidden />;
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

function TarjetaObservacion({ o, activa, t, linea, alElegir, estado, alCambiarEstado, pid, alVerTraza }: {
  o: Observacion; activa: boolean; t: number; linea: Linea; alElegir: () => void; estado: EstadoObs; alCambiarEstado: (e: EstadoObs) => void;
  pid: string; alVerTraza: () => void;
}) {
  const fila = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (activa) fila.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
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
        <span className="rotulo" title="Todavía no se guarda en el servidor: queda solo en este navegador">Simulado</span>
      </div>
    </li>
  );
}

type EstadoObs = "abierta" | "aceptada" | "descartada";
const ESTADO_OBS: Record<EstadoObs, string> = { abierta: "Abierta", aceptada: "Aceptada", descartada: "Descartada" };

/** Estado de cada observación, simulado en localStorage hasta que el backend lo guarde. */
function useEstadosSimulados(rid: string) {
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
function exportarCsv(rev: Revision, estados: Record<string, EstadoObs>) {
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

const NORMAS_EJEMPLO = [
  { nombre: "Ordenanza Los Aromos", version: 2, posterior: false },
  { nombre: "NCh Elec. 4/2003", version: null, posterior: false },
  { nombre: "RIDAA", version: null, posterior: false },
  { nombre: "OGUC", version: null, posterior: false },
];


// ---------- Informe: el resultado, sin animación ----------

const ROLES_INF: Rol[] = ["arquitecto", "electrico", "sanitario", "gas"];
const ABREV: Record<Rol, string> = { arquitecto: "Arq.", electrico: "Eléc.", sanitario: "San.", gas: "Gas" };
const TINTA_POSTURA: Record<Postura, string> = { de_acuerdo: "bg-ok", objeta: "bg-peligro", interferencia: "bg-aviso" };

/** Lo que ya pasó en el instante t de la reproducción. */
function hastaAhora(rev: Revision, linea: Linea, t: number) {
  const ORDEN = { alta: 0, media: 1, baja: 2 } as const;
  const vista = new Set(linea.pasos.filter((p) => p.m.tipo === "observacion" && p.obs && p.t <= t).map((p) => p.obs!.id));
  const obs = rev.observaciones.filter((o) => vista.has(o.id)).sort((a, b) => ORDEN[a.severidad] - ORDEN[b.severidad]);
  const respuestas = obs.flatMap((o) =>
    o.respuestas
      .filter((x) => linea.pasos.some((p) => p.m.tipo === "respuesta" && p.obs?.id === o.id && p.m.de === x.rol && p.t <= t))
      .map((x) => ({ ...x, autor: o.rol, obs: o.id })),
  );
  const cuenta = { alta: 0, media: 0, baja: 0 };
  for (const o of obs) cuenta[o.severidad]++;
  return { obs, respuestas, cuenta, fin: t >= linea.dur - 0.01 };
}

/** Cifras como tablero de instrumentos; suben a medida que llegan los mensajes. */
function Cifras({ rev, linea, t, alReproducir, jugando }: { rev: Revision; linea: Linea; t: number; alReproducir: () => void; jugando: boolean }) {
  const { obs, respuestas, cuenta, fin } = hastaAhora(rev, linea, t);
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
          <p className="rotulo cursor-help underline decoration-dotted decoration-texto-3 underline-offset-4">{k}</p>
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

/** Debajo de la escena: la conclusión, lo más grave, quién respondió a quién y la tabla. Todo se va llenando. */
function InformeDetalle({ rev, linea, t, estados, alVer, alIr, plano, pid, abierta, setAbierta }: {
  rev: Revision; linea: Linea; t: number; estados: ReturnType<typeof useEstadosSimulados>; alVer: (obs?: string) => void;
  pid: string; abierta: string | null; setAbierta: (id: string | null) => void;
  alIr: (t: number) => void; plano: string;
}) {
  const [severidad, setSeveridad] = useState<Observacion["severidad"] | null>(null);
  const [rol, setRol] = useState<Rol | null>(null);
  const { obs, respuestas, cuenta, fin } = hastaAhora(rev, linea, t);
  const lista = obs.filter((o) => (!severidad || o.severidad === severidad) && (!rol || o.rol === rol));
  const graves = obs.filter((o) => o.severidad === "alta");

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-5">
          <Tarjeta titulo="Conclusión del coordinador">
            <AnimatePresence mode="wait" initial={false}>
              {fin && rev.resumen ? (
                <motion.p key="si" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DUR.escena, ease: EASE.enfasis }}
                  className="max-w-prose whitespace-pre-wrap p-4 text-cuerpo text-texto">{rev.resumen}</motion.p>
              ) : (
                <motion.p key="no" exit={{ opacity: 0 }} className="p-4 text-cuerpo text-texto-3">El coordinador consolida cuando los especialistas terminan de responderse.</motion.p>
              )}
            </AnimatePresence>
          </Tarjeta>
          <Tarjeta titulo={`Gravedad alta · ${graves.length}`}>
            {graves.length === 0 ? (
              <p className="p-4 text-cuerpo text-texto-3">Todavía ninguna observación grave.</p>
            ) : (
              <ul className="divide-y divide-borde">
                <AnimatePresence initial={false}>
                  {graves.map((o) => (
                    <motion.li key={o.id} layout initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: DUR.largo, ease: EASE.enfasis }}
                      className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 px-4 py-3">
                      <span className="mt-1.5 size-2.5" style={{ background: `var(--color-agente-${o.rol})` }} aria-hidden />
                      <div className="min-w-0">
                        <p className="text-cuerpo font-semibold text-texto">{o.titulo}</p>
                        <p className="text-meta text-texto-2">
                          {NOMBRE[o.rol]}{o.ubicacion?.recinto && <> · {o.ubicacion.recinto}</>}{o.norma && <> · <span className="font-mono">{o.norma}</span></>}
                        </p>
                      </div>
                      <button type="button" onClick={() => alVer(o.id)} className="whitespace-nowrap text-meta text-acento hover:underline">Ver en el plano</button>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </Tarjeta>
        </div>

        {/* Quién respondió a quién: filas responden a columnas; se llena en la ronda 2 */}
        <Tarjeta titulo="Quién respondió a quién">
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
        </Tarjeta>
      </div>

      <Tarjeta
        titulo={`Observaciones y su trazabilidad · ${lista.length}${lista.length !== obs.length ? ` de ${obs.length}` : ""}`}
        accion={<button type="button" onClick={() => exportarCsv(rev, estados.valor)} className="text-meta text-acento hover:underline">Exportar CSV</button>}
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
        </div>
        <p className="flex items-center gap-2 border-b border-borde px-4 py-2 text-meta text-texto-3">
          <span className="rotulo border border-borde-fuerte px-1.5 py-px">Simulado</span>
          El estado de cada observación (abierta, aceptada, descartada) todavía no se guarda en el servidor: queda solo en este navegador.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full min-w-200 border-collapse text-meta">
            <thead>
              <tr className="border-b border-borde">
                {["", "Gravedad", "Especialidad", "Recinto", "Observación", "Respuestas", "Estado", ""].map((h, i) => (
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
                    {o.decision && <p className="rotulo mt-1 text-texto-2">Con decisión del coordinador</p>}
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
                    <span onClick={(e) => e.stopPropagation()}>
                      <EstadoSegmentado titulo={o.titulo} estado={estados.valor[o.id] ?? "abierta"} alCambiar={(e) => estados.poner(o.id, e)} />
                    </span>
                  </td>
                  <td className="px-4 py-2.5 text-right"><button type="button" onClick={(e) => { e.stopPropagation(); alVer(o.id); }} className="whitespace-nowrap text-acento hover:underline">Ver en el plano</button></td>
                </tr>
                {abierta === o.id && (
                  <tr className="bg-superficie-2">
                    <td colSpan={8} className="px-4 pb-4 pt-1">
                      <Traza o={o} linea={linea} t={t} plano={plano} estado={estados.valor[o.id] ?? "abierta"} alIr={alIr} pid={pid} />
                    </td>
                  </tr>
                )}
              </Fragment>))}
            </tbody>
          </table>
        </div>
      </Tarjeta>
      <p className="text-meta text-texto-3">
        {linea.pasos.length} mensajes entre {rev.agentes.length} especialistas y el coordinador, en {rev.max_rondas} rondas.
      </p>
    </div>
  );
}

/**
 * La cadena de una observación, para que quien coordina compruebe que quedó bien hecha:
 * qué se leyó, contra qué norma, quién la levantó, quién respondió, qué decidió el coordinador
 * y qué decidió una persona. Cada paso lleva a su momento en la reproducción.
 */
function Traza({ o, linea, t, plano, estado, alIr, pid }: { o: Observacion; linea: Linea; t: number; plano: string; estado: EstadoObs; alIr: (t: number) => void; pid: string }) {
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
      rotulo: "5 · Coordinador",
      texto: o.decision ? "Decidió" : enResumen ? "La incluyó en la conclusión" : "Consolidó",
      detalle: o.decision ? <span className="font-mono">{o.decision}</span> : undefined,
      t: pasoResumen?.t,
      estado: pasoResumen && pasoResumen.t <= t ? "ok" : "pendiente",
    },
    { rotulo: "6 · Tú", texto: ESTADO_OBS[estado], detalle: estado === "abierta" ? "falta tu decisión" : "decidido", estado: estado === "abierta" ? "pendiente" : "ok" },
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

/** Una observación que ningún otro especialista revisó se ve distinta de una contrastada. */
function SinContraste() {
  return (
    <p className="mt-1 inline-flex items-center gap-1.5 border border-aviso-borde px-1.5 py-0.5 text-meta text-aviso" title="Ningún otro especialista respondió a esta observación: revísala tú antes de aceptarla">
      <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="M6 1.5 11 10.5H1z" /><path d="M6 5v2.5M6 9v.01" /></svg>
      Sin validación cruzada
    </p>
  );
}

/** La cita de norma abre el párrafo exacto del documento cargado en el proyecto, para verificar en segundos. */
function NormaCitada({ pid, norma }: { pid: string; norma: string }) {
  const [abierta, setAbierta] = useState(false);
  const art = norma.match(/art(?:[íi]culo)?\.?\s*([\d.]*\d)/i)?.[1];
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
function EstadoSegmentado({ titulo, estado, alCambiar }: { titulo: string; estado: EstadoObs; alCambiar: (e: EstadoObs) => void }) {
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
