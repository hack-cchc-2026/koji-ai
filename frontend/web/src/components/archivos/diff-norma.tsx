import type { ComparacionNorma } from "@/api/archivos-tipos";
import { cx, EstadoVacio, Tarjeta } from "@/components/ui";
import { ResumenDiff } from "./resumen-diff";

const FILA = {
  "+": "bg-diff-agregado-fondo",
  "-": "bg-diff-eliminado-fondo",
  " ": "",
} as const;

const SIGNO = {
  "+": "text-diff-agregado",
  "-": "text-diff-eliminado",
  " ": "text-texto-3",
} as const;

/** Diff unificado al estilo GitHub, agrupado por fragmento (artículo o título). */
export function DiffNorma({ comp }: { comp: ComparacionNorma }) {
  const r = comp.resumen;
  return (
    <div className="space-y-5">
      <ResumenDiff
        items={[
          { tono: "agregado", signo: "+", n: r.lineas_agregadas, texto: "líneas agregadas" },
          { tono: "eliminado", signo: "−", n: r.lineas_eliminadas, texto: "líneas eliminadas" },
          { tono: "modificado", signo: "", n: r.fragmentos_cambiados, texto: "fragmentos con cambios" },
        ]}
      />
      {comp.bloques.length === 0 && (
        <Tarjeta>
          <EstadoVacio titulo="El texto es idéntico en ambas versiones" />
        </Tarjeta>
      )}
      {comp.bloques.map((b, i) => (
        <Tarjeta key={i} titulo={b.titulo ?? "Sin título"}>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse font-mono text-meta leading-6">
              <tbody>
                {b.lineas.map((l, j) => (
                  <tr key={j} className={FILA[l.tipo]}>
                    <td className="w-12 select-none border-r border-borde px-2 text-right text-texto-3">{l.na ?? ""}</td>
                    <td className="w-12 select-none border-r border-borde px-2 text-right text-texto-3">{l.nb ?? ""}</td>
                    <td className={cx("w-6 select-none text-center", SIGNO[l.tipo])}>{l.tipo === " " ? "" : l.tipo === "-" ? "−" : "+"}</td>
                    <td className="whitespace-pre-wrap break-words pr-3 text-texto">{l.texto}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Tarjeta>
      ))}
    </div>
  );
}
