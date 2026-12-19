"use client";

import Link from "next/link";
import { useState } from "react";

import { procesarCola } from "@/api/archivos";
import type { Evento, Trabajo } from "@/api/archivos-tipos";
import { hace } from "@/lib/formato";
import { boton, cx, EstadoVacio, FilasEsqueleto, IconoTipo, MensajeError, Tarjeta } from "@/components/ui";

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
  const recientes = delProyecto.filter((t) => t.estado === "hecho" || t.estado === "error").slice(0, 4);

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

  return (
    <Tarjeta
      titulo={
        <span className="flex items-center gap-2">
          Cola de procesamiento
          {enFila.length > 0 && <span className="rounded-full bg-neutro-100 px-1.5 font-mono text-xs text-neutro-600">{enFila.length}</span>}
        </span>
      }
      accion={
        <button className={boton.fantasma} onClick={procesar} disabled={procesando} title="Procesa ahora lo pendiente, sin esperar al ciclo automático">
          {procesando ? "Procesando…" : "Procesar ahora"}
        </button>
      }
    >
      {!trabajos && !error && <FilasEsqueleto filas={2} />}
      {error != null && <MensajeError error={error} className="m-3" />}
      {fallo != null && <MensajeError error={fallo} className="m-3" />}
      {aviso && <p className="mx-4 mt-3 text-xs text-neutro-500">{aviso}</p>}
      {trabajos && enFila.length === 0 && (
        <p className="px-4 py-4 text-sm text-neutro-500">Nada en espera. Todo lo subido ya está procesado.</p>
      )}
      {enFila.length > 0 && (
        <ol className="divide-y divide-neutro-100">
          {enFila.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-4 py-2">
              <span
                className={cx(
                  "grid size-6 shrink-0 place-items-center rounded-full font-mono text-[11px] font-semibold",
                  t.estado === "tomado" ? "bg-acento-600 text-sobre-acento" : "bg-neutro-100 text-neutro-700",
                )}
                aria-label={t.estado === "tomado" ? "Procesando" : `Posición ${t.posicion}`}
              >
                {t.estado === "tomado" ? "▸" : t.posicion}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-neutro-900">
                  {t.documento.nombre} <span className="font-mono text-neutro-500">v{t.version.numero}</span>
                </p>
                <p className="text-xs text-neutro-500">
                  {t.estado === "tomado" ? "Procesando ahora" : "Esperando"} · {hace(t.creado_en)}
                  {t.intentos > 1 && <span className="text-aviso-700"> · intento {t.intentos}</span>}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
      {recientes.length > 0 && (
        <div className="border-t border-neutro-100 px-4 py-2">
          <p className="mb-1 text-[11px] font-medium uppercase tracking-wide text-neutro-400">Terminados</p>
          <ul className="space-y-0.5">
            {recientes.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="truncate text-neutro-600">
                  {t.documento.nombre} <span className="font-mono">v{t.version.numero}</span>
                </span>
                <span className={t.estado === "error" ? "text-peligro-700" : "text-ok-700"}>
                  {t.estado === "error" ? "Error" : "Listo"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Tarjeta>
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
}: {
  pid: string;
  eventos: Evento[] | undefined;
  error: unknown;
}) {
  return (
    <Tarjeta titulo="Actividad reciente">
      {!eventos && !error && <FilasEsqueleto filas={3} />}
      {error != null && <MensajeError error={error} className="m-3" />}
      {eventos && eventos.length === 0 && <EstadoVacio titulo="Sin actividad todavía">Las subidas y el procesamiento aparecerán aquí.</EstadoVacio>}
      {eventos && eventos.length > 0 && (
        <ol className="max-h-[420px] overflow-y-auto px-4 py-2">
          {eventos.map((e, i) => (
            <li key={i} className="relative flex gap-3 pb-3 last:pb-1">
              <span
                className={cx(
                  "mt-1.5 size-2 shrink-0 rounded-full ring-4 ring-superficie",
                  e.tipo === "subida" ? "bg-acento-500" : e.tipo === "procesado" ? "bg-ok-500" : "bg-peligro-500",
                )}
                aria-hidden
              />
              <div className="min-w-0 flex-1 text-sm">
                <p className="text-neutro-700">
                  {e.tipo === "subida" ? (
                    <>
                      <span className="font-medium text-neutro-900">{e.usuario?.nombre ?? "Alguien"}</span> {VERBO.subida}{" "}
                    </>
                  ) : (
                    <>{VERBO[e.tipo]} </>
                  )}
                  <Link href={`/proyectos/${pid}/documentos/${e.documento.id}`} className="font-medium text-neutro-900 hover:text-acento-700 hover:underline">
                    <IconoTipo tipo={e.documento.tipo} className="mr-1 inline size-3.5 align-[-2px]" />
                    {e.documento.nombre}
                  </Link>{" "}
                  <span className="font-mono text-xs text-neutro-500">v{e.version}</span>
                </p>
                {e.detalle && <p className={cx("truncate text-xs", e.tipo === "error" ? "text-peligro-700" : "text-neutro-500")} title={e.detalle}>{e.detalle}</p>}
                <p className="text-xs text-neutro-400">{hace(e.en)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </Tarjeta>
  );
}
