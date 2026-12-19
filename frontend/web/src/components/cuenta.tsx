"use client";

import { useYo } from "@/hooks/use-yo";

/** Cuenta de la sesión, enlace a /admin para admins y salir. /admin y /salir los atiende worker.ts. */
export function Cuenta() {
  const { data: yo } = useYo();
  if (!yo) return null;
  const nombre = yo.nombre ?? yo.correo;

  return (
    <div className="flex items-center gap-3 text-cuerpo">
      <span className="grid size-7 place-items-center rounded-full bg-acento-fondo text-meta font-semibold text-acento" aria-hidden>
        {nombre.slice(0, 1).toUpperCase()}
      </span>
      <div className="hidden leading-tight md:block">
        <p className="font-medium text-texto">{nombre}</p>
        <p className="text-rotulo text-texto-2">{yo.correo}</p>
      </div>
      {/* Enlaces <a> y no <Link>: son páginas del Worker, no de Next. */}
      {yo.rol === "admin" && (
        <a href="/admin" className="px-2 py-1 text-texto-2 hover:bg-superficie-2 hover:text-texto">
          Usuarios
        </a>
      )}
      <a href="/salir" className="px-2 py-1 text-texto-2 hover:bg-superficie-2 hover:text-texto">
        Salir
      </a>
    </div>
  );
}
