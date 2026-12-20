"use client";

import Link from "next/link";

import type { Resultado } from "@/api/estudios-tipos";
import { useEstudios } from "@/hooks/use-estudios";
import { hace } from "@/lib/formato";
import { FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { Migas } from "@/components/archivos/migas";
import { ComoPedirEstudio, EjemploPedido } from "./como-pedir";
import { Carpeta, FASES, Persona, PildoraEstudio, plural } from "./comun";

export function ListaEstudios() {
  const { data, error } = useEstudios();
  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <Migas items={[{ texto: "Estudios" }]} />
        <h1 className="text-titulo-l font-bold tracking-tight text-texto">Estudios de proyectos</h1>
        <p className="max-w-prose text-cuerpo text-texto-2">Cómo revisa y decide la empresa, aprendido de sus proyectos anteriores.</p>
        {/* div, no p: el popover lleva bloques adentro y un p no puede contenerlos (error de hidratación). */}
        <div className="max-w-prose text-meta text-texto-3">
          Los estudios los crea el agente de Muzubi desde Claude o ChatGPT, leyendo la carpeta de proyectos de tu empresa. Aquí revisas lo que aprendió y apruebas qué usan los agentes.{" "}
          <ComoPedirEstudio />
        </div>
      </div>
      <Tarjeta>
        {error ? (
          <MensajeError error={error} className="m-4" servicio="agentes" />
        ) : !data ? (
          <FilasEsqueleto filas={3} />
        ) : data.length === 0 ? (
          <div className="mx-auto max-w-md space-y-3 px-4 py-10 text-center">
            <p className="text-cuerpo font-medium text-texto">Todavía no hay estudios</p>
            <p className="text-cuerpo text-texto-2">
              Los estudios los crea el agente de Muzubi desde Claude o ChatGPT, leyendo la carpeta de proyectos de tu empresa. Pídelo así:
            </p>
            <EjemploPedido />
          </div>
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
