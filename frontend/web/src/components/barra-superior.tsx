"use client";

import Link from "next/link";

import { SelectorUsuario } from "./selector-usuario";

export function BarraSuperior() {
  return (
    <header className="sticky top-0 z-20 border-b border-neutro-200 bg-superficie/95 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1400px] items-center justify-between gap-4 px-4 sm:px-6">
        <Link href="/" className="flex items-center gap-2 rounded-md">
          <span className="grid size-7 place-items-center rounded-md bg-neutro-900 font-mono text-sm font-semibold text-sobre-acento">
            K
          </span>
          <span className="text-sm font-semibold tracking-tight text-neutro-900">Koji</span>
          <span className="hidden text-sm text-neutro-400 sm:inline">/ Archivos</span>
        </Link>
        <SelectorUsuario />
      </div>
    </header>
  );
}
