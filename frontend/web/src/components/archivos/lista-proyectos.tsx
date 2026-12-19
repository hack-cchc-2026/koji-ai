"use client";

import Link from "next/link";
import { useState } from "react";
import { useSWRConfig } from "swr";

import { crearProyecto } from "@/api/archivos";
import { useProyectos } from "@/hooks/use-archivos";
import { hace } from "@/lib/formato";
import { boton, campo, EstadoVacio, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";

export function ListaProyectos() {
  const { data, error, isLoading } = useProyectos();
  const [creando, setCreando] = useState(false);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-neutro-900">Proyectos</h1>
          <p className="mt-1 text-sm text-neutro-500">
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
          <ul className="divide-y divide-neutro-100">
            {data.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/proyectos/${p.id}`}
                  className="group flex flex-wrap items-center gap-x-6 gap-y-1 px-4 py-3 hover:bg-neutro-50 focus-visible:bg-neutro-50"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-neutro-900 group-hover:text-acento-700">{p.nombre}</p>
                    <p className="truncate text-sm text-neutro-500">{p.descripcion || "Sin descripción"}</p>
                  </div>
                  <dl className="flex gap-5 text-sm">
                    <div className="text-right">
                      <dt className="text-[11px] uppercase tracking-wide text-neutro-400">Planos</dt>
                      <dd className="font-mono text-neutro-900">{p.n_planos}</dd>
                    </div>
                    <div className="text-right">
                      <dt className="text-[11px] uppercase tracking-wide text-neutro-400">Normas</dt>
                      <dd className="font-mono text-neutro-900">{p.n_normas}</dd>
                    </div>
                    <div className="w-32 text-right">
                      <dt className="text-[11px] uppercase tracking-wide text-neutro-400">Actualizado</dt>
                      <dd className="text-neutro-600">{hace(p.actualizado_en)}</dd>
                    </div>
                  </dl>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
    </div>
  );
}

function FormularioProyecto({ alCerrar }: { alCerrar: () => void }) {
  const { mutate } = useSWRConfig();
  const [nombre, setNombre] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim()) return;
    setEnviando(true);
    setError(null);
    try {
      await crearProyecto(nombre.trim(), descripcion.trim() || undefined);
      await mutate("archivos/proyectos");
      alCerrar();
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Tarjeta titulo="Nuevo proyecto">
      <form onSubmit={enviar} className="grid gap-3 p-4 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutro-700">Nombre</span>
          <input
            autoFocus
            required
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Edificio Los Aromos"
            className={campo}
          />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block font-medium text-neutro-700">
            Descripción <span className="font-normal text-neutro-400">(opcional)</span>
          </span>
          <input
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
            placeholder="Vivienda en altura, 12 pisos, Ñuñoa"
            className={campo}
          />
        </label>
        <div className="flex gap-2">
          <button type="button" className={boton.secundario} onClick={alCerrar}>
            Cancelar
          </button>
          <button type="submit" className={boton.primario} disabled={enviando || !nombre.trim()}>
            {enviando ? "Creando…" : "Crear"}
          </button>
        </div>
        {error != null && <MensajeError error={error} className="sm:col-span-3" />}
      </form>
    </Tarjeta>
  );
}
