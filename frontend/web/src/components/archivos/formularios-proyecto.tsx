"use client";

import { useState } from "react";
import { useSWRConfig } from "swr";

import { borrarProyecto, crearProyecto, editarProyecto } from "@/api/archivos";
import type { Proyecto } from "@/api/archivos-tipos";
import { boton, campo, MensajeError, Tarjeta } from "@/components/ui";

/** Crear o editar un proyecto, y borrarlo con confirmación. Se usan en la lista y en la página del proyecto. */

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
