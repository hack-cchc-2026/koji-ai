"use client";

import Link from "next/link";
import { type ReactNode, useState } from "react";

import { procesarCola } from "@/api/archivos";
import type { Evento, Trabajo } from "@/api/archivos-tipos";
import { errorLegible, hace } from "@/lib/formato";
import { boton, cx, EstadoVacio, FilasEsqueleto, IconoTipo, MensajeError, Tarjeta } from "@/components/ui";

/**
 * Lo que espera procesarse, arriba de la actividad. Sin nada en espera no se dibuja: lo terminado
 * ya está en la actividad.
 */
export function PanelCola({
  pid,
  trabajos,
  error,
  alProcesar,
}: {
  pid: string;
  trabajos: Trabajo[] | undefined;
  error: unknown;
  alProcesar: () => void;
}) {
  const [procesando, setProcesando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [fallo, setFallo] = useState<unknown>(null);

  const delProyecto = trabajos?.filter((t) => t.proyecto.id === pid) ?? [];
  // FIFO: primero el que se está procesando, luego por posición.
  const enFila = delProyecto
    .filter((t) => t.estado === "tomado" || t.posicion != null)
    .sort((a, b) => (a.estado === "tomado" ? -1 : b.estado === "tomado" ? 1 : (a.posicion ?? 0) - (b.posicion ?? 0)));

  async function procesar() {
    setProcesando(true);
    setAviso(null);
    setFallo(null);
    try {
      const { procesados } = await procesarCola();
      setAviso(procesados === 1 ? "Se procesó 1 archivo." : `Se procesaron ${procesados} archivos.`);
      alProcesar();
    } catch (err) {
      setFallo(err);
    } finally {
      setProcesando(false);
    }
  }

  if (error == null && fallo == null && !aviso && enFila.length === 0) return null;

  return (
    <div className="border-b border-borde">
      <div className="flex items-center justify-between gap-2 px-4 pt-3">
        <p className="rotulo">En espera · <span className="font-mono">{enFila.length}</span></p>
        {enFila.length > 0 && (
          <button className={boton.fantasma} onClick={procesar} disabled={procesando} title="Procesa ahora lo pendiente, sin esperar al ciclo automático">
            {procesando ? "Procesando…" : "Procesar ahora"}
          </button>
        )}
      </div>
      {error != null && <MensajeError error={error} className="m-3" />}
      {fallo != null && <MensajeError error={fallo} className="m-3" />}
      {aviso && <p className="mx-4 mt-1 text-meta text-texto-2">{aviso}</p>}
      {enFila.length > 0 && (
        <ol className="divide-y divide-borde">
          {enFila.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-4 py-2">
              <span
                className={cx(
                  "grid size-6 shrink-0 place-items-center font-mono text-rotulo font-semibold",
                  t.estado === "tomado" ? "bg-acento text-sobre-claro" : "bg-superficie-2 text-texto",
                )}
                aria-label={t.estado === "tomado" ? "Procesando" : `Posición ${t.posicion}`}
              >
                {t.estado === "tomado" ? "▸" : t.posicion}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-cuerpo text-texto">
                  {t.documento.nombre} <span className="font-mono text-texto-2">v{t.version.numero}</span>
                </p>
                <p className="text-meta text-texto-2">
                  {t.estado === "tomado" ? "Procesando ahora" : "Esperando"} · {hace(t.creado_en)}
                  {t.intentos > 1 && <span className="text-aviso"> · intento {t.intentos}</span>}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const VERBO: Record<Evento["tipo"], string> = {
  subida: "subió",
  procesado: "Se procesó",
  error: "Falló el procesamiento de",
};

export function PanelActividad({
  pid,
  eventos,
  error,
  pendientes,
}: {
  pid: string;
  eventos: Evento[] | undefined;
  error: unknown;
  /** Lo que espera procesarse (PanelCola), arriba de lo ya ocurrido. */
  pendientes?: ReactNode;
}) {
  return (
    <Tarjeta titulo="Actividad">
      {pendientes}
      {!eventos && !error && <FilasEsqueleto filas={3} />}
      {error != null && <MensajeError error={error} className="m-3" />}
      {eventos && eventos.length === 0 && <EstadoVacio titulo="Sin actividad todavía">Las subidas y el procesamiento aparecerán aquí.</EstadoVacio>}
      {eventos && eventos.length > 0 && (
        <ol className="max-h-120 overflow-y-auto px-4 py-2">
          {eventos.map((e, i) => (
            <li key={i} className="relative flex gap-3 pb-3 last:pb-1">
              <span
                className={cx(
                  "mt-1.5 size-2 shrink-0",
                  e.tipo === "subida" ? "bg-acento" : e.tipo === "procesado" ? "bg-ok" : "bg-peligro",
                )}
                aria-hidden
              />
              <div className="min-w-0 flex-1 text-cuerpo">
                <p className="text-texto">
                  {e.tipo === "subida" ? (
                    <>
                      <span className="font-medium text-texto">{e.usuario?.nombre ?? "Alguien"}</span> {VERBO.subida}{" "}
                    </>
                  ) : (
                    <>{VERBO[e.tipo]} </>
                  )}
                  <Link href={`/proyectos/${pid}/documentos/${e.documento.id}`} className="font-medium text-texto hover:text-acento hover:underline">
                    <IconoTipo tipo={e.documento.tipo} className="mr-1 inline size-3.5" />
                    {e.documento.nombre}
                  </Link>{" "}
                  <span className="font-mono text-meta text-texto-2">v{e.version}</span>
                </p>
                {e.detalle && (() => {
                  const d = e.tipo === "error" ? errorLegible(e.detalle) : e.detalle;
                  return <p className={cx("line-clamp-2 text-meta", e.tipo === "error" ? "text-peligro" : "text-texto-2")} title={d}>{d}</p>;
                })()}
                <p className="text-meta text-texto-3">{hace(e.en)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Tarjeta>
  );
}
