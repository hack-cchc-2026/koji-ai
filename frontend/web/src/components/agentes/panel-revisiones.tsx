"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { iniciarRevision } from "@/api/agentes";
import type { Documento } from "@/api/archivos-tipos";
import { useRevisiones } from "@/hooks/use-agentes";
import { boton, campo, MensajeError, Tarjeta } from "@/components/ui";
import { PildoraRevision } from "./estado";

/** En la página del proyecto: iniciar una revisión de un plano con la granja de agentes. */
export function PanelRevisiones({ pid, planos }: { pid: string; planos: Documento[] }) {
  const router = useRouter();
  const revisiones = useRevisiones(pid);
  const listos = planos.filter((d) => d.ultima_version.estado === "listo");
  const [elegido, setElegido] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const version = elegido || listos[0]?.ultima_version.id || "";

  const iniciar = async () => {
    setEnviando(true);
    setError(null);
    try {
      const r = await iniciarRevision(pid, version);
      router.push(`/proyectos/${pid}/revisiones/${r.id}`);
    } catch (e) {
      setError(e);
      setEnviando(false);
    }
  };

  return (
    <Tarjeta
      titulo="Revisión con agentes"
      accion={
        <Link href={`/proyectos/${pid}/agentes`} className="text-meta font-medium text-acento hover:underline">
          Contextos
        </Link>
      }
    >
      <div className="space-y-2 p-4">
        <p className="text-meta text-texto-2">
          Eléctrico, sanitario, gas y arquitecto revisan el plano con las normas del proyecto y discuten entre ellos. Sale un IFC
          con las observaciones.
        </p>
        {listos.length === 0 ? (
          <p className="text-cuerpo text-texto-2">Sube un plano y espera que esté listo para revisarlo.</p>
        ) : (
          <>
            <select className={campo} value={version} onChange={(e) => setElegido(e.target.value)} aria-label="Plano a revisar">
              {listos.map((d) => (
                <option key={d.id} value={d.ultima_version.id}>
                  {d.nombre} (v{d.ultima_version.numero})
                </option>
              ))}
            </select>
            <button className={`${boton.primario} w-full`} onClick={iniciar} disabled={enviando || !version}>
              {enviando ? "Iniciando…" : "Iniciar revisión"}
            </button>
          </>
        )}
        {error != null && <MensajeError error={error} />}
      </div>
      {revisiones.data && revisiones.data.length > 0 && (
        <ul className="divide-y divide-borde border-t border-borde">
          {revisiones.data.slice(0, 6).map((r) => (
            <li key={r.id}>
              <Link href={`/proyectos/${pid}/revisiones/${r.id}`} className="flex items-center gap-2 px-4 py-2 text-cuerpo hover:bg-superficie-2">
                <span className="min-w-0 flex-1 truncate text-texto">{r.plano || "…"}</span>
                <span className="font-mono text-meta text-texto-3">{r.n_observaciones} obs.</span>
                <PildoraRevision estado={r.estado} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}
