"use client";

import Link from "next/link";
import { useState } from "react";

import { aplicarEstudio } from "@/api/estudios";
import type { Aplicacion, Criterio, EstudioDetalle, RolAgente } from "@/api/estudios-tipos";
import { useProyectos } from "@/hooks/use-archivos";
import { fecha } from "@/lib/formato";
import { boton, cx, MensajeError, Tarjeta } from "@/components/ui";
import { Persona } from "./comun";

const AGENTE: Record<RolAgente, string> = { electrico: "Eléctrico", sanitario: "Sanitario", gas: "Gas", arquitecto: "Arquitecto" };

/** Misma clave que usa koji-ai-agentes (aplicaciones.ts): "<disciplina>/<n>" o "coordinador/<n>". */
export function criterios(e: EstudioDetalle): (Criterio & { clave: string; disciplina: string })[] {
  const r = e.resultado!;
  return [
    ...r.coordinador.criterios.map((c, i) => ({ ...c, clave: `coordinador/${i}`, disciplina: "coordinador" })),
    ...r.perfiles.flatMap((p) => p.criterios.map((c, i) => ({ ...c, clave: `${p.disciplina}/${i}`, disciplina: p.disciplina }))),
  ];
}

/** Por defecto van marcados los criterios de confianza alta y media. */
export const marcadosIniciales = (e: EstudioDetalle) => new Set(criterios(e).filter((c) => c.confianza !== "baja").map((c) => c.clave));

const RANGO: Record<Criterio["confianza"], number> = { alta: 0, media: 1, baja: 2 };

/**
 * Los criterios de un grupo, primero los de confianza alta, luego media y baja; dentro de cada nivel,
 * en el orden del estudio. Cada uno conserva su índice original (`i`), que es parte de su clave.
 */
export function ordenPorConfianza<C extends Pick<Criterio, "confianza">>(cs: C[]): { c: C; i: number }[] {
  return cs.map((c, i) => ({ c, i })).sort((x, y) => RANGO[x.c.confianza] - RANGO[y.c.confianza] || x.i - y.i);
}

/**
 * Las claves que quedan aprobadas en un proyecto: las que ya tenía, más las nuevas, menos las que se
 * retiran. Es el conjunto completo que se envía (aplicar reemplaza el bloque del estudio). null si no
 * cambia nada en ese proyecto.
 */
export function clavesFinales(aprobadas: Set<string>, nuevos: string[], retirados: string[]): string[] | null {
  const fin = new Set([...aprobadas, ...nuevos]);
  for (const k of retirados) fin.delete(k);
  const igual = fin.size === aprobadas.size && [...fin].every((k) => aprobadas.has(k));
  return igual ? null : [...fin];
}

/** "Aprobar 3 y retirar 1", "Aprobar 1 criterio", "Retirar 2 criterios". */
export function textoAccion(nuevos: number, retirados: number): string {
  const n = (k: number) => `${k} ${k === 1 ? "criterio" : "criterios"}`;
  if (nuevos && retirados) return `Aprobar ${nuevos} y retirar ${retirados}`;
  return nuevos ? `Aprobar ${n(nuevos)}` : `Retirar ${n(retirados)}`;
}

/**
 * Criterios aprobados hoy en cada proyecto (id → claves). Aplicar un estudio reemplaza su bloque en
 * los contextos, así que vale la última aplicación de cada proyecto.
 */
export function aprobadosPorProyecto(e: EstudioDetalle): Map<string, Set<string>> {
  const ultima = new Map<string, Aplicacion>();
  for (const a of e.aplicaciones ?? []) {
    const previa = ultima.get(a.proyecto_id);
    if (!previa || a.aprobado_en > previa.aprobado_en) ultima.set(a.proyecto_id, a);
  }
  return new Map([...ultima].map(([pid, a]) => [pid, new Set(a.criterios.map((c) => c.clave))]));
}

/**
 * La única puerta del conocimiento de la empresa a los agentes revisores. Se eligen los proyectos
 * (aquí, uno o varios; por defecto el actual) y se marcan o desmarcan los criterios arriba. Por cada
 * proyecto se envía una aprobación con lo que ya tenía, más lo nuevo, menos lo retirado: aplicar
 * reemplaza el bloque del estudio, y cada aprobación queda registrada (el historial no se borra).
 */
export function AplicarAgentes({ e, proyectos: elegidos, setProyectos, nuevos, retirados, porProyecto, nombreProyecto, alAplicar }: {
  e: EstudioDetalle;
  /** Proyectos elegidos; las casillas de arriba hablan del primero. */
  proyectos: string[];
  setProyectos: (pids: string[]) => void;
  /** Claves marcadas que aún no están aprobadas en el primer proyecto. */
  nuevos: string[];
  /** Claves aprobadas en el primer proyecto que se desmarcaron. */
  retirados: string[];
  porProyecto: Map<string, Set<string>>;
  nombreProyecto: (pid: string) => string;
  alAplicar: () => void;
}) {
  const proyectos = useProyectos();
  const [enviando, setEnviando] = useState(false);
  const [errores, setErrores] = useState<{ pid: string; error: unknown }[]>([]);
  const [hechos, setHechos] = useState<{ aplicacion: Aplicacion; sin_agente: string[] }[]>([]);

  const envios = elegidos
    .map((pid) => ({ pid, claves: clavesFinales(porProyecto.get(pid) ?? new Set(), nuevos, retirados) }))
    .filter((x): x is { pid: string; claves: string[] } => x.claves !== null);
  const hayCambio = nuevos.length + retirados.length > 0;

  const alternar = (pid: string) => {
    setHechos([]);
    setErrores([]);
    setProyectos(elegidos.includes(pid) ? elegidos.filter((x) => x !== pid) : [...elegidos, pid]);
  };

  const aplicar = async () => {
    setEnviando(true);
    setErrores([]);
    setHechos([]);
    const ok: typeof hechos = [];
    const mal: typeof errores = [];
    // Una aprobación por proyecto, de a una: cada una queda registrada por separado.
    for (const { pid, claves } of envios) {
      try {
        ok.push(await aplicarEstudio(e.id, pid, claves));
      } catch (error) {
        mal.push({ pid, error });
      }
    }
    setHechos(ok);
    setErrores(mal);
    setEnviando(false);
    if (ok.length) alAplicar();
  };

  const destino = envios.length === 1 ? `para ${nombreProyecto(envios[0].pid)}` : `en ${envios.length} proyectos`;

  return (
    <>
    <div className="sticky bottom-0 z-20 border border-borde-fuerte bg-superficie shadow-lg">
      <div className="space-y-3 px-5 py-4">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Proyectos de Muzubi donde se aprueban">
          <span className="rotulo mr-2">Aprobar para los agentes de</span>
          {proyectos.data?.map((p) => {
            const si = elegidos.includes(p.id);
            return (
              <button key={p.id} type="button" role="checkbox" aria-checked={si} onClick={() => alternar(p.id)}
                className={cx("inline-flex items-center gap-1.5 border px-2.5 py-1 text-meta",
                  si ? "border-acento-borde bg-acento-fondo text-acento" : "border-borde-fuerte text-texto-2 hover:text-texto")}>
                <span aria-hidden className={cx("inline-flex size-3 items-center justify-center border", si ? "border-acento" : "border-borde-fuerte")}>
                  {si && <svg viewBox="0 0 10 10" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="m2 5.2 2 2 4-4.4" /></svg>}
                </span>
                {p.nombre}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          {!elegidos.length ? (
            <span className="text-cuerpo text-texto-2">Elige al menos un proyecto donde los usarán los agentes.</span>
          ) : !hayCambio ? (
            <span className="text-cuerpo text-texto-2">
              {(porProyecto.get(elegidos[0])?.size ?? 0) > 0
                ? "Marca otros criterios para sumarlos o desmarca uno aprobado para retirarlo."
                : "Marca los criterios que usarán los agentes."}
            </span>
          ) : !envios.length ? (
            <span className="text-cuerpo text-texto-2">Esos proyectos ya tienen exactamente esos criterios.</span>
          ) : (
            <button className={boton.primario} onClick={aplicar} disabled={enviando}>
              {enviando ? "Aplicando…" : `${textoAccion(nuevos.length, retirados.length)} ${destino}`}
            </button>
          )}
          <span className="text-meta text-texto-3 sm:ml-auto">
            {elegidos.length > 1 && <>Las casillas muestran lo aprobado en {nombreProyecto(elegidos[0])}. </>}Queda registrado con tu cuenta.
          </span>
        </div>
      </div>
      {errores.map(({ pid, error }) => (
        <MensajeError key={pid} error={error} className="mx-5 mb-4">
          <span className="text-texto-2">No se aplicó en {nombreProyecto(pid)}.</span>
        </MensajeError>
      ))}
      {hechos.length > 0 && (
        <ul className="space-y-1 px-5 pb-4 text-cuerpo text-ok">
          {hechos.map(({ aplicacion: a, sin_agente }) => {
            const con = a.roles.filter((r) => r.criterios > 0);
            return (
              <li key={a.id}>
                {nombreProyecto(a.proyecto_id)}: {con.length ? `quedó en ${con.map((r) => `${AGENTE[r.rol]} (${r.criterios})`).join(", ")}` : "sin criterios de este estudio"}.{" "}
                <Link className="enlace font-medium" href={`/proyectos/${a.proyecto_id}/agentes`}>
                  Ver los contextos
                </Link>
                {sin_agente.length > 0 && <span className="block text-aviso">No llegan a ningún agente: {sin_agente.join(", ")}.</span>}
              </li>
            );
          })}
        </ul>
      )}
    </div>

      {(e.aplicaciones?.length ?? 0) > 0 && (
        <Tarjeta titulo="Aprobaciones registradas">
          <ul className="divide-y divide-borde">
            {e.aplicaciones!.map((a) => (
              <li key={a.id} className="grid gap-1 px-5 py-3 text-cuerpo md:grid-cols-[auto_1fr] md:gap-4">
                <span className="font-mono text-meta text-texto-3">{fecha(a.aprobado_en)}</span>
                <span className="text-texto-2">
                  <Persona quien={a.aprobado_por} className="font-semibold text-texto" /> dejó {a.criterios.length}{" "}
                  {a.criterios.length === 1 ? "criterio" : "criterios"}
                  {(a.retirados?.length ?? 0) > 0 && <> (retiró {a.retirados!.length})</>} en{" "}
                  <Link className="enlace font-medium" href={`/proyectos/${a.proyecto_id}/agentes`}>
                    {nombreProyecto(a.proyecto_id)}
                  </Link>
                  {a.roles.some((r) => r.criterios > 0) && <> · {a.roles.filter((r) => r.criterios > 0).map((r) => `${AGENTE[r.rol]} (${r.criterios})`).join(", ")}</>}
                </span>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </>
  );
}
