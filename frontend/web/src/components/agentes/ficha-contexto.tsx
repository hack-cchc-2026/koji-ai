import Link from "next/link";
import type { ReactNode } from "react";

import { TextoRecortable } from "@/components/texto-recortable";
import { type Bloque, cuentaCriterios, enLinea, type Ficha, type ItemLista, type SeccionMd } from "@/lib/ficha";

/**
 * La ficha del especialista: el mismo markdown que lee el agente, ordenado como se presenta una
 * persona que revisa tu plano. Qué revisa → criterios de la empresa → normas que cita → cómo trabaja.
 * Los criterios de la empresa van antes que las normas: son lo que este equipo aprendió.
 */
export function FichaContexto({ ficha }: { ficha: Ficha }) {
  const nCriterios = cuentaCriterios(ficha);
  const revisa = ficha.revisa.intro.length > 0 || ficha.revisa.secciones.length > 0;
  return (
    <div className="max-w-prose space-y-8">
      {revisa && (
        <Apartado rotulo="Qué revisa">
          <Bloques bloques={ficha.revisa.intro} />
          {ficha.revisa.secciones.map((s) => <Subseccion key={s.titulo} s={s} sinTitulo={/^qu[eé] revisa$/i.test(s.titulo)} />)}
        </Apartado>
      )}

      <Apartado rotulo={`Criterios de la empresa · ${nCriterios}`}>
        {ficha.criterios.length === 0 ? (
          <p className="text-cuerpo text-texto-2">
            Ninguno todavía. Entran solo cuando una persona los aprueba en un{" "}
            <Link className="enlace" href="/estudios">estudio de proyectos</Link>.
          </p>
        ) : (
          ficha.criterios.map((c) => (
            <div key={c.id} className="space-y-3">
              {c.grupos.map((g, i) => (
                <div key={i} className="space-y-2">
                  {g.titulo && <p className="text-meta font-medium text-texto-2">{g.titulo.replace(/^Tu disciplina/, "De su disciplina").replace(/^De otras disciplinas que te involucran/, "De otras disciplinas que lo involucran")}</p>}
                  <ul className="space-y-2">
                    {g.items.map((it, j) => <Criterio key={j} item={it} />)}
                  </ul>
                </div>
              ))}
              <p className="text-meta text-texto-3">
                Desde el estudio <Link href={`/estudios/${c.id}`} className="enlace">{nombreEstudio(c.titulo) || c.id}</Link>
                {c.nota && <> · {resumenNota(c.nota)}</>}
              </p>
            </div>
          ))
        )}
      </Apartado>

      {ficha.normas.length > 0 && (
        <Apartado rotulo="Normas que cita">
          {ficha.normas.map((s) => <Subseccion key={s.titulo} s={s} normas sinTitulo={ficha.normas.length === 1} />)}
        </Apartado>
      )}

      {ficha.trabaja.length > 0 && (
        <Apartado rotulo="Cómo trabaja">
          {ficha.trabaja.map((s) => <Subseccion key={s.titulo} s={s} sinTitulo={/^c[oó]mo trabaja$/i.test(s.titulo)} />)}
        </Apartado>
      )}
    </div>
  );
}

/** "Criterios de la empresa (estudio "ITLS | Coordinación")" → "ITLS | Coordinación". */
const nombreEstudio = (titulo: string) => /\(estudio\s*"?(.*?)"?\)\s*$/.exec(titulo)?.[1] ?? "";

/** "Aprobados por ana@x.cl el 2026-12-19 desde el estudio est-1. Salen de…" → "aprobados el 2026-12-19". */
function resumenNota(nota: string) {
  const fecha = /el (\d{4}-\d{2}-\d{2})/.exec(nota)?.[1];
  return fecha ? `aprobados el ${fecha.split("-").reverse().join("-")}` : "";
}

function Apartado({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <h3 className="rotulo">{rotulo}</h3>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Subseccion({ s, normas = false, sinTitulo = false }: { s: SeccionMd; normas?: boolean; sinTitulo?: boolean }) {
  return (
    <div className="space-y-2">
      {!sinTitulo && <p className="text-meta font-medium text-texto-2">{s.titulo}</p>}
      <Bloques bloques={s.bloques} normas={normas} />
    </div>
  );
}

function Bloques({ bloques, normas = false }: { bloques: Bloque[]; normas?: boolean }) {
  return (
    <>
      {bloques.map((b, i) =>
        b.tipo === "parrafo" ? (
          <TextoRecortable key={i} className="text-cuerpo text-texto"><Linea texto={b.texto} /></TextoRecortable>
        ) : b.tipo === "subtitulo" ? (
          <p key={i} className="pt-2 text-meta font-medium text-texto-2">{b.texto}</p>
        ) : normas ? (
          <ul key={i} className="space-y-2">
            {b.items.map((it, j) => <Norma key={j} item={it} />)}
          </ul>
        ) : (
          <ul key={i} className="space-y-1.5">
            {b.items.map((it, j) => (
              <li key={j} className="grid grid-cols-[12px_minmax(0,1fr)] text-cuerpo text-texto">
                <span className="text-texto-3" aria-hidden>·</span>
                <span>
                  <Linea texto={it.texto} />
                  {it.hijos.length > 0 && <Hijos hijos={it.hijos} />}
                </span>
              </li>
            ))}
          </ul>
        ),
      )}
    </>
  );
}

/** "**OGUC, Artículo 5.9.2** — Las instalaciones…": la cita en mono como rótulo y el texto al lado. */
function Norma({ item }: { item: ItemLista }) {
  const m = /^\*\*(.+?)\*\*\s*[—–:-]?\s*(.*)$/.exec(item.texto);
  return (
    <li className="grid gap-x-4 gap-y-0.5 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)]">
      {m ? (
        <>
          <span className="font-mono text-meta text-texto-2">{m[1]}</span>
          <span className="text-cuerpo text-texto"><Linea texto={m[2]} /></span>
        </>
      ) : (
        <span className="text-cuerpo text-texto sm:col-span-2"><Linea texto={item.texto} /></span>
      )}
      {item.hijos.length > 0 && <span className="sm:col-start-2"><Hijos hijos={item.hijos} /></span>}
    </li>
  );
}

/** "- **Enunciado** (prioridad; confianza alta; 3 casos en 2 proyectos)": el enunciado manda. */
function Criterio({ item }: { item: ItemLista }) {
  const m = /^\*\*(.+?)\*\*\s*(?:\((.*)\))?\s*$/.exec(item.texto);
  return (
    <li className="grid grid-cols-[12px_minmax(0,1fr)] text-cuerpo">
      <span className="text-texto-3" aria-hidden>·</span>
      <span className="space-y-0.5">
        <span className="block text-texto">{m ? m[1] : <Linea texto={item.texto} />}</span>
        {m?.[2] && <span className="block text-meta text-texto-3">{m[2]}</span>}
        {item.hijos.length > 0 && (
          <details className="text-meta text-texto-3">
            <summary className="enlace w-fit">Ver de dónde sale</summary>
            <Hijos hijos={item.hijos} />
          </details>
        )}
      </span>
    </li>
  );
}

function Hijos({ hijos }: { hijos: string[] }) {
  return (
    <ul className="mt-1 space-y-1 border-l border-borde pl-3 text-meta text-texto-2">
      {hijos.map((h, i) => <li key={i}><Linea texto={h} /></li>)}
    </ul>
  );
}

function Linea({ texto }: { texto: string }) {
  return (
    <>
      {enLinea(texto).map((p, i) =>
        p.tipo === "negrita" ? <strong key={i} className="font-semibold text-texto">{p.texto}</strong>
        : p.tipo === "codigo" ? <code key={i} className="font-mono text-meta text-texto-2">{p.texto}</code>
        : <span key={i}>{p.texto}</span>,
      )}
    </>
  );
}
