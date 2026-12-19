"use client";

import Link from "next/link";
import { useState } from "react";

import { urlDescarga } from "@/api/archivos";
import type { Version } from "@/api/archivos-tipos";
import { useDocumento, useProyecto } from "@/hooks/use-archivos";
import { formatoBytes } from "@/lib/formato";
import { boton, FilasEsqueleto, IconoTipo, Insignia, MensajeError, Tarjeta } from "@/components/ui";
import { BotonReprocesar } from "./boton-reprocesar";
import { LineaVersiones } from "./linea-versiones";
import { Migas } from "./migas";
import { PanelAgente } from "./panel-agente";
import { SelectorVersiones } from "./selector-versiones";

export function VistaDocumento({ pid, did }: { pid: string; did: string }) {
  const { data: doc, error, isLoading, mutate } = useDocumento(did);
  const { data: proyecto } = useProyecto(pid);
  const [elegida, setElegida] = useState<string | null>(null);

  if (error) {
    return (
      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6">
        <MensajeError error={error} />
      </main>
    );
  }

  const versiones = doc?.versiones ?? [];
  // Más nueva primero (así llegan del backend).
  const version: Version | undefined = versiones.find((v) => v.id === elegida) ?? versiones[0];

  return (
    <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Migas
            items={[
              { texto: "Proyectos", href: "/" },
              { texto: proyecto?.nombre ?? "Proyecto", href: `/proyectos/${pid}` },
              { texto: doc?.nombre ?? "…" },
            ]}
          />
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight text-neutro-900">
            {doc && <IconoTipo tipo={doc.tipo} className="size-5" />}
            {doc?.nombre ?? "Cargando documento…"}
          </h1>
          {doc && (
            <p className="flex flex-wrap items-center gap-2 text-sm text-neutro-500">
              {doc.tipo === "plano" ? "Plano" : "Norma"}
              {doc.alcance && <Insignia>{doc.alcance === "general" ? "General" : "Local"}</Insignia>}
              <span>·</span>
              <span>
                <span className="font-mono text-neutro-900">{doc.n_versiones}</span> {doc.n_versiones === 1 ? "versión" : "versiones"}
              </span>
            </p>
          )}
        </div>
        {doc && versiones.length >= 2 && <SelectorVersiones pid={pid} did={did} versiones={versiones} />}
      </div>

      {isLoading && <FilasEsqueleto filas={5} />}

      {doc && version && (
        <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)]">
          <Tarjeta titulo="Historial de versiones">
            <LineaVersiones versiones={versiones} elegida={version.id} alElegir={setElegida} />
          </Tarjeta>

          <Tarjeta
            titulo={
              <span>
                Qué ve el agente · <span className="font-mono">v{version.numero}</span>
              </span>
            }
            accion={
              <span className="flex items-center gap-2">
                <BotonReprocesar version={version} alEncolar={() => mutate()} />
                <a href={urlDescarga(version.id)} className={boton.secundario} download>
                  Descargar original <span className="font-mono text-xs text-neutro-500">{formatoBytes(version.tamano)}</span>
                </a>
              </span>
            }
          >
            <PanelAgente version={version} />
          </Tarjeta>
        </div>
      )}

      {doc && versiones.length < 2 && (
        <p className="text-sm text-neutro-500">
          Cuando alguien suba otra versión con el mismo nombre podrás compararlas aquí.{" "}
          <Link href={`/proyectos/${pid}`} className="text-acento-700 hover:underline">
            Volver al proyecto
          </Link>
        </p>
      )}
    </main>
  );
}
