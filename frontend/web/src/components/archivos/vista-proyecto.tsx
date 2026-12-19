"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useSWRConfig } from "swr";

import type { Alcance } from "@/api/archivos-tipos";
import { useActividad, useCola, useProyecto } from "@/hooks/use-archivos";
import { numero, plural } from "@/lib/formato";
import { boton, cx, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { PanelRevisiones } from "@/components/agentes/panel-revisiones";
import { BusquedaNormas } from "./busqueda-normas";
import { ConfirmarBorrado, FormularioProyecto } from "./formularios-proyecto";
import { Migas } from "./migas";
import { ResumenCambios } from "./resumen-cambios";
import { PanelActividad, PanelCola } from "./paneles";
import { TablaDocumentos } from "./tabla-documentos";
import { ZonaSubida } from "./zona-subida";

type Pestana = "plano" | "norma";
type FiltroAlcance = Alcance | "todas";

export function VistaProyecto({ pid }: { pid: string }) {
  const { mutate } = useSWRConfig();
  const { data: proyecto, error, isLoading, ocupado } = useProyecto(pid);
  const cola = useCola(ocupado);
  const actividad = useActividad(pid, ocupado);
  const [pestana, setPestana] = useState<Pestana>("plano");
  const [accion, setAccion] = useState<"editar" | "borrar" | null>(null);
  const router = useRouter();
  const [alcance, setAlcance] = useState<FiltroAlcance>("todas");

  /** Tras subir o procesar, se refresca todo lo que depende de la cola. */
  const refrescar = () => {
    mutate(["archivos/proyecto", pid]);
    mutate(["archivos/actividad", pid]);
    mutate("archivos/cola");
  };

  // Cuando cambia el estado de alguna versión (p. ej. terminó de procesarse), la cola y la
  // actividad también cambiaron: se piden de nuevo aunque ya no haya nada pendiente.
  const firma = proyecto?.documentos.map((d) => d.ultima_version.id + d.ultima_version.estado).join() ?? "";
  useEffect(() => {
    if (!firma) return;
    mutate("archivos/cola");
    mutate(["archivos/actividad", pid]);
  }, [firma, pid, mutate]);

  if (error) {
    return (
      <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-6 sm:px-6">
        <MensajeError error={error} />
      </main>
    );
  }

  const documentos = proyecto?.documentos ?? [];
  const planos = documentos.filter((d) => d.tipo === "plano");
  const normas = documentos.filter((d) => d.tipo === "norma");
  const normasFiltradas = alcance === "todas" ? normas : normas.filter((d) => d.alcance === alcance);
  const totalVersiones = documentos.reduce((s, d) => s + d.n_versiones, 0);
  const enProceso = documentos.filter((d) => d.ultima_version.estado === "en_cola" || d.ultima_version.estado === "procesando").length;

  const posiciones = new Map<string, number>();
  for (const t of cola.data ?? []) if (t.posicion != null) posiciones.set(t.version.id, t.posicion);

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <Migas items={[{ texto: "Proyectos", href: "/" }, { rotulo: "Proy.", texto: proyecto?.nombre ?? "…" }]} />
        {proyecto && accion === "editar" ? (
          <div className="border border-borde"><FormularioProyecto proyecto={proyecto} alCerrar={() => setAccion(null)} enLinea /></div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-titulo-l font-semibold tracking-tight text-texto">{proyecto?.nombre ?? "Cargando proyecto…"}</h1>
              {proyecto && (
                <span className="flex gap-1">
                  <button type="button" className={boton.fantasma} onClick={() => setAccion("editar")}>Editar</button>
                  <button type="button" className={cx(boton.fantasma, "hover:text-peligro")} onClick={() => setAccion("borrar")}>Borrar</button>
                </span>
              )}
            </div>
            {proyecto?.descripcion && <p className="text-cuerpo text-texto-2">{proyecto.descripcion}</p>}
          </>
        )}
        {proyecto && accion === "borrar" && (
          <ConfirmarBorrado proyecto={proyecto} alCerrar={() => setAccion(null)} alBorrar={() => router.push("/")} />
        )}
        {proyecto && (
          <div className="flex flex-wrap gap-x-5 gap-y-1 pt-1 text-cuerpo text-texto-2">
            <Dato etiqueta={plural(planos.length, "plano")} valor={planos.length} />
            <Dato etiqueta={plural(normas.length, "norma")} valor={normas.length} />
            <Dato etiqueta={plural(totalVersiones, "versión", "versiones")} valor={totalVersiones} />
            {enProceso > 0 && <Dato etiqueta="en proceso" valor={enProceso} />}
            <Link href={`/proyectos/${pid}/agentes`} className="text-acento hover:underline">
              Contextos de los agentes
            </Link>
          </div>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-5">
          <ResumenCambios pid={pid} documentos={documentos} />

          {/* Con archivos, la zona de subida se achica a una línea; vacía, queda grande. */}
          <ZonaSubida pid={pid} documentos={documentos} alSubir={refrescar} compacta={!proyecto || documentos.length > 0} />

          <Tarjeta>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borde px-4">
              <div role="tablist" aria-label="Tipo de documento" className="flex gap-4">
                {(
                  [
                    ["plano", "Planos", planos.length],
                    ["norma", "Normativa", normas.length],
                  ] as const
                ).map(([valor, texto, n]) => (
                  <button
                    key={valor}
                    role="tab"
                    aria-selected={pestana === valor}
                    onClick={() => setPestana(valor)}
                    className={cx(
                      "-mb-px border-b-2 py-2.5 text-cuerpo font-medium",
                      pestana === valor ? "border-acento text-texto" : "border-transparent text-texto-2 hover:text-texto",
                    )}
                  >
                    {texto} <span className="ml-1 font-mono text-meta text-texto-3">{n}</span>
                  </button>
                ))}
              </div>
              {pestana === "norma" && (
                <div role="radiogroup" aria-label="Filtrar por alcance" className="flex gap-1 py-2 text-cuerpo">
                  {(
                    [
                      ["todas", "Todas"],
                      ["general", "General"],
                      ["local", "Local"],
                    ] as const
                  ).map(([valor, texto]) => (
                    <button
                      key={valor}
                      role="radio"
                      aria-checked={alcance === valor}
                      onClick={() => setAlcance(valor)}
                      className={cx(
                        "px-2.5 py-1",
                        alcance === valor ? "bg-superficie-2 font-medium text-texto" : "text-texto-2 hover:text-texto",
                      )}
                    >
                      {texto}
                    </button>
                  ))}
                </div>
              )}
            </div>
            {pestana === "norma" && (
              <div className="border-b border-borde p-3">
                <BusquedaNormas pid={pid} />
              </div>
            )}
            {isLoading ? (
              <FilasEsqueleto filas={4} />
            ) : pestana === "plano" ? (
              <TablaDocumentos pid={pid} documentos={planos} posiciones={posiciones} vacio="Todavía no hay planos en este proyecto" />
            ) : (
              <TablaDocumentos
                pid={pid}
                documentos={normasFiltradas}
                posiciones={posiciones}
                vacio={alcance === "todas" ? "Todavía no hay normas en este proyecto" : `No hay normas de alcance ${alcance}`}
              />
            )}
          </Tarjeta>
        </div>

        <aside className="space-y-5">
          <PanelRevisiones pid={pid} planos={planos} />
          <PanelCola pid={pid} trabajos={cola.data} error={cola.error} alProcesar={refrescar} />
          <PanelActividad pid={pid} eventos={actividad.data} error={actividad.error} />
        </aside>
      </div>
    </main>
  );
}

function Dato({ etiqueta, valor }: { etiqueta: string; valor: number }) {
  return (
    <span className="flex items-baseline gap-1">
      <span className="font-mono font-medium text-texto">{numero(valor)}</span>
      {etiqueta}
    </span>
  );
}
