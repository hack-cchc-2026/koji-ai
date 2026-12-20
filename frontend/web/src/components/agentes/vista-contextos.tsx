"use client";

import Link from "next/link";
import { type KeyboardEvent, useEffect, useRef, useState } from "react";

import { generarContexto, guardarContexto, NOMBRE } from "@/api/agentes";
import type { Contexto, Rol } from "@/api/agentes-tipos";
import { useContextos } from "@/hooks/use-agentes";
import { useProyecto } from "@/hooks/use-archivos";
import { Migas } from "@/components/archivos/migas";
import { hace } from "@/lib/formato";
import { boton, campo, cx, EstadoVacio, FilasEsqueleto, MensajeError } from "@/components/ui";
import { Persona, plural } from "@/components/estudios/comun";
import { cuentaCriterios, fichaDesdeMarkdown, separar } from "@/lib/ficha";
import { COLOR } from "./estado";
import { FichaContexto } from "./ficha-contexto";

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
          <button type="button" onClick={() => mutate()} className="enlace font-medium">Reintentar</button>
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

type Pestana = "ficha" | "texto";
const PESTANAS: [Pestana, string][] = [["ficha", "Ficha"], ["texto", "Texto que lee el agente"]];

/**
 * El especialista abierto, en dos pestañas sobre el mismo contenido: la Ficha (el markdown leído
 * como la ficha de una persona) y el Texto que lee el agente, que es donde se edita. Encabezado y
 * pie no se mueven al cambiar de pestaña.
 */
function EditorContexto({ pid, rol, contexto, alCambiar, alGuardar }: {
  pid: string; rol: Rol; contexto: Contexto | null; alCambiar: (sucio: boolean) => void; alGuardar: () => void;
}) {
  const { propio, bloques } = separar(contexto?.markdown ?? "");
  const [texto, setTexto] = useState(propio);
  const [pestana, setPestana] = useState<Pestana>("ficha");
  const [ocupado, setOcupado] = useState<"generando" | "guardando" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const cambiado = texto !== propio;
  // La ficha se lee del texto en pantalla: si se edita, la ficha ya lo muestra.
  const completo = [texto.trim(), ...bloques.map((b) => b.crudo)].filter(Boolean).join("\n\n");
  const ficha = fichaDesdeMarkdown(completo);

  const hacer = async (que: "generando" | "guardando") => {
    if (que === "generando" && contexto && !window.confirm("Regenerar reemplaza el texto actual por uno nuevo desde las normas. Los criterios de la empresa se conservan. ¿Seguir?")) return;
    setOcupado(que);
    setError(null);
    try {
      await (que === "generando" ? generarContexto(pid, rol) : guardarContexto(pid, rol, completo));
      alGuardar();
    } catch (e) {
      setError(e);
    } finally {
      setOcupado(null);
    }
  };

  // Flechas entre pestañas (patrón de pestañas de ARIA).
  const teclas = (e: KeyboardEvent, i: number) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const n = (i + d + PESTANAS.length) % PESTANAS.length;
    setPestana(PESTANAS[n][0]);
    tabs.current[n]?.focus();
  };

  const generar = (
    <button type="button" className={boton.secundario} onClick={() => hacer("generando")} disabled={ocupado !== null}>
      {ocupado === "generando" ? "Generando…" : contexto ? "Regenerar desde normas" : "Generar desde normas"}
    </button>
  );

  return (
    <section className="min-w-0 border border-borde bg-superficie" aria-labelledby={`titulo-${rol}`}>
      <header className="space-y-4 px-6 pt-5">
        <h2 id={`titulo-${rol}`} className="flex items-center gap-2 text-titulo-s font-semibold text-texto">
          <span className={cx("size-2.5", COLOR[rol])} aria-hidden />
          Especialista {NOMBRE[rol].toLocaleLowerCase("es-CL")}
          {cambiado && <span className="text-meta font-normal text-aviso">· cambios sin guardar</span>}
        </h2>
        <div role="tablist" aria-label="Vista del especialista" className="-mx-6 flex border-b border-borde px-6">
          {PESTANAS.map(([v, t], i) => (
            <button key={v} ref={(el) => { tabs.current[i] = el; }} type="button" role="tab" id={`tab-${rol}-${v}`}
              aria-selected={pestana === v} aria-controls={`panel-${rol}-${v}`} tabIndex={pestana === v ? 0 : -1}
              onClick={() => setPestana(v)} onKeyDown={(e) => teclas(e, i)}
              className={cx("-mb-px border-b-2 px-4 py-2.5 text-cuerpo font-medium first:-ml-4", pestana === v ? "border-acento text-texto" : "border-transparent text-texto-2 hover:text-texto")}>
              {t}
            </button>
          ))}
        </div>
      </header>

      <div className="min-h-120 px-6 py-6">
        {pestana === "ficha" ? (
          <div role="tabpanel" id={`panel-${rol}-ficha`} aria-labelledby={`tab-${rol}-ficha`}>
            {completo ? (
              <FichaContexto ficha={ficha} />
            ) : (
              <EstadoVacio titulo="Este especialista todavía no tiene contexto">
                Se genera desde las normas del proyecto; después lo puedes ajustar en «Texto que lee el agente».
              </EstadoVacio>
            )}
            {!completo && <div className="flex justify-center">{generar}</div>}
          </div>
        ) : (
          <div role="tabpanel" id={`panel-${rol}-texto`} aria-labelledby={`tab-${rol}-texto`} className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-meta text-texto-2">Esto es exactamente lo que recibe el agente. Lo que cambies aquí lo usa en la próxima revisión.</p>
              <div className="flex gap-2">
                {generar}
                {cambiado && (
                  <button type="button" className={boton.primario} onClick={() => hacer("guardando")} disabled={ocupado !== null || !texto.trim()}>
                    {ocupado === "guardando" ? "Guardando…" : "Guardar"}
                  </button>
                )}
              </div>
            </div>
            <textarea
              aria-label={`Texto del especialista ${NOMBRE[rol].toLocaleLowerCase("es-CL")}`}
              className={`${campo} h-120 resize-y px-4 py-3 font-mono text-meta leading-relaxed`}
              value={texto}
              onChange={(e) => { setTexto(e.target.value); alCambiar(e.target.value !== propio); }}
              placeholder="Sin contexto todavía. Genéralo desde las normas del proyecto o escríbelo aquí."
            />
            {bloques.length > 0 && (
              <div className="space-y-2">
                <p className="rotulo">Criterios de la empresa · también los lee el agente</p>
                {bloques.map((b) => (
                  <div key={b.id} className="space-y-2 border border-borde bg-fondo p-4">
                    <Link href={`/estudios/${b.id}`} className="enlace text-meta font-medium">Cambiar desde el estudio {b.id} →</Link>
                    <pre className="max-h-60 overflow-auto whitespace-pre-wrap font-mono text-meta text-texto-2">{b.texto}</pre>
                  </div>
                ))}
                <p className="text-meta text-texto-3">Se aprueban en Estudios y se conservan al guardar o regenerar.</p>
              </div>
            )}
          </div>
        )}
        {error != null && <MensajeError error={error} servicio="agentes" className="mt-4" />}
      </div>

      {contexto && (
        <footer className="flex flex-wrap gap-x-2 gap-y-1 border-t border-borde px-6 py-4 text-meta text-texto-3">
          {contexto.fuentes.filter((f) => !f.startsWith("estudio: ")).length > 0 && (
            <span>Fuente: {contexto.fuentes.filter((f) => !f.startsWith("estudio: ")).join(", ")} ·</span>
          )}
          <span>
            Actualizado
            {contexto.actualizado_por && <> por <Persona quien={contexto.actualizado_por} className="text-texto-2" /></>}
            {" "}{cuando(contexto.actualizado_en)}
          </span>
        </footer>
      )}
    </section>
  );
}

/** "hace 42 minutos", "recién" o "el 12 dic.". */
function cuando(iso: string) {
  const h = hace(iso);
  return /^(hace|recién|en )/.test(h) ? h : `el ${h}`;
}

/** Lista lateral: cuántas normas y cuántos criterios de la empresa lee el especialista. */
function resumenContexto(c: Contexto) {
  const normas = c.fuentes.filter((f) => !f.startsWith("estudio: ")).length;
  const criterios = cuentaCriterios(fichaDesdeMarkdown(c.markdown));
  return `${plural(normas, "norma", "normas")} · ${plural(criterios, "criterio", "criterios")}`;
}
