"use client";

import { useCallback, useMemo, useState } from "react";

import type { ComparacionPlano, EntidadPlano } from "@/api/archivos-tipos";
import { useChoques, useExtraccion } from "@/hooks/use-archivos";
import { cx, EstadoVacio, MensajeError, Tarjeta } from "@/components/ui";
import { numero } from "@/lib/formato";
import { colorAci, type Estilo, LienzoCad } from "./lienzo-cad";
import { unidadesReales } from "./panel-agente";

// Mismos colores que backend/files/src/comparar.ts. El lienzo es oscuro en ambos temas.
const ESTILOS: Record<string, Estilo> = {
  "sin-cambio": { id: "sin-cambio", color: "#5c636c" },
  eliminado: { id: "eliminado", color: "#e69f00", ancho: 2, guion: true },
  modificado: { id: "modificado", color: "#cc79a7", ancho: 2 },
  agregado: { id: "agregado", color: "#56b4e9", ancho: 2 },
};

/** Superposición de A y B en el lienzo: B completo, más lo que se eliminó de A. */
function useSuperposicion(comp: ComparacionPlano) {
  const { data: exA, error: eA } = useExtraccion(comp.a.id, comp.a.procesado_en);
  const { data: exB, error: eB } = useExtraccion(comp.b.id, comp.b.procesado_en);
  return useMemo(() => {
    if (eA || eB) return { error: (eA ?? eB) as Error, datos: null };
    if (exA?.tipo !== "plano" || exB?.tipo !== "plano") return null;
    const elim = new Set(comp.cambios.eliminadas);
    const eliminadas = exA.entidades.filter((e) => elim.has(e.h));
    const deA = new WeakSet<EntidadPlano>(eliminadas);
    const agr = new Set(comp.cambios.agregadas);
    const mod = new Set(comp.cambios.modificadas);
    const capas = new Map<string, { nombre: string; color: string; entidades: number }>();
    for (const c of [...exB.capas, ...exA.capas]) if (!capas.has(c.nombre)) capas.set(c.nombre, { nombre: c.nombre, color: colorAci(c.color), entidades: c.entidades });
    const estiloDe = (e: EntidadPlano) =>
      deA.has(e) ? ESTILOS.eliminado : agr.has(e.h) ? ESTILOS.agregado : mod.has(e.h) ? ESTILOS.modificado : ESTILOS["sin-cambio"];
    return { error: null, datos: { entidades: [...exB.entidades, ...eliminadas], capas: [...capas.values()], estiloDe, unidades: unidadesReales(exB) } };
  }, [exA, exB, eA, eB, comp.cambios]);
}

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
  const sup = useSuperposicion(comp);
  const { data: choques, isLoading: cargandoChoques } = useChoques(comp.b.id, comp.b.procesado_en);
  const fn = sup?.datos?.estiloDe ?? null;
  const estiloDe = useCallback((e: EntidadPlano) => (fn ? fn(e) : ESTILOS["sin-cambio"]), [fn]);

  return (
    <div className="space-y-5">
      {/* Ver: mostrar u ocultar cada tipo de cambio */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Qué mostrar en el plano">
        <span className="rotulo mr-1">Ver</span>
        {FILTROS.map((f) => {
          const vacio = r[f.campo] === 0;
          const visible = !vacio && !ocultas.includes(f.clase);
          return (
            <button
              key={f.clase}
              type="button"
              disabled={vacio}
              title={vacio ? `No hay ${f.texto.toLowerCase()}` : undefined}
              aria-pressed={visible}
              onClick={() => setOcultas((o) => (visible ? [...o, f.clase] : o.filter((c) => c !== f.clase)))}
              className={cx(
                "inline-flex items-center gap-2 border px-2.5 py-1 text-meta",
                vacio ? "border-borde text-texto-3" : visible ? "border-borde-fuerte bg-superficie-2 text-texto" : "border-borde text-texto-3 line-through",
              )}
            >
              <span className={cx("size-2.5", visible ? f.muestra : "border border-texto-3")} aria-hidden />
              {f.texto} <span className="font-mono">{numero(r[f.campo])}</span>
            </button>
          );
        })}
        <span className="ml-auto text-meta text-texto-3">
          {comp.metodo === "handle" ? "Emparejado por identificador del DWG" : "Comparado por forma: el archivo no trae identificadores"}
        </span>
      </div>

      <div>
        {!sup ? (
          <div className="lienzo esqueleto h-[72vh] min-h-[480px] border border-borde" aria-label="Cargando el plano" />
        ) : !sup.datos ? (
          <MensajeError error={sup.error ?? new Error("No se pudo cargar el plano.")} />
        ) : (
          <LienzoCad
            entidades={sup.datos.entidades}
            // El dibujo va en gris y el color queda para los cambios: las capas no muestran su color del archivo.
            capas={sup.datos.capas.map((c) => ({ ...c, color: "var(--color-texto-3)" }))}
            estiloDe={estiloDe}
            estilosOcultos={ocultas}
            unidades={sup.datos.unidades}
            titulo={`Superposición v${comp.a.numero} + v${comp.b.numero}`}
            zonas={zonas}
            elegida={elegida}
            alElegir={setElegida}
            capasAbiertas={false}
            choques={choques?.grupos}
            totalChoques={choques?.total}
            choquesPorNivel={choques?.por_nivel}
            cargandoChoques={cargandoChoques}
          />
        )}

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
