"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import type { Disciplina, LecturaIA, NormaExtraccion, PlanoExtraccion, Version } from "@/api/archivos-tipos";
import { useChoques, useComparacion, useExtraccion } from "@/hooks/use-archivos";
import { numero } from "@/lib/formato";
import { cx, EstadoVacio, FilasEsqueleto, MensajeError } from "@/components/ui";
import { colorAci, LienzoCad } from "./lienzo-cad";

/** Lo que el agente leerá de una versión: la extracción, una vez procesada. */
export function PanelAgente({ version, pid }: { version: Version; pid: string }) {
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
      {data.advertencias.length > 0 && <Avisos avisos={data.advertencias} />}
      {data.tipo === "plano" ? <ExtraccionPlano version={version} ex={data} /> : <ExtraccionNorma version={version} pid={pid} ex={data} />}
    </div>
  );
}

/** Avisos de lectura en una línea, desplegables. Son información, no errores. */
function Avisos({ avisos }: { avisos: string[] }) {
  return (
    <details className="group border border-borde bg-fondo">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-meta text-texto-2 hover:text-texto">
        <span className="size-2 shrink-0 rounded-full bg-aviso" aria-hidden />
        <span className="flex-1 truncate">
          <span className="font-medium text-texto">
            {avisos.length} {avisos.length === 1 ? "aviso de lectura" : "avisos de lectura"}:
          </span>{" "}
          {avisos[0]}
        </span>
        <span className="shrink-0 font-medium text-texto">
          Ver <span className="inline-block transition-transform group-open:rotate-180" aria-hidden>▾</span>
        </span>
      </summary>
      <ul className="list-disc space-y-1 border-t border-borde py-2 pl-8 pr-3 text-meta text-texto-2">
        {avisos.map((a, i) => (
          <li key={i}>{a}</li>
        ))}
      </ul>
    </details>
  );
}

/** Unidades con que está dibujado de verdad: muchos archivos dicen "mm" pero están en metros. */
export function unidadesReales(ex: PlanoExtraccion): string {
  const f = A_METROS[ex.unidades.toLowerCase()];
  if (!ex.limites || !f) return ex.unidades;
  const lado = Math.max(ex.limites[2] - ex.limites[0], ex.limites[3] - ex.limites[1]);
  return lado * f < 1 ? "m" : ex.unidades;
}

const A_METROS: Record<string, number> = { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048 };

/** Tamaño del dibujo en palabras: "663,7 × 1.160,0 m". */
function extension(limites: [number, number, number, number] | null, unidades: string): string | null {
  if (!limites) return null;
  const f = A_METROS[unidades.toLowerCase()];
  const w = limites[2] - limites[0];
  const h = limites[3] - limites[1];
  if (!f) return `${numero(w, 0)} × ${numero(h, 0)} ${unidades}`;
  // Muchos archivos dicen "mm" pero están dibujados en metros: un edificio de menos de 1 m no existe.
  if (Math.max(w, h) * f < 1) return `${numero(w, 1)} × ${numero(h, 1)} m (el archivo dice ${unidades})`;
  return `${numero(w * f, 1)} × ${numero(h * f, 1)} m`;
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
  const { data: choques, isLoading: cargandoChoques } = useChoques(version.id, version.procesado_en);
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
        ]}
      />
      <dl className="flex flex-wrap gap-x-8 gap-y-2 text-meta">
        {extension(ex.limites, ex.unidades) && (
          <div className="flex items-baseline gap-2">
            <dt className="text-texto-2">Extensión</dt>
            <dd className="font-mono text-texto">{extension(ex.limites, ex.unidades)}</dd>
          </div>
        )}
        <div className="flex items-baseline gap-2">
          <dt className="text-texto-2">Formato</dt>
          <dd className="whitespace-nowrap font-mono text-texto">
            {ex.formato.toUpperCase()} · {r?.version_cad ?? ex.version_cad}
          </dd>
        </div>
        <div className="flex items-baseline gap-2">
          <dt className="text-texto-2">Unidades</dt>
          <dd className="font-mono text-texto">{ex.unidades}</dd>
        </div>
        {ex.limites && (
          <details className="text-texto-3">
            <summary className="cursor-pointer hover:text-texto-2">Coordenadas exactas</summary>
            <span className="font-mono">{ex.limites.map((n) => numero(n, 1)).join(" · ")}</span>
          </details>
        )}
      </dl>

      {ex.ia && <LecturaConIA ia={ex.ia} />}

      <LienzoCad
        entidades={ex.entidades}
        capas={ex.capas.map((c) => ({ nombre: c.nombre, color: colorAci(c.color), entidades: c.entidades }))}
        recintos={ex.recintos}
        unidades={unidadesReales(ex)}
        titulo={`Plano v${version.numero} · espacio modelo`}
        choques={choques?.grupos}
        totalChoques={choques?.total}
        cargandoChoques={cargandoChoques}
      />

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

const DISCIPLINAS: Record<Disciplina, string> = {
  electrico: "Eléctrica",
  sanitario: "Sanitaria",
  gas: "Gas",
  arquitecto: "Arquitectura",
  estructura: "Estructura",
  otra: "Otra",
};

/** Lo que agregó la IA al procesar: resumen, capas por disciplina, usos de recintos y alertas. */
function LecturaConIA({ ia }: { ia: LecturaIA }) {
  const porDisciplina = (Object.keys(DISCIPLINAS) as Disciplina[])
    .map((d) => [d, ia.capas.filter((c) => c.disciplina === d)] as const)
    .filter(([, capas]) => capas.length);
  return (
    <Seccion titulo="Lectura con IA" extra={ia.modelo}>
      <div className="space-y-3 border border-borde bg-superficie p-3 text-cuerpo">
        <p className="max-w-prose text-texto">{ia.resumen}</p>
        {porDisciplina.length > 0 && (
          <dl className="space-y-1.5">
            {porDisciplina.map(([d, capas]) => (
              <div key={d} className="flex flex-wrap items-baseline gap-1.5">
                <dt className="rotulo w-24 shrink-0">{DISCIPLINAS[d]}</dt>
                {capas.map((c) => (
                  <dd key={c.capa} title={c.descripcion} className="border border-borde bg-fondo px-1.5 py-0.5 font-mono text-meta text-texto-2">
                    {c.capa}
                  </dd>
                ))}
              </div>
            ))}
          </dl>
        )}
        {ia.recintos.length > 0 && (
          <p className="text-meta text-texto-2">
            <span className="font-medium text-texto">Recintos:</span> {ia.recintos.map((r) => `${r.etiqueta} (${r.uso})`).join(" · ")}
          </p>
        )}
        {ia.alertas.length > 0 && (
          <ul className="list-disc space-y-0.5 border-l border-aviso-borde pl-5 text-meta text-aviso">
            {ia.alertas.map((a, i) => (
              <li key={i}>{a}</li>
            ))}
          </ul>
        )}
      </div>
    </Seccion>
  );
}

const normalizar = (t: string | null) => (t ?? "").replace(/\s+/g, " ").trim().toLowerCase();

function ExtraccionNorma({ version, pid, ex }: { version: Version; pid: string; ex: NormaExtraccion }) {
  const anterior = version.numero > 1 ? version.numero - 1 : null;
  const { data: comp } = useComparacion(version.documento_id, anterior, anterior ? version.numero : null);
  const cambios = new Map<string, { antes: string | null; despues: string | null }>();
  if (comp?.tipo === "norma") {
    for (const b of comp.bloques) {
      const quito = b.lineas.find((l) => l.tipo === "-")?.texto ?? null;
      const puso = b.lineas.find((l) => l.tipo === "+")?.texto ?? null;
      cambios.set(normalizar(b.titulo), { antes: quito, despues: puso });
    }
  }
  const cambio = (f: { titulo: string | null }) => (f.titulo ? cambios.get(normalizar(f.titulo)) : undefined);
  const href = anterior ? `/proyectos/${pid}/documentos/${version.documento_id}/comparar?a=${anterior}&b=${version.numero}` : "";

  return (
    <>
      <p className="text-meta text-texto-2">
        Alcance: <span className="font-medium text-texto">{ex.alcance === "general" ? "General" : "Local"}</span> · Leída con{" "}
        <span className="font-mono">{ex.metodo}</span> · <span className="font-mono">{ex.fragmentos.length}</span> fragmentos
      </p>
      {comp?.tipo === "norma" && cambios.size > 0 && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 border border-borde bg-fondo px-3 py-2 text-meta">
          <span className="size-2 rounded-full bg-diff-modificado" aria-hidden />
          <span className="text-texto">
            <span className="font-mono font-semibold">{cambios.size}</span> {cambios.size === 1 ? "artículo cambió" : "artículos cambiaron"} respecto de{" "}
            <span className="font-mono">v{anterior}</span>
          </span>
          <Link href={href} className="font-medium text-acento hover:underline">
            Comparar v{anterior} → v{version.numero}
          </Link>
        </p>
      )}
      <Seccion titulo="Fragmentos">
        {ex.fragmentos.length === 0 ? (
          <p className="text-cuerpo text-texto-2">No se encontraron fragmentos de texto.</p>
        ) : (
          <ul className="divide-y divide-borde border border-borde">
            {ex.fragmentos.map((f) => {
              const c = cambio(f);
              return (
                <li key={f.orden} className={cx(c && "bg-superficie-2 shadow-[inset_3px_0_0_var(--color-diff-modificado)]")}>
                  <details className="group">
                    <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-cuerpo hover:bg-fondo">
                      <span className="font-mono text-meta text-texto-3 transition-transform group-open:rotate-90" aria-hidden>▸</span>
                      <span className="font-mono text-meta text-texto-3">#{f.orden}</span>
                      <span className="flex-1 truncate font-medium text-texto">{f.titulo ?? f.texto.slice(0, 80)}</span>
                      {c && (
                        <span className="shrink-0 border border-diff-modificado px-1.5 text-rotulo font-semibold uppercase tracking-wide text-diff-modificado">
                          Cambió en v{version.numero}
                        </span>
                      )}
                      {f.pagina != null && <span className="font-mono text-meta text-texto-3">p. {f.pagina}</span>}
                    </summary>
                    {c && (c.antes || c.despues) && (
                      <p className="mx-3 mb-2 ml-9 space-y-0.5 font-mono text-meta">
                        {c.antes && <span className="block truncate bg-diff-eliminado-fondo px-1 text-diff-eliminado line-through">{c.antes}</span>}
                        {c.despues && <span className="block truncate bg-diff-agregado-fondo px-1 text-diff-agregado">{c.despues}</span>}
                      </p>
                    )}
                    <p className="whitespace-pre-wrap px-3 pb-3 pl-9 text-cuerpo leading-relaxed text-texto">{f.texto}</p>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </Seccion>
    </>
  );
}
