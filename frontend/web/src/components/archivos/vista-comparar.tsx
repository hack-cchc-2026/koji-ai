"use client";

import Link from "next/link";

import { useComparacion, useDocumento, useProyecto } from "@/hooks/use-archivos";
import { hace } from "@/lib/formato";
import { FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { DiffNorma } from "./diff-norma";
import { DiffPlano } from "./diff-plano";
import { Migas } from "./migas";
import { SelectorVersiones } from "./selector-versiones";

export function VistaComparar({ pid, did, a, b }: { pid: string; did: string; a: number | null; b: number | null }) {
  const { data: doc, error: errorDoc } = useDocumento(did);
  const { data: proyecto } = useProyecto(pid);
  const numeros = doc?.versiones.map((v) => v.numero).sort((x, y) => y - x) ?? [];
  // Por defecto: la anterior contra la última.
  const va = a ?? numeros[1] ?? null;
  const vb = b ?? numeros[0] ?? null;
  const { data: comp, error, isLoading } = useComparacion(did, va, vb);

  return (
    <main className="mx-auto w-full max-w-[1400px] flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <Migas
            items={[
              { texto: "Proyectos", href: "/" },
              { texto: proyecto?.nombre ?? "Proyecto", href: `/proyectos/${pid}` },
              { texto: doc?.nombre ?? "Documento", href: `/proyectos/${pid}/documentos/${did}` },
              { texto: "Comparar" },
            ]}
          />
          <h1 className="text-2xl font-semibold tracking-tight text-neutro-900">
            {doc?.nombre ?? "…"}{" "}
            {va != null && vb != null && (
              <span className="font-mono text-xl text-neutro-500">
                v{va} → v{vb}
              </span>
            )}
          </h1>
        </div>
        {doc && doc.versiones.length >= 2 && (
          <SelectorVersiones key={`${va}-${vb}`} pid={pid} did={did} versiones={doc.versiones} a={va} b={vb} />
        )}
      </div>

      {errorDoc && <MensajeError error={errorDoc} />}
      {doc && doc.versiones.length < 2 && (
        <Tarjeta>
          <p className="p-4 text-sm text-neutro-600">
            Este documento tiene una sola versión. Sube otra con el mismo nombre para comparar.{" "}
            <Link href={`/proyectos/${pid}`} className="text-acento-700 hover:underline">
              Ir al proyecto
            </Link>
          </p>
        </Tarjeta>
      )}
      {va != null && va === vb && <MensajeError error={new Error("Elige dos versiones distintas para comparar.")} />}
      {error && <MensajeError error={error} />}
      {isLoading && <FilasEsqueleto filas={6} />}

      {comp && (
        <>
          <div className="grid gap-3 sm:grid-cols-2">
            {[comp.a, comp.b].map((v, i) => (
              <div key={v.id} className="rounded-lg border border-neutro-200 bg-superficie px-4 py-3 text-sm">
                <p className="text-[11px] font-medium uppercase tracking-wide text-neutro-500">{i === 0 ? "Antes (A)" : "Después (B)"}</p>
                <p className="mt-0.5">
                  <span className="font-mono font-semibold text-neutro-900">v{v.numero}</span>{" "}
                  <span className="text-neutro-800">{v.mensaje}</span>
                </p>
                <p className="text-xs text-neutro-500">
                  {v.subido_por.nombre} · {hace(v.subido_en)}
                </p>
              </div>
            ))}
          </div>
          {comp.tipo === "plano" ? <DiffPlano comp={comp} /> : <DiffNorma comp={comp} />}
        </>
      )}
    </main>
  );
}
