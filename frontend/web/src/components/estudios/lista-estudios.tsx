"use client";

import Link from "next/link";

import { useEstudios } from "@/hooks/use-estudios";
import { hace } from "@/lib/formato";
import { EstadoVacio, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { Migas } from "@/components/archivos/migas";
import { FASES, PildoraEstudio } from "./comun";

export function ListaEstudios() {
  const { data, error } = useEstudios();
  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <Migas items={[{ texto: "Estudios" }]} />
        <h1 className="text-titulo-l font-bold tracking-tight text-texto">Estudios de proyectos</h1>
        <p className="max-w-prose text-cuerpo text-texto-2">
          Lo que el agente aprendió de las carpetas de proyectos de una empresa: calidad de los datos, casos de
          interferencias resueltas y cómo revisa cada disciplina. Se inician desde Claude con la rutina
          <span className="font-mono"> estudiar_proyectos</span> del conector de Muzubi.
        </p>
      </div>
      <Tarjeta titulo="Estudios">
        {error ? (
          <MensajeError error={error} className="m-4" servicio="agentes" />
        ) : !data ? (
          <FilasEsqueleto filas={3} />
        ) : data.length === 0 ? (
          <EstadoVacio titulo="Todavía no hay estudios">
            En Claude Code, con el conector de Muzubi, corre el prompt estudiar_proyectos sobre la carpeta de proyectos.
          </EstadoVacio>
        ) : (
          <ul className="divide-y divide-borde">
            {data.map((e) => (
              <li key={e.id}>
                <Link href={`/estudios/${e.id}`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-superficie-2">
                  <div className="min-w-0">
                    <p className="text-cuerpo font-semibold text-texto">{e.nombre}</p>
                    <p className="text-meta text-texto-2">
                      <span className="font-mono">{e.carpeta}</span> · {e.proyectos.length} proyectos · {e.creado_por} · {hace(e.creado_en)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-meta text-texto-2">{FASES.find((f) => f.fase === e.fase)?.texto}</span>
                    <PildoraEstudio estado={e.estado} />
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </main>
  );
}
