"use client";

import Link from "next/link";

import { Cuenta } from "./cuenta";

/** Barra superior como cajetín de lámina: celdas separadas por líneas finas. */
export function BarraSuperior() {
  return (
    <header className="sticky top-0 z-20 border-b border-neutro-200 bg-superficie/95 backdrop-blur">
      <div className="mx-auto flex h-12 max-w-[1400px] items-stretch justify-between">
        <Link href="/" className="flex items-stretch">
          <span
            className="grid place-items-center border-r border-neutro-200 px-5 text-[15px] font-extrabold tracking-[0.04em] text-neutro-900"
            style={{ fontStretch: "125%" }}
          >
            KOJI
          </span>
          <span className="hidden items-center gap-2 border-r border-neutro-200 px-4 sm:flex">
            <span className="rotulo">Lámina</span>
            <span className="text-sm text-neutro-700">Archivos del proyecto</span>
          </span>
        </Link>
        <div className="flex items-center border-l border-neutro-200 px-4">
          <Cuenta />
        </div>
      </div>
    </header>
  );
}
