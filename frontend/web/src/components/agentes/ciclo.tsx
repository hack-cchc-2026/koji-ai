"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";

import type { Observacion, Revision } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";
import { enCurso } from "@/api/agentes";
import { numero } from "@/lib/formato";
import { DUR, EASE } from "@/lib/movimiento";
import { cx } from "@/components/ui";
import { ModoCorreccion } from "./generar-v2";
import { PrototipoV2 } from "./prototipo-v2";

/**
 * El ciclo de una revisión de coordinación, como pasos de obra: Leyó → Midió → Discutieron →
 * Decidiste → Próxima versión. Cada paso dice qué hizo Muzubi con cifras reales (si un dato no
 * existe, no se muestra cifra) y salta a su evidencia. Al bajar, queda fija en una línea bajo la
 * barra superior.
 */

/** "siguiente": lo que viene cuando todo lo anterior está hecho (no está hecho ni en curso). */
type EstadoPaso = "hecho" | "actual" | "pendiente" | "siguiente";

export interface PasoCiclo {
  verbo: string;
  /** Cifra corta (mono). Sin dato real, no hay cifra. */
  cifra?: string;
  /** La misma cifra en palabras, para el título y lectores de pantalla. */
  ayuda: string;
  estado: EstadoPaso;
  /** Salta a la evidencia del paso. */
  ir?: () => void;
  /** O lleva a otra pantalla. */
  href?: string;
  /** Algo más bajo el paso, solo en la franja completa (p. ej. la vista prototipo de la v2). */
  extra?: React.ReactNode;
  /** Solo en el paso 5: la versión del plano con la que Muzubi verificará las decisiones. */
  version?: { numero: number; subida: boolean };
  /**
   * Solo en el paso 5, con la revisión terminada: los datos del prototipo "Ver cómo será" (la v2 con
   * los pines reales y las decisiones). Si está, la franja dibuja el prototipo y no usa `extra`.
   */
  prototipo?: { rev: Revision; ex: PlanoExtraccion | undefined };
}

const plural = (n: number, uno: string, varios: string) => `${numero(n)} ${n === 1 ? uno : varios}`;

/** Cruces medidos: solapes 3D con dos elementos; en una revisión 2D, las respuestas que marcan interferencia. */
export function cruces(rev: Revision): { n: number; corta: string; larga: string } {
  const con3d = rev.observaciones.some((o) => o.categoria3d);
  if (con3d) {
    const n = rev.observaciones.filter((o) => o.categoria3d === "Conflictos 3D" && (o.elementos?.length ?? 0) >= 2).length;
    return { n, corta: plural(n, "cruce 3D", "cruces 3D"), larga: plural(n, "cruce entre elementos del modelo 3D", "cruces entre elementos del modelo 3D") };
  }
  const n = rev.observaciones.reduce((a, o) => a + o.respuestas.filter((r) => r.postura === "interferencia").length, 0);
  return { n, corta: plural(n, "interferencia", "interferencias"), larga: plural(n, "interferencia marcada entre especialidades", "interferencias marcadas entre especialidades") };
}

/** Los cinco pasos con sus cifras y su estado, a partir de los datos de la revisión. */
export function pasosCiclo({ rev, ex, v2, siguiente }: {
  rev: Revision; ex: PlanoExtraccion | undefined;
  /** Versión nueva del plano subida después de la revisión, si la hay. */
  v2: { numero: number } | null;
  /** Número de la versión que falta subir para verificar. */
  siguiente: number;
}) {
  const vivo = enCurso(rev.estado);
  const total = rev.observaciones.length;
  const decididas = rev.observaciones.filter((o) => o.decision).length;
  const respuestas = rev.observaciones.reduce((a, o) => a + o.respuestas.length, 0);
  const discrepancias = rev.observaciones.reduce((a, o) => a + o.respuestas.filter((r) => r.postura === "objeta").length, 0);
  const especialistas = new Set(rev.mensajes.map((m) => m.de).filter((d) => d !== "orquestador")).size || rev.agentes.length;
  const entidades = ex ? ex.capas.reduce((a, c) => a + c.entidades, 0) || ex.entidades.length : null;
  const medido = cruces(rev);
  const todoDecidido = !vivo && rev.estado !== "preparando" && total > 0 && decididas === total;

  // Qué paso está en curso: mientras los agentes trabajan, leer o discutir; terminada, decidir y verificar.
  const actual = rev.estado === "preparando" ? 0 : vivo ? (total > 0 ? 2 : 1) : total > 0 && decididas < total ? 3 : 4;
  const estado = (i: number): EstadoPaso => (i < actual ? "hecho" : i === actual ? "actual" : "pendiente");

  const pasos: Omit<PasoCiclo, "ir" | "href">[] = [
    {
      verbo: "Leyó",
      cifra: ex && entidades != null ? `${numero(entidades)} ent. · ${ex.capas.length} capas` : undefined,
      ayuda: ex && entidades != null ? `Leyó ${plural(entidades, "entidad", "entidades")} en ${plural(ex.capas.length, "capa", "capas")} del plano` : "Leyó el plano",
      estado: estado(0),
    },
    {
      verbo: "Midió",
      cifra: vivo && rev.estado === "preparando" ? undefined : medido.corta,
      ayuda: `Midió ${medido.larga}`,
      estado: estado(1),
    },
    {
      verbo: "Discutieron",
      cifra: `${especialistas} esp. · ${respuestas} resp. · ${discrepancias} discr.`,
      ayuda: `${plural(especialistas, "especialista", "especialistas")}, ${plural(respuestas, "respuesta", "respuestas")}, ${plural(discrepancias, "discrepancia", "discrepancias")}`,
      estado: estado(2),
    },
    {
      verbo: "Decidiste",
      cifra: total ? `${numero(decididas)} de ${numero(total)}` : "nada que decidir",
      ayuda: total ? `Decidiste ${decididas} de ${plural(total, "observación", "observaciones")}` : "No hay observaciones que decidir",
      estado: estado(3),
    },
    {
      // La verificación contra la versión siguiente todavía no existe con datos: el paso queda
      // tenue (pendiente), nunca como fallido ni como paso en curso.
      // Con todo decidido pasa a "siguiente": se ve como lo que viene, no como hecho.
      verbo: "Próxima versión",
      cifra: todoDecidido ? (v2 ? `siguiente: verificar v${v2.numero}` : `siguiente: v${siguiente} del plano`) : v2 ? `pendiente: v${v2.numero} subida` : `pendiente: sube la v${siguiente} del plano`,
      ayuda: "Cuando subas la siguiente versión del plano, Muzubi revisará si las decisiones se aplicaron.",
      estado: todoDecidido ? "siguiente" : "pendiente",
      version: { numero: v2?.numero ?? siguiente, subida: !!v2 },
      prototipo: vivo || rev.estado === "preparando" ? undefined : { rev, ex },
    },
  ];
  return { pasos, pendientes: total - decididas, vivo, total, todoDecidido };
}

function Marca({ i, estado }: { i: number; estado: EstadoPaso }) {
  return (
    <span className={cx("whitespace-nowrap font-mono text-meta", estado === "actual" || estado === "siguiente" ? "text-acento" : estado === "hecho" ? "text-texto-2" : "text-texto-3")}>
      {i + 1}{estado === "hecho" && <span aria-label="hecho"> ✓</span>}
      {estado === "siguiente" && <span aria-label="siguiente"> →</span>}
    </span>
  );
}

/**
 * La cifra de un paso. La de "Decidiste" cambia con un tick vertical: la vieja sube y sale, la
 * nueva entra desde abajo (150 ms). Con movimiento reducido, corte directo.
 */
function Cifra({ p, className }: { p: PasoCiclo; className: string }) {
  const reducido = useReducedMotion();
  if (p.verbo !== "Decidiste") return <span className={className}>{p.cifra}</span>;
  return (
    <span className={cx(className, "relative overflow-hidden")}>
      <AnimatePresence initial={false} mode="popLayout">
        <motion.span key={p.cifra} className="block truncate"
          initial={reducido ? false : { y: "70%", opacity: 0 }} animate={{ y: 0, opacity: 1 }}
          exit={reducido ? { opacity: 0, transition: { duration: 0 } } : { y: "-70%", opacity: 0 }}
          transition={{ duration: reducido ? 0 : DUR.corto, ease: EASE.estandar }}>
          {p.cifra}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

function CuerpoPaso({ p, i, linea }: { p: PasoCiclo; i: number; linea: boolean }) {
  const tono = p.estado === "actual" ? "text-acento" : p.estado === "pendiente" ? "text-texto-3" : "text-texto";
  // Un paso hecho y completo (p. ej. "Decidiste 5 de 5") muestra su cifra también en pantallas medianas.
  const cifraTono = p.estado === "actual" || p.estado === "siguiente" ? "text-acento" : p.estado === "pendiente" ? "text-texto-3" : "text-texto-2";
  if (linea) {
    return (
      <>
        <Marca i={i} estado={p.estado} />
        <span className={cx("font-semibold", tono)}>{p.verbo}</span>
        {p.cifra && p.estado === "actual" && <Cifra p={p} className="inline-block font-mono text-meta text-acento" />}
      </>
    );
  }
  return (
    <>
      <span className="flex items-baseline gap-2">
        <Marca i={i} estado={p.estado} />
        <span className={cx("text-cuerpo font-semibold", tono, p.estado === "pendiente" && "font-medium")}>{p.verbo}</span>
      </span>
      {p.cifra && <Cifra p={p} className={cx("hidden truncate font-mono text-meta lg:block", cifraTono)} />}
    </>
  );
}

function Paso({ p, i, linea }: { p: PasoCiclo; i: number; linea: boolean }) {
  // Cuando sube "Decidiste N de M" (no al cargar), el paso hace un pulso menta tenue, una vez.
  const [cifraPrevia, setCifraPrevia] = useState(p.cifra);
  const [pulso, setPulso] = useState(0);
  if (p.cifra !== cifraPrevia) {
    setCifraPrevia(p.cifra);
    if (p.verbo === "Decidiste") setPulso(pulso + 1);
  }
  const clase = cx(
    "relative min-w-0 text-left",
    linea ? "flex items-center gap-2 whitespace-nowrap px-3 text-meta" : "flex flex-col gap-1 border-t-2 px-4 py-3",
    !linea && (p.estado === "actual" ? "border-acento bg-acento-fondo" : p.estado === "siguiente" ? "border-dashed border-acento-borde" : "border-transparent"),
    linea && p.estado === "actual" && "bg-acento-fondo",
    (p.ir || p.href) && "hover:bg-superficie-2",
  );
  const cuerpo = (
    <>
      {pulso > 0 && <span key={pulso} aria-hidden className="pulso-paso pointer-events-none absolute inset-0 bg-acento" />}
      <CuerpoPaso p={p} i={i} linea={linea} />
    </>
  );
  const comun = { title: p.ayuda, "aria-current": p.estado === "actual" ? ("step" as const) : undefined };
  if (p.href) return <Link href={p.href} className={clase} {...comun}>{cuerpo}</Link>;
  if (p.ir) return <button type="button" onClick={p.ir} className={clase} {...comun}>{cuerpo}</button>;
  return <div className={clase} {...comun}>{cuerpo}</div>;
}

/**
 * Respaldo de "Leyó" mientras la vista no pase `alLeer`: si el paso no abrió la lectura de los
 * especialistas (no existe en el ejemplo ni con la revisión en curso), deja el plano mostrando lo que
 * se leyó: el panel de capas y los recintos que leyó el agente, encendidos. Usa los botones del
 * lienzo (por su aria-label) para no tocar su estado desde fuera.
 */
function encenderLectura() {
  const lienzo = document.querySelector("main .lienzo");
  for (const nombre of ["Panel lateral", "Recintos que leyó el agente"]) {
    lienzo?.querySelector<HTMLButtonElement>(`button[aria-label="${nombre}"][aria-pressed="false"]`)?.click();
  }
}

const despues = (fn: () => void) => requestAnimationFrame(() => requestAnimationFrame(fn));

/**
 * Leyó y Midió llevan a evidencias distintas: Leyó a lo que se leyó del plano (la lectura de cada
 * especialista o, si no hay, las capas y recintos leídos); Midió a la primera interferencia, elegida
 * y con su pin a la vista. `alLeer` / `alMedir` (opcionales) reemplazan lo que traiga el paso.
 */
function conEvidencia(pasos: PasoCiclo[], alLeer?: () => void, alMedir?: () => void): PasoCiclo[] {
  return pasos.map((p) => {
    if (p.verbo === "Leyó") {
      if (alLeer) return { ...p, ir: alLeer, href: undefined };
      const ir = p.ir;
      if (ir) return { ...p, ir: () => { ir(); despues(() => { if (!document.getElementById("lectura-especialistas")) encenderLectura(); }); } };
    }
    if (p.verbo === "Midió" && alMedir) return { ...p, ir: alMedir, href: undefined };
    return p;
  });
}

/** Abre y cierra un prototipo de la v2 (se dibuja bajo la franja, a todo el ancho). */
function BotonV2({ texto, abierta, alAlternar, controla }: { texto: string; abierta: boolean; alAlternar: () => void; controla?: string }) {
  return (
    <button type="button" onClick={alAlternar} aria-expanded={abierta} aria-controls={controla}
      className="flex items-center gap-2 whitespace-nowrap text-meta font-medium text-acento hover:underline">
      {texto}
      <svg viewBox="0 0 10 10" className={cx("size-2.5 shrink-0 transition-transform duration-(--dur-corto) motion-reduce:transition-none", !abierta && "-rotate-90")} fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
        <path d="m2 3.5 3 3 3-3" />
      </svg>
    </button>
  );
}

/**
 * La franja completa (en el flujo de la página) y, cuando sale de la vista, su versión de una
 * línea fija bajo la barra superior. La fija no ocupa lugar en el flujo: nada salta al aparecer.
 */
export function FranjaCiclo({ pasos: crudos, llamado, alLeer, alMedir }: {
  pasos: PasoCiclo[]; llamado: React.ReactNode;
  /** Lleva a lo que leyó el plano (p. ej. abre "Qué leyó cada especialista" o la lectura del plano). */
  alLeer?: () => void;
  /** Elige la primera interferencia y lleva su pin a la vista. */
  alMedir?: () => void;
}) {
  const pasos = conEvidencia(crudos, alLeer, alMedir);
  const franja = useRef<HTMLDivElement>(null);
  const [fija, setFija] = useState(false);
  const [panelV2, setPanelV2] = useState<"ver" | "generar" | null>(null);
  const idV2 = useId();
  useEffect(() => {
    const el = franja.current;
    if (!el) return;
    // La barra superior mide 48 px más su línea: la franja "sale" cuando pasa bajo ella.
    const io = new IntersectionObserver(([e]) => setFija(!e.isIntersecting && e.boundingClientRect.top < 49), { rootMargin: "-49px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  // Con todo decidido, el llamado se reemplaza por qué pasó y qué sigue, con la vista de la v2 a mano.
  const siguiente = pasos.find((p) => p.estado === "siguiente");
  const quinto = pasos.at(-1);
  const prototipo = quinto?.prototipo;
  const numeroV2 = quinto?.version?.numero ?? 2;
  const alternar = (p: "ver" | "generar") => setPanelV2((a) => (a === p ? null : p));
  const cerrarModo = useCallback(() => setPanelV2(null), []);
  const botonV2 = prototipo && (
    <>
      <BotonV2 texto={`Ver cómo será la v${numeroV2}`} abierta={panelV2 === "ver"} alAlternar={() => alternar("ver")} controla={idV2} />
      <BotonV2 texto={`Generar v${numeroV2} con IA`} abierta={panelV2 === "generar"} alAlternar={() => alternar("generar")} />
    </>
  );
  /** Lo que va junto al paso 5: el botón del prototipo si hay datos; si no, lo que traiga el paso. */
  const extraDe = (p: PasoCiclo) => (p.prototipo ? <div className="space-y-1 px-4 pb-3">{botonV2}</div> : p.extra);
  const decididas = pasos.find((p) => p.verbo === "Decidiste")?.cifra;
  // Al llegar a "todo decidido" mientras se mira (no si la página ya abre así), un único brillo menta.
  const [todoPrevio, setTodoPrevio] = useState(!!siguiente);
  const [brillo, setBrillo] = useState(0);
  if (!!siguiente !== todoPrevio) {
    setTodoPrevio(!!siguiente);
    if (siguiente) setBrillo(brillo + 1);
  }
  const cierre = siguiente && (
    <div role="status" className="relative flex flex-wrap items-baseline gap-x-4 gap-y-1 border border-borde border-l-2 border-l-ok bg-superficie px-4 py-3">
      {brillo > 0 && <span key={brillo} aria-hidden className="brillo-menta pointer-events-none absolute -inset-px border border-acento bg-acento-fondo" />}
      <p className="relative max-w-[72ch] text-cuerpo text-texto">
        <span className="font-semibold" title={decididas ? `Decidiste ${decididas}` : undefined}>Todo decidido.</span>{" "}
        <span className="text-texto-2">
          Siguiente: {siguiente.version?.subida
            ? <>Muzubi verifica en la <span className="font-mono text-texto">v{siguiente.version.numero}</span> del plano que se aplicó cada decisión.</>
            : <>el proyectista sube la <span className="font-mono text-texto">v{siguiente.version?.numero ?? 2}</span> del plano y Muzubi verifica que se aplicó cada decisión.</>}
        </span>
      </p>
      <div className="relative flex items-baseline gap-4 [&>div]:p-0">
        {siguiente.prototipo ? botonV2 : siguiente.extra}
        {siguiente.href && (
          <Link href={siguiente.href} className="text-meta font-medium text-texto-2 hover:text-texto hover:underline">
            {siguiente.version?.subida ? `Abrir la v${siguiente.version.numero}` : `Subir la v${siguiente.version?.numero ?? 2}`} →
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div ref={franja} className="space-y-3">
        <nav aria-label="Ciclo de la revisión">
          <ol className="grid grid-cols-5 divide-x divide-borde border border-borde bg-superficie">
            {pasos.map((p, i) => (
              <li key={p.verbo} className={cx("flex min-w-0", (p.extra || p.prototipo) && !cierre ? "flex-col [&>:first-child]:flex-1" : "[&>*]:flex-1")}>
                <Paso p={p} i={i} linea={false} />
                {!cierre && extraDe(p)}
              </li>
            ))}
          </ol>
        </nav>
        {cierre || llamado}
        {prototipo && panelV2 === "ver" && <PrototipoV2 id={idV2} rev={prototipo.rev} ex={prototipo.ex} version={numeroV2} alCerrar={() => setPanelV2(null)} />}
        {prototipo && panelV2 === "generar" && <ModoCorreccion rev={prototipo.rev} ex={prototipo.ex} version={numeroV2} alCerrar={cerrarModo} />}
      </div>
      <div aria-hidden={!fija} inert={!fija}
        className={cx("fixed inset-x-0 top-12 z-20 border-b border-borde bg-superficie transition-[opacity,visibility] duration-(--dur-corto) motion-reduce:transition-none",
          fija ? "visible opacity-100" : "invisible opacity-0")}>
        <nav aria-label="Ciclo de la revisión (fijo)" className="mx-auto flex h-10 max-w-pagina items-stretch gap-4 px-4 sm:px-6">
          <ol className="flex min-w-0 flex-1 items-stretch divide-x divide-borde overflow-hidden">
            {pasos.map((p, i) => (
              <li key={p.verbo} className="flex shrink-0">
                <Paso p={p} i={i} linea />
              </li>
            ))}
          </ol>
          <div className="hidden shrink-0 items-center text-meta md:flex">
            {siguiente ? <span className="text-texto-2">Todo decidido · siguiente: <span className="font-mono text-texto">v{siguiente.version?.numero ?? 2}</span></span> : llamado}
          </div>
        </nav>
      </div>
    </>
  );
}

/** Paso del ciclo de una observación: sin decidir → decidida → revisada en la próxima versión. */
export function CicloObs({ o, recien = 0 }: { o: Observacion; /** De `useRecienDecidida`: el ✓ y el tramo aparecen al decidir. */ recien?: number }) {
  // La revisión en la próxima versión todavía no existe en los datos: ninguna llega a verificada.
  const paso = o.decision ? 1 : 0;
  const texto = paso === 0 ? "Sin decidir" : "Decidida";
  return (
    <span className="inline-flex items-center gap-2 text-meta" title="Ciclo de esta observación: sin decidir → decidida → revisada en la próxima versión del plano">
      <span className="flex gap-0.5" aria-hidden>
        <span className="h-1.5 w-3 bg-texto-3" />
        <span key={recien} className={cx("h-1.5 w-3", paso >= 1 ? "bg-ok" : "border border-borde-fuerte", recien > 0 && "aparece-sello")} />
        <span className="h-1.5 w-3 border border-borde-fuerte" />
      </span>
      <span key={`t${recien}`} className={cx("inline-flex items-baseline gap-1", paso >= 1 ? "text-ok" : "text-texto-2", recien > 0 && "aparece-sello")}>
        {paso >= 1 && <span aria-hidden>✓</span>}{texto}
      </span>
      {paso === 1 && <span className="text-texto-3">· pendiente: próxima versión</span>}
    </span>
  );
}
