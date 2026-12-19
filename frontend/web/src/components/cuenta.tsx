"use client";

import { useYo } from "@/hooks/use-yo";

/** Cuenta de la sesión, enlace a /admin para admins y salir. /admin y /salir los atiende worker.ts. */
export function Cuenta() {
  const { data: yo } = useYo();
  if (!yo) return null;
  const nombre = yo.nombre ?? yo.correo;

  return (
    <div className="flex items-center gap-3 text-sm">
      <span className="grid size-7 place-items-center rounded-full bg-acento-100 text-xs font-semibold text-acento-800" aria-hidden>
        {nombre.slice(0, 1).toUpperCase()}
      </span>
      <div className="hidden leading-tight md:block">
        <p className="font-medium text-neutro-900">{nombre}</p>
        <p className="text-[11px] text-neutro-500">{yo.correo}</p>
      </div>
      {/* Enlaces <a> y no <Link>: son páginas del Worker, no de Next. */}
      {yo.rol === "admin" && (
        <a href="/admin" className="rounded-md px-2 py-1 text-neutro-600 hover:bg-neutro-100 hover:text-neutro-900">
          Usuarios
        </a>
      )}
      <a href="/salir" className="rounded-md px-2 py-1 text-neutro-600 hover:bg-neutro-100 hover:text-neutro-900">
        Salir
      </a>
    </div>
  );
}
