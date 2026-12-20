"use client";

import Link from "next/link";
import { useState } from "react";

import { useProyectos } from "@/hooks/use-archivos";
import { hace } from "@/lib/formato";
import { boton, EstadoVacio, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { ConfirmarBorrado, FormularioProyecto, MenuProyecto } from "./formularios-proyecto";
import { Migas } from "./migas";

export function ListaProyectos() {
  const { data, error, isLoading } = useProyectos();
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Migas items={[{ texto: "Proyectos" }]} />
          <h1 className="text-titulo-l font-semibold tracking-tight text-texto">Proyectos</h1>
          <p className="mt-1 text-cuerpo text-texto-2">
            Planos y normativa de cada obra, con historial de versiones y listos para el agente.
          </p>
        </div>
        {!creando && (
          <button className={boton.primario} onClick={() => setCreando(true)}>
            <span aria-hidden>+</span> Nuevo proyecto
          </button>
        )}
      </div>

      {creando && <FormularioProyecto alCerrar={() => setCreando(false)} />}

      <Tarjeta>
        {isLoading && <FilasEsqueleto filas={3} />}
        {error && <MensajeError error={error} className="m-4" />}
        {data && data.length === 0 && (
          <EstadoVacio titulo="Todavía no hay proyectos">
            Crea el primero con “Nuevo proyecto” y luego arrastra ahí tus planos y normas.
          </EstadoVacio>
        )}
        {data && data.length > 0 && (
          <ul className="divide-y divide-borde">
            {data.map((p) => (
              <li key={p.id} className="relative">
                {editando === p.id ? (
                  <FormularioProyecto proyecto={p} alCerrar={() => setEditando(null)} enLinea />
                ) : borrando === p.id ? (
                  <ConfirmarBorrado proyecto={p} alCerrar={() => setBorrando(null)} />
                ) : (
                <div className="flex items-stretch">
                <Link
                  href={`/proyectos/${p.id}`}
                  className="group flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-1 py-3 pl-4 pr-2 hover:bg-fondo focus-visible:bg-fondo"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-texto group-hover:text-acento">{p.nombre}</p>
                    <p className="truncate text-cuerpo text-texto-2">{p.descripcion || "Sin descripción"}</p>
                  </div>
                  <dl className="flex gap-5 text-cuerpo">
                    <div className="text-right">
                      <dt className="text-rotulo uppercase tracking-wide text-texto-3">Planos</dt>
                      <dd className="font-mono text-texto">{p.n_planos}</dd>
                    </div>
                    <div className="text-right">
                      <dt className="text-rotulo uppercase tracking-wide text-texto-3">Normas</dt>
                      <dd className="font-mono text-texto">{p.n_normas}</dd>
                    </div>
                    <div className="w-32 text-right">
                      <dt className="text-rotulo uppercase tracking-wide text-texto-3">Actualizado</dt>
                      <dd className="text-texto-2">{hace(p.actualizado_en)}</dd>
                    </div>
                  </dl>
                </Link>
                <MenuProyecto nombre={p.nombre} alEditar={() => setEditando(p.id)} alBorrar={() => setBorrando(p.id)} />
                </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
}
