"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";

import type { Documento } from "@/api/archivos-tipos";
import { errorLegible, formatoBytes, hace } from "@/lib/formato";
import { EstadoVacio, Insignia, PildoraEstado } from "@/components/ui";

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
      <table className="w-full min-w-180 text-cuerpo">
        <thead>
          <tr className="border-b border-borde text-left text-rotulo font-medium uppercase tracking-wide text-texto-2">
            <th className="w-2/5 px-4 py-2 font-medium">Nombre</th>
            <th className="px-3 py-2 font-medium">Versión</th>
            <th className="px-3 py-2 font-medium">Estado</th>
            <th className="px-3 py-2 font-medium">Subido por</th>
            <th className="px-3 py-2 text-right font-medium">Tamaño</th>
            <th className="px-4 py-2 text-right font-medium">Versiones</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-borde">
          {documentos.map((d) => {
            const v = d.ultima_version;
            const href = `/proyectos/${pid}/documentos/${d.id}`;
            return (
              <tr
                key={d.id}
                onClick={() => router.push(href)}
                className="cursor-pointer hover:bg-fondo"
              >
                <td className="max-w-0 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    {/* El enlace da navegación por teclado; la fila entera es clicable con mouse. */}
                    <Link
                      href={href}
                      onClick={(e) => e.stopPropagation()}
                      className="truncate font-medium text-texto hover:text-acento"
                      title={d.nombre}
                    >
                      {d.nombre}
                    </Link>
                    {d.alcance && <Insignia>{d.alcance === "general" ? "General" : "Local"}</Insignia>}
                    {v.conflicto && <Insignia tono="ambar">Conflicto</Insignia>}
                  </div>
                  {/* «Versión N» es el mensaje por defecto y ya está en la columna Versión. */}
                  {v.mensaje && !/^versi[oó]n \d+$/i.test(v.mensaje.trim()) && <p className="truncate text-meta text-texto-2">{v.mensaje}</p>}
                </td>
                <td className="px-3 py-2.5">
                  <span className="font-mono text-meta font-medium text-texto" title={`Versión ${v.numero}`}>
                    v{v.numero}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <PildoraEstado estado={v.estado} posicion={posiciones.get(v.id)} titulo={v.estado === "error" ? errorLegible(v.error) : undefined} />
                </td>
                <td className="whitespace-nowrap px-3 py-2.5">
                  <span className="text-texto">{v.subido_por.nombre}</span>{" "}
                  <span className="text-texto-3">· {hace(v.subido_en)}</span>
                </td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right font-mono text-meta text-texto-2">{formatoBytes(v.tamano)}</td>
                <td className="px-4 py-2.5 text-right font-mono text-meta text-texto-2">{d.n_versiones}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
