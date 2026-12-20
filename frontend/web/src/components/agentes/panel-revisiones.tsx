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
import { QueEsEsto } from "@/components/texto-recortable";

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
  /** Nombre completo del plano elegido, para el title del select (el select lo corta con "…"). */
  const nombreDe = (vid: string) => {
    const d = listos.find((x) => x.ultima_version.id === vid);
    return d ? `${d.nombre} (v${d.ultima_version.numero})` : undefined;
  };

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
        <Link href={`/proyectos/${pid}/agentes`} className="enlace text-meta font-medium">
          Contextos
        </Link>
      }
    >
      <div className="space-y-6 p-4">
        <div className="space-y-2">
          <p className="text-meta text-texto-2">Cuatro especialistas revisan el plano contra las normas. Tú decides.</p>
          {revisiones.data?.length === 0 && <VerEjemplo pid={pid} />}
        </div>
        {listos.length === 0 ? (
          <p className="text-cuerpo text-texto-2">Sube un plano y espera que esté listo para revisarlo.</p>
        ) : (
          <>
            <div className="space-y-3">
              <label className="block min-w-0 space-y-1 text-meta text-texto-2">
                <span>Plano principal</span>
                <select className={campo} title={nombreDe(version)} value={version} onChange={(e) => { setElegido(e.target.value); setAnclas({}); setUnidad(""); setOtro(""); setPuntos(""); }} aria-label="Plano a revisar">
                  {listos.map((d) => (
                    <option key={d.id} value={d.ultima_version.id}>
                      {d.nombre} (v{d.ultima_version.numero})
                    </option>
                  ))}
                </select>
              </label>
              {listos.length > 1 && (
                <label className="block min-w-0 space-y-1 text-meta text-texto-2">
                  <span>Comparar con otro plano</span>
                  <select className={campo} title={nombreDe(otro) ?? "Solo el plano principal"} value={otro} onChange={e => { setOtro(e.target.value); setPuntos(""); }}>
                    <option value="">Solo el plano principal</option>
                    {listos.filter(d => d.ultima_version.id !== version).map(d => (
                      <option key={d.id} value={d.ultima_version.id}>{d.nombre} (v{d.ultima_version.numero})</option>
                    ))}
                  </select>
                </label>
              )}
              {otro && <details className="text-meta text-texto-2">
                <summary className="cursor-pointer">Alineación manual <span className="text-texto-3">(opcional)</span></summary>
                <label className="mt-2 block space-y-1">
                  <span className="block">Dos puntos comunes: primero en el principal, luego en el otro.</span>
                  <span className="block text-texto-3">Punto decimal, ocho valores separados por espacios.</span>
                  <input className={campo} placeholder="x1 y1 x2 y2 X1 Y1 X2 Y2" value={puntos} onChange={e=>setPuntos(e.target.value)} />
                </label>
              </details>}
              <div className="space-y-1">
                <label className="block min-w-0 space-y-1 text-meta text-texto-2">
                  <span>Unidad real del plano principal</span>
                  <select className={campo} value={unidad} onChange={e => setUnidad(e.target.value)}>
                    <option value="">Automática para el proyecto</option>
                    <option value="cm">Centímetros</option>
                    <option value="m">Metros</option>
                    <option value="mm">Milímetros</option>
                  </select>
                </label>
                <QueEsEsto titulo="¿Cómo se alinean las referencias 2D?">
                  <ul className="list-disc space-y-1 pl-4">
                    <li>Elige arquitectura como plano principal.</li>
                    <li><span className="font-medium text-texto">Automática:</span> estima la unidad con los arcos de puertas; si faltan datos, conserva la declarada.</li>
                    <li>Cada grupo explica su alineación en <span className="font-mono">Muzubi_Coordinacion</span>.</li>
                    <li>Los planos sin ajuste fiable quedan como referencias 2D independientes.</li>
                  </ul>
                </QueEsEsto>
              </div>
            </div>
            <div className="space-y-3">
              <button className={`${boton.primario} w-full`} onClick={iniciar} disabled={enviando || !version}>
                {enviando ? "Iniciando…" : "Iniciar revisión"}
              </button>
              <AntesDeRevisar pid={pid} />
            </div>
            <section className="space-y-3 border-t border-borde pt-4" aria-label="Exportar a IFC">
              <p className="rotulo">Exportar a IFC</p>
              <DescargaModelo3d pid={pid} planos={listos} />
              <details className="space-y-2 text-meta text-texto-2">
                <summary className="cursor-pointer">Referencias 2D opcionales</summary>
                <p>Incluye los dibujos del proyecto como líneas y anotaciones, sin sólidos 3D.</p>
              {listos.length > 1 && <details className="text-meta text-texto-2">
                <summary className="cursor-pointer">Ajustar alineación de referencias <span className="text-texto-3">(opcional)</span></summary>
                <div className="mt-2 space-y-2">
                  <p className="text-texto-3">Solo si conoces dos puntos comunes: coordenadas en el principal y luego en cada plano, en el mismo orden. En blanco se alinea solo.</p>
                  {listos.filter(d => d.ultima_version.id !== version).map(d => {
                    const vid = d.ultima_version.id;
                    return <label key={vid} className="block space-y-1"><span className="block">{d.nombre}</span>
                      <input className={campo} placeholder="x1 y1 x2 y2 X1 Y1 X2 Y2" value={anclas[vid] ?? ""} onChange={e => setAnclas({...anclas,[vid]:e.target.value})} />
                    </label>;
                  })}
                </div>
              </details>}
              <button type="button" className={`${boton.secundario} w-full`} disabled={enviando || !version} onClick={async () => {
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
                  link.download = "Muzubi-referencias-2D.ifc";
                  link.click();
                  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
                } catch (e) { setError(e); } finally { setEnviando(false); }
              }} title="Referencias 2D de todos los planos del proyecto">Descargar referencias 2D (IFC)</button>
              </details>
            </section>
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
      <Link href={`/proyectos/${pid}/revisiones/${r.id}`} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 px-4 py-3 hover:bg-superficie-2">
        <span className="min-w-0 text-cuerpo text-texto [overflow-wrap:anywhere]" title={r.plano || undefined}>
          {(r.plano || "…").split(" + ").map((nombre, i) => (
            <span key={i} className="block">{i > 0 && <span className="text-texto-3">+ </span>}{nombre}</span>
          ))}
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
        <button type="button" className={cx(boton.primario, "whitespace-nowrap")} onClick={iniciar} disabled={enviando || !lista}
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
    <Link href={`/proyectos/${pid}/revisiones/ejemplo`} className="group inline-flex items-center gap-2 enlace text-meta">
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
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-meta">
      <dt className="text-texto-3">Revisan</dt>
      <dd className="text-texto-2">4 especialistas y un orquestador</dd>
      <dt className="text-texto-3">Normas</dt>
      <dd>
        {normas.length === 0 ? (
          <span className="text-aviso">Ninguna del proyecto (solo generales)</span>
        ) : (
          <span className="text-texto">{normas.map((n) => `${n.nombre} v${n.ultima_version.numero}`).join(", ")}</span>
        )}
      </dd>
      <dt className="text-texto-3">Tiempo</dt>
      <dd className="text-texto-2">Unos minutos · la puedes detener cuando quieras</dd>
    </dl>
  );
}
