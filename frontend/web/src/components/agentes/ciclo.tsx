"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { Observacion, Revision } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";
import { enCurso } from "@/api/agentes";
import { numero } from "@/lib/formato";
import { cx } from "@/components/ui";

/**
 * El ciclo de una revisión de coordinación, como pasos de obra: Leyó → Midió → Discutieron →
 * Decidiste → Próxima versión. Cada paso dice qué hizo Muzubi con cifras reales (si un dato no
 * existe, no se muestra cifra) y salta a su evidencia. Al bajar, queda fija en una línea bajo la
 * barra superior.
 */

type EstadoPaso = "hecho" | "actual" | "pendiente";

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
      cifra: total ? `${decididas} de ${total}` : "nada que decidir",
      ayuda: total ? `Decidiste ${decididas} de ${plural(total, "observación", "observaciones")}` : "No hay observaciones que decidir",
      estado: estado(3),
    },
    {
      // La verificación contra la versión siguiente todavía no existe con datos: el paso queda
      // tenue (pendiente), nunca como fallido ni como paso en curso.
      verbo: "Próxima versión",
      cifra: v2 ? `pendiente: v${v2.numero} subida` : `pendiente: sube la v${siguiente} del plano`,
      ayuda: "Cuando subas la siguiente versión del plano, Muzubi revisará si las decisiones se aplicaron.",
      estado: "pendiente",
    },
  ];
  return { pasos, pendientes: total - decididas, vivo, total };
}

function Marca({ i, estado }: { i: number; estado: EstadoPaso }) {
  return (
    <span className={cx("whitespace-nowrap font-mono text-meta", estado === "actual" ? "text-acento" : estado === "hecho" ? "text-texto-2" : "text-texto-3")}>
      {i + 1}{estado === "hecho" && <span aria-label="hecho"> ✓</span>}
    </span>
  );
}

function CuerpoPaso({ p, i, linea }: { p: PasoCiclo; i: number; linea: boolean }) {
  const tono = p.estado === "actual" ? "text-acento" : p.estado === "pendiente" ? "text-texto-3" : "text-texto";
  if (linea) {
    return (
      <>
        <Marca i={i} estado={p.estado} />
        <span className={cx("font-semibold", tono)}>{p.verbo}</span>
        {p.cifra && p.estado === "actual" && <span className="font-mono text-meta text-acento">{p.cifra}</span>}
      </>
    );
  }
  return (
    <>
      <span className="flex items-baseline gap-2">
        <Marca i={i} estado={p.estado} />
        <span className={cx("text-cuerpo font-semibold", tono, p.estado === "pendiente" && "font-medium")}>{p.verbo}</span>
      </span>
      {p.cifra && <span className={cx("hidden truncate font-mono text-meta lg:block", p.estado === "actual" ? "text-acento" : p.estado === "pendiente" ? "text-texto-3" : "text-texto-2")}>{p.cifra}</span>}
    </>
  );
}

function Paso({ p, i, linea }: { p: PasoCiclo; i: number; linea: boolean }) {
  const clase = cx(
    "min-w-0 text-left",
    linea ? "flex items-center gap-2 whitespace-nowrap px-3 text-meta" : "flex flex-col gap-1 border-t-2 px-4 py-3",
    !linea && (p.estado === "actual" ? "border-acento bg-acento-fondo" : "border-transparent"),
    linea && p.estado === "actual" && "bg-acento-fondo",
    (p.ir || p.href) && "hover:bg-superficie-2",
  );
  const cuerpo = <CuerpoPaso p={p} i={i} linea={linea} />;
  const comun = { title: p.ayuda, "aria-current": p.estado === "actual" ? ("step" as const) : undefined };
  if (p.href) return <Link href={p.href} className={clase} {...comun}>{cuerpo}</Link>;
  if (p.ir) return <button type="button" onClick={p.ir} className={clase} {...comun}>{cuerpo}</button>;
  return <div className={clase} {...comun}>{cuerpo}</div>;
}

/**
 * La franja completa (en el flujo de la página) y, cuando sale de la vista, su versión de una
 * línea fija bajo la barra superior. La fija no ocupa lugar en el flujo: nada salta al aparecer.
 */
export function FranjaCiclo({ pasos, llamado }: { pasos: PasoCiclo[]; llamado: React.ReactNode }) {
  const franja = useRef<HTMLDivElement>(null);
  const [fija, setFija] = useState(false);
  useEffect(() => {
    const el = franja.current;
    if (!el) return;
    // La barra superior mide 48 px más su línea: la franja "sale" cuando pasa bajo ella.
    const io = new IntersectionObserver(([e]) => setFija(!e.isIntersecting && e.boundingClientRect.top < 49), { rootMargin: "-49px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <>
      <div ref={franja} className="space-y-3">
        <nav aria-label="Ciclo de la revisión">
          <ol className="grid grid-cols-5 divide-x divide-borde border border-borde bg-superficie">
            {pasos.map((p, i) => (
              <li key={p.verbo} className={cx("flex min-w-0", p.extra ? "flex-col [&>:first-child]:flex-1" : "[&>*]:flex-1")}>
                <Paso p={p} i={i} linea={false} />
                {p.extra}
              </li>
            ))}
          </ol>
        </nav>
        {llamado}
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
          <div className="hidden shrink-0 items-center text-meta md:flex">{llamado}</div>
        </nav>
      </div>
    </>
  );
}

/** Paso del ciclo de una observación: sin decidir → decidida → revisada en la próxima versión. */
export function CicloObs({ o }: { o: Observacion }) {
  // La revisión en la próxima versión todavía no existe en los datos: ninguna llega a verificada.
  const paso = o.decision ? 1 : 0;
  const texto = paso === 0 ? "Sin decidir" : "Decidida";
  return (
    <span className="inline-flex items-center gap-2 text-meta" title="Ciclo de esta observación: sin decidir → decidida → revisada en la próxima versión del plano">
      <span className="flex gap-0.5" aria-hidden>
        <span className="h-1.5 w-3 bg-texto-3" />
        <span className={cx("h-1.5 w-3", paso >= 1 ? "bg-ok" : "border border-borde-fuerte")} />
        <span className="h-1.5 w-3 border border-borde-fuerte" />
      </span>
      <span className={paso >= 1 ? "text-ok" : "text-texto-2"}>{texto}</span>
      {paso === 1 && <span className="text-texto-3">· pendiente: próxima versión</span>}
    </span>
  );
}
