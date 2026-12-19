"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";

import { Cuenta } from "./cuenta";

type Tema = "claro" | "oscuro";

// El tema vive en <html data-tema>, lo pone antes de pintar el script de app/layout.tsx.
const leerTema = (): Tema => (document.documentElement.dataset.tema === "claro" ? "claro" : "oscuro");

function suscribirTema(avisar: () => void) {
  const observador = new MutationObserver(avisar);
  observador.observe(document.documentElement, { attributes: true, attributeFilter: ["data-tema"] });
  // Sin elección guardada, sigue al sistema si este cambia.
  const sistema = matchMedia("(prefers-color-scheme: light)");
  const alCambiarSistema = () => {
    if (!localStorage.getItem("koji-tema")) document.documentElement.dataset.tema = sistema.matches ? "claro" : "oscuro";
  };
  sistema.addEventListener("change", alCambiarSistema);
  return () => {
    observador.disconnect();
    sistema.removeEventListener("change", alCambiarSistema);
  };
}

/** Cambia entre tema oscuro (por defecto) y claro, y recuerda la elección. */
function BotonTema() {
  const tema = useSyncExternalStore(suscribirTema, leerTema, () => "oscuro" as Tema);
  const otro: Tema = tema === "claro" ? "oscuro" : "claro";
  const etiqueta = otro === "claro" ? "Tema claro" : "Tema oscuro";

  return (
    <button
      type="button"
      onClick={() => {
        document.documentElement.dataset.tema = otro;
        try {
          localStorage.setItem("koji-tema", otro);
        } catch {}
      }}
      title={`Cambiar a ${etiqueta.toLowerCase()}`}
      className="rotulo flex items-center gap-2 px-4 hover:bg-superficie-2 hover:text-texto"
    >
      {/* Cuadro vacío: claro; lleno: oscuro. */}
      <span aria-hidden className={`size-2.5 border border-current ${otro === "claro" ? "bg-transparent" : "bg-current"}`} />
      {etiqueta}
    </button>
  );
}

/** Barra superior como cajetín de lámina: celdas separadas por líneas finas. */
export function BarraSuperior() {
  return (
    <header className="sticky top-0 z-20 border-b border-borde bg-superficie/95 backdrop-blur">
      <div className="mx-auto flex h-12 max-w-pagina items-stretch justify-between">
        <Link href="/" className="flex items-stretch">
          <span
            className="grid place-items-center border-r border-borde px-5 text-cuerpo font-extrabold tracking-[0.04em] text-texto"
            style={{ fontStretch: "125%" }}
          >
            KOJI
          </span>
          <span className="hidden items-center gap-2 border-r border-borde px-4 sm:flex">
            <span className="rotulo">Lámina</span>
            <span className="text-cuerpo text-texto">Archivos del proyecto</span>
          </span>
        </Link>
        <div className="flex items-stretch">
          <Link href="/estudios" className="rotulo flex items-center border-l border-borde px-4 hover:bg-superficie-2 hover:text-texto">
            Estudios
          </Link>
          <div className="flex items-stretch border-l border-borde">
            <BotonTema />
          </div>
          <div className="flex items-center border-l border-borde px-4">
            <Cuenta />
          </div>
        </div>
      </div>
    </header>
  );
}
