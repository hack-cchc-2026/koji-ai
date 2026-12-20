"use client";

import { AnimatePresence, motion } from "motion/react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createPortal } from "react-dom";
import { Fragment, type KeyboardEvent as EventoTecla, type MouseEvent as EventoRaton, type PointerEvent as EventoPuntero, useCallback, useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { detenerRevision, enCurso, ROLES, urlIfc } from "@/api/agentes";
import type { Autor, Revision, Rol } from "@/api/agentes-tipos";
import type { Documento, PlanoExtraccion } from "@/api/archivos-tipos";
import { useContextos, useRevision } from "@/hooks/use-agentes";
import { useExtraccion, useProyecto } from "@/hooks/use-archivos";
import { hace, numero } from "@/lib/formato";
import { DUR, EASE, movimientoReducido } from "@/lib/movimiento";
import { interferenciasAResolver } from "@/lib/correccion-propuesta";
import { PLANO_EJEMPLO, REVISION_EJEMPLO } from "@/lib/revision-ejemplo";
import { colorAci, LienzoCad } from "@/components/archivos/lienzo-cad";
import { Migas } from "@/components/archivos/migas";
import { unidadesReales } from "@/components/archivos/panel-agente";
import { boton, cx, FilasEsqueleto, MensajeError } from "@/components/ui";
import { PildoraRevision } from "./estado";
import type { Caja } from "./colocar-rotulos";
import { type BajoMesa, CapaAgentes, Hilo, LineaTiempo, Mesa, TarjetaContexto, TINTA, useReproduccion } from "./mesa-revision";
import { FranjaCiclo, type PasoCiclo, pasosCiclo } from "./ciclo";
import { VistaV2 } from "./correccion";
import { IndicadorScroll } from "@/components/indicador-scroll";
import { HojaDecision } from "./decision";
import { Conclusion, InformeDetalle } from "./informe";
import { ChipsLectura, TextoLectura } from "./lectura";
import { BarraFiltros, chipFiltro, filtrando, filtrarObservaciones, type FiltroObs, SIN_FILTRO, TarjetaObservacion } from "./observaciones";
import { capasDeRol, NOMBRE_ESPECIALIDAD } from "./disciplinas";
import { IconoEspecialidad } from "./icono-especialidad";
import { conObs, leerEnlace } from "./enlace-revision";
import { activos, armarLinea, hastaAhora, llegada, ORDEN_GRAVEDAD, ubicarObs } from "./reproduccion";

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
  // Mientras llega el código del visor (three + web-ifc), el panel dice qué pasa.
  loading: () => (
    <div role="status" className="lienzo grid h-120 place-items-center">
      <p className="rotulo text-texto-2">Cargando visor 3D…</p>
    </div>
  ),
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

/**
 * Marca, en la tarjeta de una observación, si tiene pin en el modelo 3D (un cubo pequeño) o, al
 * elegirla, que no tiene ubicación en el modelo. Se dibuja junto a su ID, dentro de la tarjeta.
 */
function MarcaModelo({ id, conPin, activa }: { id: string; conPin: boolean; activa: boolean }) {
  const destino = useSyncExternalStore(
    nada,
    () => document.getElementById(`obs-${id}`)?.querySelector<HTMLElement>(":scope > button > span > span:first-child") ?? null,
    () => null,
  );
  if (!destino || (!conPin && !activa)) return null;
  return createPortal(
    conPin ? (
      <span className="inline-flex items-center text-texto-2" title="Tiene pin en el modelo 3D">
        <svg viewBox="0 0 12 12" className="size-3" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" aria-hidden>
          <path d="M6 1.25 10.5 3.6v4.8L6 10.75 1.5 8.4V3.6zM1.5 3.6 6 6l4.5-2.4M6 6v4.75" />
        </svg>
        <span className="sr-only">, con pin en el modelo 3D</span>
      </span>
    ) : (
      <span className="text-meta text-texto-3">· sin ubicación en el modelo 3D</span>
    ),
    destino,
  );
}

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
  // Enlace directo (?obs=…&vista=…): se lee una sola vez, al abrir. Un id que no existe no hace nada.
  const params = useSearchParams();
  const router = useRouter();
  const ruta = usePathname();
  const [enlace] = useState(() => leerEnlace(params, { ids: rev.observaciones.map((o) => o.id), con3d, conPlano: !!ex }));
  // Qué va en grande: el plano (con la mesa flotante encima) o el modelo 3D. La mesa ya no tiene
  // vista propia: un enlace antiguo con ?vista=mesa abre el plano.
  const [grande, setGrande] = useState<"plano" | "modelo">(enlace.vista === "modelo" ? "modelo" : enlace.vista ? "plano" : con3d && MODELO_3D_PRINCIPAL ? "modelo" : "plano");
  // Con el plano en grande, la mesa chica se puede plegar a su barra para despejar el plano.
  // Parte plegada para no tapar el plano; se abre sola al reproducir.
  const [mesaPlegada, setMesaPlegada] = useState(true);
  /** La pastilla "Reproducir" del lienzo se va tras la primera reproducción (solo en esta sesión). */
  const [yaReprodujo, setYaReprodujo] = useState(false);
  if (r.jugando && !yaReprodujo) setYaReprodujo(true); // también si se reprodujo desde la barra o el teclado
  // Terminada, lo primero son las observaciones (el entregable); en vivo, la conversación.
  const [pestana, setPestana] = useState<"hilo" | "observaciones">(vivo && !enlace.obs ? "hilo" : "observaciones");
  // Qué traza está abierta en la tabla. La primera grave parte abierta: así se entiende sin explicarla.
  const [traza, setTraza] = useState<string | null>(() => enlace.obs ?? rev.observaciones.find((o) => o.severidad === "alta")?.id ?? rev.observaciones[0]?.id ?? null);
  const [filtro, setFiltro] = useState<Autor | null>(null);
  const [elegida, setElegidaSolo] = useState<string | null>(enlace.obs);
  // Las observaciones se ven una sola vez: en la lista junto al plano (principal) o, como vista
  // alternativa, en la tabla con su trazabilidad, en el mismo marco.
  const [vista, setVista] = useState<"lista" | "tabla">("lista");
  // El panel de decisión (a la derecha, no tapa el plano). Al cerrarse, el foco vuelve a quien lo abrió.
  const [decidiendo, setDecidiendo] = useState<string | null>(null);
  const abridor = useRef<HTMLElement | null>(null);
  const abrirDecision = (id: string, desde?: HTMLElement | null) => {
    abridor.current = desde ?? (document.activeElement as HTMLElement | null);
    setElegida(id);
    setDecidiendo(id);
  };
  const cerrarDecision = () => {
    setDecidiendo(null);
    const el = abridor.current;
    requestAnimationFrame(() => el?.isConnected && el.focus({ preventScroll: true }));
  };
  // "Qué leyó cada especialista": el texto ocupa la columna de la lista; al cerrarlo, el foco vuelve al chip.
  const [lectura, setLectura] = useState<Rol | null>(null);
  // El desplegable que la contiene parte plegado: no compite con los filtros de la lista.
  const [verLectura, setVerLectura] = useState(false);
  const chipLectura = useRef<HTMLElement | null>(null);
  const cerrarLectura = () => {
    setLectura(null);
    const el = chipLectura.current;
    requestAnimationFrame(() => el?.isConnected && el.focus({ preventScroll: true }));
  };
  // Una sola selección: elegir en la lista, en el plano, en el 3D o en la tabla abre la misma
  // observación en todas partes (su tarjeta, su pin y su traza), sin mover la página.
  const setElegida = (id: string | null) => {
    setElegidaSolo(id);
    // La URL sigue a la elección (sin recargar ni sumar historial): así el enlace se puede copiar.
    if (id !== elegida) router.replace(`${ruta}${conObs(window.location.search, id)}`, { scroll: false });
    if (id) {
      setTraza(id);
      setPestana("observaciones");
    }
  };
  const [ctx, setCtx] = useState<{ rol: Rol; x: number; y: number; alto: number } | null>(null);
  const escena = useRef<HTMLDivElement>(null);
  const { data: contextos } = useContextos(ejemplo ? null : pid);
  const gris = useCallback(() => ({ id: "base", color: "var(--color-texto-3)" }), []);
  // Mientras un especialista trabaja, sus capas se prenden en su color sobre el gris. Solo cambia
  // cuando cambia quién está activo (no en cada cuadro), así el plano no se redibuja de más.
  const claveActivos = activos(ROLES, r.t, linea, rev).join(",");
  const resaltes = useMemo(
    () => (ex && claveActivos ? (claveActivos.split(",") as Rol[]).map((rol) => ({ capas: capasDeRol(ex, rol), color: TINTA[rol] })) : undefined),
    [ex, claveActivos],
  );

  // Esc cierra lo último que se abrió: el texto de un especialista, la tarjeta de contexto o la observación elegida.
  // (El panel de decisión atiende su propio Esc antes que la página.)
  const alEscape = useEffectEvent(() => {
    if (lectura) return cerrarLectura();
    setCtx(null);
    setElegida(null);
  });
  const decidiendoAbierto = useEffectEvent(() => !!decidiendo);
  // Atajos: espacio reproduce o pausa; flechas avanzan de mensaje en mensaje.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      // Esc también desde un botón con foco (p. ej. un pin), salvo en campos y en diálogos (el panel de decisión tiene el suyo).
      if (e.key === "Escape" && !decidiendoAbierto() && !(e.target as HTMLElement).closest("input, textarea, select, [role=dialog]")) return alEscape();
      if ((e.target as HTMLElement).closest("input, textarea, select, button, a, [role=slider], [role=dialog]")) return;
      if (e.code === "Space") {
        e.preventDefault();
        if (r.jugando) r.pausar();
        else {
          setMesaPlegada(false);
          r.jugar();
        }
      }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [r]);

  // Filtros de la lista. La especialidad es la misma que se elige en la mesa (`filtro`): un solo filtro.
  const [filtros, setFiltros] = useState<Omit<FiltroObs, "rol">>(SIN_FILTRO);
  const filtroObs: FiltroObs = { ...filtros, rol: filtro };
  const cambiarFiltro = ({ rol, ...resto }: FiltroObs) => {
    setFiltros(resto);
    setFiltro(rol);
  };
  const idsVisibles = new Set(linea.pasos.filter(p=>p.m.tipo==="observacion" && p.t<=r.t).map(p=>p.obs?.id));
  const aparecidas = rev.observaciones.filter(o=>idsVisibles.has(o.id));
  // La lista lateral va ordenada por gravedad.
  const visibles = filtrarObservaciones(aparecidas, filtroObs).sort((a, b) => ORDEN_GRAVEDAD[a.severidad] - ORDEN_GRAVEDAD[b.severidad]);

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
    if (grande === "modelo") setGrande("plano");
  };
  // ---- 3D: qué observaciones tienen pin en el modelo (las demás no tienen dónde ir) ----
  const en3d = con3d && grande === "modelo";
  const [pines3d, setPines3d] = useState<ReadonlySet<string> | null>(null);
  /** Elegir en la lista: con el 3D a la vista y pin en el modelo, la página deja el visor a la vista. */
  const elegirDesdeLista = (id: string | null) => {
    setElegida(id);
    if (!id || !en3d || !pines3d?.has(id)) return;
    requestAnimationFrame(() => {
      // El visor con su reproductor (la columna entera), no solo el visor.
      const b = escena.current?.parentElement?.getBoundingClientRect();
      if (!b) return;
      // Bajo la barra de navegación; si el visor es más alto que la ventana, que se vea su parte de arriba.
      const arriba = 72;
      const dy = b.top < arriba ? b.top - arriba : b.bottom > window.innerHeight ? Math.min(b.bottom - window.innerHeight + 16, b.top - arriba) : 0;
      if (Math.abs(dy) > 1) window.scrollBy({ top: dy, behavior: movimientoReducido() ? "auto" : "smooth" });
    });
  };
  const reproducir = () => {
    setYaReprodujo(true);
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
      if (paso) r.ir(llegada(linea, linea.pasos.indexOf(paso)));
      return;
    }
    r.ir(0);
    setMesaPlegada(false);
    salirDelModelo();
    requestAnimationFrame(() => r.jugar());
  };

  // Con un enlace directo, la página baja una sola vez hasta la escena (el plano ya parte posado).
  const bajado = useRef(false);
  useEffect(() => {
    if (bajado.current || (!enlace.obs && !enlace.vista)) return;
    const id = requestAnimationFrame(() => {
      bajado.current = true;
      escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" });
    });
    return () => cancelAnimationFrame(id);
  }, [enlace]);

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

  // ---- Encuadre del plano: al elegir una observación (si su pin no está a la vista) y al llegar al final ----
  const [foco, setFoco] = useState<{ n: number; punto?: [number, number]; evitar?: () => DOMRect | null | undefined } | null>(null);
  const pedirFoco = useEffectEvent((punto?: [number, number]) =>
    setFoco((f) => ({ n: (f?.n ?? 0) + 1, punto, evitar: () => (flotante && !mesaPlegada ? mesaRef.current?.getBoundingClientRect() : null) })));
  useEffect(() => {
    if (!elegida) return;
    const u = ubicarObs(rev.observaciones.find((o) => o.id === elegida), ex);
    if (u) pedirFoco([u.x, u.y]);
  }, [elegida, rev.observaciones, ex]);
  const alFinal = !vivo && r.t >= linea.dur - 0.01;
  const finalPrevio = useRef(alFinal);
  useEffect(() => {
    if (alFinal && !finalPrevio.current) pedirFoco();
    finalPrevio.current = alFinal;
  }, [alFinal]);
  // La rueda sobre la escena (plano, mesa, controles) nunca desplaza la página; el lienzo la usa para el zoom.
  useEffect(() => {
    const el = escena.current;
    if (!el) return;
    const rueda = (e: WheelEvent) => {
      for (let n = e.target as Element | null; n && n !== el; n = n.parentElement) {
        if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return;
      }
      e.preventDefault();
    };
    el.addEventListener("wheel", rueda, { passive: false });
    return () => el.removeEventListener("wheel", rueda);
  }, []);

  const capa = (aPantalla: (x: number, y: number) => [number, number], tam: { w: number; h: number }) => (
    <CapaAgentes rev={rev} linea={linea} t={r.t} ex={ex} aPantalla={aPantalla} tam={tam} elegida={elegida} alElegir={setElegida}
      mesa={cajaMesa} alBajoMesa={setBajoMesa} />
  );
  // Mientras se arrastra la mesa no hay animación de layout (seguiría al puntero con retraso).
  const transicion = arrastre || movimientoReducido() ? { duration: 0 } : { duration: DUR.largo, ease: EASE.enfasis };

  // ---- El ciclo: leyó → midió → discutieron → decidiste → verificó en v2 ----
  const lateral = useRef<HTMLElement>(null);
  const nombrePlano = `${rev.plano}${vPlano ? ` v${vPlano}` : ""}`;
  const conLectura = !ejemplo && !vivo;
  const obsDecidiendo = decidiendo ? rev.observaciones.find((o) => o.id === decidiendo) : undefined;
  // Una versión del plano subida después de la revisión: ahí se verifican las decisiones.
  const v2 = docPlano && docPlano.ultima_version.id !== rev.version_id ? { numero: docPlano.ultima_version.numero } : null;
  const siguiente = (vPlano ?? 1) + 1;
  const hrefPlano = docPlano ? `/proyectos/${pid}/documentos/${docPlano.id}` : undefined;
  /** Lleva a la evidencia de un paso y la marca un segundo. */
  const marcar = (el: () => HTMLElement | null | undefined) => requestAnimationFrame(() => {
    const e = el();
    if (!e) return;
    e.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" });
    e.dataset.marcado = "";
    setTimeout(() => delete e.dataset.marcado, 1000);
  });
  const enLista = (p?: typeof pestana) => {
    setVista("lista");
    if (p) setPestana(p);
    setLectura(null);
  };
  /** Elige una observación y lleva la vista al plano, junto a la lista. */
  const verEnPlano = (id?: string) => {
    enLista("observaciones");
    if (id) setElegida(id);
    marcar(() => escena.current);
  };
  const irAlMomento = (t: number) => {
    r.pausar();
    r.ir(t);
  };
  const datos = pasosCiclo({ rev, ex, v2, siguiente });
  const medidas = rev.observaciones
    .filter((o) => (o.categoria3d ? o.categoria3d === "Conflictos 3D" && (o.elementos?.length ?? 0) >= 2 : o.respuestas.some((x) => x.postura === "interferencia")))
    .sort((a, b) => ORDEN_GRAVEDAD[a.severidad] - ORDEN_GRAVEDAD[b.severidad]);
  const acciones: Pick<PasoCiclo, "ir" | "href" | "extra">[] = [
    conLectura
      ? { ir: () => { enLista("observaciones"); setVerLectura(true); marcar(() => document.getElementById("lectura-especialistas")); } }
      : hrefPlano ? { href: hrefPlano } : { ir: () => verEnPlano() },
    { ir: () => { if (conPlano) setGrande("plano"); verEnPlano(medidas[0]?.id); } },
    { ir: () => { enLista("hilo"); marcar(() => lateral.current); } },
    { ir: () => { enLista("observaciones"); marcar(() => lateral.current); } },
    { ...(hrefPlano ? { href: `${hrefPlano}?vista=revisiones` } : {}), extra: datos.vivo ? undefined : <VistaV2 ids={interferenciasAResolver(rev)} /> },
  ];
  const pasos: PasoCiclo[] = datos.pasos.map((p, i) => ({ ...p, ...acciones[i] }));
  const proxima = rev.observaciones.filter((o) => !o.decision).sort((a, b) => ORDEN_GRAVEDAD[a.severidad] - ORDEN_GRAVEDAD[b.severidad])[0];
  const accionTexto = "text-meta font-medium text-acento hover:underline";
  const llamado = datos.vivo ? (
    <p className="text-meta text-texto-2">Los especialistas están revisando: podrás decidir cuando terminen.</p>
  ) : proxima ? (
    <button type="button" className={accionTexto} onClick={(e) => abrirDecision(proxima.id, e.currentTarget)}>
      Decide {datos.pendientes} {datos.pendientes === 1 ? "observación" : "observaciones"} para cerrar el ciclo →
    </button>
  ) : datos.total === 0 ? (
    <p className="text-meta text-texto-2">Sin observaciones: no hay nada que decidir.</p>
  ) : hrefPlano ? (
    <Link href={hrefPlano} className={accionTexto}>{v2 ? `Verifica las decisiones en la v${v2.numero} del plano →` : `Sube la versión ${siguiente} del plano para verificar las decisiones →`}</Link>
  ) : (
    <p className="text-meta text-texto-2">Todas decididas. Falta verificarlas en la versión {siguiente} del plano.</p>
  );

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-6 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <Migas
            items={[
              { texto: "Proyectos", href: "/" },
              { rotulo: "Proy.", texto: proyecto?.nombre ?? "…", href: `/proyectos/${pid}` },
              ...(docPlano ? [{ rotulo: "Plano", texto: `${docPlano.nombre}${vPlano ? ` v${vPlano}` : ""}`, href: `/proyectos/${pid}/documentos/${docPlano.id}?vista=revisiones` }] : []),
              // La revisión se nombra por su fecha: no es la lectura del plano (esa vive en "Plano").
              { rotulo: "Rev.", texto: rev.iniciado_en ? new Date(rev.iniciado_en).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" }) : ejemplo ? "Ejemplo" : `#${rev.id.slice(0, 6)}` },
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
            <a className={boton.primario} href={enlaceIfc} download title={rev.modelo3d ? "Modelo 3D con los cambios aplicables de esta revisión" : "Plano con observaciones y referencias CAD"}>
              {rev.modelo3d ? "Descargar IFC 3D de la revisión" : "Descargar IFC del plano"}
            </a>
          ))}
        </div>
      </div>

      <FranjaCiclo pasos={pasos} llamado={llamado} />

      <Conclusion ahora={ahora} rev={rev} alVer={(id) => verEnPlano(id)} />

      <section className="space-y-3" aria-labelledby="evidencia">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="evidencia" className="rotulo">Hallazgos sobre el plano · {vista === "lista" ? "plano, mesa y observaciones" : "observaciones y su trazabilidad"}</h2>
          <div className="flex border border-borde-fuerte" role="group" aria-label="Cómo ver las observaciones">
            {(["lista", "tabla"] as const).map((v) => (
              <button key={v} type="button" aria-pressed={vista === v} onClick={() => setVista(v)}
                className={cx("px-3 py-1.5 text-meta", vista === v ? "bg-superficie-2 text-texto" : "text-texto-2 hover:text-texto")}>
                {v === "lista" ? "Planta" : "Planilla"}
              </button>
            ))}
          </div>
        </div>
        {/* La tabla reemplaza al plano y la lista en el mismo marco. El plano solo se esconde (no se
            desmonta): la reproducción, la mesa y el encuadre siguen donde estaban al volver. */}
        <div className={cx("space-y-3", vista === "tabla" && "hidden")}>
      <div className="grid w-full min-w-0 max-w-full grid-cols-1 border border-borde bg-superficie lg:h-[max(520px,calc(100vh-300px))] lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* La escena y, pegado bajo ella, el reproductor: se ven juntos. Si el panel es más alto que la
            ventana, el reproductor queda fijo al borde inferior mientras la escena está a la vista. */}
        <div className="flex min-h-0 w-full min-w-0 max-w-full flex-col">
        {/* isolate: lo que flota sobre la escena nunca pasa por encima de la barra de navegación */}
        <div ref={escena} className="lienzo relative isolate h-[60vh] min-h-105 w-full min-w-0 flex-1 overflow-hidden data-marcado:outline-2 data-marcado:-outline-offset-2 data-marcado:outline-acento lg:h-auto lg:min-h-0">
          {con3d && grande === "modelo" && (
            <div className="absolute inset-0">
              <VisorIfc key={enlaceIfc} url={enlaceIfc} plano={rev.plano} alto="h-full"
                observaciones={filtro && filtro !== "orquestador" ? rev.observaciones.filter((o) => o.rol === filtro) : rev.observaciones}
                todas={rev.observaciones} alPines={setPines3d}
                seleccion={elegida} onSeleccion={setElegida} rev={rev} alDecidir={abrirDecision} />
            </div>
          )}
          {/* El plano, en grande (con el 3D a la vista, solo se esconde: no pierde el encuadre) */}
          {conPlano && (
            <div className={cx("absolute inset-0", grande === "modelo" && "hidden")}>
              <LienzoCad
                entidades={ex.entidades}
                capas={ex.capas.map((c) => ({ nombre: c.nombre, color: colorAci(c.color), entidades: c.entidades }))}
                estiloDe={gris}
                recintos={ex.recintos}
                unidades={unidadesReales(ex)}
                titulo="Plano · gris base · en color, las capas de quien trabaja"
                capasAbiertas={false}
                alto="h-full border-0"
                mapaAbierto={false}
                capa={capa}
                reserva={RESERVA_MESA}
                margen={24}
                foco={foco}
                resaltes={resaltes}
              />
            </div>
          )}
          {/* La mesa: chica y flotante sobre el plano (sin plano, ocupa la escena). Flotante va sobre todo lo del lienzo
              (selector de vista y "Reproducir la revisión"): lo que la persona movió nunca queda tapado.
              Solo la tarjeta de contexto, que se abre desde la mesa, va por encima. */}
          <motion.div ref={mesaRef} layout={!arrastre} transition={transicion}
            data-sobre-lienzo={flotante || undefined}
            style={cajaMesa ? { left: cajaMesa.x, top: cajaMesa.y } : undefined}
            className={cx("absolute flex flex-col border-borde-fuerte bg-lienzo", flotante ? "z-40" : "z-10", grande === "modelo" ? "hidden" : !conPlano ? "inset-0 border-0 p-6" : cx("border transition-opacity duration-(--dur-corto) motion-reduce:transition-none", mesaPlegada ? "w-max max-w-[min(28rem,calc(100%-1rem))]" : "h-64 w-76", !cajaMesa && "bottom-11 left-12", bajoMesa.activo && !arrastre && "opacity-35 hover:opacity-100"))}>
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
                  {/* Con el aviso de pines, el rótulo se acorta a "Mesa" para que la cabecera quepa en una línea
                      (el título completo queda en el title). */}
                  <span className="min-w-0 truncate">{bajoMesa.pines > 0 ? "Mesa" : "Mesa · quién habla con quién"}</span>
                  {bajoMesa.pines > 0 && <span className="shrink-0 normal-case tracking-normal text-aviso">· {bajoMesa.pines} {bajoMesa.pines === 1 ? "pin" : "pines"} debajo</span>}
                </button>
              </div>
            )}
            <div className={cx("min-h-0 flex-1", !conPlano && "mx-auto w-full max-w-3xl", flotante && mesaPlegada && "hidden")}>
              <Mesa rev={rev} linea={linea} t={r.t} pulso={r.pulso} filtro={filtro} alFiltrar={setFiltro}
                alContexto={(rol, x, y) => {
                  // El visor con su reproductor (la columna entera), no solo el visor.
      const b = escena.current?.parentElement?.getBoundingClientRect();
                  if (b) {
                    // Junto al ícono; con texto, sube lo necesario para crecer hasta ~60vh dentro de la escena
                    // (más allá, scroll). Sin texto, la tarjeta es corta y se queda junto al ícono.
                    const h = escena.current?.clientHeight ?? b.height;
                    const largo = !!contextos?.find((c) => c.rol === rol)?.contexto?.markdown;
                    const alto = largo ? Math.min(window.innerHeight * 0.6, h - 16) : 330;
                    const top = Math.max(8, Math.min(h - alto - 8, y - b.top - 10));
                    setCtx({ rol, x: Math.min(b.width - 330, Math.max(8, x - b.left + 10)), y: top, alto: h - top - 8 });
                  }
                }} />
            </div>
          </motion.div>
          {!conPlano && grande === "plano" && !con3d && <p className="absolute bottom-3 left-3 z-20 text-meta text-texto-3">Cargando el plano…</p>}
          {/* Qué va en grande: el plano (como en CAD) o, si hay, el modelo 3D */}
          {con3d && <div className="absolute right-3 top-3 z-30 flex border border-borde-fuerte bg-lienzo" role="group" aria-label="Qué ver en grande" data-sobre-lienzo>
            {((MODELO_3D_PRINCIPAL ? ["modelo", "plano"] : ["plano", "modelo"]) as ("plano" | "modelo")[]).map((v) => (
              <button key={v} type="button" aria-pressed={grande === v} onClick={() => setGrande(v)} disabled={v === "plano" && !conPlano}
                title={v === "plano" && !conPlano ? "El plano de esta revisión no está disponible" : undefined}
                className={cx("rotulo px-3 py-1.5 disabled:opacity-40", grande === v ? "bg-acento-fondo text-acento" : "hover:text-texto")}>
                {v === "modelo" ? <>Modelo 3D{!MODELO_3D_PRINCIPAL && <span className="text-texto-3"> · beta</span>}</> : "Plano 2D"}
              </button>
            ))}
          </div>}
          {/* Atajo compacto a reproducir: abajo a la izquierda, a la derecha de la mesa (no tapa pines del
              centro). Se va tras la primera reproducción de la sesión; después queda el ▶ de la barra. */}
          {!yaReprodujo && !r.jugando && r.t >= linea.dur - 0.01 && !vivo && grande !== "modelo" && (
            <button type="button" onClick={() => { r.ir(0); reproducir(); }} data-sobre-lienzo
              title={`Reproducir la revisión · ${Math.round(linea.dur / r.vel)} s a ${r.vel}×`}
              className="absolute bottom-11 left-90 z-30 flex h-7 items-center gap-2 border border-acento-borde bg-lienzo pl-1 pr-2.5 text-meta font-medium text-texto hover:bg-acento-fondo">
              <span className="grid size-5 place-items-center bg-acento text-sobre-claro" aria-hidden>
                <svg viewBox="0 0 10 10" className="size-2.5"><path d="M2 1v8l7-4z" fill="currentColor" /></svg>
              </span>
              Reproducir
            </button>
          )}
          <AnimatePresence>
            {ctx && (
              <TarjetaContexto key={ctx.rol} rol={ctx.rol} pid={pid} x={ctx.x} y={ctx.y} alto={ctx.alto}
                ctx={contextos?.find((c) => c.rol === ctx.rol)?.contexto} alCerrar={() => setCtx(null)} />
            )}
          </AnimatePresence>
        </div>
        <div className="sticky bottom-0 z-10" title="Tiempo comprimido: avanza de mensaje en mensaje, en el orden real, y la revisión completa dura entre 60 y 90 s a 1×. Espacio reproduce o pausa · flechas avanzan de mensaje en mensaje · Fin va al final · clic en un mensaje para ir a ese momento.">
          <LineaTiempo className="border-x-0 border-b-0 border-borde-fuerte" linea={linea} r={{ ...r, jugar: reproducir }} vivo={vivo} en3d={grande === "modelo"} />
        </div>
        </div>

        <aside ref={lateral} className="flex min-h-0 min-w-0 flex-col border-t border-borde data-marcado:outline-2 data-marcado:-outline-offset-2 data-marcado:outline-acento lg:border-l lg:border-t-0" aria-label="Registro y observaciones">
          <div className="flex border-b border-borde" role="tablist">
            {(["hilo", "observaciones"] as const).map((v) => (
              <button key={v} type="button" role="tab" aria-selected={pestana === v} onClick={() => setPestana(v)}
                className={cx("rotulo flex-1 border-b-2 px-4 py-3 text-left", pestana === v ? "border-acento text-texto" : "border-transparent text-texto-3 hover:text-texto-2")}>
                {v === "hilo" ? `Registro · ${linea.pasos.filter((p) => p.t <= r.t).length}` : `Observaciones · ${aparecidas.length}`}
              </button>
            ))}
          </div>
          {auditoria && <details key={auditoria.fecha} open className="max-h-40 overflow-auto border-b border-borde p-4 text-meta">
            <summary className="cursor-pointer font-medium">Coordinador · revisión CAD</summary>
            {rev.auditoriaCAD?.slice().reverse().map((a,i)=><p key={i} className="mt-2">{a.hallazgo} · {a.informe} {a.cambios?.map(c=>c.antes.join(" / ")+" → "+c.despues.join(" / ")+" m").join(", ")}</p>)}
          </details>}
          {pestana === "observaciones" && !lectura && (
            <BarraFiltros f={filtroObs} alCambiar={cambiarFiltro} roles={[...new Set(rev.observaciones.map((o) => o.rol))]} n={visibles.length} total={aparecidas.length}
              placeholder={rev.observaciones.some((o) => o.categoria3d) ? "Buscar por título, ID, recinto o GUID" : undefined} />
          )}
          {pestana === "observaciones" && conLectura && (
            <ChipsLectura roles={rev.agentes.map((a) => a.rol)} abierta={lectura} desplegado={verLectura || !!lectura}
              alDesplegar={(v) => { setVerLectura(v); if (!v) setLectura(null); }}
              alAbrir={(rol, desde) => { chipLectura.current = desde; setLectura(lectura === rol ? null : rol); }} />
          )}
          {pestana === "observaciones" && lectura ? (
            <TextoLectura rid={rid} rol={lectura} alCerrar={cerrarLectura} />
          ) : (<>
          {/* La especialidad es un solo filtro para el registro, la lista y la mesa: se ve y se quita desde cualquier pestaña. */}
          {pestana === "hilo" && filtro && (
            <div className="flex items-center gap-2 border-b border-borde px-4 py-2.5 text-meta text-texto-2" role="status">
              <span>Filtrado por:</span>
              <button type="button" className={chipFiltro(true)} onClick={() => setFiltro(null)} aria-label={`Quitar el filtro: ${NOMBRE_ESPECIALIDAD[filtro]}`} title="Quitar el filtro (también se quita en Observaciones)">
                <IconoEspecialidad esp={filtro} />
                {NOMBRE_ESPECIALIDAD[filtro]}
                <svg viewBox="0 0 10 10" className="size-2" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 2 6 6M8 2 2 8" /></svg>
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-auto">
            {pestana === "hilo" ? (
              <Hilo linea={linea} t={r.t} filtro={filtro} alIr={r.ir} />
            ) : visibles.length === 0 && aparecidas.length > 0 && filtrando(filtroObs) ? (
              <div className="space-y-2 px-4 py-8 text-center">
                <p className="text-cuerpo text-texto-2">Ninguna observación calza con estos filtros.</p>
                <button type="button" className="enlace text-meta font-medium" onClick={() => cambiarFiltro(SIN_FILTRO)}>Quitar los filtros</button>
              </div>
            ) : visibles.length === 0 ? (
              <p className="px-4 py-8 text-center text-cuerpo text-texto-2">{vivo ? "Los especialistas están revisando…" : "Todavía no hay observaciones en este momento de la revisión."}</p>
            ) : (
              <ul>
                {visibles.map((o) => (
                  <Fragment key={o.id}>
                    <TarjetaObservacion rev={rev} o={o} activa={elegida === o.id} t={r.t} linea={linea} alElegir={() => elegirDesdeLista(elegida === o.id ? null : o.id)}
                      pid={pid} alConsultar={alDecidir} alDecidir={(desde) => abrirDecision(o.id, desde)} plano={nombrePlano} alIr={irAlMomento}
                      // Con el 3D a la vista, lo que importa es si tiene pin en el modelo (lo marca MarcaModelo), no en el plano.
                      ubicada={ex && !en3d ? ubicarObs(o, ex) : undefined} />
                    {en3d && pines3d && <MarcaModelo id={o.id} conPin={pines3d.has(o.id)} activa={elegida === o.id} />}
                  </Fragment>
                ))}
              </ul>
            )}
            <IndicadorScroll />
          </div>
          </>)}
        </aside>
      </div>
        </div>

        {vista === "tabla" && (
          <InformeDetalle ahora={ahora} rev={rev} linea={linea} t={r.t} alVer={verEnPlano} pid={pid} abierta={traza} setAbierta={(id) => { setTraza(id); if (id) setElegidaSolo(id); }}
            plano={nombrePlano} alAbrirDecision={abrirDecision} alActualizar={alDecidir}
            enPlano={ex ? (o) => !!ubicarObs(o, ex) : undefined}
            alIr={(t) => { setVista("lista"); r.pausar(); r.ir(t); requestAnimationFrame(() => escena.current?.scrollIntoView({ block: "center", behavior: movimientoReducido() ? "auto" : "smooth" })); }} />
        )}
      </section>

      <AnimatePresence>
        {obsDecidiendo && (
          <HojaDecision key={obsDecidiendo.id} rev={rev} o={obsDecidiendo} ejemplo={ejemplo} alDecidir={alDecidir} alCerrar={cerrarDecision}
            alSiguiente={(id) => abrirDecision(id, abridor.current)}
            alVerMomento={linea.pasos.some((p) => p.obs?.id === obsDecidiendo.id && p.m.tipo === "observacion") ? () => verComoLlegaron(obsDecidiendo.id) : undefined} />
        )}
      </AnimatePresence>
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
