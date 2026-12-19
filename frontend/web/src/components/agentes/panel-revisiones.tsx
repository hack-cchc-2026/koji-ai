"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { iniciarRevision } from "@/api/agentes";
import type { RevisionFila } from "@/api/agentes-tipos";
import type { Documento, Version } from "@/api/archivos-tipos";
import { useRevisiones } from "@/hooks/use-agentes";
import { hace } from "@/lib/formato";
import { boton, campo, cx, MensajeError, Tarjeta } from "@/components/ui";
import { useProyecto } from "@/hooks/use-archivos";
import { PildoraRevision } from "./estado";
import { DescargaModelo3d } from "./descarga-modelo-3d";

/** En la página del proyecto: iniciar una revisión de un plano con la granja de agentes. */
export function PanelRevisiones({ pid, planos }: { pid: string; planos: Documento[] }) {
  const router = useRouter();
  const revisiones = useRevisiones(pid);
  const listos = planos.filter((d) => d.ultima_version.estado === "listo");
  const [anclas, setAnclas] = useState<Record<string,string>>({});
  const [unidad, setUnidad] = useState("");
  const [puntos, setPuntos] = useState("");
  const [otro, setOtro] = useState("");
  const [elegido, setElegido] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const version = elegido || listos[0]?.ultima_version.id || "";

  const iniciar = async () => {
    setEnviando(true);
    setError(null);
    try {
      const r = await iniciarRevision(pid, version, otro, otro && puntos.trim() ? puntos.trim().split(/\s+/).map(Number) : undefined, unidad || undefined);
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
          Eléctrico, sanitario, gas y arquitecto revisan el plano con las normas del proyecto y discuten entre ellos. El
          coordinador consolida las observaciones; se descargan en un modelo IFC para abrir en Revit o Navisworks.
        </p>
        <VerEjemplo pid={pid} />
        {listos.length === 0 ? (
          <p className="text-cuerpo text-texto-2">Sube un plano y espera que esté listo para revisarlo.</p>
        ) : (
          <>
            <DescargaModelo3d pid={pid} planos={listos} />
            <select className={campo} value={version} onChange={(e) => { setElegido(e.target.value); setAnclas({}); setUnidad(""); setOtro(""); setPuntos(""); }} aria-label="Plano a revisar">
              {listos.map((d) => (
                <option key={d.id} value={d.ultima_version.id}>
                  {d.nombre} (v{d.ultima_version.numero})
                </option>
              ))}
            </select>
            {listos.length > 1 && (
              <label className="block text-meta text-texto-2">
                Comparar con otro plano
                <select className={campo} value={otro} onChange={e => { setOtro(e.target.value); setPuntos(""); }}>
                  <option value="">Solo el plano principal</option>
                  {listos.filter(d => d.ultima_version.id !== version).map(d => (
                    <option key={d.id} value={d.ultima_version.id}>{d.nombre} (v{d.ultima_version.numero})</option>
                  ))}
                </select>
              </label>
            )}
            {otro && <details className="text-meta text-texto-2">
              <summary className="cursor-pointer">Alineación manual opcional</summary>
              <label>Dos puntos comunes, primero en el plano principal y luego en el otro, en el mismo orden. Usa punto decimal y separa los ocho valores con espacios.
                <input className={campo} placeholder="x1 y1 x2 y2 X1 Y1 X2 Y2" value={puntos} onChange={e=>setPuntos(e.target.value)} />
              </label>
            </details>}
            <label className="block text-meta text-texto-2">
              Unidad real del plano principal para el IFC
              <select className={campo} value={unidad} onChange={e => setUnidad(e.target.value)}>
                <option value="">Automática para el proyecto</option>
                <option value="cm">Centímetros</option>
                <option value="m">Metros</option>
                <option value="mm">Milímetros</option>
              </select>
              Selecciona arquitectura como principal. El IFC del proyecto estima la unidad con los arcos de puertas y conserva la declarada si faltan datos. Cada grupo explica su alineación en Muzubi_Coordinacion. Los planos sin ajuste fiable quedan como referencias 2D independientes.
            </label>
            {listos.length > 1 && <details className="text-meta text-texto-2">
              <summary className="cursor-pointer">Ajustar planos del IFC del proyecto</summary>
              Solo si conoces dos puntos comunes. Escribe sus coordenadas en el principal y luego en cada plano, en el mismo orden. Deja en blanco para alinear automáticamente.
              {listos.filter(d => d.ultima_version.id !== version).map(d => {
                const vid = d.ultima_version.id;
                return <label key={vid} className="block">{d.nombre}
                  <input className={campo} placeholder="x1 y1 x2 y2 X1 Y1 X2 Y2" value={anclas[vid] ?? ""} onChange={e => setAnclas({...anclas,[vid]:e.target.value})} />
                </label>;
              })}
            </details>}
            <button type="button" className={boton.secundario} disabled={enviando || !version} onClick={async () => {
              setEnviando(true);
              setError(null);
              try {
                const params = new URLSearchParams({ principal: version, unidad });
                for (const [vid, valor] of Object.entries(anclas)) {
                  if (valor.trim()) params.set("anclas." + vid, valor.trim());
                }
                const res = await fetch("/api/agentes/proyectos/" + encodeURIComponent(pid) + "/proyecto.ifc?" + params);
                if (!res.ok) throw new Error((await res.json()).error || "No se pudo generar el IFC");
                const blob = await res.blob();
                if (!(await blob.slice(-64).text()).includes("END-ISO-10303-21;")) throw new Error("IFC incompleto. Revisa las extracciones.");
                const link = document.createElement("a");
                link.href = URL.createObjectURL(blob);
                link.download = "proyecto.ifc";
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 30000);
              } catch (e) { setError(e); } finally { setEnviando(false); }
            }}>Descargar referencias 2D del proyecto (IFC)</button>
            <button className={`${boton.primario} w-full`} onClick={iniciar} disabled={enviando || !version}>
              {enviando ? "Iniciando…" : "Iniciar revisión"}
            </button>
            <AntesDeRevisar pid={pid} />
          </>
        )}
        {error != null && (
          <MensajeError error={error} servicio="agentes">
            <VerEjemplo pid={pid} />
          </MensajeError>
        )}
      </div>
      {revisiones.data && revisiones.data.length > 0 && (
        <>
          <p className="rotulo border-t border-borde px-4 pb-1 pt-3">Revisiones anteriores</p>
          <ul className="divide-y divide-borde">
            {revisiones.data.slice(0, 6).map((r) => (
              <FilaRevision key={r.id} pid={pid} r={r} />
            ))}
          </ul>
        </>
      )}
    </Tarjeta>
  );
}

function FilaRevision({ pid, r, version }: { pid: string; r: RevisionFila; version?: number }) {
  return (
    <li>
      <Link href={`/proyectos/${pid}/revisiones/${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-2 hover:bg-superficie-2">
        <span className="truncate text-cuerpo text-texto">
          {r.plano || "…"}
          {version != null && <span className="ml-1.5 font-mono text-meta text-texto-2">v{version}</span>}
        </span>
        <PildoraRevision estado={r.estado} />
        <span className="text-meta text-texto-3">
          {hace(r.creado_en)} · <span className="font-mono">{r.n_observaciones}</span> {r.n_observaciones === 1 ? "observación" : "observaciones"}
        </span>
      </Link>
    </li>
  );
}

/**
 * En la página de un plano: revisar la versión que se está mirando con los agentes, y las
 * revisiones que ya tiene este plano (de cualquiera de sus versiones).
 */
export function RevisionesDelPlano({ pid, versiones, version }: { pid: string; versiones: Version[]; version: Version }) {
  const router = useRouter();
  const { data } = useRevisiones(pid);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const numero = new Map(versiones.map((v) => [v.id, v.numero]));
  const propias = (data ?? []).filter((r) => numero.has(r.version_id));
  const lista = version.estado === "listo";

  const iniciar = async () => {
    setEnviando(true);
    setError(null);
    try {
      const r = await iniciarRevision(pid, version.id);
      router.push(`/proyectos/${pid}/revisiones/${r.id}`);
    } catch (e) {
      setError(e);
      setEnviando(false);
    }
  };

  return (
    <Tarjeta
      titulo="Revisiones con agentes"
      accion={
        <button type="button" className={cx(boton.secundario, "whitespace-nowrap")} onClick={iniciar} disabled={enviando || !lista}
          title={lista ? undefined : "Espera a que esta versión termine de procesarse"}>
          {enviando ? "Iniciando…" : `Revisar v${version.numero} con agentes`}
        </button>
      }
    >
      {error != null && (
        <MensajeError error={error} className="m-4" servicio="agentes">
          <VerEjemplo pid={pid} />
        </MensajeError>
      )}
      {propias.length === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <p className="text-meta text-texto-2">Este plano todavía no tiene revisiones con agentes.</p>
          <VerEjemplo pid={pid} />
        </div>
      ) : (
        <ul className="divide-y divide-borde">
          {propias.slice(0, 4).map((r) => (
            <FilaRevision key={r.id} pid={pid} r={r} version={numero.get(r.version_id)} />
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}

/** Entrada a la revisión de ejemplo: muestra cómo se ve una revisión sin gastar tokens. */
export function VerEjemplo({ pid }: { pid: string }) {
  return (
    <Link href={`/proyectos/${pid}/revisiones/ejemplo`} className="group inline-flex items-center gap-2 text-meta text-acento hover:underline">
      <svg viewBox="0 0 10 10" className="size-2.5" aria-hidden><path d="M2 1v8l7-4z" fill="currentColor" /></svg>
      Ver una revisión de ejemplo
      <span className="rotulo text-texto-3 no-underline">Ejemplo</span>
    </Link>
  );
}

/** Antes de que la IA actúe: quiénes revisan, contra qué normas y que se puede detener. */
function AntesDeRevisar({ pid }: { pid: string }) {
  const { data } = useProyecto(pid);
  const normas = data?.documentos.filter((d) => d.tipo === "norma") ?? [];
  return (
    <p className="text-meta text-texto-2">
      4 especialistas y un coordinador · contra{" "}
      {normas.length === 0 ? (
        <span className="text-aviso">ninguna norma del proyecto (solo normas generales)</span>
      ) : (
        <span className="text-texto">{normas.map((n) => `${n.nombre} v${n.ultima_version.numero}`).join(", ")}</span>
      )}{" "}
      · unos minutos · la puedes detener cuando quieras.
    </p>
  );
}
