"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import type { Documento } from "@/api/archivos-tipos";
import { formatoBytes, hace } from "@/lib/formato";
import { EstadoVacio, Insignia, PildoraEstado, Version } from "@/components/ui";

export function TablaDocumentos({
  pid,
  documentos,
  posiciones,
  vacio,
}: {
  pid: string;
  documentos: Documento[];
  /** Posición en la cola por id de versión. */
  posiciones: Map<string, number>;
  vacio: string;
}) {
  const router = useRouter();
  if (documentos.length === 0) return <EstadoVacio titulo={vacio}>Arrastra archivos a la zona de arriba para agregarlos.</EstadoVacio>;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm">
        <thead>
          <tr className="border-b border-neutro-200 text-left text-[11px] font-medium uppercase tracking-wide text-neutro-500">
            <th className="w-[38%] px-4 py-2 font-medium">Nombre</th>
            <th className="px-3 py-2 font-medium">Versión</th>
            <th className="px-3 py-2 font-medium">Estado</th>
            <th className="px-3 py-2 font-medium">Subido por</th>
            <th className="px-3 py-2 text-right font-medium">Tamaño</th>
            <th className="px-4 py-2 text-right font-medium">Versiones</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-neutro-100">
          {documentos.map((d) => {
            const v = d.ultima_version;
            const href = `/proyectos/${pid}/documentos/${d.id}`;
            return (
              <tr
                key={d.id}
                onClick={() => router.push(href)}
                className="cursor-pointer hover:bg-neutro-50"
              >
                <td className="max-w-0 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    {/* El enlace da navegación por teclado; la fila entera es clicable con mouse. */}
                    <Link
                      href={href}
                      onClick={(e) => e.stopPropagation()}
                      className="truncate rounded font-medium text-neutro-900 hover:text-acento-700"
                      title={d.nombre}
                    >
                      {d.nombre}
                    </Link>
                    {d.alcance && <Insignia>{d.alcance === "general" ? "General" : "Local"}</Insignia>}
                    {v.conflicto && <Insignia tono="ambar">Conflicto</Insignia>}
                  </div>
                  {v.mensaje && <p className="truncate text-xs text-neutro-500">{v.mensaje}</p>}
                </td>
                <td className="px-3 py-2.5">
                  <Version n={v.numero} />
                </td>
                <td className="px-3 py-2.5">
                  <PildoraEstado estado={v.estado} posicion={posiciones.get(v.id)} titulo={v.error ?? undefined} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <span className="text-neutro-800">{v.subido_por.nombre}</span>{" "}
                  <span className="text-neutro-400">· {hace(v.subido_en)}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-[13px] text-neutro-600">{formatoBytes(v.tamano)}</td>
                <td className="px-4 py-2.5 text-right font-mono text-[13px] text-neutro-600">{d.n_versiones}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
