"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";

import { detenerRevision, enCurso, NOMBRE, ROLES, urlIfc } from "@/api/agentes";
import type { Autor, Mensaje, Observacion, Rol } from "@/api/agentes-tipos";
import { useRevision } from "@/hooks/use-agentes";
import { numero } from "@/lib/formato";
import { Migas } from "@/components/archivos/migas";
import { boton, cx, FilasEsqueleto, MensajeError, Tarjeta } from "@/components/ui";
import { COLOR, ESTADO_AGENTE, PildoraRevision, SEVERIDAD } from "./estado";

// three y web-ifc solo se descargan al abrir una revisión terminada.
const VisorIfc = dynamic(() => import("./visor-ifc").then((m) => m.VisorIfc), {
  ssr: false,
  loading: () => <div className="lienzo h-120" />,
});

/** Una revisión en vivo: los agentes, su conversación y las observaciones. */
export function VistaRevision({ pid, rid }: { pid: string; rid: string }) {
  const { data: rev, error, mutate } = useRevision(rid);
  const [filtro, setFiltro] = useState<Rol | "todas">("todas");
  const [seleccion, setSeleccion] = useState<string | null>(null);

  if (error) {
    return (
      <main className="mx-auto w-full max-w-pagina flex-1 px-4 py-6 sm:px-6">
        <MensajeError error={error} />
      </main>
    );
  }
  if (!rev) return <FilasEsqueleto filas={8} />;

  const vivo = enCurso(rev.estado);
  const detener = async () => mutate(await detenerRevision(rid), { revalidate: false });
  const observaciones = filtro === "todas" ? rev.observaciones : rev.observaciones.filter((o) => o.rol === filtro);

  return (
    <main className="mx-auto w-full max-w-pagina flex-1 space-y-5 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <Migas items={[{ texto: "Proyectos", href: "/" }, { texto: "Proyecto", href: `/proyectos/${pid}` }, { texto: `Revisión ${rev.id}` }]} />
          <h1 className="flex items-center gap-3 text-titulo-l font-bold tracking-tight text-texto">
            {rev.plano || "Revisión"} <PildoraRevision estado={rev.estado} />
          </h1>
          <p className="text-meta text-texto-2">
            Ronda {rev.ronda} de {rev.max_rondas} · {rev.observaciones.length} observaciones
            {vivo && rev.vence_en && <Cuenta hasta={rev.vence_en} />}
          </p>
        </div>
        <div className="flex gap-2">
          {vivo ? (
            <button className={boton.secundario} onClick={detener}>
              Detener
            </button>
          ) : (
            <a className={boton.primario} href={urlIfc(rid)} download>
              Descargar IFC
            </a>
          )}
        </div>
      </div>

      <Presupuesto usados={rev.tokens} maximo={rev.max_tokens} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <TarjetaAgente autor="orquestador" estado={vivo ? (rev.estado === "en_curso" ? "Coordinando" : "Trabajando…") : "Listo"} activo={vivo && rev.estado !== "en_curso"} />
        {rev.agentes.map((a) => (
          <TarjetaAgente
            key={a.rol}
            autor={a.rol}
            estado={ESTADO_AGENTE[a.estado]}
            activo={a.estado === "trabajando"}
            detalle={`${numero(a.tokens)} tokens · ${rev.observaciones.filter((o) => o.rol === a.rol).length} obs.`}
            alerta={a.estado === "error" || a.estado === "sin_presupuesto"}
          />
        ))}
      </div>

      {!vivo && (
        <Tarjeta titulo="Modelo IFC">
          <VisorIfc url={urlIfc(rid)} observaciones={observaciones} seleccion={seleccion} onSeleccion={setSeleccion} />
        </Tarjeta>
      )}

      {rev.resumen && (
        <Tarjeta titulo="Resumen del orquestador">
          <pre className="max-w-prose whitespace-pre-wrap p-4 font-sans text-cuerpo text-texto">{rev.resumen}</pre>
        </Tarjeta>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Tarjeta titulo="Conversación" accion={<span className="font-mono text-meta text-texto-3">{rev.mensajes.length}</span>}>
          <Conversacion mensajes={rev.mensajes} vivo={vivo} />
        </Tarjeta>

        <Tarjeta
          titulo="Observaciones"
          accion={
            <select className="border border-borde-fuerte bg-fondo px-1.5 py-0.5 text-meta text-texto" value={filtro} onChange={(e) => setFiltro(e.target.value as Rol | "todas")}>
              <option value="todas">Todas</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {NOMBRE[r]}
                </option>
              ))}
            </select>
          }
        >
          {observaciones.length === 0 ? (
            <p className="px-4 py-8 text-center text-cuerpo text-texto-2">{vivo ? "Los especialistas están revisando…" : "Sin observaciones."}</p>
          ) : (
            <ul className="max-h-160 divide-y divide-borde overflow-auto">
              {observaciones.map((o) => (
                <TarjetaObservacion key={o.id} o={o} elegida={o.id === seleccion} onElegir={() => setSeleccion(o.id === seleccion ? null : o.id)} />
              ))}
            </ul>
          )}
        </Tarjeta>
      </div>
    </main>
  );
}

function Punto({ autor, className }: { autor: Autor; className?: string }) {
  return <span className={cx("inline-block size-2 shrink-0 rounded-full", COLOR[autor], className)} aria-hidden />;
}

function TarjetaAgente({ autor, estado, activo, detalle, alerta }: { autor: Autor; estado: string; activo: boolean; detalle?: string; alerta?: boolean }) {
  return (
    <div className={cx("border bg-superficie px-3 py-2.5", activo ? "border-acento" : "border-borde")}>
      <div className="flex items-center gap-2">
        <Punto autor={autor} className={activo ? "animate-pulse" : undefined} />
        <span className="text-cuerpo font-semibold text-texto">{NOMBRE[autor]}</span>
      </div>
      <p className={cx("mt-1 text-meta", alerta ? "text-peligro" : activo ? "text-acento" : "text-texto-2")}>{estado}</p>
      {detalle && <p className="mt-0.5 font-mono text-rotulo text-texto-3">{detalle}</p>}
    </div>
  );
}

function Presupuesto({ usados, maximo }: { usados: number; maximo: number }) {
  const p = Math.min(100, (usados / maximo) * 100);
  return (
    <div className="flex items-center gap-3 text-meta text-texto-2">
      <span className="rotulo">Tokens</span>
      <div className="h-1.5 flex-1 overflow-hidden bg-superficie-2" role="meter" aria-valuenow={usados} aria-valuemax={maximo} aria-label="Tokens usados">
        <div className={cx("h-full", p > 85 ? "bg-peligro" : "bg-acento")} style={{ width: `${p}%` }} />
      </div>
      <span className="font-mono">
        {numero(usados)} / {numero(maximo)}
      </span>
    </div>
  );
}

function Cuenta({ hasta }: { hasta: string }) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.round((Date.parse(hasta) - ahora) / 1000));
  return (
    <span>
      {" "}· se cierra en <span className="font-mono">{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</span>
    </span>
  );
}

function Conversacion({ mensajes, vivo }: { mensajes: Mensaje[]; vivo: boolean }) {
  const fin = useRef<HTMLDivElement>(null);
  const ultimo = mensajes.at(-1)?.n;
  useEffect(() => {
    if (vivo) fin.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [ultimo, vivo]);
  return (
    <ol className="max-h-160 space-y-3 overflow-auto p-4">
      {mensajes.map((m) => (
        <li key={m.n} className="flex gap-2.5">
          <Punto autor={m.de} className="mt-1.5" />
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-baseline gap-x-1.5 text-meta text-texto-2">
              <span className="font-semibold text-texto">{NOMBRE[m.de]}</span>
              {m.para !== "todos" && <span>→ {m.para.map((p) => NOMBRE[p]).join(", ")}</span>}
              {m.ref && <span className="font-mono text-texto-3">{m.ref}</span>}
              <span className="font-mono text-texto-3">{new Date(m.t).toLocaleTimeString("es-CL")}</span>
            </p>
            <p
              className={cx(
                "mt-0.5 whitespace-pre-wrap text-cuerpo",
                m.tipo === "error" ? "text-peligro" : m.tipo === "nota" ? "text-texto-2" : "text-texto",
              )}
            >
              {m.texto}
            </p>
          </div>
        </li>
      ))}
      <div ref={fin} />
    </ol>
  );
}

const POSTURA = { de_acuerdo: "De acuerdo", objeta: "Objeta", interferencia: "Interferencia" } as const;

function TarjetaObservacion({ o, elegida, onElegir }: { o: Observacion; elegida: boolean; onElegir: () => void }) {
  const fila = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (elegida) fila.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [elegida]);
  return (
    <li ref={fila} onClick={onElegir} className={cx("cursor-pointer space-y-1.5 px-4 py-3", elegida ? "bg-acento-fondo" : "hover:bg-superficie-2")}>
      <div className="flex flex-wrap items-center gap-2">
        <Punto autor={o.rol} />
        <span className="font-mono text-meta text-texto-3">{o.id}</span>
        <span className={cx("px-1.5 py-0.5 font-mono text-rotulo font-medium uppercase ring-1 ring-inset", SEVERIDAD[o.severidad])}>{o.severidad}</span>
        {o.ubicacion?.recinto && <span className="text-meta text-texto-2">{o.ubicacion.recinto}</span>}
      </div>
      <p className="text-cuerpo font-semibold text-texto">{o.titulo}</p>
      <p className="max-w-prose text-cuerpo text-texto-2">{o.detalle}</p>
      {o.norma && <p className="text-meta text-texto-2">Norma: <span className="font-mono">{o.norma}</span></p>}
      {o.respuestas.length > 0 && (
        <ul className="mt-1 space-y-1 border-l border-borde-fuerte pl-3">
          {o.respuestas.map((r, i) => (
            <li key={i} className="text-meta text-texto-2">
              <Punto autor={r.rol} className="mr-1.5" />
              <span className="font-medium text-texto">{NOMBRE[r.rol]}</span>{" "}
              <span className={cx("font-medium", r.postura === "objeta" ? "text-peligro" : r.postura === "interferencia" ? "text-aviso" : "text-ok")}>
                {POSTURA[r.postura]}
              </span>
              : {r.texto}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

