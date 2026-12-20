"use client";

import Link from "next/link";
import { useState } from "react";

import { aplicarEstudio } from "@/api/estudios";
import type { Aplicacion, Criterio, EstudioDetalle, RolAgente } from "@/api/estudios-tipos";
import { useProyectos } from "@/hooks/use-archivos";
import { fecha } from "@/lib/formato";
import { boton, campo, cx, MensajeError, Tarjeta } from "@/components/ui";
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
 * La única puerta del conocimiento de la empresa a los agentes revisores. Primero se elige el
 * proyecto (aquí); luego se marcan los criterios en los perfiles (arriba). Lo ya aprobado para ese
 * proyecto se reenvía junto a lo nuevo, porque aplicar reemplaza el bloque del estudio. Queda registrado.
 */
export function AplicarAgentes({ e, proyecto, setProyecto, nuevos, aprobadosAqui, nombreProyecto, alAplicar }: {
  e: EstudioDetalle;
  proyecto: string;
  setProyecto: (pid: string) => void;
  /** Claves marcadas que aún no están aprobadas para el proyecto. */
  nuevos: string[];
  aprobadosAqui: Set<string>;
  nombreProyecto: (pid: string) => string;
  alAplicar: () => void;
}) {
  const proyectos = useProyectos();
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hecho, setHecho] = useState<{ aplicacion: Aplicacion; sin_agente: string[] } | null>(null);

  const aplicar = async () => {
    setEnviando(true);
    setError(null);
    setHecho(null);
    try {
      setHecho(await aplicarEstudio(e.id, proyecto, [...new Set([...aprobadosAqui, ...nuevos])]));
      alAplicar();
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <>
    <div className="sticky bottom-0 z-20 border border-borde-fuerte bg-superficie shadow-lg">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
        <span className="rotulo">Aprobar para los agentes</span>
        <select className={cx(campo, "w-auto")} value={proyecto} onChange={(ev) => { setProyecto(ev.target.value); setHecho(null); }} aria-label="Proyecto de Muzubi">
          <option value="">Elige un proyecto…</option>
          {proyectos.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
        {!proyecto ? (
          <span className="text-cuerpo text-texto-2">Elige el proyecto donde los usarán los agentes.</span>
        ) : nuevos.length === 0 ? (
          <span className="text-cuerpo text-texto-2">
            {aprobadosAqui.size > 0 ? "Marca otros criterios para sumarlos a los ya aprobados." : "Marca los criterios que usarán los agentes."}
          </span>
        ) : (
          <button className={boton.primario} onClick={aplicar} disabled={enviando}>
            {enviando ? "Aplicando…" : `Aprobar ${nuevos.length} ${nuevos.length === 1 ? "criterio" : "criterios"} para ${nombreProyecto(proyecto)}`}
          </button>
        )}
        <span className="text-meta text-texto-3 sm:ml-auto">Queda registrado con tu cuenta.</span>
      </div>
      {error != null && <MensajeError error={error} className="mx-5 mb-4" />}
      {hecho && (
        <p className="px-5 pb-4 text-cuerpo text-ok">
          Quedó en {hecho.aplicacion.roles.map((r) => `${AGENTE[r.rol]} (${r.criterios})`).join(", ")}.{" "}
          <Link className="enlace font-medium" href={`/proyectos/${hecho.aplicacion.proyecto_id}/agentes`}>
            Ver los contextos
          </Link>
          {hecho.sin_agente.length > 0 && (
            <span className="block text-aviso">No llegan a ningún agente: {hecho.sin_agente.join(", ")}.</span>
          )}
        </p>
      )}
    </div>

      {(e.aplicaciones?.length ?? 0) > 0 && (
        <Tarjeta titulo="Aprobaciones registradas">
          <ul className="divide-y divide-borde">
            {e.aplicaciones!.map((a) => (
              <li key={a.id} className="grid gap-1 px-5 py-3 text-cuerpo md:grid-cols-[auto_1fr] md:gap-4">
                <span className="font-mono text-meta text-texto-3">{fecha(a.aprobado_en)}</span>
                <span className="text-texto-2">
                  <Persona quien={a.aprobado_por} className="font-semibold text-texto" /> aplicó {a.criterios.length}{" "}
                  {a.criterios.length === 1 ? "criterio" : "criterios"} a{" "}
                  <Link className="enlace font-medium" href={`/proyectos/${a.proyecto_id}/agentes`}>
                    {nombreProyecto(a.proyecto_id)}
                  </Link>{" "}
                  · {a.roles.map((r) => `${AGENTE[r.rol]} (${r.criterios})`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}
    </>
  );
}
