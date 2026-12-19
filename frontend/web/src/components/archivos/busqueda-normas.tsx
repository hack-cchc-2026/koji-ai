"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useBusquedaNormas } from "@/hooks/use-archivos";
import { campo, Insignia, MensajeError } from "@/components/ui";

/**
 * Pinta un extracto con <mark>…</mark> sin usar innerHTML: se parte el texto por las
 * etiquetas y todo lo demás queda como texto plano (React lo escapa).
 */
export function Extracto({ texto }: { texto: string }) {
  const partes = texto.split(/(<mark>|<\/mark>)/);
  let marcado = false;
  const nodos: React.ReactNode[] = [];
  partes.forEach((p, i) => {
    if (p === "<mark>") marcado = true;
    else if (p === "</mark>") marcado = false;
    else if (p) nodos.push(marcado ? <mark key={i}>{p}</mark> : p);
  });
  return <>{nodos}</>;
}

export function BusquedaNormas({ pid }: { pid: string }) {
  const [texto, setTexto] = useState("");
  const [q, setQ] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQ(texto), 250);
    return () => clearTimeout(t);
  }, [texto]);
  const { data, error, isLoading } = useBusquedaNormas(pid, q);
  const activa = q.trim().length >= 2;

  return (
    <div className="space-y-2">
      <label className="relative block">
        <span className="sr-only">Buscar en la normativa</span>
        <svg viewBox="0 0 16 16" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-neutro-400" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden>
          <circle cx="7" cy="7" r="4.5" />
          <path d="M10.5 10.5L14 14" />
        </svg>
        <input
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar en las normas listas (ej. altura mínima, rasante, escaleras)"
          className={`${campo} pl-8`}
        />
      </label>
      {activa && (
        <div className="rounded-md border border-neutro-200 bg-neutro-50">
          {error && <MensajeError error={error} className="m-2" />}
          {isLoading && !data && <p className="px-3 py-2 text-sm text-neutro-500">Buscando…</p>}
          {data && data.length === 0 && (
            <p className="px-3 py-2 text-sm text-neutro-500">
              Sin resultados para “{q.trim()}”. Solo se busca en normas ya procesadas.
            </p>
          )}
          {data && data.length > 0 && (
            <ul className="max-h-80 divide-y divide-neutro-200 overflow-y-auto">
              {data.map((r, i) => (
                <li key={`${r.documento.id}-${r.fragmento.orden}-${i}`} className="px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <Link href={`/proyectos/${pid}/documentos/${r.documento.id}`} className="font-medium text-neutro-900 hover:text-acento-700 hover:underline">
                      {r.documento.nombre}
                    </Link>
                    <span className="font-mono text-neutro-500">v{r.version}</span>
                    <Insignia>{r.documento.alcance === "general" ? "General" : "Local"}</Insignia>
                    {r.fragmento.titulo && <span className="text-neutro-600">{r.fragmento.titulo}</span>}
                    {r.fragmento.pagina != null && <span className="font-mono text-neutro-400">p. {r.fragmento.pagina}</span>}
                  </div>
                  <p className="mt-1 text-sm leading-relaxed text-neutro-700">
                    <Extracto texto={r.extracto} />
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
