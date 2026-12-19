"use client";

import Link from "next/link";
import { useState } from "react";

import { generarContexto, guardarContexto, NOMBRE } from "@/api/agentes";
import type { Contexto, Rol } from "@/api/agentes-tipos";
import { useContextos } from "@/hooks/use-agentes";
import { useProyecto } from "@/hooks/use-archivos";
import { Migas } from "@/components/archivos/migas";
import { boton, campo, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { COLOR } from "./estado";

/** El contexto .md de cada especialista en el proyecto: se genera desde las normas y se puede editar. */
export function VistaContextos({ pid }: { pid: string }) {
  const { data: proyecto } = useProyecto(pid);
  const { data, error, isLoading, mutate } = useContextos(pid);

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <Migas items={[{ texto: "Proyectos", href: "/" }, { texto: proyecto?.nombre ?? "…", href: `/proyectos/${pid}` }, { texto: "Contextos de los agentes" }]} />
        <h1 className="text-titulo-l font-bold tracking-tight text-texto">Contextos de los agentes</h1>
        <p className="max-w-prose text-cuerpo text-texto-2">
          Cada especialista revisa con su contexto: quién es, qué normas del proyecto aplican y con qué criterios. Se genera desde
          las normas cargadas (si falta, se genera al iniciar la revisión) y lo puedes ajustar a mano. Los criterios de la empresa
          entran solo desde un{" "}
          <Link className="underline" href="/estudios">
            estudio de proyectos
          </Link>
          , cuando una persona los aprueba: aparecen aquí como fuentes <code className="font-mono text-meta text-texto">estudio:</code>{" "}
          y en un bloque marcado que se conserva al regenerar.
        </p>
      </div>
      {error && (
        <MensajeError error={error} servicio="agentes">
          <button type="button" onClick={() => mutate()} className="font-medium text-acento hover:underline">Reintentar</button>
          <Link href={`/proyectos/${pid}`} className="text-acento hover:underline">← Volver al proyecto</Link>
          <span className="text-texto-2">Los contextos se generan al iniciar una revisión; sin el servicio de agentes no se pueden mostrar.</span>
        </MensajeError>
      )}
      {isLoading ? (
        <FilasEsqueleto filas={6} />
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          {data?.map(({ rol, contexto }) => (
            <EditorContexto key={`${rol}-${contexto?.actualizado_en ?? ""}`} pid={pid} rol={rol} contexto={contexto} alGuardar={() => mutate()} />
          ))}
        </div>
      )}
    </main>
  );
}

function EditorContexto({ pid, rol, contexto, alGuardar }: { pid: string; rol: Rol; contexto: Contexto | null; alGuardar: () => void }) {
  const [texto, setTexto] = useState(contexto?.markdown ?? "");
  const [ocupado, setOcupado] = useState<"generando" | "guardando" | null>(null);
  const [error, setError] = useState<unknown>(null);

  const hacer = async (que: "generando" | "guardando") => {
    setOcupado(que);
    setError(null);
    try {
      await (que === "generando" ? generarContexto(pid, rol) : guardarContexto(pid, rol, texto));
      alGuardar();
    } catch (e) {
      setError(e);
    } finally {
      setOcupado(null);
    }
  };

  return (
    <Tarjeta
      titulo={
        <span className="flex items-center gap-2">
          <span className={`size-2 rounded-full ${COLOR[rol]}`} aria-hidden />
          {NOMBRE[rol]}
        </span>
      }
      accion={
        <div className="flex gap-2">
          <button className={boton.secundario} onClick={() => hacer("generando")} disabled={ocupado !== null}>
            {ocupado === "generando" ? "Generando…" : contexto ? "Regenerar" : "Generar desde normas"}
          </button>
          <button className={boton.primario} onClick={() => hacer("guardando")} disabled={ocupado !== null || !texto.trim() || texto === contexto?.markdown}>
            {ocupado === "guardando" ? "Guardando…" : "Guardar"}
          </button>
        </div>
      }
    >
      <div className="space-y-2 p-4">
        <textarea
          className={`${campo} h-80 resize-y font-mono text-meta`}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Sin contexto todavía. Genéralo desde las normas del proyecto o escríbelo aquí."
        />
        {contexto && (
          <p className="text-meta text-texto-2">
            {contexto.fuentes.length ? `Fuentes: ${contexto.fuentes.join(", ")}. ` : ""}
            Actualizado {new Date(contexto.actualizado_en).toLocaleString("es-CL")}
            {contexto.actualizado_por ? ` por ${contexto.actualizado_por}` : ""}.
          </p>
        )}
        {error != null && <MensajeError error={error} servicio="agentes" />}
      </div>
    </Tarjeta>
  );
}
