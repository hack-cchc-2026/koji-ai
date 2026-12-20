"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import type { Caso, Criterio, EstudioDetalle, Evento, ProyectoEstudio } from "@/api/estudios-tipos";
import { useProyectos } from "@/hooks/use-archivos";
import { useEstudio } from "@/hooks/use-estudios";
import { fecha, numero } from "@/lib/formato";
import { Migas } from "@/components/archivos/migas";
import { cx, EstadoVacio, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { AplicarAgentes, aprobadosPorProyecto, marcadosIniciales, ordenPorConfianza } from "./aplicar-agentes";
import { TextoRecortable } from "@/components/texto-recortable";
import { Carpeta, disciplina, duracion, FASES, Persona, PildoraEstudio, plural, TextoConfianza } from "./comun";

/** Un estudio de proyectos: qué revisó el agente, con qué métricas, con qué evidencia y qué concluyó. */
export function VistaEstudio({ eid }: { eid: string }) {
  const { data: e, error, mutate } = useEstudio(eid);
  const [pestana, setPestana] = useState<"conclusiones" | "evidencia" | "bitacora">("conclusiones");
  // Criterios marcados para aprobar; se inicializan cuando llega el resultado.
  const [marcados, setMarcados] = useState<Set<string> | null>(null);
  // Proyectos donde se aprueban (null: el actual). Las casillas hablan del primero: sin él no se marca nada.
  const [elegidos, setElegidos] = useState<string[] | null>(null);
  // Criterios ya aprobados en el primer proyecto que se desmarcaron: quedan "por retirar".
  const [retirar, setRetirar] = useState<Set<string>>(new Set());
  const proyectos = useProyectos();
  // Sin elección, parte en el proyecto de la última aprobación (o el primero): así las casillas se pueden
  // usar de inmediato y siempre dicen para qué proyecto son. La barra de abajo permite cambiarlo.
  const ids = proyectos.data?.map((p) => p.id) ?? [];
  const ultima = [...(e?.aplicaciones ?? [])].sort((x, y) => y.aprobado_en.localeCompare(x.aprobado_en))[0]?.proyecto_id;
  const actual = ultima && ids.includes(ultima) ? ultima : ids[0] ?? "";
  const seleccion = elegidos ?? (actual ? [actual] : []);
  const proyecto = seleccion[0] ?? "";
  const setProyectos = (pids: string[]) => {
    if (pids[0] !== proyecto) setRetirar(new Set());
    setElegidos(pids);
  };
  const nombreProyecto = (pid: string) => proyectos.data?.find((p) => p.id === pid)?.nombre ?? pid;

  if (error) {
    return (
      <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-6 sm:px-6">
        <MensajeError error={error} servicio="agentes">
          <Link href="/estudios" className="enlace">← Volver a Estudios</Link>
        </MensajeError>
      </main>
    );
  }
  if (!e) return <FilasEsqueleto filas={8} />;

  const vivo = e.estado === "en_curso";
  const m = e.metricas;
  const aplicable = e.estado === "terminado" && !!e.resultado;
  const sel = marcados ?? (aplicable ? marcadosIniciales(e) : new Set<string>());
  const porProyecto = aprobadosPorProyecto(e);
  const aprobadosAqui = (proyecto && porProyecto.get(proyecto)) || new Set<string>();
  const nuevos = [...sel].filter((k) => !aprobadosAqui.has(k));
  const retirados = [...retirar].filter((k) => aprobadosAqui.has(k));
  // Criterios distintos aprobados en algún proyecto: el último paso del embudo.
  const aprobadosTotal = new Set([...porProyecto.values()].flatMap((cs) => [...cs])).size;
  const alternar = (clave: string) => {
    // Lo ya aprobado se desmarca para retirarlo; lo demás se marca para aprobarlo.
    const aprobado = aprobadosAqui.has(clave);
    const n = new Set(aprobado ? retirar : sel);
    if (n.has(clave)) n.delete(clave);
    else n.add(clave);
    if (aprobado) setRetirar(n);
    else setMarcados(n);
  };

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-8 px-4 py-6 sm:px-6">
      <header className="space-y-6">
        <div className="space-y-2">
          <Migas items={[{ texto: "Estudios", href: "/estudios" }, { texto: e.nombre }]} />
          <h1 className="flex flex-wrap items-center gap-3 text-titulo-l font-bold tracking-tight text-texto">
            {e.nombre} {vivo && <PildoraEstudio estado={e.estado} />}
          </h1>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-meta text-texto-3">
            <span>Carpeta <Carpeta ruta={e.carpeta} className="text-texto-2" /></span>
            <span aria-hidden>·</span>
            <Persona quien={e.creado_por} className="text-texto-2" />
            <span aria-hidden>·</span>
            {vivo || !e.terminado_en ? (
              <span>empezó {fecha(e.creado_en)}</span>
            ) : (
              // Con el estudio terminado, las cinco fases se reducen a esta línea.
              <span className="inline-flex items-center gap-1.5 text-texto-2" title={FASES.map((f) => f.texto).join(" → ")}>
                <span className="text-ok" aria-hidden>✓</span> Terminado el {fecha(e.terminado_en)} · {FASES.length} fases
              </span>
            )}
            {m.duracion_s != null && <><span aria-hidden>·</span><span>duró {duracion(m.duracion_s)}</span></>}
          </p>
          {vivo && <div className="pt-2"><Fases actual={e.fase} vivo={vivo} /></div>}
        </div>

        <div className="space-y-4">
        <FraseAprendizaje e={e} aprobados={aprobadosTotal} />
        <Embudo e={e} aprobados={aprobadosTotal} />
        {e.resultado && (
          <div className="max-w-prose space-y-1 text-meta">
            <p className="flex flex-wrap items-baseline gap-x-3">
              <span className={cx("font-medium", NIVEL[e.resultado.calidad_global.nivel])}>Datos de calidad {e.resultado.calidad_global.nivel}</span>
              {(e.resultado.limitaciones.length > 0 || e.resultado.evidencia_descartada.length > 0) && (
                <button type="button" className="enlace" onClick={() => {
                  setPestana("conclusiones");
                  requestAnimationFrame(() => document.getElementById("limitaciones")?.scrollIntoView({ block: "start" }));
                }}>Ver limitaciones</button>
              )}
            </p>
            <TextoRecortable lineas={2} className="text-texto-3">{e.resultado.calidad_global.explicacion}</TextoRecortable>
          </div>
        )}
        </div>
      </header>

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
          {aplicable && proyecto && (
            <p className="text-cuerpo text-texto-2">
              Marca los criterios que quieres que usen los especialistas en <span className="font-medium text-texto">{nombreProyecto(proyecto)}</span>
              {seleccion.length > 1 && <> (y {seleccion.length - 1 === 1 ? "otro proyecto" : `otros ${seleccion.length - 1} proyectos`})</>} y apruébalos en la barra de abajo.
              Desmarca uno ya aprobado para retirarlo.
            </p>
          )}
          <ResultadoEstudio e={e} aprobacion={aplicable ? { marcados: sel, retirar, alternar, proyecto, porProyecto, nombreProyecto } : null} />
          {aplicable && (
            <AplicarAgentes e={e} proyectos={seleccion} setProyectos={setProyectos} nuevos={nuevos} retirados={retirados} porProyecto={porProyecto}
              nombreProyecto={nombreProyecto} alAplicar={() => { setRetirar(new Set()); void mutate(); }} />
          )}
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
          <div className="grid items-start gap-6 lg:grid-cols-3">
            <Tarjeta titulo="Casos de interferencias resueltas" accion={<span className="font-mono text-meta text-texto-3">{e.casos.length}</span>} className="lg:col-span-2">
              {e.casos.length ? <ListaCasos casos={e.casos} /> : <EstadoVacio titulo="Sin casos todavía">Aparecen cuando el agente lee actas, RDI y observaciones.</EstadoVacio>}
            </Tarjeta>
            <Tarjeta titulo="Quién cede ante quién">
              {m.cesiones.length ? (
                <ul className="divide-y divide-borde">
                  {m.cesiones.map((c) => (
                    <li key={`${c.cede}-${c.ante}`} className="flex items-center justify-between gap-2 px-5 py-3 text-cuerpo">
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
          <li key={f.fase} className={cx("border-l border-borde px-4 py-3 first:border-l-0", ahora && "bg-acento-fondo")} aria-current={ahora ? "step" : undefined}>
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

/** "De 113 proyectos, Muzubi aprendió 7 criterios. 4 están aprobados para los agentes." */
function FraseAprendizaje({ e, aprobados }: { e: EstudioDetalle; aprobados: number }) {
  const m = e.metricas;
  const vivo = e.estado === "en_curso";
  if (vivo && !e.resultado) {
    return (
      <p className="max-w-prose text-titulo font-medium text-texto">
        Muzubi está revisando {plural(m.proyectos, "proyecto", "proyectos")}. Los criterios aparecen al cerrar el estudio.
      </p>
    );
  }
  return (
    <p className="max-w-prose text-titulo font-medium text-texto">
      De {plural(m.proyectos, "proyecto", "proyectos")}, Muzubi aprendió {plural(m.criterios, "criterio", "criterios")}.{" "}
      {aprobados === 0 ? (
        <span className="text-texto-2">Ninguno está aprobado todavía para los agentes.</span>
      ) : (
        <span className="text-acento">
          {aprobados} {aprobados === 1 ? "está aprobado" : "están aprobados"}
        </span>
      )}
      {aprobados > 0 && " para los agentes."}
    </p>
  );
}

/**
 * El camino del aprendizaje en una línea: proyectos → aptos → casos → criterios → aprobados.
 * El filtro se ve (de 113 a 16) sin una caja de alerta, y el último paso, en menta, es una persona
 * que aprueba.
 */
function Embudo({ e, aprobados }: { e: EstudioDetalle; aprobados: number }) {
  const m = e.metricas;
  const pasos: { n: number; texto: string; ayuda: string; fin?: boolean }[] = [
    { n: m.proyectos, texto: m.proyectos === 1 ? "proyecto" : "proyectos", ayuda: `${numero(m.archivos)} archivos inventariados, ${numero(m.archivos_leidos)} leídos` },
    { n: m.aptos, texto: m.aptos === 1 ? "apto" : "aptos", ayuda: "Superan el filtro de calidad: tienen versiones, actas o especificaciones para concluir" },
    { n: m.casos, texto: m.casos === 1 ? "caso" : "casos", ayuda: "Interferencias resueltas con evidencia (actas, RDI, observaciones)" },
    { n: m.criterios, texto: m.criterios === 1 ? "criterio" : "criterios", ayuda: `${m.criterios_por_confianza.alta} de confianza alta · ${m.criterios_por_confianza.media} media · ${m.criterios_por_confianza.baja} baja` },
    { n: aprobados, texto: aprobados === 1 ? "aprobado" : "aprobados", ayuda: "Una persona los aprobó para los agentes de un proyecto", fin: true },
  ];
  return (
    <ol className="flex flex-wrap items-baseline gap-x-3 gap-y-2 border-y border-borde px-4 py-4" aria-label="Del estudio a los agentes">
      {pasos.map((p, i) => (
        <li key={p.texto} className="flex items-baseline gap-3" title={p.ayuda}>
          {i > 0 && <span className="text-texto-3" aria-hidden>→</span>}
          <span className={cx("text-cuerpo", p.fin ? "text-acento" : "text-texto-2")}>
            <span className={cx("font-mono text-titulo-s font-medium", p.fin ? "text-acento" : "text-texto")}>{numero(p.n)}</span> {p.texto}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Calidad de los datos: contexto, no alarma. Coral queda para lo grave; aquí basta ámbar. */
const NIVEL = {
  alta: "text-ok",
  media: "text-aviso",
  baja: "text-aviso",
  insuficiente: "text-aviso",
} as const;

/** Lo que necesita cada casilla para decir de qué proyecto habla. */
interface Aprobacion {
  marcados: Set<string>;
  /** Ya aprobados en `proyecto` que se desmarcaron para retirarlos. */
  retirar: Set<string>;
  alternar: (clave: string) => void;
  proyecto: string;
  porProyecto: Map<string, Set<string>>;
  nombreProyecto: (pid: string) => string;
}

function ResultadoEstudio({ e, aprobacion }: { e: EstudioDetalle; aprobacion: Aprobacion | null }) {
  const r = e.resultado!;
  return (
    <section className="space-y-8" aria-label="Resultado">
      <div className="grid items-start gap-6 md:grid-cols-2">
        <Perfil titulo="Coordinador: cómo decide" resumen={r.coordinador.resumen} criterios={r.coordinador.criterios} prefijo="coordinador" aprobacion={aprobacion} />
        {r.perfiles.map((p) => (
          <Perfil key={p.disciplina} titulo={`${disciplina(p.disciplina)}: cómo revisa`} resumen={p.resumen} criterios={p.criterios} prefijo={p.disciplina} aprobacion={aprobacion} />
        ))}
      </div>

      {r.patrones.length > 0 && (
        <Tarjeta titulo="Cómo se resuelven las interferencias">
          <ul className="divide-y divide-borde">
            {r.patrones.map((p, i) => (
              <li key={i} className="grid gap-1 px-5 py-4 md:grid-cols-[1fr_1fr_auto] md:gap-6">
                <p className="text-cuerpo font-semibold text-texto">{p.interferencia}</p>
                <p className="text-cuerpo text-texto-2">{p.resolucion}</p>
                <p className="text-meta text-texto-3"><span className="font-mono">{p.casos.length}</span> casos</p>
              </li>
            ))}
          </ul>
        </Tarjeta>
      )}

      {(r.limitaciones.length > 0 || r.evidencia_descartada.length > 0) && (
        <Tarjeta titulo="Limitaciones" className="scroll-mt-20" id="limitaciones">
          <ul className="list-disc space-y-1.5 px-9 py-4 text-cuerpo text-texto-2">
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

/**
 * Un perfil y sus criterios, primero los de confianza alta, luego media y baja. Con `aprobacion`,
 * cada criterio lleva su casilla, que siempre habla del primer proyecto elegido abajo: sin proyecto
 * está deshabilitada; lo ya aprobado sale marcado y, al desmarcarlo, queda "por retirar"; lo aprobado
 * en otro proyecto solo se menciona.
 */
function Perfil({ titulo, resumen, criterios, prefijo, aprobacion }: {
  titulo: string; resumen: string; criterios: Criterio[]; prefijo: string; aprobacion: Aprobacion | null;
}) {
  return (
    <Tarjeta titulo={titulo}>
      <TextoRecortable className="px-5 pt-4 pb-2 text-cuerpo text-texto box-content">{resumen}</TextoRecortable>
      {criterios.length ? (
        <ul className="divide-y divide-borde">
          {ordenPorConfianza(criterios).map(({ c, i }) => {
            const clave = `${prefijo}/${i}`;
            const soporte = [
              c.proyectos > 0 && plural(c.proyectos, "proyecto", "proyectos"),
              c.soporte_casos > 0 && plural(c.soporte_casos, "caso", "casos"),
              c.fuentes.length > 0 && plural(c.fuentes.length, "documento", "documentos"),
            ].filter(Boolean);
            const fuentes = [...c.evidencia, ...c.fuentes];
            const a = aprobacion;
            const aqui = !!a?.proyecto && !!a.porProyecto.get(a.proyecto)?.has(clave);
            const porRetirar = aqui && !!a?.retirar.has(clave);
            const otros = a ? [...a.porProyecto].filter(([pid, cs]) => pid !== a.proyecto && cs.has(clave)).map(([pid]) => a.nombreProyecto(pid)) : [];
            return (
            <li key={clave} className="flex items-start gap-3 px-5 py-4">
              {a && (
                <input type="checkbox" className="mt-0.5 accent-acento disabled:cursor-not-allowed disabled:opacity-40"
                  checked={aqui ? !porRetirar : !!a.proyecto && a.marcados.has(clave)} disabled={!a.proyecto}
                  onChange={() => a.alternar(clave)}
                  aria-label={aqui ? `${porRetirar ? "Por retirar" : "Aprobado"} en ${a.nombreProyecto(a.proyecto)} (desmarca para retirarlo): ${c.enunciado}` : `Aprobar: ${c.enunciado}`}
                  title={a.proyecto ? undefined : "Elige primero el proyecto, abajo"} />
              )}
              <div className="min-w-0 flex-1 space-y-1.5">
                <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="rotulo">{TIPO[c.tipo]}</span>
                  <TextoConfianza confianza={c.confianza} />
                </p>
                <p className="text-cuerpo text-texto">{c.enunciado}</p>
                {a && (aqui || otros.length > 0) && (
                  <p className="text-meta">
                    {aqui && (porRetirar
                      ? <span className="font-medium text-aviso">Por retirar de {a.nombreProyecto(a.proyecto)}</span>
                      : <span className="font-medium text-acento">✓ Ya aprobado para {a.nombreProyecto(a.proyecto)}</span>)}
                    {aqui && otros.length > 0 && <span className="text-texto-3"> · </span>}
                    {otros.length > 0 && <span className="text-texto-3">Aprobado en {otros.join(", ")}</span>}
                  </p>
                )}
                {(soporte.length > 0 || fuentes.length > 0) && (
                  <div className="flex flex-wrap items-baseline gap-x-4 text-meta text-texto-3">
                    {soporte.length > 0 && <span>Visto en {soporte.join(" · ")}</span>}
                    {fuentes.length > 0 && (
                      <details className="basis-full sm:basis-auto">
                        <summary className="cursor-pointer hover:text-texto-2">Ver fuentes</summary>
                        <ul className="mt-1.5 space-y-0.5 text-rotulo">
                          {fuentes.map((f, j) => (
                            <li key={j} className="break-all">{f}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </div>
                )}
              </div>
            </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-5 py-4 text-cuerpo text-texto-2">Sin criterios con evidencia.</p>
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

/** Nota que el agente pone a casi todos los proyectos: no informa, va solo en el tooltip. */
const NOTA_GENERICA = /^estimaci[oó]n por nombres y subcarpetas\.?$/i;
/** "02. Proy Fuentes de Aeroparque · Inmob Fuentes de Aeroparque SpA" → "02. Proy Fuentes de Aeroparque". */
const nombreCorto = (n: string) => n.split(" · ")[0];

function CalidadDatos({ proyectos, promedio }: { proyectos: ProyectoEstudio[]; promedio: EstudioDetalle["metricas"]["calidad_promedio"] }) {
  const orden = [...proyectos].sort((a, b) => b.puntaje - a.puntaje);
  const conNota = orden.some((p) => p.nota && !NOTA_GENERICA.test(p.nota.trim()));
  return (
    <Tarjeta
      titulo="Calidad de los datos por proyecto"
      accion={promedio && (
        <span className="text-meta text-texto-3">
          Promedio{" "}
          {DIMENSIONES.map(([k, t], i) => (
            <span key={k}>{i > 0 && " · "}{t} <span className="font-mono">{numero(promedio[k], 1)}</span></span>
          ))}
        </span>
      )}
    >
      {orden.length === 0 ? (
        <EstadoVacio titulo="Sin proyectos registrados">El agente los registra al evaluar cada carpeta.</EstadoVacio>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-meta">
            <thead className="text-texto-3">
              <tr>
                <th className="rotulo px-5 pt-4 pb-2">Proyecto</th>
                {DIMENSIONES.map(([k, t]) => (
                  <th key={k} className="rotulo px-3 pt-4 pb-2">{t}</th>
                ))}
                <th className="rotulo px-3 pt-4 pb-2 text-right">Puntaje</th>
                {conNota && <th className="rotulo px-5 pt-4 pb-2">Nota</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-borde">
              {orden.map((p) => {
                const generica = !p.nota || NOTA_GENERICA.test(p.nota.trim());
                const total = Object.values(p.archivos).reduce((a, b) => a + b, 0);
                return (
                <tr key={p.nombre} className="align-top" title={generica && p.nota ? p.nota : undefined}>
                  <td className="px-5 py-3.5">
                    <p className="text-cuerpo font-medium text-texto" title={p.nombre}>{nombreCorto(p.nombre)}</p>
                    <p className="mt-0.5 text-texto-2">
                      {[p.periodo, p.disciplinas.map(disciplina).join(", ")].filter(Boolean).join(" · ")}
                    </p>
                    <p className="mt-0.5 text-texto-3" title="Archivos · planos con versiones · actas · RDI · especificaciones técnicas · memorias">
                      {([
                        [numero(total), "archivos"],
                        [numero(p.documentos.versiones_planos), "versionados"],
                        [numero(p.documentos.actas), "actas"],
                        [numero(p.documentos.rdis), "RDI"],
                        [numero(p.documentos.especificaciones), "EETT"],
                        [numero(p.documentos.memorias), "memorias"],
                      ] as const).map(([n, t], i) => (
                        <span key={t}>{i > 0 && " · "}<span className="font-mono text-texto-2">{n}</span> {t}</span>
                      ))}
                    </p>
                  </td>
                  {DIMENSIONES.map(([k]) => (
                    <td key={k} className="px-3 py-4"><Barras valor={p.calidad[k]} /></td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-3.5 text-right">
                    <p className="font-mono text-cuerpo text-texto">{p.puntaje}/12</p>
                    <p className={p.apto ? "text-ok" : "text-texto-3"}>{p.apto ? "Apto" : "No apto"}</p>
                  </td>
                  {conNota && <td className="max-w-xs px-5 py-3.5 text-texto-2">{generica ? "" : p.nota}</td>}
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Tarjeta>
  );
}

/** Cada caso: qué pasó → cómo se resolvió y por qué → de dónde sale (metadatos y fuente, tenues). */
function ListaCasos({ casos }: { casos: Caso[] }) {
  return (
    <ul className="max-h-160 divide-y divide-borde overflow-auto">
      {casos.map((c) => (
        <li key={c.id} className="px-5 py-5">
          <p className="max-w-prose text-cuerpo font-semibold text-texto">{c.interferencia}</p>
          <dl className="mt-2 grid max-w-prose grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-cuerpo">
            {c.cede && <><dt className="rotulo pt-1">Cede</dt><dd className="font-medium text-texto">{disciplina(c.cede)}</dd></>}
            <dt className="rotulo pt-1">Cómo</dt>
            <dd className="text-texto-2">{conPunto(c.como)}</dd>
            <dt className="rotulo pt-1">Por qué</dt>
            <dd className="text-texto-2">{conPunto(c.motivo)}</dd>
            {c.decidido_por && <><dt className="rotulo pt-1">Decidió</dt><dd className="text-texto-2">{conPunto(c.decidido_por)}</dd></>}
          </dl>
          <div className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-meta text-texto-3">
            <span title={c.proyecto}>
              {[c.disciplinas.map(disciplina).join(" / "), nombreCorto(c.proyecto), `confianza ${c.confianza}`].join(" · ")}
              {" · "}<span className="font-mono">{c.id}</span>
            </span>
            {(c.cita || c.fuente) && (
              <details className="basis-full">
                <summary className="w-fit cursor-pointer hover:text-texto-2">Ver fuente</summary>
                {c.cita && <blockquote className="mt-2 max-w-prose border-l border-borde-fuerte pl-3 italic text-texto-2">“{c.cita}”</blockquote>}
                {c.fuente && <p className="mt-1.5 break-all text-rotulo">{c.fuente}</p>}
              </details>
            )}
          </div>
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
