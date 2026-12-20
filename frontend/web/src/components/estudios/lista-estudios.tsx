"use client";

import Link from "next/link";

import type { Resultado } from "@/api/estudios-tipos";
import { useEstudios } from "@/hooks/use-estudios";
import { hace } from "@/lib/formato";
import { EstadoVacio, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { Migas } from "@/components/archivos/migas";
import { Carpeta, FASES, Persona, PildoraEstudio, plural } from "./comun";

export function ListaEstudios() {
  const { data, error } = useEstudios();
  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <Migas items={[{ texto: "Estudios" }]} />
        <h1 className="text-titulo-l font-bold tracking-tight text-texto">Estudios de proyectos</h1>
        <p className="max-w-prose text-cuerpo text-texto-2">Cómo revisa y decide la empresa, aprendido de sus proyectos anteriores.</p>
      </div>
      <Tarjeta>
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
                    <p className="text-cuerpo text-texto-2">
                      {plural(e.proyectos.length, "proyecto", "proyectos")}
                      {e.resultado && <> · {plural(criteriosDe(e.resultado), "criterio", "criterios")}</>}
                    </p>
                    <p className="text-meta text-texto-3">
                      <Carpeta ruta={e.carpeta} /> · <Persona quien={e.creado_por} /> · {hace(e.creado_en)}
                    </p>
                  </div>
                  {e.estado === "en_curso" && (
                    <div className="flex items-center gap-3">
                      <span className="text-meta text-texto-2">{FASES.find((f) => f.fase === e.fase)?.texto}</span>
                      <PildoraEstudio estado={e.estado} />
                    </div>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </main>
  );
}

const criteriosDe = (r: Resultado) => r.coordinador.criterios.length + r.perfiles.reduce((n, p) => n + p.criterios.length, 0);
