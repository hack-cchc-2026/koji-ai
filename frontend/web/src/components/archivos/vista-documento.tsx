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
import { PanelAgente } from "./panel-agente";
import { SelectorVersiones } from "./selector-versiones";

export function VistaDocumento({ pid, did }: { pid: string; did: string }) {
  const { data: doc, error, isLoading, mutate } = useDocumento(did);
  const { data: proyecto } = useProyecto(pid);
  const [elegida, setElegida] = useState<string | null>(null);
  const [historial, setHistorial] = useState(true);

  if (error) {
    return (
      <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-6 sm:px-6">
        <MensajeError error={error} />
      </main>
    );
  }

  const versiones = doc?.versiones ?? [];
  // Más nueva primero (así llegan del backend).
  const version: Version | undefined = versiones.find((v) => v.id === elegida) ?? versiones[0];

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Migas
            items={[
              { texto: "Proyectos", href: "/" },
              { texto: proyecto?.nombre ?? "Proyecto", href: `/proyectos/${pid}` },
              { texto: doc?.nombre ?? "…" },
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

      {doc && version && (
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
            <PanelAgente version={version} pid={pid} />
          </Tarjeta>
        </div>
      )}

      {doc && versiones.length < 2 && (
        <p className="text-cuerpo text-texto-2">
          Cuando alguien suba otra versión con el mismo nombre podrás compararlas aquí.{" "}
          <Link href={`/proyectos/${pid}`} className="text-acento hover:underline">
            Volver al proyecto
          </Link>
        </p>
      )}
    </main>
  );
}
