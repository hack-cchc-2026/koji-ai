"use client";

import { useMemo } from "react";

import type { ComparacionPlano } from "@/api/archivos-tipos";
import { cx, EstadoVacio, Tarjeta } from "@/components/ui";
import { LeyendaDiff, ResumenDiff } from "./resumen-diff";
import { svgComoDataUrl, VistaSvg } from "./vista-svg";

const CAMBIO = {
  agregado: { texto: "Agregado", clase: "text-ok-700" },
  eliminado: { texto: "Eliminado", clase: "text-peligro-700" },
  modificado: { texto: "Modificado", clase: "text-aviso-800" },
} as const;

export function DiffPlano({ comp }: { comp: ComparacionPlano }) {
  const { resumen: r } = comp;
  // El SVG del backend se muestra como imagen (data URL), nunca como HTML.
  const src = useMemo(() => svgComoDataUrl(comp.svg), [comp.svg]);
  const th = "px-3 py-1.5 text-left text-[11px] font-medium uppercase tracking-wide text-neutro-500";

  return (
    <div className="space-y-5">
      <ResumenDiff
        items={[
          { tono: "agregado", signo: "+", n: r.agregadas, texto: "agregadas" },
          { tono: "eliminado", signo: "−", n: r.eliminadas, texto: "eliminadas" },
          { tono: "modificado", signo: "~", n: r.modificadas, texto: "modificadas" },
          { tono: "sin-cambio", signo: "", n: r.sin_cambio, texto: "sin cambio" },
        ]}
      />

      <Tarjeta
        titulo="Superposición A + B"
        accion={
          <span className="text-xs text-neutro-500">
            Emparejado por {comp.metodo === "handle" ? "identificador del DWG" : "huella de geometría"}
          </span>
        }
      >
        <div className="space-y-3 p-3">
          <LeyendaDiff />
          <VistaSvg src={src} alt={`Diferencias entre v${comp.a.numero} y v${comp.b.numero}`} />
        </div>
      </Tarjeta>

      <div className="grid gap-5 xl:grid-cols-2">
        <Tarjeta titulo="Cambios por capa">
          {comp.por_capa.length === 0 ? (
            <EstadoVacio titulo="Ninguna capa cambió" />
          ) : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-neutro-50">
                  <tr>
                    <th className={th}>Capa</th>
                    <th className={`${th} text-right`}>Agregadas</th>
                    <th className={`${th} text-right`}>Eliminadas</th>
                    <th className={`${th} text-right`}>Modificadas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutro-100 font-mono text-[13px]">
                  {comp.por_capa.map((c) => (
                    <tr key={c.capa}>
                      <td className="px-3 py-1.5">{c.capa}</td>
                      <td className={cx("px-3 py-1.5 text-right", c.agregadas ? "text-ok-700" : "text-neutro-300")}>+{c.agregadas}</td>
                      <td className={cx("px-3 py-1.5 text-right", c.eliminadas ? "text-peligro-700" : "text-neutro-300")}>−{c.eliminadas}</td>
                      <td className={cx("px-3 py-1.5 text-right", c.modificadas ? "text-aviso-800" : "text-neutro-300")}>~{c.modificadas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Tarjeta>

        <Tarjeta titulo="Cambios de texto">
          {comp.textos.length === 0 ? (
            <EstadoVacio titulo="Ningún texto cambió" />
          ) : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-neutro-50">
                  <tr>
                    <th className={th}>Cambio</th>
                    <th className={th}>Antes → Después</th>
                    <th className={th}>Capa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutro-100">
                  {comp.textos.map((t, i) => (
                    <tr key={i}>
                      <td className={cx("whitespace-nowrap px-3 py-1.5 text-xs font-medium", CAMBIO[t.cambio].clase)}>{CAMBIO[t.cambio].texto}</td>
                      <td className="px-3 py-1.5">
                        {t.antes != null && <span className="bg-peligro-50 text-peligro-800 line-through decoration-peligro-400">{t.antes}</span>}
                        {t.antes != null && t.despues != null && <span className="px-1 text-neutro-400">→</span>}
                        {t.despues != null && <span className="bg-ok-50 text-ok-800">{t.despues}</span>}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-[13px] text-neutro-600">{t.capa}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Tarjeta>
      </div>
    </div>
  );
}
