"use client";

import { useUsuarios } from "@/hooks/use-archivos";
import { elegirUsuario, useUsuarioActual } from "@/lib/usuario-actual";

/** Usuario de prueba: sirve para mostrar a varias personas subiendo al mismo proyecto. */
export function SelectorUsuario() {
  const actual = useUsuarioActual();
  const { data: usuarios } = useUsuarios();
  const yo = usuarios?.find((u) => u.id === actual);

  return (
    <div className="flex items-center gap-3">
      <div className="hidden text-right leading-tight md:block">
        <p className="text-[11px] text-neutro-500">usuario de prueba, sin login</p>
        {yo && <p className="text-[11px] text-neutro-400">{yo.rol}</p>}
      </div>
      <label className="flex items-center gap-2 rounded-md border border-neutro-300 bg-superficie py-1 pl-2.5 pr-1 text-sm shadow-sm focus-within:border-acento-500 focus-within:ring-2 focus-within:ring-acento-500/20">
        <span className="whitespace-nowrap text-neutro-500">Trabajando como:</span>
        <span className="grid size-5 place-items-center rounded-full bg-acento-100 text-[10px] font-semibold text-acento-800" aria-hidden>
          {(yo?.nombre ?? "?").slice(0, 1)}
        </span>
        <span className="relative">
          <select
            aria-label="Usuario de prueba"
            value={actual}
            onChange={(e) => elegirUsuario(e.target.value)}
            className="cursor-pointer appearance-none bg-transparent pr-5 font-medium text-neutro-900 focus:outline-none"
          >
            {usuarios ? (
              usuarios.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.nombre}
                </option>
              ))
            ) : (
              <option value={actual}>{actual}</option>
            )}
          </select>
          <svg viewBox="0 0 12 12" className="pointer-events-none absolute right-0.5 top-1/2 size-3 -translate-y-1/2 text-neutro-500" aria-hidden>
            <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </span>
      </label>
    </div>
  );
}
