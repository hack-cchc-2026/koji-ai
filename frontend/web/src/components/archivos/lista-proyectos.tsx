"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import { useProyectos } from "@/hooks/use-archivos";
import { hace } from "@/lib/formato";
import { filtrarProyectos, type OrdenProyectos } from "@/lib/proyectos";
import { boton, campo, cx, EstadoVacio, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { ConfirmarBorrado, FormularioProyecto, MenuProyecto } from "./formularios-proyecto";
import { Migas } from "./migas";

const PRIMEROS = 24;
const MIN_BUSCADOR = 6;

export function ListaProyectos() {
  const { data, error, isLoading } = useProyectos();
  const [creando, setCreando] = useState(false);
  const [editando, setEditando] = useState<string | null>(null);
  const [borrando, setBorrando] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [orden, setOrden] = useState<OrdenProyectos>("recientes");
  const [todos, setTodos] = useState(false);

  // El buscador solo aparece con más de 6 proyectos; con menos, se ven todos de un vistazo.
  const conBuscador = (data?.length ?? 0) > MIN_BUSCADOR;
  const filtrados = useMemo(() => filtrarProyectos(data ?? [], conBuscador ? texto : "", orden), [data, texto, orden, conBuscador]);
  const visibles = todos ? filtrados : filtrados.slice(0, PRIMEROS);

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

      {data && data.length > 1 && (
        <div className="flex flex-wrap items-center gap-3" role="search" aria-label="Buscar y ordenar proyectos">
          {conBuscador && (
            <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Buscar proyectos"
              placeholder="Buscar por nombre o descripción" className={cx(campo, "min-w-0 max-w-sm flex-1")} />
          )}
          <div className="ml-auto flex items-center gap-2">
            <span className="rotulo" id="orden-proyectos">Orden</span>
            <div className="flex border border-borde-fuerte" role="radiogroup" aria-labelledby="orden-proyectos">
              {(["recientes", "nombre"] as const).map((o) => (
                <button key={o} type="button" role="radio" aria-checked={orden === o} onClick={() => setOrden(o)}
                  className={cx("px-3 py-1.5 text-meta", orden === o ? "bg-superficie-2 text-texto" : "text-texto-2 hover:text-texto")}>
                  {o === "recientes" ? "Recientes" : "Nombre"}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <Tarjeta>
        {isLoading && <FilasEsqueleto filas={3} />}
        {error && <MensajeError error={error} className="m-4" />}
        {data && data.length === 0 && (
          <EstadoVacio titulo="Todavía no hay proyectos">
            Crea el primero con “Nuevo proyecto” y luego arrastra ahí tus planos y normas.
          </EstadoVacio>
        )}
        {data && data.length > 0 && filtrados.length === 0 && (
          <p className="px-4 py-8 text-center text-cuerpo text-texto-2" role="status">
            No hay proyectos que coincidan con «{texto.trim()}».
          </p>
        )}
        {data && filtrados.length > 0 && (
          <ul className="divide-y divide-borde">
            {visibles.map((p) => (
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
                    {p.descripcion && <p className="truncate text-cuerpo text-texto-2">{p.descripcion}</p>}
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
        {!todos && filtrados.length > PRIMEROS && (
          <div className="border-t border-borde px-4 py-3">
            <button type="button" className={boton.secundario} onClick={() => setTodos(true)}>
              Mostrar todos ({filtrados.length})
            </button>
          </div>
        )}
      </Tarjeta>
    </div>
  );
}
