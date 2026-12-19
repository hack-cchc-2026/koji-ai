"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useSWRConfig } from "swr";

import { borrarProyecto, crearProyecto, editarProyecto } from "@/api/archivos";
import type { Proyecto } from "@/api/archivos-tipos";
import { useProyectos } from "@/hooks/use-archivos";
import { hace } from "@/lib/formato";
import { boton, campo, EstadoVacio, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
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

export function FormularioProyecto({ alCerrar, proyecto, enLinea }: { alCerrar: () => void; proyecto?: Proyecto; enLinea?: boolean }) {
  const { mutate } = useSWRConfig();
  const [nombre, setNombre] = useState(proyecto?.nombre ?? "");
  const [descripcion, setDescripcion] = useState(proyecto?.descripcion ?? "");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!nombre.trim()) return;
    setEnviando(true);
    setError(null);
    try {
      if (proyecto) {
        await editarProyecto(proyecto.id, { nombre: nombre.trim(), descripcion: descripcion.trim() });
        await mutate(["archivos/proyecto", proyecto.id]);
      } else {
        await crearProyecto(nombre.trim(), descripcion.trim() || undefined);
      }
      await mutate("archivos/proyectos");
      alCerrar();
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  }

  const formulario = (
      <form onSubmit={enviar} onKeyDown={(e) => e.key === "Escape" && alCerrar()} className="grid gap-3 p-4 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
        <label className="block text-cuerpo">
          <span className="mb-1 block font-medium text-texto">Nombre</span>
          <input
            autoFocus
            required
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Edificio Los Aromos"
            className={campo}
          />
        </label>
        <label className="block text-cuerpo">
          <span className="mb-1 block font-medium text-texto">
            Descripción <span className="font-normal text-texto-3">(opcional)</span>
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
            {proyecto ? (enviando ? "Guardando…" : "Guardar") : enviando ? "Creando…" : "Crear"}
          </button>
        </div>
        {error != null && <MensajeError error={error} className="sm:col-span-3" />}
      </form>
  );
  if (enLinea) return <div className="bg-superficie-2">{formulario}</div>;
  return <Tarjeta titulo={proyecto ? "Editar proyecto" : "Nuevo proyecto"}>{formulario}</Tarjeta>;
}

/** Menú de cada proyecto: editar o borrar, al extremo de la fila. */
function MenuProyecto({ nombre, alEditar, alBorrar }: { nombre: string; alEditar: () => void; alBorrar: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => !caja.current?.contains(e.target as Node) && setAbierto(false);
    const tecla = (e: KeyboardEvent) => e.key === "Escape" && setAbierto(false);
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => {
      document.removeEventListener("mousedown", fuera);
      document.removeEventListener("keydown", tecla);
    };
  }, [abierto]);
  return (
    <div ref={caja} className="relative flex items-center pr-2">
      <button type="button" onClick={() => setAbierto((v) => !v)} aria-haspopup="menu" aria-expanded={abierto} aria-label={`Acciones de ${nombre}`}
        className="grid size-8 place-items-center text-texto-3 hover:bg-superficie-2 hover:text-texto">
        <svg viewBox="0 0 16 16" className="size-4" fill="currentColor" aria-hidden><circle cx="3" cy="8" r="1.3" /><circle cx="8" cy="8" r="1.3" /><circle cx="13" cy="8" r="1.3" /></svg>
      </button>
      {abierto && (
        <div role="menu" className="absolute right-2 top-full z-20 w-44 border border-borde-fuerte bg-superficie py-1">
          <button role="menuitem" type="button" onClick={() => { setAbierto(false); alEditar(); }} className="block w-full px-3 py-1.5 text-left text-cuerpo text-texto hover:bg-superficie-2">
            Editar nombre
          </button>
          <button role="menuitem" type="button" onClick={() => { setAbierto(false); alBorrar(); }} className="block w-full px-3 py-1.5 text-left text-cuerpo text-peligro hover:bg-peligro-fondo">
            Borrar proyecto…
          </button>
        </div>
      )}
    </div>
  );
}

/** Borrar no se puede deshacer: se dice qué se pierde y se pide escribir el nombre. */
export function ConfirmarBorrado({ proyecto, alCerrar, alBorrar }: { proyecto: Proyecto; alCerrar: () => void; alBorrar?: () => void }) {
  const { mutate } = useSWRConfig();
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const coincide = texto.trim() === proyecto.nombre.trim();

  async function borrar(e: React.FormEvent) {
    e.preventDefault();
    if (!coincide) return;
    setEnviando(true);
    setError(null);
    try {
      await borrarProyecto(proyecto.id);
      await mutate("archivos/proyectos");
      if (alBorrar) alBorrar();
      else alCerrar();
    } catch (err) {
      setError(err);
      setEnviando(false);
    }
  }

  const docs = proyecto.n_planos + proyecto.n_normas;
  return (
    <form onSubmit={borrar} onKeyDown={(e) => e.key === "Escape" && alCerrar()} className="space-y-3 border-l-2 border-peligro bg-peligro-fondo p-4">
      <p className="text-cuerpo text-texto">
        <span className="font-semibold">Borrar «{proyecto.nombre}».</span>{" "}
        {docs === 0
          ? "El proyecto está vacío."
          : `Se borran ${proyecto.n_planos} ${proyecto.n_planos === 1 ? "plano" : "planos"} y ${proyecto.n_normas} ${proyecto.n_normas === 1 ? "norma" : "normas"}, con todas sus versiones, revisiones con agentes y decisiones.`}{" "}
        <span className="text-peligro">No se puede deshacer.</span>
      </p>
      <label className="block text-cuerpo">
        <span className="mb-1 block text-texto-2">Para confirmar, escribe el nombre del proyecto</span>
        <input autoFocus value={texto} onChange={(e) => setTexto(e.target.value)} placeholder={proyecto.nombre} className={campo} aria-label="Nombre del proyecto para confirmar" />
      </label>
      <div className="flex gap-2">
        <button type="button" className={boton.secundario} onClick={alCerrar}>Cancelar</button>
        <button type="submit" className={boton.peligro} disabled={!coincide || enviando}>{enviando ? "Borrando…" : "Borrar para siempre"}</button>
      </div>
      {error != null && <MensajeError error={error} />}
    </form>
  );
}
