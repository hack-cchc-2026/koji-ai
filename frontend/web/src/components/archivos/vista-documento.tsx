"use client";

import Link from "next/link";
import { useState } from "react";

import { urlDescarga } from "@/api/archivos";
import type { Version } from "@/api/archivos-tipos";
import { useDocumento, useProyecto } from "@/hooks/use-archivos";
import { formatoBytes } from "@/lib/formato";
import { boton, cx, FilasEsqueleto, IconoTipo, Insignia, MensajeError, Tarjeta } from "@/components/ui";
import { BotonReprocesar } from "./boton-reprocesar";
import { LineaVersiones } from "./linea-versiones";
import { Migas } from "./migas";
import { ZonaSubida } from "./zona-subida";
import { RevisionesDelPlano } from "@/components/agentes/panel-revisiones";
import { PanelAgente } from "./panel-agente";
import { SelectorVersiones } from "./selector-versiones";

export function VistaDocumento({ pid, did, vistaInicial = "lienzo" }: { pid: string; did: string; vistaInicial?: "lienzo" | "datos" | "revisiones" }) {
  const { data: doc, error, isLoading, mutate } = useDocumento(did);
  const { data: proyecto } = useProyecto(pid);
  const [elegida, setElegida] = useState<string | null>(null);
  // En un plano el historial parte cerrado para que el lienzo tenga todo el ancho; en una norma, abierto.
  const [historialElegido, setHistorial] = useState<boolean | null>(null);
  const [vista, setVista] = useState<"lienzo" | "datos" | "revisiones">(vistaInicial);

  if (error) {
    return (
      <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-6 sm:px-6">
        <MensajeError error={error} />
      </main>
    );
  }

  const esPlano = doc?.tipo === "plano";
  const versiones = doc?.versiones ?? [];
  const historial = historialElegido ?? (doc?.tipo !== "plano" && versiones.length > 1);
  // Más nueva primero (así llegan del backend).
  const version: Version | undefined = versiones.find((v) => v.id === elegida) ?? versiones[0];

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Migas
            items={[
              { texto: "Proyectos", href: "/" },
              { rotulo: "Proy.", texto: proyecto?.nombre ?? "Proyecto", href: `/proyectos/${pid}` },
              { rotulo: doc?.tipo === "norma" ? "Norma" : "Plano", texto: doc?.nombre ?? "…" },
              ...(esPlano ? [{ rotulo: "Vista", texto: vista === "lienzo" ? "Lienzo" : vista === "datos" ? "Datos" : "Revisiones" }] : []),
            ]}
          />
          <h1 className="flex items-center gap-2 text-titulo-l font-semibold tracking-tight text-texto">
            {doc && <IconoTipo tipo={doc.tipo} className="size-5" />}
            {doc?.nombre ?? "Cargando documento…"}
          </h1>
          {doc && (
            <p className="flex flex-wrap items-center gap-2 text-cuerpo text-texto-2">
              {doc.tipo === "plano" ? "Plano" : "Norma"}
              {doc.alcance && <Insignia>{doc.alcance === "general" ? "General" : "Local"}</Insignia>}
              <span>·</span>
              <span>
                <span className="font-mono text-texto">{doc.n_versiones}</span> {doc.n_versiones === 1 ? "versión" : "versiones"}
              </span>
            </p>
          )}
        </div>
        {doc && versiones.length >= 2 && <SelectorVersiones pid={pid} did={did} versiones={versiones} />}
      </div>

      {isLoading && <FilasEsqueleto filas={5} />}

      {doc && <ZonaSubida pid={pid} documentos={[doc]} destino={doc} alSubir={() => mutate()} compacta />}

      {/* Un plano siempre tiene las mismas vistas, como las pestañas de vista de Revit */}
      {esPlano && version && (
        <div className="flex items-end border-b border-borde" role="tablist" aria-label="Vista del plano">
          {([
            ["lienzo", "Lienzo", "El dibujo y sus interferencias"],
            ["datos", "Datos", "Lo que leyó el agente"],
            ["revisiones", "Revisiones", "Lo que dijeron los agentes"],
          ] as const).map(([v, t, d]) => (
            <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => {
                setVista(v);
                // La pestaña queda en la dirección: «atrás» y los enlaces vuelven a la misma vista.
                const url = new URL(window.location.href);
                if (v === "lienzo") url.searchParams.delete("vista");
                else url.searchParams.set("vista", v);
                window.history.replaceState(null, "", url);
              }}
              className={cx("-mb-px flex items-baseline gap-2 border-b-2 px-4 py-2.5", vista === v ? "border-acento text-texto" : "border-transparent text-texto-2 hover:text-texto")}>
              <span className="text-cuerpo font-medium">{t}</span>
              <span className="hidden text-meta text-texto-3 md:inline">{d}</span>
            </button>
          ))}
          {versiones.length >= 2 && (
            <Link href={`/proyectos/${pid}/documentos/${did}/comparar?a=${versiones[1].numero}&b=${versiones[0].numero}`}
              className="-mb-px flex items-baseline gap-2 border-b-2 border-transparent px-4 py-2.5 text-texto-2 hover:text-texto">
              <span className="text-cuerpo font-medium">Comparar</span>
              <span className="hidden text-meta text-texto-3 md:inline">v{versiones[1].numero} → v{versiones[0].numero}</span>
            </Link>
          )}
        </div>
      )}

      {esPlano && vista === "revisiones" && version && <RevisionesDelPlano pid={pid} versiones={versiones} version={version} />}

      {doc && version && (!esPlano || vista !== "revisiones") && (
        <div className={cx("grid gap-5", historial && "lg:grid-cols-[320px_minmax(0,1fr)]")}>
          {historial && (
            <Tarjeta
              titulo="Historial de versiones"
              accion={
                <button type="button" className={boton.fantasma} onClick={() => setHistorial(false)} aria-label="Ocultar historial de versiones" title="Ocultar historial">
                  ⟨
                </button>
              }
            >
              <LineaVersiones versiones={versiones} elegida={version.id} alElegir={setElegida} />
            </Tarjeta>
          )}

          <Tarjeta
            titulo={
              <span>
                Qué ve el agente · <span className="font-mono">v{version.numero}</span>
              </span>
            }
            accion={
              <span className="flex items-center gap-2">
                {!historial && (
                  <button type="button" className={boton.fantasma} onClick={() => setHistorial(true)}>
                    ⟩ Historial · <span className="font-mono">v{version.numero}</span>
                  </button>
                )}
                <BotonReprocesar version={version} alEncolar={() => mutate()} />
                <a href={urlDescarga(version.id)} className={boton.secundario} download>
                  Descargar original <span className="font-mono text-meta text-texto-2">{formatoBytes(version.tamano)}</span>
                </a>
              </span>
            }
          >
            <PanelAgente version={version} pid={pid} vista={vista === "datos" ? "datos" : "lienzo"} />
          </Tarjeta>
        </div>
      )}


      {doc && versiones.length < 2 && (
        <p className="text-cuerpo text-texto-2">
          Cuando subas otra versión podrás compararlas aquí.{" "}
          <Link href={`/proyectos/${pid}`} className="text-acento hover:underline">
            Volver al proyecto
          </Link>
        </p>
      )}
    </main>
  );
}
