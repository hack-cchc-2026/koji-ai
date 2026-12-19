"use client";

import Link from "next/link";

import type { Comparacion, Documento } from "@/api/archivos-tipos";
import { useChoques, useComparacion } from "@/hooks/use-archivos";
import { hace } from "@/lib/formato";
import { cx, Esqueleto, IconoTipo, Tarjeta } from "@/components/ui";

/** Documentos cuya última versión (2 o más) ya está lista y se puede comparar con la anterior. */
export const conCambios = (documentos: Documento[]) =>
  documentos
    .filter((d) => d.ultima_version.numero >= 2 && d.ultima_version.estado === "listo")
    .sort((x, y) => y.ultima_version.subido_en.localeCompare(x.ultima_version.subido_en));

/**
 * "Qué cambió": por cada documento con versión nueva, cuánto cambió respecto de la anterior.
 * Cada fila pide su comparación por separado (en paralelo); la clave de SWR es la misma que usa la
 * pantalla de comparar, así que al abrirla ya está en caché.
 */
export function ResumenCambios({ pid, documentos }: { pid: string; documentos: Documento[] }) {
  const lista = conCambios(documentos);
  if (lista.length === 0) return null;
  return (
    <Tarjeta titulo="Qué cambió" accion={<span className="text-meta text-texto-3">Última versión contra la anterior</span>}>
      <ul className="divide-y divide-borde">
        {lista.map((d) => (
          <FilaCambio key={d.id} pid={pid} doc={d} />
        ))}
      </ul>
    </Tarjeta>
  );
}

function FilaCambio({ pid, doc }: { pid: string; doc: Documento }) {
  const v = doc.ultima_version;
  const a = v.numero - 1;
  const b = v.numero;
  const { data, error, isLoading } = useComparacion(doc.id, a, b);
  const { data: choques } = useChoques(doc.tipo === "plano" ? v.id : null, v.procesado_en);
  const graves = choques?.por_nivel.grave ?? 0;
  const hrefDoc = `/proyectos/${pid}/documentos/${doc.id}`;

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <IconoTipo tipo={doc.tipo} className="shrink-0" />
        <div className="min-w-0">
          <Link href={hrefDoc} className="block truncate text-cuerpo font-medium text-texto hover:text-acento" title={doc.nombre}>
            {doc.nombre}
          </Link>
          <p className="truncate text-meta text-texto-2">
            <span className="font-mono text-texto">
              v{a} → v{b}
            </span>{" "}
            · {v.subido_por.nombre} · {hace(v.subido_en)}
            {v.mensaje && <span className="text-texto-3"> · {v.mensaje}</span>}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-3">
        {isLoading ? (
          <Esqueleto className="h-6 w-40" />
        ) : error || !data ? (
          <span className="text-meta text-texto-3">No se pudo comparar</span>
        ) : (
          <Conteos comp={data} />
        )}
        {graves > 0 && (
          <Link
            href={hrefDoc}
            className="inline-flex items-center gap-1.5 border border-peligro-borde px-2 py-0.5 text-meta font-medium text-peligro hover:bg-peligro-fondo"
          >
            <span className="size-2 rounded-full bg-peligro" aria-hidden />
            {graves} {graves === 1 ? "interferencia grave" : "interferencias graves"}
          </Link>
        )}
        <Link
          href={`${hrefDoc}/comparar?a=${a}&b=${b}`}
          className="whitespace-nowrap text-cuerpo font-medium text-acento underline-offset-2 hover:underline"
        >
          Ver comparación →
        </Link>
      </div>
    </li>
  );
}

function Conteos({ comp }: { comp: Comparacion }) {
  const [total, unidad, desglose] =
    comp.tipo === "plano"
      ? [
          comp.resumen.agregadas + comp.resumen.eliminadas + comp.resumen.modificadas,
          ["cambio", "cambios"],
          [
            { signo: "+", n: comp.resumen.agregadas, clase: "text-diff-agregado", texto: "agregadas" },
            { signo: "−", n: comp.resumen.eliminadas, clase: "text-diff-eliminado", texto: "eliminadas" },
            { signo: "~", n: comp.resumen.modificadas, clase: "text-diff-modificado", texto: "modificadas" },
          ],
        ]
      : [
          comp.resumen.fragmentos_cambiados,
          ["artículo", "artículos"],
          [
            { signo: "+", n: comp.resumen.lineas_agregadas, clase: "text-diff-agregado", texto: "líneas agregadas" },
            { signo: "−", n: comp.resumen.lineas_eliminadas, clase: "text-diff-eliminado", texto: "líneas eliminadas" },
          ],
        ];

  if (total === 0) return <span className="text-meta text-diff-sin-cambio">Sin cambios</span>;

  return (
    <div className="flex items-center gap-2">
      <span className="inline-flex items-baseline gap-1 px-2 py-0.5 text-meta text-diff-modificado ring-1 ring-inset ring-diff-modificado/40">
        <span className="font-mono font-semibold">{total.toLocaleString("es-CL")}</span>
        {total === 1 ? unidad[0] : unidad[1]}
      </span>
      <span className="flex gap-1.5 font-mono text-meta">
        {desglose.map((x) => (
          <span key={x.texto} className={cx(x.n === 0 ? "text-texto-3" : x.clase)} title={`${x.n} ${x.texto}`}>
            {x.signo}
            {x.n.toLocaleString("es-CL")}
          </span>
        ))}
      </span>
    </div>
  );
}
