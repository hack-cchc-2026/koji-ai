"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode } from "react";

import { type Celda, useCeldas } from "./cajetin";
import { MenuCuenta } from "./cuenta";
import { LogoMuzubi } from "./logo-muzubi";
import { cx, IconoRevision, IconoTipo } from "./ui";

const SECCIONES = [
  { texto: "Proyectos", href: "/" },
  { texto: "Estudios", href: "/estudios" },
] as const;

/**
 * Barra superior como cajetín de lámina: celdas separadas por líneas finas. De izquierda a
 * derecha: la marca, las dos secciones (Proyectos y Estudios, siempre a la vista), dónde estás
 * dentro de la sección (cada celda lleva a su nivel) y, al extremo, la cuenta.
 *
 * Volver = el nivel de arriba. Esa misma celda lleva la flecha ‹, en vez de un botón aparte que
 * repetiría el destino. Si el nivel de arriba es la sección, la flecha va en la sección.
 */
export function BarraSuperior() {
  const celdas = useCeldas();
  const ruta = usePathname();
  const seccion = ruta.startsWith("/estudios") ? "Estudios" : "Proyectos";
  // Las pantallas declaran su ruta desde la sección; la sección ya está dibujada a la izquierda.
  const resto: Celda[] = SECCIONES.some((s) => s.texto === celdas[0]?.texto) ? celdas.slice(1) : celdas;
  const iPadre = celdas.slice(0, -1).findLastIndex((c) => c.href) - (resto.length === celdas.length ? 0 : 1);
  const padreEsSeccion = iPadre === -1 && resto.length > 0;

  return (
    <header className="sticky top-0 z-30 border-b border-borde bg-superficie">
      <div className="mx-auto flex h-12 max-w-pagina items-stretch">
        <Link href="/" aria-label="Muzubi, inicio" className="grid place-items-center border-r border-borde px-5 text-texto hover:bg-superficie-2">
          <LogoMuzubi className="h-5 w-auto" />
        </Link>

        <nav aria-label="Secciones" className="flex shrink-0 items-stretch">
          {SECCIONES.map((s) => {
            const activa = s.texto === seccion;
            const actual = activa && resto.length === 0;
            const flecha = activa && padreEsSeccion;
            return (
              <CeldaBarra
                key={s.texto}
                href={actual ? undefined : s.href}
                actual={actual}
                flecha={flecha}
                titulo={flecha ? `Volver a ${s.texto}` : undefined}
              >
                {/* Solo la celda donde estás va en blanco; la sección, si hay ruta debajo, se lee como un nivel más. */}
                <span className={cx("text-cuerpo", actual ? "font-medium text-texto" : "text-texto-2 group-hover:text-texto")}>{s.texto}</span>
              </CeldaBarra>
            );
          })}
        </nav>

        <nav aria-label="Dónde estás" className="flex min-w-0 flex-1 items-stretch overflow-x-auto">
          {resto.map((c, i) => {
            const ultima = i === resto.length - 1;
            const esPadre = i === iPadre;
            return (
              <CeldaBarra key={i} href={!ultima ? c.href : undefined} actual={ultima} flecha={esPadre} titulo={esPadre ? `Volver a ${c.texto}` : undefined}>
                {/* Rótulo sin condensar: el de cajetín (75 %) se lee como 9 px en un proyector. */}
                {c.rotulo && <span className="shrink-0 font-mono text-rotulo uppercase tracking-wide text-texto-3">{c.rotulo}</span>}
                {c.icono === "revision" ? <IconoRevision className="size-3.5 shrink-0 text-texto-2" />
                  : c.icono && <IconoTipo tipo={c.icono} className="size-3.5 shrink-0 text-texto-2" />}
                <span className={cx("truncate text-cuerpo", ultima ? "font-medium text-texto" : "text-texto-2 group-hover:text-texto")} title={c.texto}>{c.texto}</span>
              </CeldaBarra>
            );
          })}
        </nav>

        <div className="flex items-stretch border-l border-borde">
          <MenuCuenta />
        </div>
      </div>
    </header>
  );
}

function CeldaBarra({ href, actual, flecha, titulo, children }: { href?: string; actual: boolean; flecha: boolean; titulo?: string; children: ReactNode }) {
  const clase = cx(
    "group relative flex max-w-64 shrink-0 items-center gap-2 border-r border-borde px-4",
    // La línea menta marca dónde estás
    actual && "after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-acento",
  );
  const contenido = (
    <>
      {flecha && (
        <svg viewBox="0 0 16 16" className="size-3.5 shrink-0 text-texto-2 transition-transform duration-(--dur-micro) group-hover:-translate-x-0.5 group-hover:text-texto" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
          <path d="M10 3 5 8l5 5" />
        </svg>
      )}
      {children}
    </>
  );
  return href ? (
    <Link href={href} className={cx(clase, "hover:bg-superficie-2")} title={titulo}>{contenido}</Link>
  ) : (
    <span className={clase} aria-current={actual ? "page" : undefined}>{contenido}</span>
  );
}
