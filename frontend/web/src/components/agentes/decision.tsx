"use client";

import { useEffect, useRef, useState } from "react";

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

// ── Validación y asistencia (funciones puras, probadas en test/decision.test.ts) ──

/** Letras y dígitos: lo que cuenta como texto útil. */
const utiles = (s: string) => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;
const MASH = /^(?:asdf|asd|qwer|qwe|zxcv|jkl|hjkl|ñlkj|sdf|fgh|test|prueba|xxx|abc|aaa|bla)+$/;

/** ¿Es basura evidente? Solo signos, tecleo al azar o una misma palabra repetida. No juzga el contenido. */
export function esBasura(texto: string): boolean {
  const t = texto.trim().toLowerCase();
  if (!t) return false;
  if (utiles(t) === 0) return true;
  const junto = t.replace(/[^\p{L}\p{N}]/gu, "");
  if (/^(.)\1+$/u.test(junto) || MASH.test(junto)) return true;
  const palabras = t.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return palabras.length > 1 && new Set(palabras).size === 1;
}

export const MIN_QUEDA = 10;
export const MIN_MOTIVO = 6;

/** Qué le falta a la decisión para registrarla, en lenguaje de obra. Vacío = lista. */
export function faltantes({ decision, motivo }: { decision: string; motivo: string }): string[] {
  const f: string[] = [];
  const d = decision.trim(), m = motivo.trim();
  if (!d) f.push("escribe qué queda");
  else if (esBasura(d)) f.push("«Qué queda» no se entiende: di qué se hace y dónde");
  else if (utiles(d) < MIN_QUEDA) f.push(`«Qué queda» necesita un poco más de detalle (al menos ${MIN_QUEDA} letras)`);
  if (!m) f.push("escribe el motivo");
  else if (esBasura(m) || utiles(m) < MIN_MOTIVO) f.push("el motivo necesita una razón que se entienda");
  return f;
}

/** Hay discrepancia si algún especialista objeta o marca interferencia. */
export const hayDiscrepancia = (o: Observacion) => o.respuestas.some((r) => r.postura !== "de_acuerdo");

/** Un especialista que dice que mueve lo suyo (primera persona) cede. */
const CEDO = /\b(muevo|movemos|traslado|trasladamos|desplazo|desplazamos|reubico|reubicamos|cedo|cedemos|bajamos|subimos|desviamos|desvío)\b/i;

/**
 * La disciplina que cede, si está clara: la que trae la sugerencia del orquestador o, si no, el único
 * especialista que dice que mueve lo suyo. Si no está claro, "" (Ninguna).
 */
export function cedePropuesto(o: Observacion): string {
  const s = o.sugerencia?.cede;
  if (s && (DISCIPLINAS as readonly string[]).includes(s)) return s;
  const roles = new Set(o.respuestas.filter((r) => r.postura !== "objeta" && CEDO.test(r.texto)).map((r) => r.rol));
  return roles.size === 1 ? DE_ROL[[...roles][0]] : "";
}

/**
 * Lo que la revisión no guarda de una decisión (quién, cuándo exacto, quién cede, motivo): llega en
 * la respuesta del POST y se recuerda mientras la página esté abierta. Tras recargar solo queda el
 * texto y la hora de la nota del orquestador.
 */
interface Registro { decidido_por?: string; decidido_en?: string; cede?: string; motivo?: string; restriccion?: string }
const registros = new Map<string, Registro>();

const hora = (iso?: string) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
};
const quien = (x?: string) => (!x || x === "local" ? "Coordinador" : x.split("@")[0]);

/** Quién, cuándo y quién cede de la decisión vigente (lo que se sepa). */
export function datosDecision(rev: Revision, o: Observacion) {
  if (!o.decision) return null;
  const reg = registros.get(o.decision);
  const nota = rev.mensajes.findLast((m) => m.tipo === "nota" && m.texto.startsWith(`Decisión ${o.decision} sobre ${o.id}: `));
  return { texto: textoDecision(rev, o) ?? o.decision, quien: quien(reg?.decidido_por), cuando: hora(reg?.decidido_en ?? nota?.t), cede: reg?.cede, motivo: reg?.motivo, restriccion: reg?.restriccion };
}

/** Sello de una observación: decidida (con su texto), con sugerencia del orquestador o pendiente. */
export function SelloDecision({ rev, o, apilado = false }: { rev: Revision; o: Observacion; /** Rótulo arriba y texto debajo, para columnas angostas. */ apilado?: boolean }) {
  const caja = cx("max-w-full gap-1.5 text-meta", apilado ? "flex flex-col items-start gap-1" : "inline-flex items-baseline");
  if (!o.decision && o.sugerencia) {
    return (
      <span className={cx(caja, "text-texto-2")}>
        <span className="rotulo shrink-0 border border-borde-fuerte px-1.5 py-px">Sugerida</span>
        <span className="max-w-full truncate" title={o.sugerencia.decision}>{o.sugerencia.decision}</span>
      </span>
    );
  }
  if (!o.decision) return <span className="rotulo text-texto-3">Sin decisión</span>;
  return (
    <span className={cx(caja, "text-texto")}>
      <span className="rotulo shrink-0 border border-ok-borde px-1.5 py-px text-ok">Decidida</span>
      <span className="max-w-full truncate" title={textoDecision(rev, o) ?? o.decision}>{textoDecision(rev, o) ?? o.decision}</span>
    </span>
  );
}

/** La decisión registrada, completa: qué queda y, debajo, quién, cuándo y qué disciplina cede. */
export function ResumenDecision({ rev, o }: { rev: Revision; o: Observacion }) {
  const d = datosDecision(rev, o);
  if (!d) return <SelloDecision rev={rev} o={o} />;
  const pie = [d.quien, d.cuando, d.cede ? `cede ${disciplina(d.cede)}` : null].filter(Boolean).join(" · ");
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="flex items-baseline gap-1.5 text-cuerpo text-texto">
        <span className="rotulo shrink-0 border border-ok-borde px-1.5 py-px text-ok">Decidida</span>
        <span className="min-w-0">{d.texto}</span>
      </p>
      <p className="text-meta text-texto-3">{pie}</p>
      {d.motivo && <p className="text-meta text-texto-2">Motivo: {d.motivo}</p>}
    </div>
  );
}

/**
 * La decisión del coordinador sobre una observación: qué queda, qué disciplina cede, por qué y si
 * deja una restricción para el resto del proyecto. Se registra con la cuenta de quien decide y la
 * próxima revisión no la reabre. Cambiar de opinión es otra decisión que reemplaza a la anterior.
 *
 * `pedido` cambia cuando alguien pide decidir desde fuera (la lista lateral): el formulario se abre,
 * se pone a la vista y avisa con `alAtender` para que el pedido no se repita.
 */
export function FormularioDecision({ rev, o, ejemplo, alDecidir, pedido, alAtender }: {
  rev: Revision; o: Observacion; ejemplo: boolean; alDecidir: (r: Revision) => void; pedido?: number; alAtender?: () => void;
}) {
  const involucradas = [...new Set([o.rol, ...o.respuestas.map((r) => r.rol)])].map((r) => DE_ROL[r]);
  const previa = datosDecision(rev, o);
  const s = o.decision ? null : o.sugerencia;
  const [abierto, setAbierto] = useState(!!pedido);
  const [visto, setVisto] = useState(pedido);
  if (pedido && pedido !== visto) {
    setVisto(pedido);
    setAbierto(true);
  }
  const [decision, setDecision] = useState(previa?.texto ?? "");
  const [cede, setCede] = useState(previa ? previa.cede ?? "" : cedePropuesto(o));
  const [motivo, setMotivo] = useState(previa?.motivo ?? "");
  const [restriccion, setRestriccion] = useState(previa?.restriccion ?? "");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const forma = useRef<HTMLFormElement>(null);
  const falta = faltantes({ decision, motivo });
  const listo = falta.length === 0;

  useEffect(() => {
    if (!pedido) return;
    alAtender?.();
    const f = forma.current;
    if (!f) return;
    f.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    f.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [pedido, alAtender]);

  if (!abierto) {
    return (
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ResumenDecision rev={rev} o={o} />
        <span className="flex shrink-0 items-center gap-3">
          {ejemplo && <span className="rotulo">Ejemplo · no se guarda</span>}
          <button type="button" className={o.decision ? boton.secundario : boton.primario} onClick={() => setAbierto(true)}>
            {o.decision ? "Editar" : "Decidir"}
          </button>
        </span>
      </div>
    );
  }

  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listo || enviando) return;
    const cuerpo = {
      observacion: o.id, decision: decision.trim().replace(/\s+/g, " "), motivo: motivo.trim(),
      cede: cede || undefined, restriccion: restriccion.trim() || undefined, reemplaza: o.decision ?? undefined,
    };
    setEnviando(true);
    setError(null);
    try {
      if (ejemplo) {
        // En el ejemplo la decisión vive solo en esta página: se arma igual que la del servidor.
        const id = `ejemplo-${rev.mensajes.length + 1}`;
        const n = rev.mensajes.length + 1;
        const t = new Date().toISOString();
        registros.set(id, { decidido_por: "local", decidido_en: t, cede: cuerpo.cede, motivo: cuerpo.motivo, restriccion: cuerpo.restriccion });
        alDecidir({
          ...rev,
          observaciones: rev.observaciones.map((x) => (x.id === o.id ? { ...x, decision: id } : x)),
          mensajes: [...rev.mensajes, { n, t, de: "orquestador", para: "todos", tipo: "nota", texto: `Decisión ${id} sobre ${o.id}: ${cuerpo.decision}`, ref: o.id }],
        });
        setAbierto(false);
        return;
      }
      const r = await decidir(rev.id, cuerpo);
      const d = r.decision as { id: string } & Registro;
      registros.set(d.id, { decidido_por: d.decidido_por, decidido_en: d.decidido_en, cede: d.cede ?? cuerpo.cede, motivo: d.motivo ?? cuerpo.motivo, restriccion: d.restriccion ?? cuerpo.restriccion });
      alDecidir(r.revision);
      setAbierto(false);
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  };

  const discrepancia = hayDiscrepancia(o);
  return (
    <form ref={forma} id={`decision-${o.id}`} onSubmit={enviar} onKeyDown={(e) => e.key === "Escape" && !enviando && setAbierto(false)}
      aria-busy={enviando} className="scroll-mt-24 space-y-4 border-l-2 border-acento bg-fondo p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="rotulo">{o.decision ? "Editar decisión · la nueva reemplaza a la anterior" : "Tu decisión"}</p>
        {ejemplo && <span className="rotulo">Ejemplo · no se guarda</span>}
      </div>

      {o.respuestas.length > 0 && (
        <div className="space-y-1.5">
          <p className="text-meta text-texto-2">
            {discrepancia ? <span className="font-medium text-aviso">Los especialistas no están de acuerdo</span> : "Lo que dijeron los especialistas"}
          </p>
          <ul className="space-y-1 border-l border-borde-fuerte pl-3">
            <li className="flex items-baseline gap-2 text-meta">
              <span className="w-24 shrink-0 text-texto">{NOMBRE[o.rol]}</span>
              <span className="w-20 shrink-0 text-texto-3">observa</span>
              <span className="min-w-0 flex-1 text-texto-2">{o.titulo}</span>
            </li>
            {o.respuestas.map((p, i) => (
              <li key={i} className="flex items-baseline gap-2 text-meta">
                <span className="w-24 shrink-0 text-texto">{NOMBRE[p.rol]}</span>
                <span className={cx("w-20 shrink-0", p.postura === "objeta" ? "text-peligro" : p.postura === "interferencia" ? "text-aviso" : "text-ok")}>{POSTURA_CORTA[p.postura]}</span>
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

      {s && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border border-borde-fuerte px-3 py-2 text-meta">
          <span className="rotulo shrink-0">Sugerida</span>
          <span className="min-w-0 flex-1 text-texto-2">{s.decision}</span>
          <button type="button" className="shrink-0 font-medium text-acento hover:underline"
            onClick={() => { setDecision(s.decision); if (!motivo.trim()) setMotivo(s.motivo); if (s.cede) setCede(s.cede); }}>
            Usar la sugerencia
          </button>
        </div>
      )}

      <label className="block text-cuerpo">
        <span className="mb-1 block font-medium text-texto">Qué queda</span>
        <input autoFocus={!pedido} className={campo} value={decision} onChange={(e) => setDecision(e.target.value)} placeholder="El tablero se traslada 60 cm hacia el muro norte" />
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
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={boton.primario} disabled={!listo || enviando} aria-describedby={`falta-${o.id}`}>
            {enviando ? "Registrando…" : o.decision ? "Registrar cambio" : "Registrar decisión"}
          </button>
          <button type="button" className={boton.secundario} onClick={() => setAbierto(false)} disabled={enviando}>Cancelar</button>
        </div>
        <p id={`falta-${o.id}`} className="text-meta text-texto-3" aria-live="polite">
          {listo ? "Queda con tu cuenta y la próxima revisión no la reabre." : `Para registrar: ${falta.join(" · ")}.`}
        </p>
      </div>
      {error != null && (
        <MensajeError error={error} servicio="agentes">
          <span className="text-texto-2">No se registró. Lo que escribiste sigue aquí: vuelve a intentar.</span>
        </MensajeError>
      )}
    </form>
  );
}

const POSTURA_CORTA: Record<Observacion["respuestas"][number]["postura"], string> = { de_acuerdo: "de acuerdo", objeta: "objeta", interferencia: "interferencia" };
