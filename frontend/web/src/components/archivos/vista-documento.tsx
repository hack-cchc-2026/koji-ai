"use client";

import { useState } from "react";

import { urlDescarga } from "@/api/archivos";
import type { Version } from "@/api/archivos-tipos";
import { useDocumento, useProyecto } from "@/hooks/use-archivos";
import { useRevisiones } from "@/hooks/use-agentes";
import { formatoBytes, hace } from "@/lib/formato";
import { boton, cx, FilasEsqueleto, IconoRevision, IconoTipo, Insignia, MensajeError, Tarjeta } from "@/components/ui";
import { Persona } from "@/components/estudios/comun";
import { BotonReprocesar } from "./boton-reprocesar";
import { LineaVersiones } from "./linea-versiones";
import { Migas } from "./migas";
import { ZonaSubida } from "./zona-subida";
import { RevisionesDelPlano } from "@/components/agentes/panel-revisiones";
import { PanelAgente } from "./panel-agente";
import { SelectorVersiones } from "./selector-versiones";
import { QueEsEsto } from "@/components/texto-recortable";

export function VistaDocumento({ pid, did, vistaInicial = "lienzo" }: { pid: string; did: string; vistaInicial?: "lienzo" | "datos" | "revisiones" }) {
  const { data: doc, error, isLoading, mutate } = useDocumento(did);
  const { data: proyecto } = useProyecto(pid);
  const [elegida, setElegida] = useState<string | null>(null);
  // En un plano el historial parte cerrado para que el lienzo tenga todo el ancho; en una norma, abierto.
  const [historialElegido, setHistorial] = useState<boolean | null>(null);
  const [vista, setVista] = useState<"lienzo" | "datos" | "revisiones">(vistaInicial);
  const [subir, setSubir] = useState(false);
  const revisiones = useRevisiones(pid);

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
  // Revisiones de coordinación de este plano (de cualquiera de sus versiones) y de la versión a la vista.
  const idsVersiones = new Set(versiones.map((v) => v.id));
  const delPlano = (revisiones.data ?? []).filter((r) => idsVersiones.has(r.version_id));
  const deEsta = delPlano.filter((r) => r.version_id === version?.id);

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Migas
            items={[
              { texto: "Proyectos", href: "/" },
              { rotulo: "Proyecto", texto: proyecto?.nombre ?? "Proyecto", href: `/proyectos/${pid}` },
              { rotulo: doc?.tipo === "norma" ? "Norma" : "Plano", texto: doc?.nombre ?? "…", icono: doc?.tipo },
            ]}
          />
          {/* Identidad de la pantalla: esto es el documento entregado, no una revisión. */}
          {doc && <p className="rotulo">{esPlano ? "Plano · dibujo entregado" : "Norma · texto normativo"}</p>}
          <h1 className="flex items-center gap-2 text-titulo-l font-semibold tracking-tight text-texto">
            {doc && <IconoTipo tipo={doc.tipo} className="size-5" />}
            {doc?.nombre ?? "Cargando documento…"}
          </h1>
          {doc && version && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-texto-2">
              <span className="font-mono text-texto">v{version.numero}</span>
              {doc.n_versiones > 1 && <span className="text-texto-3">de {doc.n_versiones}</span>}
              {doc.alcance && <Insignia>{doc.alcance === "general" ? "General" : "Local"}</Insignia>}
              <span aria-hidden>·</span>
              <span>subido por <Persona quien={version.subido_por.nombre} className="text-texto" /> {hace(version.subido_en)}</span>
              {esPlano && revisiones.data && (
                <>
                  <span aria-hidden>·</span>
                  {deEsta.length === 0 ? (
                    <span className="text-texto-3">aún sin revisar con esta versión</span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5">
                      <IconoRevision className="size-3.5 text-texto-2" />
                      revisado {hace(deEsta[0].creado_en)} · <span className="font-mono">{deEsta[0].n_observaciones}</span>{" "}
                      {deEsta[0].n_observaciones === 1 ? "observación" : "observaciones"}
                    </span>
                  )}
                </>
              )}
            </p>
          )}
        </div>
        {doc && (
          <div className="flex flex-wrap items-center gap-3">
            {versiones.length >= 2 && <SelectorVersiones pid={pid} did={did} versiones={versiones} />}
            <button type="button" className={boton.secundario} onClick={() => setSubir((v) => !v)} aria-expanded={subir}>
              {subir ? "Cerrar subida" : "Subir versión"}
            </button>
          </div>
        )}
      </div>

      {isLoading && <FilasEsqueleto filas={5} />}

      {doc && subir && <ZonaSubida pid={pid} documentos={[doc]} destino={doc} alSubir={() => mutate()} compacta />}

      {/* Un plano siempre tiene las mismas vistas, como las pestañas de vista de Revit */}
      {esPlano && version && (
        <div className="flex items-end border-b border-borde" role="tablist" aria-label="Vista del plano">
          {([
            ["lienzo", "Dibujo", "El dibujo entregado y sus capas"],
            ["datos", "Lectura", "Qué leyó Muzubi del archivo: capas, recintos, textos y bloques"],
            ["revisiones", "Revisiones", "Revisiones de coordinación: lo que encontraron los especialistas"],
          ] as const).map(([v, t, d]) => (
            <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => {
                setVista(v);
                // La pestaña queda en la dirección: «atrás» y los enlaces vuelven a la misma vista.
                const url = new URL(window.location.href);
                if (v === "lienzo") url.searchParams.delete("vista");
                else url.searchParams.set("vista", v);
                window.history.replaceState(null, "", url);
              }}
              title={d}
              className={cx("-mb-px inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-cuerpo font-medium", vista === v ? "border-acento text-texto" : "border-transparent text-texto-2 hover:text-texto")}>
              {v === "revisiones" && <IconoRevision className="size-3.5 text-current" />}
              {t}
              {v === "revisiones" && delPlano.length > 0 && <span className="font-mono text-meta text-texto-3">{delPlano.length}</span>}
            </button>
          ))}
        </div>
      )}

      {esPlano && vista === "revisiones" && version && (
        <div className="space-y-4">
          <div className="flex max-w-prose items-start gap-3">
            <IconoRevision className="mt-0.5 size-5 shrink-0 text-texto-2" />
            <div className="space-y-1">
              <p className="text-cuerpo text-texto-2">
                <span className="font-medium text-texto">Revisiones de coordinación.</span> Cuatro especialistas revisan una versión contra las normas.
              </p>
              <QueEsEsto>
                <ul className="list-disc space-y-0.5 pl-4">
                  <li>Cada revisión es aparte del plano y deja observaciones.</li>
                  <li>El dibujo no cambia; lo que encontraron se abre en la revisión.</li>
                </ul>
              </QueEsEsto>
            </div>
          </div>
          <RevisionesDelPlano pid={pid} versiones={versiones} version={version} />
        </div>
      )}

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
                {esPlano && vista === "lienzo" ? "Dibujo" : "Qué leyó Muzubi"} · <span className="font-mono">v{version.numero}</span>
              </span>
            }
            accion={
              <span className="flex items-center gap-2">
                {!historial && (
                  <button type="button" className={boton.fantasma} onClick={() => setHistorial(true)}>
                    ⟩ Historial · <span className="font-mono">v{version.numero}</span>
                  </button>
                )}
                <a href={urlDescarga(version.id)} className={boton.fantasma} download>
                  Descargar original <span className="font-mono text-meta text-texto-3">{formatoBytes(version.tamano)}</span>
                </a>
                <BotonReprocesar version={version} alEncolar={() => mutate()} />
              </span>
            }
          >
            <PanelAgente version={version} pid={pid} vista={vista === "datos" ? "datos" : "lienzo"} />
          </Tarjeta>
        </div>
      )}


      {doc && versiones.length < 2 && (
        <p className="text-meta text-texto-3">Con una segunda versión podrás compararlas.</p>
      )}
    </main>
  );
}
