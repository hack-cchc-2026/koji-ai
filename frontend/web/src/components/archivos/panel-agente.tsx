"use client";

import type { ReactNode } from "react";

import { urlVista } from "@/api/archivos";
import type { NormaExtraccion, PlanoExtraccion, Version } from "@/api/archivos-tipos";
import { useExtraccion } from "@/hooks/use-archivos";
import { numero } from "@/lib/formato";
import { EstadoVacio, FilasEsqueleto, MensajeError } from "@/components/ui";
import { VistaSvg } from "./vista-svg";

/** Lo que el agente leerá de una versión: la extracción, una vez procesada. */
export function PanelAgente({ version }: { version: Version }) {
  const lista = version.estado === "listo";
  const { data, error, isLoading } = useExtraccion(lista ? version.id : null, version.procesado_en);

  if (version.estado === "en_cola" || version.estado === "procesando") {
    return (
      <EstadoVacio titulo={version.estado === "en_cola" ? "En cola para procesar" : "Procesando…"}>
        Cuando termine verás aquí lo que el agente leerá de este archivo. La página se actualiza sola.
      </EstadoVacio>
    );
  }
  if (version.estado === "error") {
    return (
      <div className="p-4">
        <MensajeError error={new Error(version.error ?? "No se pudo procesar este archivo.")} />
      </div>
    );
  }
  if (isLoading) return <FilasEsqueleto filas={6} />;
  if (error) return <MensajeError error={error} className="m-4" />;
  if (!data) return null;

  return (
    <div className="space-y-5 p-4">
      {data.advertencias.length > 0 && (
        <ul className="space-y-1 border border-aviso-borde bg-aviso-fondo px-3 py-2 text-meta text-aviso">
          {data.advertencias.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      )}
      {data.tipo === "plano" ? <ExtraccionPlano version={version} ex={data} /> : <ExtraccionNorma ex={data} />}
    </div>
  );
}

function Seccion({ titulo, children, extra }: { titulo: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="flex items-baseline gap-2 text-meta font-semibold uppercase tracking-wide text-texto-2">
        {titulo}
        {extra && <span className="font-mono font-normal normal-case tracking-normal text-texto-3">{extra}</span>}
      </h3>
      {children}
    </section>
  );
}

const th = "px-3 py-1.5 text-left text-rotulo font-medium uppercase tracking-wide text-texto-2";
const td = "px-3 py-1.5";

function Tabla({ cabeza, children }: { cabeza: ReactNode; children: ReactNode }) {
  return (
    <div className="max-h-72 overflow-auto border border-borde">
      <table className="w-full text-cuerpo">
        <thead className="sticky top-0 bg-fondo">{cabeza}</thead>
        <tbody className="divide-y divide-borde">{children}</tbody>
      </table>
    </div>
  );
}

export function Cifras({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-3 gap-2 sm:grid-cols-6">
      {items.map(([k, v]) => (
        <div key={k} className="border border-borde px-3 py-2">
          <dt className="text-rotulo text-texto-2">{k}</dt>
          <dd className="font-mono text-titulo-s font-medium text-texto">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ExtraccionPlano({ version, ex }: { version: Version; ex: PlanoExtraccion }) {
  const r = version.resumen?.tipo === "plano" ? version.resumen : null;
  return (
    <>
      <Cifras
        items={[
          ["Capas", numero(r?.capas ?? ex.capas.length)],
          ["Entidades", numero(r?.entidades ?? ex.entidades.length)],
          ["Textos", numero(r?.textos ?? ex.textos.length)],
          ["Recintos", numero(r?.recintos ?? ex.recintos.length)],
          ["Bloques", numero(r?.bloques ?? ex.bloques.length)],
          ["Formato", <span key="f" className="text-cuerpo">{ex.formato.toUpperCase()} {r?.version_cad ?? ex.version_cad}</span>],
        ]}
      />
      <p className="text-meta text-texto-2">
        Unidades: <span className="font-mono">{ex.unidades}</span>
        {ex.limites && (
          <>
            {" "}· Límites: <span className="font-mono">{ex.limites.map((n) => numero(n, 1)).join(", ")}</span>
          </>
        )}
      </p>

      <Seccion titulo="Vista del plano">
        <VistaSvg src={urlVista(version.id, version.procesado_en)} alt={`Vista del plano v${version.numero}`} />
      </Seccion>

      <div className="grid gap-5 xl:grid-cols-2">
        <Seccion titulo="Capas" extra={ex.capas.length}>
          <Tabla cabeza={<tr><th className={th}>Capa</th><th className={`${th} text-right`}>Entidades</th><th className={th}>Estado</th></tr>}>
            {ex.capas.map((c) => (
              <tr key={c.nombre}>
                <td className={`${td} font-mono text-meta`}>{c.nombre}</td>
                <td className={`${td} text-right font-mono text-meta`}>{numero(c.entidades)}</td>
                <td className={`${td} text-meta text-texto-2`}>{c.apagada ? "Apagada" : "Visible"}</td>
              </tr>
            ))}
          </Tabla>
        </Seccion>

        <Seccion titulo="Recintos" extra={ex.recintos.length}>
          {ex.recintos.length === 0 ? (
            <p className="text-cuerpo text-texto-2">No se detectaron recintos cerrados.</p>
          ) : (
            <Tabla cabeza={<tr><th className={th}>Etiqueta</th><th className={th}>Capa</th><th className={`${th} text-right`}>Área</th><th className={`${th} text-right`}>Perímetro</th></tr>}>
              {ex.recintos.map((r, i) => (
                <tr key={i}>
                  <td className={td}>{r.etiqueta ?? <span className="text-texto-3">Sin etiqueta</span>}</td>
                  <td className={`${td} font-mono text-meta text-texto-2`}>{r.capa}</td>
                  <td className={`${td} text-right font-mono text-meta`}>{numero(r.area, 2)}</td>
                  <td className={`${td} text-right font-mono text-meta`}>{numero(r.perimetro, 2)}</td>
                </tr>
              ))}
            </Tabla>
          )}
        </Seccion>

        <Seccion titulo="Textos principales" extra={ex.textos.length > 100 ? `100 de ${ex.textos.length}` : ex.textos.length}>
          <Tabla cabeza={<tr><th className={th}>Texto</th><th className={th}>Capa</th></tr>}>
            {ex.textos.slice(0, 100).map((t, i) => (
              <tr key={i}>
                <td className={td}>{t.texto}</td>
                <td className={`${td} font-mono text-meta text-texto-2`}>{t.capa}</td>
              </tr>
            ))}
          </Tabla>
        </Seccion>

        <Seccion titulo="Bloques" extra={ex.bloques.length}>
          <Tabla cabeza={<tr><th className={th}>Bloque</th><th className={`${th} text-right`}>Cantidad</th></tr>}>
            {ex.bloques.map((b) => (
              <tr key={b.nombre}>
                <td className={`${td} font-mono text-meta`}>{b.nombre}</td>
                <td className={`${td} text-right font-mono text-meta`}>{numero(b.cantidad)}</td>
              </tr>
            ))}
          </Tabla>
        </Seccion>
      </div>

      <Seccion titulo="Resumen para el agente">
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap border border-borde bg-fondo p-3 font-mono text-meta leading-relaxed text-texto">
          {ex.resumen_md}
        </pre>
      </Seccion>
    </>
  );
}

function ExtraccionNorma({ ex }: { ex: NormaExtraccion }) {
  return (
    <>
      <p className="text-meta text-texto-2">
        Alcance: <span className="font-medium text-texto">{ex.alcance === "general" ? "General" : "Local"}</span> · Leída con{" "}
        <span className="font-mono">{ex.metodo}</span> · <span className="font-mono">{ex.fragmentos.length}</span> fragmentos
      </p>
      <Seccion titulo="Fragmentos">
        {ex.fragmentos.length === 0 ? (
          <p className="text-cuerpo text-texto-2">No se encontraron fragmentos de texto.</p>
        ) : (
          <ul className="divide-y divide-borde border border-borde">
            {ex.fragmentos.map((f) => (
              <li key={f.orden}>
                <details className="group">
                  <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-cuerpo hover:bg-fondo">
                    <span className="font-mono text-meta text-texto-3 transition-transform group-open:rotate-90" aria-hidden>▸</span>
                    <span className="font-mono text-meta text-texto-3">#{f.orden}</span>
                    <span className="flex-1 truncate font-medium text-texto">{f.titulo ?? f.texto.slice(0, 80)}</span>
                    {f.pagina != null && <span className="font-mono text-meta text-texto-3">p. {f.pagina}</span>}
                  </summary>
                  <p className="whitespace-pre-wrap px-3 pb-3 pl-9 text-cuerpo leading-relaxed text-texto">{f.texto}</p>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Seccion>
    </>
  );
}
