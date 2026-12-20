"use client";

import { useState } from "react";
import type { Documento } from "@/api/archivos-tipos";
import { boton, campo } from "@/components/ui";
import { Interferencias3d } from "./interferencias-3d";
import { QueEsEsto } from "@/components/texto-recortable";

import { disciplinaIfc, roles } from "@/lib/planos-ifc";

export function DescargaModelo3d({ pid, planos }: { pid: string; planos: Documento[] }) {
  const [elegidos, setElegidos] = useState<Record<string, string>>({});
  const [altura, setAltura] = useState("");
  const [unidad, setUnidad] = useState("");
  const [estado, setEstado] = useState("");
  const [cargando, setCargando] = useState(false);
  const opciones = planos.filter(
    (d) => !/el[eé]ctri|alumbrado|empalme|canalizaci[oó]n/i.test(d.nombre + " " + d.ultima_version.archivo),
  );
  const seleccion = roles.map(([rol, label]) => {
    const posibles = opciones.filter((d) => disciplinaIfc(d.nombre + " " + d.ultima_version.archivo) === rol);
    const id = elegidos[rol] ?? (posibles.length === 1 ? posibles[0].ultima_version.id : "");
    return { rol, label, id: opciones.some((d) => d.ultima_version.id === id) ? id : "" };
  });
  const nombreDe = (vid: string) => {
    const d = opciones.find((x) => x.ultima_version.id === vid);
    return d ? `${d.nombre} (v${d.ultima_version.numero})` : undefined;
  };
  const completos = seleccion.every((p) => p.id) && new Set(seleccion.map((p) => p.id)).size === roles.length;
  const faltan = seleccion.filter(p => !p.id).map(p => p.label);
  const params = new URLSearchParams({ altura, unidad });
  for (const { rol, id } of seleccion) params.set(rol, id);
  const base = "/api/agentes/proyectos/" + encodeURIComponent(pid);
  const url = base + "/solidos-3d.json?" + params;
  const descargar = async () => {
    setCargando(true);
    setEstado("");
    try {
      const res = await fetch(base + "/modelo-3d.ifc?" + params);
      if (!res.ok) throw new Error((await res.json()).error || "No se pudo preparar el modelo.");
      const blob = await res.blob();
      if (!(await blob.slice(-64).text()).includes("END-ISO-10303-21;"))
        throw new Error("Descarga incompleta. Intenta nuevamente.");
      if (!(await blob.text()).includes("=IFCEXTRUDEDAREASOLID("))
        throw new Error("El IFC no contiene sólidos 3D. Revisa los planos seleccionados.");
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "Muzubi-3D.ifc";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      setEstado("IFC4 generado con los cuatro planos seleccionados.");
    } catch (error) {
      setEstado(error instanceof Error ? error.message : "No se pudo generar el IFC.");
    } finally {
      setCargando(false);
    }
  };
  return (
    <details open className="border border-borde text-meta text-texto-2">
      <summary className="cursor-pointer px-3 py-2 font-medium text-texto">
        Modelo 3D de coordinación <span className="font-mono text-texto-3">IFC4</span>
      </summary>
      <div className="space-y-3 border-t border-borde p-3">
        <ul className="list-disc space-y-0.5 pl-4">
          <li>Selecciona los cuatro planos para generar un modelo preliminar con sólidos 3D.</li>
          <li>Para descargar el modelo con las decisiones aplicadas, abre la revisión 3D correspondiente.</li>
        </ul>
        {seleccion.map(({ rol, label, id }) => (
          <label className="block min-w-0 space-y-1" key={rol}>
            <span className="block">{label}</span>
            <select
              className={campo}
              title={nombreDe(id) ?? "Seleccionar plano"}
              value={id}
              disabled={cargando}
              onChange={(e) => {
                setElegidos({ ...elegidos, [rol]: e.target.value });
                setEstado("");
              }}
            >
              <option value="">Seleccionar plano</option>
              {opciones.map((d) => (
                <option key={d.id} value={d.ultima_version.id}>
                  {d.nombre} (v{d.ultima_version.numero})
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="block space-y-1">
          <span className="block">Unidad de arquitectura</span>
          <select
            className={campo}
            value={unidad}
            disabled={cargando}
            onChange={(e) => {
              setUnidad(e.target.value);
              setEstado("");
            }}
          >
            <option value="">Automática</option>
            <option value="mm">Milímetros</option>
            <option value="cm">Centímetros</option>
            <option value="m">Metros</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="block">Altura entre pisos <span className="font-mono">(m)</span></span>
          <input
            type="number"
            min="2"
            max="6"
            step="0.01"
            className={campo}
            value={altura}
            disabled={cargando}
            placeholder="Según NPT o 2,60 m"
            onChange={(e) => {
              setAltura(e.target.value);
              setEstado("");
            }}
          />
        </label>
        <QueEsEsto titulo="Antes de usar el modelo">
          <p>Se modela una vez cada planta identificada.</p>
          <p>Verifica altura, secciones, diámetros y cotas de montaje: son estimados.</p>
        </QueEsEsto>
        <button type="button" className={`${boton.primario} w-full`} disabled={cargando || !completos} onClick={descargar}>
          {cargando ? "Generando sólidos…" : "Descargar modelo 3D (IFC)"}
        </button>
        <p role="status" className="text-texto-3">{faltan.length ? "Selecciona los planos pendientes de " + faltan.join(", ") + "." : !completos ? "Elige un archivo distinto para cada disciplina." : estado}</p>
        <Interferencias3d versiones={seleccion.map(({id,label})=>({id,nombre:opciones.find(d=>d.ultima_version.id===id)?.nombre ?? label}))} key={url} url={url} bloqueado={!completos || cargando} />
      </div>
    </details>
  );
}
