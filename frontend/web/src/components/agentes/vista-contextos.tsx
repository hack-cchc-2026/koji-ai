"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { generarContexto, guardarContexto, NOMBRE } from "@/api/agentes";
import type { Contexto, Rol } from "@/api/agentes-tipos";
import { useContextos } from "@/hooks/use-agentes";
import { useProyecto } from "@/hooks/use-archivos";
import { Migas } from "@/components/archivos/migas";
import { hace } from "@/lib/formato";
import { boton, campo, cx, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { Persona, plural } from "@/components/estudios/comun";
import { COLOR } from "./estado";

/** Bloques de criterios aprobados desde un estudio (los escribe koji-ai-agentes, aplicaciones.ts). */
const BLOQUE = /<!-- estudio:([\w-]+) -->[\s\S]*?<!-- \/estudio:\1 -->/g;

/** Separa el texto editable de los bloques de estudios, que se muestran aparte y se conservan al guardar. */
function separar(md: string) {
  const bloques = [...md.matchAll(BLOQUE)].map((m) => ({ id: m[1], texto: m[0].replace(/<!--[^>]*-->/g, "").trim() , crudo: m[0] }));
  return { propio: md.replace(BLOQUE, "").trim(), bloques };
}

/**
 * El contexto .md de cada especialista en el proyecto: una lista a la izquierda y el editor del que
 * está abierto. Se genera desde las normas y se puede editar; los criterios de la empresa (de un
 * estudio aprobado) van aparte, de solo lectura.
 */
export function VistaContextos({ pid }: { pid: string }) {
  const { data: proyecto } = useProyecto(pid);
  const { data, error, isLoading, mutate } = useContextos(pid);
  const [abierto, setAbierto] = useState<Rol>("electrico");
  const [sucio, setSucio] = useState(false);

  // Cambios sin guardar: avisa antes de salir de la página.
  useEffect(() => {
    if (!sucio) return;
    const aviso = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", aviso);
    return () => window.removeEventListener("beforeunload", aviso);
  }, [sucio]);

  const elegir = (rol: Rol) => {
    if (rol === abierto) return;
    if (sucio && !window.confirm("Hay cambios sin guardar en este contexto. ¿Descartarlos?")) return;
    setSucio(false);
    setAbierto(rol);
  };
  const actual = data?.find((c) => c.rol === abierto);

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <Migas items={[{ texto: "Proyectos", href: "/" }, { texto: proyecto?.nombre ?? "…", href: `/proyectos/${pid}` }, { texto: "Contextos de los agentes" }]} />
        <h1 className="text-titulo-l font-bold tracking-tight text-texto">Contextos de los agentes</h1>
        <p className="max-w-prose text-cuerpo text-texto-2">Con qué contexto revisa cada especialista. Se genera desde las normas del proyecto y lo puedes ajustar.</p>
      </div>
      {error && (
        <MensajeError error={error} servicio="agentes">
          <button type="button" onClick={() => mutate()} className="font-medium text-acento hover:underline">Reintentar</button>
          <span className="text-texto-2">Los contextos se generan al iniciar una revisión; sin el servicio de agentes no se pueden mostrar.</span>
        </MensajeError>
      )}
      {isLoading ? (
        <FilasEsqueleto filas={6} />
      ) : data && (
        <div className="grid gap-5 lg:grid-cols-[240px_minmax(0,1fr)]">
          <nav aria-label="Especialistas" className="h-fit border border-borde bg-superficie">
            <ul className="divide-y divide-borde">
              {data.map(({ rol, contexto }) => (
                <li key={rol}>
                  <button type="button" onClick={() => elegir(rol)} aria-current={rol === abierto ? "true" : undefined}
                    className={cx("block w-full border-l-2 px-4 py-3 text-left", rol === abierto ? "border-acento bg-acento-fondo" : "border-transparent hover:bg-superficie-2")}>
                    <span className="flex items-center gap-2 text-cuerpo font-medium text-texto">
                      <span className={cx("size-2", COLOR[rol])} aria-hidden />
                      {NOMBRE[rol]}
                      {rol === abierto && sucio && <span className="text-meta font-normal text-aviso">· sin guardar</span>}
                    </span>
                    <span className="mt-0.5 block text-meta text-texto-3">
                      {contexto ? resumenContexto(contexto) : "Sin contexto"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          {actual && (
            <EditorContexto key={`${actual.rol}-${actual.contexto?.actualizado_en ?? ""}`} pid={pid} rol={actual.rol} contexto={actual.contexto}
              alCambiar={setSucio} alGuardar={() => { setSucio(false); mutate(); }} />
          )}
        </div>
      )}
    </main>
  );
}

function EditorContexto({ pid, rol, contexto, alCambiar, alGuardar }: {
  pid: string; rol: Rol; contexto: Contexto | null; alCambiar: (sucio: boolean) => void; alGuardar: () => void;
}) {
  const { propio, bloques } = separar(contexto?.markdown ?? "");
  const [texto, setTexto] = useState(propio);
  const [ocupado, setOcupado] = useState<"generando" | "guardando" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const cambiado = texto !== propio;

  const hacer = async (que: "generando" | "guardando") => {
    if (que === "generando" && contexto && !window.confirm("Regenerar reemplaza el texto actual por uno nuevo desde las normas. Los criterios de la empresa se conservan. ¿Seguir?")) return;
    setOcupado(que);
    setError(null);
    try {
      const md = [texto.trim(), ...bloques.map((b) => b.crudo)].filter(Boolean).join("\n\n");
      await (que === "generando" ? generarContexto(pid, rol) : guardarContexto(pid, rol, md));
      alGuardar();
    } catch (e) {
      setError(e);
    } finally {
      setOcupado(null);
    }
  };

  return (
    <div className="min-w-0 space-y-5">
      <Tarjeta titulo={`Criterios de la empresa · ${bloques.length}`}>
        {bloques.length === 0 ? (
          <p className="px-4 py-3 text-cuerpo text-texto-2">
            Aún no usa criterios de la empresa. Entran solo cuando una persona los aprueba en un{" "}
            <Link className="text-acento hover:underline" href="/estudios">estudio de proyectos →</Link>
          </p>
        ) : (
          <ul className="divide-y divide-borde">
            {bloques.map((b) => (
              <li key={b.id} className="space-y-2 px-4 py-3">
                <Link href={`/estudios/${b.id}`} className="rotulo text-acento hover:underline">Estudio {b.id}</Link>
                <pre className="whitespace-pre-wrap font-mono text-meta text-texto-2">{b.texto}</pre>
              </li>
            ))}
          </ul>
        )}
      </Tarjeta>
      <Tarjeta
        titulo={
          <span className="flex items-center gap-2">
            <span className={cx("size-2", COLOR[rol])} aria-hidden />
            {NOMBRE[rol]}
          </span>
        }
        accion={
          <div className="flex gap-2">
            <button className={boton.secundario} onClick={() => hacer("generando")} disabled={ocupado !== null}>
              {ocupado === "generando" ? "Generando…" : contexto ? "Regenerar" : "Generar desde normas"}
            </button>
            {cambiado && (
              <button className={boton.primario} onClick={() => hacer("guardando")} disabled={ocupado !== null || !texto.trim()}>
                {ocupado === "guardando" ? "Guardando…" : "Guardar"}
              </button>
            )}
          </div>
        }
      >
        <div className="space-y-2 p-4">
          <textarea
            className={`${campo} h-120 resize-y font-mono text-meta`}
            value={texto}
            onChange={(e) => { setTexto(e.target.value); alCambiar(e.target.value !== propio); }}
            placeholder="Sin contexto todavía. Genéralo desde las normas del proyecto o escríbelo aquí."
          />
          {contexto && contexto.fuentes.length > 0 && (
            <p className="text-meta text-texto-2">Fuentes: {contexto.fuentes.join(", ")}.</p>
          )}
          {contexto && (
            <p className="text-meta text-texto-3">
              Actualizado {hace(contexto.actualizado_en)}
              {contexto.actualizado_por && <> por <Persona quien={contexto.actualizado_por} /></>}
            </p>
          )}
          {error != null && <MensajeError error={error} servicio="agentes" />}
        </div>
      </Tarjeta>
    </div>
  );
}

/** Lista lateral: cuántas normas y cuántos criterios de la empresa lee el especialista. */
function resumenContexto(c: Contexto) {
  const normas = c.fuentes.filter((f) => !f.startsWith("estudio: ")).length;
  const criterios = separar(c.markdown).bloques.length;
  return `${plural(normas, "norma", "normas")} · ${plural(criterios, "criterio", "criterios")} de empresa`;
}
