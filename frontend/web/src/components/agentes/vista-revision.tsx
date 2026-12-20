"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { Fragment, type KeyboardEvent as EventoTecla, type MouseEvent as EventoRaton, type PointerEvent as EventoPuntero, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { detenerRevision, enCurso, NOMBRE, urlIfc } from "@/api/agentes";
import type { Autor, Revision, Rol } from "@/api/agentes-tipos";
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
import { PildoraRevision } from "./estado";
import type { Caja } from "./colocar-rotulos";
import { type BajoMesa, CapaAgentes, Hilo, LineaTiempo, Mesa, TarjetaContexto, TINTA, useReproduccion } from "./mesa-revision";
import { Cifras, Conclusion, InformeDetalle } from "./informe";
import { TarjetaObservacion } from "./observaciones";
import { armarLinea, hastaAhora, ORDEN_GRAVEDAD } from "./reproduccion";

/**
 * Mientras el modelo 3D no esté probado de punta a punta, es una vista opcional (última pestaña, "beta").
 * Cuando el equipo confirme que funciona bien, basta poner true: pasa a ser la primera vista de una revisión terminada.
 */
const MODELO_3D_PRINCIPAL = false;

/**
 * La mesa chica parte abajo a la izquierda del plano (w-76; h-64 abierta) y se puede arrastrar
 * desde su cabecera. El plano se encuadra una sola vez en el espacio libre de esa posición
 * inicial (con la mesa abierta): plegarla o moverla no reencuadra el plano.
 */
const RESERVA_MESA = { izquierda: 48, abajo: 44, ancho: 304, alto: 256 } as const;

/**
 * Medidas de la mesa flotante antes de medirla (w-76, h-64 abierta, solo la cabecera plegada) y su
 * lugar inicial. Plegada, el ancho sigue a su cabecera.
 */
const MESA = { w: 304, alto: { abierta: 256, plegada: 30 }, izquierda: 48, abajo: 44 } as const;
/** Bajo este recorrido (px) entre pointerdown y pointerup, tocar la cabecera es un clic. */
const UMBRAL_ARRASTRE = 4;
/**
 * Lugar de la mesa: x y el borde al que va anclada (el más cercano del lienzo). Así, al plegar o
 * abrir, ese borde queda quieto: abajo crece hacia arriba, arriba crece hacia abajo.
 */
type LugarMesa = { x: number; arriba?: number; abajo?: number };

// Dónde dejó la persona la mesa flotante, por sesión. Un store mínimo sobre sessionStorage.
const CLAVE_MESA = "muzubi:revision:mesa";
const avisosMesa = new Set<() => void>();
const leerMesa = () => {
  try {
    return sessionStorage.getItem(CLAVE_MESA);
  } catch {
    return null;
  }
};
const guardarMesa = (p: LugarMesa) => {
  try {
    sessionStorage.setItem(CLAVE_MESA, JSON.stringify(p));
  } catch {
    // sin almacenamiento: la mesa queda donde está hasta recargar
  }
  avisosMesa.forEach((f) => f());
};
const suscribirMesa = (f: () => void) => {
  avisosMesa.add(f);
  return () => avisosMesa.delete(f);
};
const posGuardada = (crudo: string | null): LugarMesa | null => {
  if (!crudo) return null;
  try {
    const p = JSON.parse(crudo);
    if (!Number.isFinite(p?.x)) return null;
    if (Number.isFinite(p.abajo)) return { x: p.x, abajo: p.abajo };
    if (Number.isFinite(p.arriba)) return { x: p.x, arriba: p.arriba };
    return null;
  } catch {
    return null;
  }
};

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
  const auditoria=rev.auditoriaCAD?.at(-1);
  const ultimaCorreccion = rev.auditoriaCAD?.slice().reverse().find(a => a.cambios?.length);
  const enlaceIfc = urlIfc(rid) + (ultimaCorreccion ? "?cad=" + encodeURIComponent(ultimaCorreccion.fecha) : "");
  const linea = useMemo(() => armarLinea(rev), [rev]);
  const r = useReproduccion(linea, vivo);
  // Lo que ya pasó en el instante actual: una sola vez por cuadro, para cifras e informe.
  const ahora = useMemo(() => hastaAhora(rev, linea, r.t), [rev, linea, r.t]);
  // El modelo 3D es una vista opcional y preliminar: la escena parte siempre en el plano 2D
  // (o en la mesa si no hay plano) hasta que el 3D esté probado de punta a punta.
  const con3d = !vivo && !ejemplo;
  const [grande, setGrande] = useState<"plano" | "modelo" | "mesa">(con3d && MODELO_3D_PRINCIPAL ? "modelo" : "plano");
  // Con el plano en grande, la mesa chica se puede plegar a su barra para despejar el plano.
  // Parte plegada para no tapar el plano; se abre sola al reproducir.
  const [mesaPlegada, setMesaPlegada] = useState(true);
  // Terminada, lo primero son las observaciones (el entregable); en vivo, la conversación.
  const [pestana, setPestana] = useState<"hilo" | "observaciones">(vivo ? "hilo" : "observaciones");
  // Qué traza está abierta en la tabla. La primera grave parte abierta: así se entiende sin explicarla.
  const [traza, setTraza] = useState<string | null>(() => rev.observaciones.find((o) => o.severidad === "alta")?.id ?? rev.observaciones[0]?.id ?? null);
  const verTraza = (id: string) => {
    setTraza(id);
    requestAnimationFrame(() => document.getElementById(`traza-${id}`)?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" }));
  };
  const [filtro, setFiltro] = useState<Autor | null>(null);
  const [elegida, setElegidaSolo] = useState<string | null>(null);
  // "Decidir" en la lista lateral abre el formulario de esa observación en la tabla y lo trae a la vista.
  const [pedido, setPedido] = useState<{ id: string; n: number } | null>(null);
  const pedidos = useRef(0);
  const pedirDecision = (id: string) => {
    setTraza(id);
    setElegidaSolo(id);
    setPedido({ id, n: ++pedidos.current });
  };
  const atenderPedido = useCallback(() => setPedido(null), []);
  // Una sola selección: elegir en la lista, en el plano, en el 3D o en la tabla abre la misma
  // observación en todas partes (su tarjeta, su pin y su traza), sin mover la página.
  const setElegida = (id: string | null) => {
    setElegidaSolo(id);
    if (id) {
      setTraza(id);
      setPestana("observaciones");
    }
  };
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

  const [busqueda,setBusqueda]=useState("");
  const idsVisibles = new Set(linea.pasos.filter(p=>p.m.tipo==="observacion" && p.t<=r.t).map(p=>p.obs?.id));
  const aparecidas = rev.observaciones.filter(o=>idsVisibles.has(o.id));
  const termino=busqueda.trim().toLowerCase();
  // La lista lateral muestra todo, ordenado por gravedad; el filtro de gravedad vive en la tabla.
  const visibles = aparecidas
    .filter(o=>!termino || [o.id,o.titulo,o.detalle,...(o.elementos??[]).map(e=>e.guid)].join(" ").toLowerCase().includes(termino))
    .filter((o) => !filtro || o.rol === filtro)
    .sort((a, b) => ORDEN_GRAVEDAD[a.severidad] - ORDEN_GRAVEDAD[b.severidad]);

  // Contra qué se revisó: el plano y su versión, y las normas del proyecto.
  const docPlano = proyecto?.documentos.find((d) => d.tipo === "plano" && (d.ultima_version.id === rev.version_id || d.nombre === rev.plano));
  const vPlano = docPlano?.ultima_version.id === rev.version_id ? docPlano.ultima_version.numero : undefined;
  const normas = ejemplo
    ? NORMAS_EJEMPLO
    : (proyecto?.documentos ?? [])
        .filter((d) => d.tipo === "norma")
        .map((d) => ({ nombre: d.nombre, version: d.ultima_version.numero, posterior: !!rev.iniciado_en && d.ultima_version.subido_en > rev.iniciado_en }));
  const conPlano = !!ex;
  // La reproducción ocurre sobre el plano y la mesa: si se estaba viendo el 3D, se vuelve a ellos.
  const salirDelModelo = () => {
    if (grande === "modelo") setGrande(conPlano ? "plano" : "mesa");
  };
  const reproducir = () => {
    setMesaPlegada(false);
    salirDelModelo();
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
    salirDelModelo();
    requestAnimationFrame(() => r.jugar());
  };

  // ---- La mesa flotante: arrastrable desde su cabecera, sin salir del lienzo ----
  const [tamEscena, setTamEscena] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = escena.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setTamEscena({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const guardada = posGuardada(useSyncExternalStore(suscribirMesa, leerMesa, () => null));
  const [arrastre, setArrastre] = useState<{ x: number; y: number } | null>(null);
  const agarre = useRef<{ px: number; py: number; x: number; y: number; moviendo: boolean } | null>(null);
  // Tras un arrastre, el clic que el navegador dispara al soltar no debe plegar la mesa.
  const tragarClic = useRef(false);
  const [bajoMesa, setBajoMesa] = useState<BajoMesa>({ pines: 0, activo: false });
  const flotante = grande === "plano" && conPlano;
  // Ancho real de la mesa (plegada, depende de su cabecera).
  const mesaRef = useRef<HTMLDivElement>(null);
  const [medida, setMedida] = useState<{ w: number } | null>(null);
  useEffect(() => {
    const el = mesaRef.current;
    if (!el || !flotante) return;
    const ro = new ResizeObserver(() => setMedida({ w: el.offsetWidth }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [flotante]);
  const wMesa = medida?.w ?? MESA.w;
  // El alto se conoce de antemano (h-64 o la cabecera): así, al plegar o abrir, el borde anclado no
  // salta un cuadro mientras llega la medida.
  const hMesa = MESA.alto[mesaPlegada ? "plegada" : "abierta"];
  const encajar = (p: { x: number; y: number }) => ({
    x: Math.max(0, Math.min(p.x, tamEscena.w - wMesa)),
    y: Math.max(0, Math.min(p.y, tamEscena.h - hMesa)),
  });
  const lugarMesa = guardada ?? { x: MESA.izquierda, abajo: MESA.abajo };
  const desdeLugar = (l: LugarMesa) => ({ x: l.x, y: l.abajo !== undefined ? tamEscena.h - l.abajo - hMesa : (l.arriba ?? 0) });
  const cajaMesa: Caja | null = flotante && tamEscena.w > 0
    ? { ...encajar(arrastre ?? desdeLugar(lugarMesa)), w: wMesa, h: hMesa }
    : null;
  // Se ancla al borde más cercano: lo que quede arriba de la mitad, por arriba; lo demás, por abajo.
  const aLugar = (p: { x: number; y: number }): LugarMesa =>
    p.y + hMesa / 2 < tamEscena.h / 2 ? { x: Math.round(p.x), arriba: Math.round(p.y) } : { x: Math.round(p.x), abajo: Math.round(tamEscena.h - p.y - hMesa) };
  const tomarMesa = (e: EventoPuntero<HTMLDivElement>) => {
    tragarClic.current = false;
    if (e.button !== 0 || !cajaMesa) return;
    agarre.current = { px: e.clientX, py: e.clientY, x: cajaMesa.x, y: cajaMesa.y, moviendo: false };
  };
  const moverMesa = (e: EventoPuntero<HTMLDivElement>) => {
    const a = agarre.current;
    if (!a) return;
    const dx = e.clientX - a.px;
    const dy = e.clientY - a.py;
    // Recién pasado el umbral se captura el puntero y se bloquea la selección de texto.
    if (!a.moviendo) {
      if (Math.hypot(dx, dy) < UMBRAL_ARRASTRE) return;
      a.moviendo = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      document.body.style.userSelect = "none";
      window.getSelection()?.removeAllRanges();
    }
    setArrastre(encajar({ x: a.x + dx, y: a.y + dy }));
  };
  const soltarMesa = (e: EventoPuntero<HTMLDivElement>) => {
    const a = agarre.current;
    agarre.current = null;
    if (!a) return;
    // El recorrido total decide: desde UMBRAL_ARRASTRE px es arrastre, no clic.
    if (a.moviendo || Math.hypot(e.clientX - a.px, e.clientY - a.py) >= UMBRAL_ARRASTRE) tragarClic.current = true;
    if (!a.moviendo) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    document.body.style.userSelect = "";
    guardarMesa(aLugar(encajar({ x: a.x + e.clientX - a.px, y: a.y + e.clientY - a.py })));
    setArrastre(null);
  };
  const clicMesa = (e: EventoRaton) => {
    if (!tragarClic.current) return;
    tragarClic.current = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const teclaMesa = (e: EventoTecla) => {
    const paso = e.shiftKey ? 48 : 16;
    const d = { ArrowLeft: [-paso, 0], ArrowRight: [paso, 0], ArrowUp: [0, -paso], ArrowDown: [0, paso] }[e.key];
    if (!d || !cajaMesa) return;
    e.preventDefault();
    guardarMesa(aLugar(encajar({ x: cajaMesa.x + d[0], y: cajaMesa.y + d[1] })));
  };

  const capa = (aPantalla: (x: number, y: number) => [number, number], tam: { w: number; h: number }) => (
    <CapaAgentes rev={rev} linea={linea} t={r.t} ex={ex} aPantalla={aPantalla} tam={tam} elegida={elegida} alElegir={setElegida}
      mesa={cajaMesa} alBajoMesa={setBajoMesa} />
  );
  // Mientras se arrastra la mesa no hay animación de layout (seguiría al puntero con retraso).
  const transicion = arrastre || movimientoReducido() ? { duration: 0 } : { duration: DUR.largo, ease: EASE.enfasis };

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
            Revisión de coordinación <PildoraRevision estado={rev.estado} />
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-texto-2">
            <span>Revisó <span className="text-texto">{rev.plano}</span>{vPlano && <span className="font-mono text-texto"> v{vPlano}</span>}</span>
            <span aria-hidden>·</span>
            <span>
              contra {normas.length === 0 ? <span className="text-aviso" title="Sin normas cargadas, las observaciones no pueden citar un artículo">ninguna norma cargada</span> : normas.map((n, i) => (
                <span key={n.nombre}>{i > 0 && ", "}<span className="text-texto">{n.nombre}</span>{n.version != null && <span className="font-mono"> v{n.version}</span>}{n.posterior && <span className="text-aviso" title="Esta versión se subió después de la revisión: la revisión usó una anterior"> (posterior)</span>}</span>
              ))}
            </span>
            <span aria-hidden>·</span>
            <span>{autorVisible(rev.creado_por, proyecto?.documentos)}{rev.iniciado_en && <>, {hace(rev.iniciado_en)}</>}</span>
            {vivo && <>
              <span aria-hidden>·</span>
              <span>Vuelta {rev.ronda} de {rev.max_rondas}</span>
              <span aria-hidden>·</span>
              <span className="font-mono" title="Tokens usados de este presupuesto de revisión">{numero(rev.tokens)} / {numero(rev.max_tokens)} tokens</span>
            </>}
            {vivo && rev.vence_en && <Cuenta hasta={rev.vence_en} />}
            {ejemplo && <span className="text-texto-3">· revisión y plano de ejemplo</span>}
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
            <a className={boton.primario} href={enlaceIfc} download title="Modelo IFC con las observaciones, para abrir en Revit o Navisworks">Descargar IFC</a>
          ))}
        </div>
      </div>

      {/* El informe se arma mientras los agentes trabajan: las cifras suben con la reproducción */}
      <Cifras ahora={ahora} alReproducir={() => verComoLlegaron()} jugando={r.jugando} alVerInterferencia={(id) => {
        setElegida(id);
        escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" });
      }} />
      <Conclusion ahora={ahora} rev={rev} alVer={(id) => {
        setElegida(id);
        escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" });
      }} />

      <h2 className="rotulo pt-2">Evidencia · plano y mesa de especialistas</h2>
      <div className="-mt-2 grid border border-borde bg-superficie lg:h-[max(520px,calc(100vh-300px))] lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* isolate: lo que flota sobre la escena nunca pasa por encima de la barra de navegación */}
        <div ref={escena} className="lienzo relative isolate min-h-120 overflow-hidden">
          {con3d && grande === "modelo" && (
            <div className="absolute inset-0">
              <VisorIfc key={enlaceIfc} url={enlaceIfc} plano={rev.plano} alto="h-full"
                observaciones={filtro && filtro !== "orquestador" ? rev.observaciones.filter((o) => o.rol === filtro) : rev.observaciones}
                seleccion={elegida} onSeleccion={setElegida} />
            </div>
          )}
          {/* El plano: grande, o chico abajo a la derecha cuando la mesa está en grande */}
          {conPlano && (
            <motion.div layout transition={transicion}
              className={cx("absolute", grande === "plano" ? "inset-0" : grande === "modelo" ? "hidden" : "bottom-3 right-3 z-20 h-52 w-80 border border-borde-fuerte")}>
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
                reserva={grande === "plano" ? RESERVA_MESA : undefined}
              />
            </motion.div>
          )}
          {/* La mesa: chica arriba a la izquierda, o en grande */}
          <motion.div ref={mesaRef} layout={!arrastre} transition={transicion}
            data-sobre-lienzo={flotante || undefined}
            style={cajaMesa ? { left: cajaMesa.x, top: cajaMesa.y } : undefined}
            className={cx("absolute z-10 flex flex-col border-borde-fuerte bg-lienzo", grande === "modelo" ? "hidden" : !conPlano ? "inset-0 border-0 p-6" : grande === "mesa" ? "inset-0 border-0 px-6 pt-6 pb-58" : cx("border transition-opacity duration-(--dur-corto) motion-reduce:transition-none", mesaPlegada ? "w-max max-w-[min(28rem,calc(100%-1rem))]" : "h-64 w-76", !cajaMesa && "bottom-11 left-12", bajoMesa.activo && !arrastre && "opacity-35 hover:opacity-100"))}>
            {flotante && (
              <div className={cx("flex touch-none select-none items-center whitespace-nowrap", !mesaPlegada && "border-b border-borde", arrastre ? "cursor-grabbing" : "cursor-grab")}
                onPointerDown={tomarMesa} onPointerMove={moverMesa} onPointerUp={soltarMesa} onPointerCancel={soltarMesa} onClickCapture={clicMesa}>
                <button type="button" onKeyDown={teclaMesa} title="Arrastra para mover la mesa (o usa las flechas)" aria-label="Mover la mesa con las flechas"
                  className="grid h-7 w-5 shrink-0 cursor-[inherit] place-items-center pl-1.5 text-texto-3 hover:text-texto">
                  <svg viewBox="0 0 6 10" className="h-2.5 w-1.5" fill="currentColor" aria-hidden>
                    <circle cx="1" cy="1" r="0.9" /><circle cx="5" cy="1" r="0.9" /><circle cx="1" cy="5" r="0.9" /><circle cx="5" cy="5" r="0.9" /><circle cx="1" cy="9" r="0.9" /><circle cx="5" cy="9" r="0.9" />
                  </svg>
                </button>
                <button type="button" onClick={() => setMesaPlegada((v) => !v)} aria-expanded={!mesaPlegada}
                  title={bajoMesa.pines > 0 ? `Mesa · quién habla con quién · ${bajoMesa.pines} ${bajoMesa.pines === 1 ? "pin" : "pines"} debajo` : undefined}
                  className="rotulo flex min-w-0 flex-1 cursor-[inherit] items-center gap-2 whitespace-nowrap px-2 py-1.5 text-left hover:text-texto-2">
                  <svg viewBox="0 0 10 10" className={cx("size-2.5 shrink-0 transition-transform duration-(--dur-corto) motion-reduce:transition-none", mesaPlegada && "-rotate-90")} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 3.5 3 3 3-3" /></svg>
                  <span className="min-w-0 truncate">Mesa · quién habla con quién</span>
                  {bajoMesa.pines > 0 && <span className="shrink-0 normal-case tracking-normal text-aviso">· {bajoMesa.pines} {bajoMesa.pines === 1 ? "pin" : "pines"} debajo</span>}
                </button>
                <button type="button" onClick={() => setGrande("mesa")} title="Ver la mesa en grande" aria-label="Ver la mesa en grande"
                  className="grid size-7 place-items-center text-texto-3 hover:text-texto">
                  <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden><path d="M7 1.5h3.5V5M5 10.5H1.5V7M10.5 1.5 7 5M1.5 10.5 5 7" /></svg>
                </button>
              </div>
            )}
            <div className={cx("min-h-0 flex-1", (grande === "mesa" || !conPlano) && "mx-auto w-full max-w-3xl", flotante && mesaPlegada && "hidden")}>
              <Mesa rev={rev} linea={linea} t={r.t} pulso={r.pulso} filtro={filtro} alFiltrar={setFiltro}
                alContexto={(rol, x, y) => {
                  const b = escena.current?.getBoundingClientRect();
                  if (b) setCtx({ rol, x: Math.min(b.width - 330, Math.max(8, x - b.left + 10)), y: Math.min(b.height - 330, Math.max(8, y - b.top - 10)) });
                }} />
            </div>
          </motion.div>
          {!conPlano && grande === "plano" && !con3d && <p className="absolute bottom-3 left-3 z-20 text-meta text-texto-3">Cargando el plano…</p>}
          {/* Qué va en grande: el plano (como en CAD) o la mesa de agentes */}
          <div className="absolute right-3 top-3 z-30 flex border border-borde-fuerte bg-lienzo" role="group" aria-label="Qué ver en grande" data-sobre-lienzo>
            {((con3d ? (MODELO_3D_PRINCIPAL ? ["modelo", "plano", "mesa"] : ["plano", "mesa", "modelo"]) : ["plano", "mesa"]) as ("plano" | "modelo" | "mesa")[]).map((v) => (
              <button key={v} type="button" aria-pressed={grande === v} onClick={() => setGrande(v)} disabled={v === "plano" && !conPlano}
                title={v === "plano" && !conPlano ? "El plano de esta revisión no está disponible" : undefined}
                className={cx("rotulo px-3 py-1.5 disabled:opacity-40", grande === v ? "bg-acento-fondo text-acento" : "hover:text-texto")}>
                {v === "modelo" ? <>Modelo 3D{!MODELO_3D_PRINCIPAL && <span className="text-texto-3"> · beta</span>}</> : v === "plano" ? "Plano 2D" : "Mesa de especialistas"}
              </button>
            ))}
          </div>
          {/* Llamado claro a reproducir cuando la escena está quieta al final */}
          {!r.jugando && r.t >= linea.dur - 0.01 && !vivo && grande !== "modelo" && (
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
                {v === "hilo" ? `Registro · ${linea.pasos.filter((p) => p.t <= r.t).length}` : `Observaciones · ${visibles.length}`}
              </button>
            ))}
          </div>
          {auditoria && <details key={auditoria.fecha} open className="max-h-40 overflow-auto border-b border-borde p-3 text-meta">
            <summary className="cursor-pointer font-medium">Coordinador · revisión CAD</summary>
            {rev.auditoriaCAD?.slice().reverse().map((a,i)=><p key={i} className="mt-2">{a.hallazgo} · {a.informe} {a.cambios?.map(c=>c.antes.join(" / ")+" → "+c.despues.join(" / ")+" m").join(", ")}</p>)}
          </details>}
          {pestana==="observaciones" && rev.observaciones.some(o=>o.categoria3d) && (
            <input type="search" value={busqueda} onChange={e=>setBusqueda(e.target.value)} className="w-full border-b border-borde bg-superficie px-3 py-2 text-meta" aria-label="Buscar hallazgos" placeholder="Buscar por capa, regla, nivel o GUID"/>
          )}
          {filtro && (
            <div className="flex items-center justify-between border-b border-borde px-3 py-1.5 text-meta text-texto-2">
              <span className="flex items-center gap-2"><span className="size-2" style={{ background: TINTA[filtro] }} aria-hidden />Solo {NOMBRE[filtro]}</span>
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
                    pid={pid} alConsultar={alDecidir} alDecidir={() => pedirDecision(o.id)} alVerDecision={() => verTraza(o.id)} />
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>

      <div title="Tiempo comprimido: cada mensaje ocupa lo mismo, en el orden real. Espacio reproduce o pausa · flechas avanzan de mensaje en mensaje · clic en un mensaje para ir a ese momento.">
        <LineaTiempo linea={linea} r={{ ...r, jugar: reproducir }} vivo={vivo} />
      </div>

      {!ejemplo && !vivo && <MaterialPlano ruta={"/agentes/revisiones/" + rid + "/material"} titulo="Texto del plano preparado para cada especialista en esta revisión" />}

      <InformeDetalle ahora={ahora} rev={rev} linea={linea} t={r.t} alVer={verComoLlegaron} pid={pid} abierta={traza} setAbierta={(id) => { setTraza(id); if (id) setElegidaSolo(id); }}
        plano={`${rev.plano}${vPlano ? ` v${vPlano}` : ""}`} ejemplo={ejemplo} alDecidir={alDecidir} pedido={pedido} alAtender={atenderPedido}
        alIr={(t) => { escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" }); r.pausar(); r.ir(t); }} />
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

/**
 * Quién inició la revisión, sin mostrar su correo en pantalla: el nombre con que aparece en los
 * planos del proyecto si calza, o la parte del correo antes de la arroba.
 */
function autorVisible(creadoPor: string | null, documentos: Documento[] | undefined): string {
  if (!creadoPor) return "Muzubi";
  const usuario = documentos?.map((d) => d.ultima_version.subido_por).find((u) => u.id === creadoPor || u.nombre === creadoPor);
  if (usuario) return usuario.nombre;
  return creadoPor.includes("@") ? creadoPor.split("@")[0] : creadoPor;
}
