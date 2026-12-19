"use client";

import Link from "next/link";
import { useState } from "react";

import { aplicarEstudio } from "@/api/estudios";
import type { Aplicacion, Criterio, EstudioDetalle, RolAgente } from "@/api/estudios-tipos";
import { useProyectos } from "@/hooks/use-archivos";
import { fecha } from "@/lib/formato";
import { boton, campo, MensajeError, Tarjeta } from "@/components/ui";
import { disciplina, PildoraConfianza } from "./comun";

const AGENTE: Record<RolAgente, string> = { electrico: "Eléctrico", sanitario: "Sanitario", gas: "Gas", arquitecto: "Arquitecto" };

/** Misma clave que usa koji-ai-agentes (aplicaciones.ts): "<disciplina>/<n>" o "coordinador/<n>". */
function criterios(e: EstudioDetalle): (Criterio & { clave: string; disciplina: string })[] {
  const r = e.resultado!;
  return [
    ...r.coordinador.criterios.map((c, i) => ({ ...c, clave: `coordinador/${i}`, disciplina: "coordinador" })),
    ...r.perfiles.flatMap((p) => p.criterios.map((c, i) => ({ ...c, clave: `${p.disciplina}/${i}`, disciplina: p.disciplina }))),
  ];
}

/**
 * La única puerta del conocimiento de la empresa a los agentes revisores: una persona elige el
 * proyecto, revisa los criterios con su evidencia y aprueba cuáles pasan. Queda registrado.
 */
export function AplicarAgentes({ e, alAplicar }: { e: EstudioDetalle; alAplicar: () => void }) {
  const lista = criterios(e);
  const proyectos = useProyectos();
  const [proyecto, setProyecto] = useState("");
  const [marcados, setMarcados] = useState<Set<string>>(() => new Set(lista.filter((c) => c.confianza !== "baja").map((c) => c.clave)));
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [hecho, setHecho] = useState<{ aplicacion: Aplicacion; sin_agente: string[] } | null>(null);
  const nombreProyecto = (pid: string) => proyectos.data?.find((p) => p.id === pid)?.nombre ?? pid;

  const alternar = (clave: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(clave)) n.delete(clave);
      else n.add(clave);
      return n;
    });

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
    <Tarjeta titulo="Aplicar a los agentes revisores">
      <div className="space-y-3 border-b border-borde px-4 py-3">
        <p className="max-w-prose text-cuerpo text-texto-2">
          Los criterios no pasan solos a los agentes: el agente que hizo el estudio no puede cargarlos. Elige el proyecto de Muzubi y
          marca los que apruebas. Quedan en el contexto de los agentes (eléctrico, sanitario, gas y arquitecto) con su evidencia, y la
          aprobación queda registrada con tu cuenta.
        </p>
        <label className="block max-w-sm space-y-1">
          <span className="rotulo">Proyecto de Muzubi</span>
          <select className={campo} value={proyecto} onChange={(ev) => setProyecto(ev.target.value)}>
            <option value="">Elige un proyecto…</option>
            {proyectos.data?.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nombre}
              </option>
            ))}
          </select>
        </label>
      </div>

      <ul className="divide-y divide-borde">
        {lista.map((c) => (
          <li key={c.clave}>
            <label className="flex cursor-pointer items-start gap-3 px-4 py-2.5 hover:bg-superficie-2">
              <input type="checkbox" className="mt-1 accent-acento" checked={marcados.has(c.clave)} onChange={() => alternar(c.clave)} />
              <span className="space-y-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <PildoraConfianza confianza={c.confianza} />
                  <span className="rotulo">{disciplina(c.disciplina)}</span>
                  <span className="font-mono text-meta text-texto-3">
                    {c.soporte_casos} casos · {c.proyectos} proyectos{c.fuentes.length ? ` · ${c.fuentes.length} documentos` : ""}
                  </span>
                </span>
                <span className="block text-cuerpo text-texto">{c.enunciado}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>

      <div className="space-y-3 border-t border-borde px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <button className={boton.primario} onClick={aplicar} disabled={enviando || !proyecto || marcados.size === 0}>
            {enviando ? "Aplicando…" : `Aprobar y aplicar ${marcados.size} ${marcados.size === 1 ? "criterio" : "criterios"}`}
          </button>
          <span className="text-meta text-texto-3">Por defecto van marcados los de confianza alta y media.</span>
        </div>
        {error != null && <MensajeError error={error} />}
        {hecho && (
          <p className="text-cuerpo text-ok">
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
        <div className="border-t border-borde">
          <p className="rotulo px-4 pt-3">Aprobaciones registradas</p>
          <ul className="divide-y divide-borde">
            {e.aplicaciones!.map((a) => (
              <li key={a.id} className="grid gap-1 px-4 py-2.5 text-cuerpo md:grid-cols-[auto_1fr] md:gap-4">
                <span className="font-mono text-meta text-texto-3">{fecha(a.aprobado_en)}</span>
                <span className="text-texto-2">
                  <span className="font-semibold text-texto">{a.aprobado_por}</span> aplicó {a.criterios.length}{" "}
                  {a.criterios.length === 1 ? "criterio" : "criterios"} a{" "}
                  <Link className="underline" href={`/proyectos/${a.proyecto_id}/agentes`}>
                    {nombreProyecto(a.proyecto_id)}
                  </Link>{" "}
                  · {a.roles.map((r) => `${AGENTE[r.rol]} (${r.criterios})`).join(", ")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Tarjeta>
  );
}
