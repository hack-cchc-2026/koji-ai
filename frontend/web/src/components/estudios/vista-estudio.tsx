"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { Caso, Criterio, EstudioDetalle, Evento, ProyectoEstudio } from "@/api/estudios-tipos";
import { useEstudio } from "@/hooks/use-estudios";
import { fecha, numero } from "@/lib/formato";
import { Migas } from "@/components/archivos/migas";
import { cx, EstadoVacio, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { AplicarAgentes, marcadosIniciales } from "./aplicar-agentes";
import { Carpeta, disciplina, duracion, FASES, Persona, PildoraConfianza, PildoraEstudio, plural } from "./comun";

/** Un estudio de proyectos: qué revisó el agente, con qué métricas, con qué evidencia y qué concluyó. */
export function VistaEstudio({ eid }: { eid: string }) {
  const { data: e, error, mutate } = useEstudio(eid);
  const [pestana, setPestana] = useState<"conclusiones" | "evidencia" | "bitacora">("conclusiones");
  // Criterios marcados para aprobar; se inicializan cuando llega el resultado.
  const [marcados, setMarcados] = useState<Set<string> | null>(null);

  if (error) {
    return (
      <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-6 sm:px-6">
        <MensajeError error={error} servicio="agentes">
          <Link href="/estudios" className="text-acento hover:underline">← Volver a Estudios</Link>
        </MensajeError>
      </main>
    );
  }
  if (!e) return <FilasEsqueleto filas={8} />;

  const vivo = e.estado === "en_curso";
  const m = e.metricas;
  const aplicable = e.estado === "terminado" && !!e.resultado;
  const sel = marcados ?? (aplicable ? marcadosIniciales(e) : new Set<string>());
  const alternar = (clave: string) => {
    const n = new Set(sel);
    if (n.has(clave)) n.delete(clave);
    else n.add(clave);
    setMarcados(n);
  };

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="space-y-1">
        <Migas items={[{ texto: "Estudios", href: "/estudios" }, { texto: e.nombre }]} />
        <h1 className="flex flex-wrap items-center gap-3 text-titulo-l font-bold tracking-tight text-texto">
          {e.nombre} <PildoraEstudio estado={e.estado} />
        </h1>
        <p className="text-meta text-texto-2">
          <Carpeta ruta={e.carpeta} className="font-mono" /> · <Persona quien={e.creado_por} /> · empezó {fecha(e.creado_en)}
          {m.duracion_s != null && <> · duró {duracion(m.duracion_s)}</>}
        </p>
      </div>

      <Fases actual={e.fase} vivo={vivo} />

      <div className="grid grid-cols-2 gap-px border border-borde bg-borde md:grid-cols-5">
        <Cifra rotulo="Proyectos revisados" valor={numero(m.proyectos)} detalle={`${m.aptos} aptos para concluir`} />
        <Cifra rotulo="Archivos inventariados" valor={numero(m.archivos)} detalle={`${numero(m.por_tipo.planos)} planos · ${numero(m.por_tipo.pdf + m.por_tipo.word)} documentos`} />
        <Cifra rotulo="Archivos leídos" valor={numero(m.archivos_leidos)} detalle={m.archivos ? `${numero((m.archivos_leidos / m.archivos) * 100, 1)} % del total` : "—"} />
        <Cifra rotulo="Casos de interferencia" valor={numero(m.casos)} detalle={`${Object.keys(m.casos_por_disciplina).length} disciplinas`} />
        <Cifra
          rotulo="Criterios concluidos"
          valor={numero(m.criterios)}
          detalle={`${m.criterios_por_confianza.alta} alta · ${m.criterios_por_confianza.media} media · ${m.criterios_por_confianza.baja} baja`}
        />
      </div>

      <div className="flex border-b border-borde" role="tablist" aria-label="Secciones del estudio">
        {([["conclusiones", "Conclusiones"], ["evidencia", "Evidencia"], ["bitacora", "Bitácora"]] as const).map(([v, t]) => (
          <button key={v} type="button" role="tab" aria-selected={pestana === v} onClick={() => setPestana(v)}
            className={cx("-mb-px border-b-2 px-4 py-2.5 text-cuerpo font-medium", pestana === v ? "border-acento text-texto" : "border-transparent text-texto-2 hover:text-texto")}>
            {t}
          </button>
        ))}
      </div>

      {pestana === "conclusiones" && (e.resultado ? (
        <>
          <ResultadoEstudio e={e} marcados={aplicable ? sel : null} alternar={alternar} />
          {aplicable && <AplicarAgentes e={e} marcados={sel} alAplicar={() => mutate()} />}
        </>
      ) : (
        <Tarjeta titulo="Resultado">
          <p className="px-4 py-6 text-cuerpo text-texto-2">
            {vivo ? "El agente todavía está revisando. Las conclusiones aparecen aquí al cerrar el estudio." : "El estudio terminó sin conclusiones."}
          </p>
        </Tarjeta>
      ))}

      {pestana === "evidencia" && (
        <>
          <CalidadDatos proyectos={e.proyectos} promedio={m.calidad_promedio} />
          <div className="grid gap-5 lg:grid-cols-3">
            <Tarjeta titulo="Casos de interferencias resueltas" accion={<span className="font-mono text-meta text-texto-3">{e.casos.length}</span>} className="lg:col-span-2">
              {e.casos.length ? <ListaCasos casos={e.casos} /> : <EstadoVacio titulo="Sin casos todavía">Aparecen cuando el agente lee actas, RDI y observaciones.</EstadoVacio>}
            </Tarjeta>
            <Tarjeta titulo="Quién cede ante quién">
              {m.cesiones.length ? (
                <ul className="divide-y divide-borde">
                  {m.cesiones.map((c) => (
                    <li key={`${c.cede}-${c.ante}`} className="flex items-center justify-between gap-2 px-4 py-2 text-cuerpo">
                      <span>
                        <span className="font-semibold text-texto">{disciplina(c.cede)}</span>
                        <span className="text-texto-2"> cede ante </span>
                        <span className="font-semibold text-texto">{disciplina(c.ante)}</span>
                      </span>
                      <span className="font-mono text-meta text-texto-2">{c.veces}×</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="px-4 py-6 text-cuerpo text-texto-2">Sin casos con una disciplina que cede.</p>
              )}
            </Tarjeta>
          </div>
        </>
      )}

      {pestana === "bitacora" && (
        <Tarjeta titulo="Bitácora del agente" accion={<span className="font-mono text-meta text-texto-3">{e.eventos.length}</span>}>
          <Bitacora eventos={e.eventos} vivo={vivo} />
        </Tarjeta>
      )}
    </main>
  );
}

function Fases({ actual, vivo }: { actual: EstudioDetalle["fase"]; vivo: boolean }) {
  const i = FASES.findIndex((f) => f.fase === actual);
  return (
    <ol className="grid grid-cols-5 border border-borde bg-superficie" aria-label="Fases del estudio">
      {FASES.map((f, j) => {
        const hecha = j < i || (j === i && !vivo);
        const ahora = j === i && vivo;
        return (
          <li key={f.fase} className={cx("border-l border-borde px-3 py-2 first:border-l-0", ahora && "bg-acento-fondo")} aria-current={ahora ? "step" : undefined}>
            <p className="rotulo">Fase {j + 1}</p>
            <p className={cx("flex items-center gap-1.5 text-cuerpo font-medium", ahora ? "text-acento" : hecha ? "text-texto" : "text-texto-3")}>
              {ahora && <span className="size-1.5 bg-acento" aria-hidden />}
              {hecha && <span aria-hidden>✓</span>}
              {f.texto}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function Cifra({ rotulo, valor, detalle }: { rotulo: string; valor: string; detalle: string }) {
  return (
    <div className="bg-superficie px-4 py-3">
      <p className="rotulo">{rotulo}</p>
      <p className="font-mono text-titulo font-medium text-texto">{valor}</p>
      <p className="text-meta text-texto-2">{detalle}</p>
    </div>
  );
}

/** Calidad de los datos: contexto, no alarma. Coral queda para lo grave; aquí basta ámbar. */
const NIVEL = {
  alta: "text-ok",
  media: "text-aviso",
  baja: "text-aviso",
  insuficiente: "text-aviso",
} as const;

function ResultadoEstudio({ e, marcados, alternar }: { e: EstudioDetalle; marcados: Set<string> | null; alternar: (clave: string) => void }) {
  const r = e.resultado!;
  // Criterios ya aprobados para algún proyecto (clave → quién y cuándo), para marcarlos en su fila.
  const aprobados = new Map<string, string>();
  for (const a of e.aplicaciones ?? []) {
    for (const c of a.criterios) if (!aprobados.has(c.clave)) aprobados.set(c.clave, `Aprobado por ${a.aprobado_por} el ${fecha(a.aprobado_en)}`);
  }
  return (
    <section className="space-y-5" aria-label="Resultado">
      <p className="max-w-prose text-cuerpo text-texto-2">
        <span className={cx("font-medium", NIVEL[r.calidad_global.nivel])}>Datos de calidad {r.calidad_global.nivel}:</span>{" "}
        {r.calidad_global.explicacion}
      </p>

      <div className="grid items-start gap-5 md:grid-cols-2">
        <Perfil titulo="Coordinador: cómo decide" resumen={r.coordinador.resumen} criterios={r.coordinador.criterios} prefijo="coordinador" marcados={marcados} alternar={alternar} aprobados={aprobados} />
        {r.perfiles.map((p) => (
          <Perfil key={p.disciplina} titulo={`${disciplina(p.disciplina)}: cómo revisa`} resumen={p.resumen} criterios={p.criterios} prefijo={p.disciplina} marcados={marcados} alternar={alternar} aprobados={aprobados} />
        ))}
      </div>

      {r.patrones.length > 0 && (
        <Tarjeta titulo="Cómo se resuelven las interferencias">
          <ul className="divide-y divide-borde">
            {r.patrones.map((p, i) => (
              <li key={i} className="grid gap-1 px-4 py-3 md:grid-cols-[1fr_1fr_auto] md:gap-4">
                <p className="text-cuerpo font-semibold text-texto">{p.interferencia}</p>
                <p className="text-cuerpo text-texto-2">{p.resolucion}</p>
                <p className="font-mono text-meta text-texto-3">{p.casos.length} casos</p>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}

      {(r.limitaciones.length > 0 || r.evidencia_descartada.length > 0) && (
        <Tarjeta titulo="Limitaciones">
          <ul className="list-disc space-y-1 px-8 py-3 text-cuerpo text-texto-2">
            {r.limitaciones.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
            {r.evidencia_descartada.length > 0 && (
              <li className="text-aviso">
                Muzubi descartó {r.evidencia_descartada.length === 1 ? "1 referencia a un caso que no estaba registrado" : `${r.evidencia_descartada.length} referencias a casos que no estaban registrados`}:{" "}
                <span className="font-mono">{r.evidencia_descartada.join(", ")}</span>
              </li>
            )}
          </ul>
        </Tarjeta>
      )}
    </section>
  );
}

const TIPO: Record<Criterio["tipo"], string> = {
  prioridad: "Prioridad",
  holgura: "Holgura",
  maniobra_preferida: "Maniobra preferida",
  prohibicion: "No acepta",
  otro: "Criterio",
};

/** Un perfil y sus criterios. Con `marcados`, cada criterio lleva su casilla para aprobarlo. */
function Perfil({ titulo, resumen, criterios, prefijo, marcados, alternar, aprobados }: {
  titulo: string; resumen: string; criterios: Criterio[]; prefijo: string; marcados: Set<string> | null; alternar: (clave: string) => void;
  aprobados: Map<string, string>;
}) {
  return (
    <Tarjeta titulo={titulo}>
      <div className="border-b border-borde px-4 py-3">
        <p className="max-w-prose text-cuerpo text-texto">{resumen}</p>
      </div>
      {criterios.length ? (
        <ul className="divide-y divide-borde">
          {criterios.map((c, i) => {
            const aprobado = aprobados.get(`${prefijo}/${i}`);
            const soporte = [
              c.proyectos > 0 && plural(c.proyectos, "proyecto", "proyectos"),
              c.soporte_casos > 0 && plural(c.soporte_casos, "caso", "casos"),
              c.fuentes.length > 0 && plural(c.fuentes.length, "documento", "documentos"),
            ].filter(Boolean);
            const fuentes = [...c.evidencia, ...c.fuentes];
            return (
            <li key={i} className="flex items-start gap-3 px-4 py-2.5">
              {marcados && (
                <input type="checkbox" className="mt-1 accent-acento" checked={marcados.has(`${prefijo}/${i}`)} onChange={() => alternar(`${prefijo}/${i}`)}
                  aria-label={`Aprobar: ${c.enunciado}`} />
              )}
              <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <PildoraConfianza confianza={c.confianza} />
                <span className="rotulo">{TIPO[c.tipo]}</span>
                {aprobado && (
                  <span className="inline-flex items-center gap-1.5 text-meta font-medium text-acento" title={aprobado}>
                    <span className="size-1.5 bg-acento" aria-hidden />
                    Aprobado
                  </span>
                )}
              </div>
              <p className="text-cuerpo text-texto">{c.enunciado}</p>
              {soporte.length > 0 && <p className="text-meta text-texto-2">Visto en {soporte.join(" · ")}</p>}
              {fuentes.length > 0 && (
                <details className="text-meta">
                  <summary className="cursor-pointer text-texto-3 hover:text-texto-2">Ver fuentes</summary>
                  <ul className="mt-1 space-y-0.5 font-mono text-rotulo text-texto-3">
                    {fuentes.map((f, j) => (
                      <li key={j} className="break-all">{f}</li>
                    ))}
                  </ul>
                </details>
              )}
              </div>
            </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 py-3 text-cuerpo text-texto-2">Sin criterios con evidencia.</p>
      )}
    </Tarjeta>
  );
}

const DIMENSIONES = [
  ["versiones", "Versiones"],
  ["actas", "Actas"],
  ["especificaciones", "EETT"],
  ["trazabilidad", "Trazab."],
] as const;

function Barras({ valor }: { valor: number }) {
  return (
    <span className="inline-flex gap-0.5" role="meter" aria-valuenow={valor} aria-valuemin={0} aria-valuemax={3} aria-label={`${valor} de 3`}>
      {[1, 2, 3].map((i) => (
        <span key={i} className={cx("h-2.5 w-2", i <= valor ? "bg-texto-2" : "bg-superficie-2 ring-1 ring-inset ring-borde")} />
      ))}
    </span>
  );
}

function CalidadDatos({ proyectos, promedio }: { proyectos: ProyectoEstudio[]; promedio: EstudioDetalle["metricas"]["calidad_promedio"] }) {
  const orden = [...proyectos].sort((a, b) => b.puntaje - a.puntaje);
  return (
    <Tarjeta
      titulo="Calidad de los datos por proyecto"
      accion={promedio && <span className="font-mono text-meta text-texto-3">promedio {DIMENSIONES.map(([k, t]) => `${t} ${numero(promedio[k], 1)}`).join(" · ")}</span>}
    >
      {orden.length === 0 ? (
        <EstadoVacio titulo="Sin proyectos registrados">El agente los registra al evaluar cada carpeta.</EstadoVacio>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-meta">
            <thead className="border-b border-borde text-texto-3">
              <tr>
                <th className="rotulo px-4 py-2">Proyecto</th>
                {DIMENSIONES.map(([k, t]) => (
                  <th key={k} className="rotulo px-2 py-2">{t}</th>
                ))}
                <th className="rotulo px-2 py-2 text-right">Puntaje</th>
                <th className="rotulo px-4 py-2">Nota</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {orden.map((p) => (
                <tr key={p.nombre} className="align-top">
                  <td className="px-4 py-2">
                    <p className="font-semibold text-texto">{p.nombre}</p>
                    <p className="text-texto-3">{[p.periodo, p.disciplinas.map(disciplina).join(", ")].filter(Boolean).join(" · ")}</p>
                    <p className="font-mono text-texto-3" title="Archivos · planos con versiones · actas · RDI · EETT · memorias">
                      {numero(Object.values(p.archivos).reduce((a, b) => a + b, 0))} arch. · {p.documentos.versiones_planos} versionados · {p.documentos.actas} actas · {p.documentos.rdis} RDI · {p.documentos.especificaciones} EETT · {p.documentos.memorias} mem.
                    </p>
                  </td>
                  {DIMENSIONES.map(([k]) => (
                    <td key={k} className="px-2 py-2"><Barras valor={p.calidad[k]} /></td>
                  ))}
                  <td className="px-2 py-2 text-right">
                    <span className="font-mono text-texto">{p.puntaje}/12</span>
                    <p className={cx("font-medium", p.apto ? "text-ok" : "text-texto-3")}>{p.apto ? "Apto" : "No apto"}</p>
                  </td>
                  <td className="max-w-xs px-4 py-2 text-texto-2">{p.nota}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}

function ListaCasos({ casos }: { casos: Caso[] }) {
  return (
    <ul className="max-h-160 divide-y divide-borde overflow-auto">
      {casos.map((c) => (
        <li key={c.id} className="space-y-1 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-meta text-texto-3">{c.id}</span>
            <PildoraConfianza confianza={c.confianza} />
            <span className="text-meta text-texto-2">{c.proyecto}</span>
            <span className="text-meta text-texto-2">· {c.disciplinas.map(disciplina).join(" / ")}</span>
          </div>
          <p className="text-cuerpo font-semibold text-texto">{c.interferencia}</p>
          <p className="max-w-prose text-cuerpo text-texto-2">
            {c.cede && <><span className="font-medium text-texto">Cede {disciplina(c.cede)}:</span> </>}
            {conPunto(c.como)} {conPunto(c.motivo)}
            {c.decidido_por && <> Decidió: {conPunto(c.decidido_por)}</>}
          </p>
          {c.cita && <blockquote className="max-w-prose border-l border-borde-fuerte pl-3 text-meta italic text-texto-2">“{c.cita}”</blockquote>}
          <p className="font-mono text-rotulo text-texto-3">{c.fuente}</p>
        </li>
      ))}
    </ul>
  );
}

/** Cierra la frase con punto si no lo trae. */
const conPunto = (s: string) => (/[.!?…]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`);

const TIPO_EVENTO: Record<Evento["tipo"], string> = {
  inicio: "inicio",
  avance: "avance",
  proyecto: "proyecto",
  casos: "casos",
  conclusion: "conclusión",
};

function Bitacora({ eventos, vivo }: { eventos: Evento[]; vivo: boolean }) {
  const fin = useRef<HTMLDivElement>(null);
  const ultimo = eventos.at(-1)?.n;
  useEffect(() => {
    if (vivo) fin.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [ultimo, vivo]);
  return (
    <ol className="max-h-120 overflow-auto bg-fondo p-4 font-mono text-meta">
      {eventos.map((ev) => (
        <li key={ev.n} className="grid grid-cols-[auto_auto_1fr] gap-x-3 py-0.5">
          <span className="text-texto-3">{new Date(ev.t).toLocaleTimeString("es-CL")}</span>
          <span className={cx(ev.tipo === "conclusion" ? "text-ok" : "text-texto-3")}>
            {ev.fase}/{TIPO_EVENTO[ev.tipo]}
          </span>
          <span className="text-texto">
            {ev.mensaje}
            {ev.archivos_leidos > 0 && <span className="text-texto-2"> (+{ev.archivos_leidos} leídos)</span>}
          </span>
        </li>
      ))}
      {vivo && <li className="py-0.5 text-acento">▍</li>}
      <div ref={fin} />
    </ol>
  );
}
