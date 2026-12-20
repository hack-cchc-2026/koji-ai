"use client";

import useSWR from "swr";

import { apiFetch } from "@/api/client";
import { NOMBRE } from "@/api/agentes";
import type { Rol } from "@/api/agentes-tipos";
import { cx } from "@/components/ui";
import { Punto } from "./observaciones";

/**
 * "Qué leyó cada especialista": el texto del plano que se le preparó a cada uno en esta revisión.
 * Va arriba de la lista de observaciones, porque explica de dónde salen. Cada chip abre el texto
 * en la misma columna (nunca sobre el plano).
 */
const ruta = (rid: string) => `/agentes/revisiones/${rid}/material`;

export function ChipsLectura({ roles, abierta, alAbrir }: { roles: Rol[]; abierta: Rol | null; alAbrir: (rol: Rol, desde: HTMLElement) => void }) {
  return (
    <div id="lectura-especialistas" className="space-y-2 border-b border-borde px-4 py-3">
      <p className="rotulo">Qué leyó cada especialista</p>
      <div className="flex flex-wrap gap-1.5">
        {roles.map((rol) => (
          <button key={rol} type="button" aria-pressed={abierta === rol} onClick={(e) => alAbrir(rol, e.currentTarget)}
            className={cx("flex items-center gap-1.5 border px-2 py-1 text-meta", abierta === rol ? "border-acento-borde bg-acento-fondo text-acento" : "border-borde-fuerte text-texto-2 hover:text-texto")}>
            <Punto autor={rol} />{NOMBRE[rol]}
          </button>
        ))}
      </div>
    </div>
  );
}

export function TextoLectura({ rid, rol, alCerrar }: { rid: string; rol: Rol; alCerrar: () => void }) {
  const { data, error, isLoading } = useSWR(ruta(rid), (r: string) => apiFetch<{ rol: string; texto: string }[]>(r));
  const texto = data?.find((m) => m.rol === rol)?.texto;
  return (
    <section aria-label={`Lo que leyó ${NOMBRE[rol]}`} className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center justify-between gap-3 border-b border-borde px-4 py-3">
        <p className="flex items-center gap-2 text-meta font-medium text-texto"><Punto autor={rol} />Lo que leyó {NOMBRE[rol]}</p>
        <button type="button" onClick={alCerrar} className="text-meta text-acento hover:underline" title="Volver a la lista (Esc)">Volver a la lista</button>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {isLoading ? (
          <p className="text-meta text-texto-3">Preparando la lectura…</p>
        ) : error ? (
          <p role="alert" className="text-meta text-aviso">No se pudo obtener la lectura. Vuelve a intentarlo en un momento.</p>
        ) : texto ? (
          <pre className="whitespace-pre-wrap font-mono text-meta text-texto-2">{texto}</pre>
        ) : (
          <p className="text-meta text-texto-3">Esta revisión no guardó un texto del plano para {NOMBRE[rol]} (por ejemplo, si se revisó sobre el modelo 3D).</p>
        )}
      </div>
    </section>
  );
}
