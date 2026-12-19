"use client";

import type { Version } from "@/api/archivos-tipos";
import { errorLegible, fecha, formatoBytes, hace } from "@/lib/formato";
import { cx, Insignia, PildoraEstado } from "@/components/ui";

/** Historial tipo commits: la más nueva arriba. */
export function LineaVersiones({
  versiones,
  elegida,
  alElegir,
}: {
  versiones: Version[];
  elegida: string;
  alElegir: (id: string) => void;
}) {
  return (
    <ol className="relative p-2">
      {versiones.map((v, i) => {
        const activa = v.id === elegida;
        return (
          <li key={v.id} className="relative">
            {i < versiones.length - 1 && (
              <span className="absolute left-[17px] top-5 bottom-[-12px] w-px bg-borde" aria-hidden />
            )}
            <button
              onClick={() => alElegir(v.id)}
              aria-current={activa}
              className={cx(
                "flex w-full gap-3 p-2 text-left",
                activa ? "bg-acento-fondo ring-1 ring-inset ring-acento-borde" : "hover:bg-fondo",
              )}
            >
              <span
                className={cx(
                  "relative z-10 mt-1 size-[11px] shrink-0 rounded-full border-2 ml-1",
                  activa ? "border-acento bg-acento" : "border-borde-fuerte bg-superficie",
                )}
                aria-hidden
              />
              <span className="min-w-0 flex-1 space-y-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-cuerpo font-semibold text-texto">v{v.numero}</span>
                  <PildoraEstado estado={v.estado} titulo={v.estado === "error" ? errorLegible(v.error) : undefined} />
                  {v.conflicto && (
                    <Insignia tono="ambar">
                      Conflicto{v.version_base != null && <> · basada en v{v.version_base}</>}
                    </Insignia>
                  )}
                </span>
                <span className="block text-cuerpo text-texto">{v.mensaje || `Versión ${v.numero}`}</span>
                <span className="block text-meta text-texto-2">
                  <span className="font-medium text-texto">{v.subido_por.nombre}</span> ·{" "}
                  <time dateTime={v.subido_en} title={fecha(v.subido_en)}>
                    {hace(v.subido_en)}
                  </time>{" "}
                  · <span className="font-mono">{formatoBytes(v.tamano)}</span> ·{" "}
                  <span className="font-mono" title={v.sha256}>
                    {v.sha256.slice(0, 7)}
                  </span>
                </span>
                {v.estado === "error" && <span className="block text-meta text-peligro">{errorLegible(v.error)}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}
