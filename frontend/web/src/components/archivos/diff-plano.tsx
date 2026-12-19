"use client";

import { useState } from "react";

import type { ComparacionPlano } from "@/api/archivos-tipos";
import { boton, cx, EstadoVacio, Tarjeta } from "@/components/ui";
import { VisorPlano } from "./visor-plano";

const CAMBIO = {
  agregado: { texto: "Agregado", clase: "text-diff-agregado" },
  eliminado: { texto: "Eliminado", clase: "text-diff-eliminado" },
  modificado: { texto: "Modificado", clase: "text-diff-modificado" },
} as const;

const FILTROS = [
  { clase: "eliminado", texto: "Eliminadas", muestra: "bg-diff-eliminado", campo: "eliminadas" },
  { clase: "modificado", texto: "Modificadas", muestra: "bg-diff-modificado", campo: "modificadas" },
  { clase: "agregado", texto: "Agregadas", muestra: "bg-diff-agregado", campo: "agregadas" },
  { clase: "sin-cambio", texto: "Sin cambio", muestra: "bg-diff-sin-cambio", campo: "sin_cambio" },
] as const;

export function DiffPlano({ comp }: { comp: ComparacionPlano }) {
  const { resumen: r } = comp;
  const [ocultas, setOcultas] = useState<string[]>([]);
  const [elegida, setElegida] = useState<number | null>(null);
  const zonas = comp.zonas ?? [];
  const th = "px-3 py-1.5 text-left text-rotulo font-medium uppercase tracking-wide text-texto-2";
  const ir = (i: number) => setElegida((i + zonas.length) % zonas.length);

  return (
    <div className="space-y-5">
      {/* Ver: mostrar u ocultar cada tipo de cambio */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Qué mostrar en el plano">
        <span className="rotulo mr-1">Ver</span>
        {FILTROS.map((f) => {
          const visible = !ocultas.includes(f.clase);
          return (
            <button
              key={f.clase}
              type="button"
              aria-pressed={visible}
              onClick={() => setOcultas((o) => (visible ? [...o, f.clase] : o.filter((c) => c !== f.clase)))}
              className={cx(
                "inline-flex items-center gap-2 border px-2.5 py-1 text-meta",
                visible ? "border-borde-fuerte bg-superficie-2 text-texto" : "border-borde text-texto-3 line-through",
              )}
            >
              <span className={cx("size-2.5", visible ? f.muestra : "border border-texto-3")} aria-hidden />
              {f.texto} <span className="font-mono">{r[f.campo].toLocaleString("es-CL")}</span>
            </button>
          );
        })}
        <span className="ml-auto text-meta text-texto-3">
          Emparejado por {comp.metodo === "handle" ? "identificador del DWG" : "huella de geometría"}
        </span>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
        <VisorPlano
          svg={comp.svg}
          titulo={`Superposición v${comp.a.numero} + v${comp.b.numero}`}
          ocultas={ocultas}
          zonas={zonas}
          elegida={elegida}
          alElegir={setElegida}
        />

        <section className="flex max-h-[calc(62vh+40px)] min-h-[420px] flex-col border border-borde bg-superficie" aria-label="Zonas con cambios">
          <header className="flex items-center justify-between border-b border-borde px-4 py-2">
            <h2 className="rotulo">Zonas con cambios · {zonas.length}</h2>
          </header>
          {zonas.length === 0 ? (
            <EstadoVacio titulo="Sin cambios en el dibujo" />
          ) : (
            <ol className="flex-1 divide-y divide-borde overflow-auto">
              {zonas.map((z, i) => (
                <li key={i}>
                  <button
                    type="button"
                    onClick={() => setElegida(i)}
                    aria-current={elegida === i}
                    className={cx(
                      "flex w-full gap-3 px-4 py-2.5 text-left hover:bg-superficie-2",
                      elegida === i && "bg-superficie-2 shadow-[inset_2px_0_0_var(--color-acento)]",
                    )}
                  >
                    <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-texto font-mono text-rotulo font-semibold text-sobre-claro">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap gap-x-2 font-mono text-meta">
                        {z.eliminadas > 0 && <span className="text-diff-eliminado">−{z.eliminadas}</span>}
                        {z.modificadas > 0 && <span className="text-diff-modificado">~{z.modificadas}</span>}
                        {z.agregadas > 0 && <span className="text-diff-agregado">+{z.agregadas}</span>}
                      </span>
                      <span className="block truncate font-mono text-rotulo text-texto-3">{z.capas.join(" · ")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          )}
          {zonas.length > 0 && (
            <footer className="flex items-center justify-between border-t border-borde px-2 py-1.5">
              <button type="button" className={boton.fantasma} onClick={() => ir((elegida ?? 0) - 1)}>← Anterior</button>
              <span className="font-mono text-meta text-texto-3">
                {elegida == null ? "—" : elegida + 1} de {zonas.length}
              </span>
              <button type="button" className={boton.fantasma} onClick={() => ir(elegida == null ? 0 : elegida + 1)}>Siguiente →</button>
            </footer>
          )}
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <Tarjeta titulo="Cambios por capa">
          {comp.por_capa.length === 0 ? (
            <EstadoVacio titulo="Ninguna capa cambió" />
          ) : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-cuerpo">
                <thead className="sticky top-0 bg-fondo">
                  <tr>
                    <th className={th}>Capa</th>
                    <th className={`${th} text-right`}>Agregadas</th>
                    <th className={`${th} text-right`}>Eliminadas</th>
                    <th className={`${th} text-right`}>Modificadas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borde font-mono text-meta">
                  {comp.por_capa.map((c) => (
                    <tr key={c.capa}>
                      <td className="px-3 py-1.5">{c.capa}</td>
                      <td className={cx("px-3 py-1.5 text-right", c.agregadas ? "text-diff-agregado" : "text-texto-3")}>+{c.agregadas}</td>
                      <td className={cx("px-3 py-1.5 text-right", c.eliminadas ? "text-diff-eliminado" : "text-texto-3")}>−{c.eliminadas}</td>
                      <td className={cx("px-3 py-1.5 text-right", c.modificadas ? "text-diff-modificado" : "text-texto-3")}>~{c.modificadas}</td>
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
              <table className="w-full text-cuerpo">
                <thead className="sticky top-0 bg-fondo">
                  <tr>
                    <th className={th}>Cambio</th>
                    <th className={th}>Antes → Después</th>
                    <th className={th}>Capa</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-borde">
                  {comp.textos.map((t, i) => (
                    <tr key={i}>
                      <td className={cx("whitespace-nowrap px-3 py-1.5 text-meta font-medium", CAMBIO[t.cambio].clase)}>{CAMBIO[t.cambio].texto}</td>
                      <td className="px-3 py-1.5">
                        {t.antes != null && <span className="bg-diff-eliminado-fondo text-diff-eliminado line-through decoration-diff-eliminado">{t.antes}</span>}
                        {t.antes != null && t.despues != null && <span className="px-1 text-texto-3">→</span>}
                        {t.despues != null && <span className="bg-diff-agregado-fondo text-diff-agregado">{t.despues}</span>}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-meta text-texto-2">{t.capa}</td>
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
