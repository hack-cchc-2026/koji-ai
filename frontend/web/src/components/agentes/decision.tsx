"use client";

import { useState } from "react";

import { decidir, NOMBRE } from "@/api/agentes";
import type { Observacion, Revision, Rol } from "@/api/agentes-tipos";
import { disciplina } from "@/components/estudios/comun";
import { boton, campo, cx, MensajeError } from "@/components/ui";

/** Disciplinas que acepta el backend en `cede` (koji-ai-agentes, POST /revisiones/:rid/decisiones). */
const DISCIPLINAS = ["arquitectura", "electrica", "sanitaria", "gas", "estructura", "clima"] as const;
const DE_ROL: Record<Rol, string> = { electrico: "electrica", sanitario: "sanitaria", gas: "gas", arquitecto: "arquitectura" };

/**
 * El texto de la decisión vigente sobre una observación. El backend solo guarda su id en la
 * observación; el texto queda en la nota que el orquestador agrega al hilo al registrarla.
 */
export function textoDecision(rev: Revision, o: Observacion): string | null {
  if (!o.decision) return null;
  const prefijo = `Decisión ${o.decision} sobre ${o.id}: `;
  return rev.mensajes.findLast((m) => m.tipo === "nota" && m.texto.startsWith(prefijo))?.texto.slice(prefijo.length) ?? null;
}

/** Sello de una observación: decidida (con su texto), con sugerencia del orquestador o pendiente. */
export function SelloDecision({ rev, o }: { rev: Revision; o: Observacion }) {
  if (!o.decision && o.sugerencia) {
    return (
      <span className="inline-flex max-w-full items-baseline gap-1.5 text-meta text-texto-2">
        <span className="rotulo shrink-0 border border-borde-fuerte px-1.5 py-px">Sugerida</span>
        <span className="truncate" title={o.sugerencia.decision}>{o.sugerencia.decision}</span>
      </span>
    );
  }
  if (!o.decision) return <span className="rotulo text-texto-3">Sin decisión</span>;
  return (
    <span className="inline-flex max-w-full items-baseline gap-1.5 text-meta text-texto">
      <span className="rotulo shrink-0 border border-ok-borde px-1.5 py-px text-ok">Decidida</span>
      <span className="truncate" title={textoDecision(rev, o) ?? o.decision}>{textoDecision(rev, o) ?? o.decision}</span>
    </span>
  );
}

/**
 * La decisión del coordinador sobre una observación: qué queda, qué disciplina cede, por qué y si
 * deja una restricción para el resto del proyecto. Se registra con la cuenta de quien decide y la
 * próxima revisión no la reabre. Cambiar de opinión es otra decisión que reemplaza a la anterior.
 */
export function FormularioDecision({ rev, o, ejemplo, alDecidir }: { rev: Revision; o: Observacion; ejemplo: boolean; alDecidir: (r: Revision) => void }) {
  const involucradas = [...new Set([o.rol, ...o.respuestas.map((r) => r.rol)])].map((r) => DE_ROL[r]);
  // Sin decisión previa, el formulario parte con la sugerencia del orquestador: el coordinador la revisa.
  const s = o.decision ? null : o.sugerencia;
  const [abierto, setAbierto] = useState(false);
  const [decision, setDecision] = useState(s?.decision ?? "");
  const [cede, setCede] = useState(s?.cede ?? "");
  const [motivo, setMotivo] = useState(s?.motivo ?? "");
  const [restriccion, setRestriccion] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const listo = !!decision.trim() && !!motivo.trim();

  if (!abierto) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <SelloDecision rev={rev} o={o} />
        <button type="button" className={o.decision ? boton.secundario : boton.primario} onClick={() => setAbierto(true)}>
          {o.decision ? "Cambiar decisión" : "Decidir"}
        </button>
        {ejemplo && <span className="rotulo">Ejemplo · no se guarda</span>}
      </div>
    );
  }

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listo) return;
    setEnviando(true);
    setError(null);
    try {
      if (ejemplo) {
        // En el ejemplo la decisión vive solo en esta página: se arma igual que la del servidor.
        const id = `ejemplo-${rev.mensajes.length + 1}`;
        const n = rev.mensajes.length + 1;
        alDecidir({
          ...rev,
          observaciones: rev.observaciones.map((x) => (x.id === o.id ? { ...x, decision: id } : x)),
          mensajes: [...rev.mensajes, { n, t: new Date().toISOString(), de: "orquestador", para: "todos", tipo: "nota", texto: `Decisión ${id} sobre ${o.id}: ${decision.trim()}`, ref: o.id }],
        });
        setAbierto(false);
        return;
      }
      const r = await decidir(rev.id, {
        observacion: o.id, decision: decision.trim(), motivo: motivo.trim(),
        cede: cede || undefined, restriccion: restriccion.trim() || undefined, reemplaza: o.decision ?? undefined,
      });
      alDecidir(r.revision);
      setAbierto(false);
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <form onSubmit={enviar} onKeyDown={(e) => e.key === "Escape" && setAbierto(false)} className="space-y-3 border-l-2 border-acento bg-fondo p-4">
      <p className="rotulo">{o.decision ? "Nueva decisión (reemplaza a la anterior)" : "Tu decisión"}</p>
      {s && (
        <p className="text-meta text-texto-2">
          Parte con la sugerencia del orquestador. Revísala o cámbiala antes de registrar.
        </p>
      )}
      {o.respuestas.length > 0 && (
        <div className="space-y-1">
          <p className="text-meta text-texto-3">Lo que propusieron los especialistas</p>
          <ul className="space-y-1">
            {o.respuestas.map((p, i) => (
              <li key={i} className="flex items-baseline gap-2 text-meta">
                <span className="shrink-0 text-texto-3">{NOMBRE[p.rol]}</span>
                <span className="min-w-0 flex-1 text-texto-2">{p.texto}</span>
                <button type="button" className="shrink-0 text-acento hover:underline" onClick={() => setDecision(p.texto)}
                  title="Copia esta propuesta en «Qué queda»">
                  Usar
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <label className="block text-cuerpo">
        <span className="mb-1 block font-medium text-texto">Qué queda</span>
        <input autoFocus className={campo} value={decision} onChange={(e) => setDecision(e.target.value)} placeholder="El tablero se traslada 60 cm hacia el muro norte" />
      </label>
      <fieldset>
        <legend className="mb-1 text-cuerpo font-medium text-texto">Disciplina que cede <span className="font-normal text-texto-3">(opcional)</span></legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup">
          {["", ...DISCIPLINAS].map((d) => (
            <button key={d || "ninguna"} type="button" role="radio" aria-checked={cede === d} onClick={() => setCede(d)}
              className={cx("border px-2.5 py-1 text-meta", cede === d ? "border-acento-borde bg-acento-fondo text-acento" : "border-borde-fuerte text-texto-2 hover:text-texto",
                d && !involucradas.includes(d) && cede !== d && "text-texto-3")}>
              {d ? disciplina(d) : "Ninguna"}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block text-cuerpo">
        <span className="mb-1 block font-medium text-texto">Motivo</span>
        <textarea className={cx(campo, "h-20 resize-y")} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por qué esta solución y no las otras" />
      </label>
      <label className="block text-cuerpo">
        <span className="mb-1 block font-medium text-texto">Restricción para el resto del proyecto <span className="font-normal text-texto-3">(opcional)</span></span>
        <input className={campo} value={restriccion} onChange={(e) => setRestriccion(e.target.value)} placeholder="Ninguna canalización eléctrica a menos de 30 cm del gas" />
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className={boton.primario} disabled={!listo || enviando}>{enviando ? "Registrando…" : "Registrar decisión"}</button>
        <button type="button" className={boton.secundario} onClick={() => setAbierto(false)}>Cancelar</button>
        <span className="text-meta text-texto-3">Queda con tu cuenta y la próxima revisión no la reabre.</span>
      </div>
      {error != null && <MensajeError error={error} servicio="agentes" />}
    </form>
  );
}
