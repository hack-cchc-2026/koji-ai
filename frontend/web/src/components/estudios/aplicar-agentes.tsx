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
 * La única puerta del conocimiento de la empresa a los agentes revisores. Los criterios se marcan
 * en los perfiles (arriba); esta barra fija elige el proyecto y aprueba. Queda registrado.
 */
export function AplicarAgentes({ e, marcados, alAplicar }: { e: EstudioDetalle; marcados: Set<string>; alAplicar: () => void }) {
  const proyectos = useProyectos();
  const [proyecto, setProyecto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hecho, setHecho] = useState<{ aplicacion: Aplicacion; sin_agente: string[] } | null>(null);
  const nombreProyecto = (pid: string) => proyectos.data?.find((p) => p.id === pid)?.nombre ?? pid;

  const aplicar = async () => {
    setEnviando(true);
    setError(null);
    setHecho(null);
    try {
      setHecho(await aplicarEstudio(e.id, proyecto, [...marcados]));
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
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <span className="rotulo">Aprobar para los agentes</span>
        <select className={cx(campo, "w-auto")} value={proyecto} onChange={(ev) => setProyecto(ev.target.value)} aria-label="Proyecto de Muzubi">
          <option value="">Elige un proyecto…</option>
          {proyectos.data?.map((p) => (
            <option key={p.id} value={p.id}>
              {p.nombre}
            </option>
          ))}
        </select>
        {marcados.size === 0 ? (
          <span className="text-cuerpo text-texto-2">Marca los criterios que usarán los agentes.</span>
        ) : (
          <button className={boton.primario} onClick={aplicar} disabled={enviando || !proyecto}>
            {enviando ? "Aplicando…" : `Aprobar ${marcados.size} ${marcados.size === 1 ? "criterio" : "criterios"}`}
          </button>
        )}
        <span className="text-meta text-texto-3">Queda registrado con tu cuenta.</span>
      </div>
      {error != null && <MensajeError error={error} className="mx-4 mb-3" />}
      {hecho && (
        <p className="px-4 pb-3 text-cuerpo text-ok">
          Quedó en {hecho.aplicacion.roles.map((r) => `${AGENTE[r.rol]} (${r.criterios})`).join(", ")}.{" "}
          <Link className="underline" href={`/proyectos/${hecho.aplicacion.proyecto_id}/agentes`}>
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
              <li key={a.id} className="grid gap-1 px-4 py-2.5 text-cuerpo md:grid-cols-[auto_1fr] md:gap-4">
                <span className="font-mono text-meta text-texto-3">{fecha(a.aprobado_en)}</span>
                <span className="text-texto-2">
                  <Persona quien={a.aprobado_por} className="font-semibold text-texto" /> aplicó {a.criterios.length}{" "}
                  {a.criterios.length === 1 ? "criterio" : "criterios"} a{" "}
                  <Link className="underline" href={`/proyectos/${a.proyecto_id}/agentes`}>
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
