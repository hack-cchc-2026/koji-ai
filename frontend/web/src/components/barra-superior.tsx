"use client";

import Link from "next/link";

import { Cuenta } from "./cuenta";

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
        <div className="flex items-center border-l border-borde px-4">
          <Cuenta />
        </div>
      </div>
    </header>
  );
}
