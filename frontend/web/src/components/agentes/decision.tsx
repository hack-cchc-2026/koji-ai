"use client";

import { motion } from "motion/react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { mutate } from "swr";

import { decidir, NOMBRE, reabrirDecision, type DecisionRegistrada } from "@/api/agentes";
import type { Observacion, Revision, Rol } from "@/api/agentes-tipos";
import { disciplina } from "@/components/estudios/comun";
import { claveDecisiones, useDecisiones } from "@/hooks/use-agentes";
import { DUR, EASE, movimientoReducido } from "@/lib/movimiento";
import { IndicadorScroll } from "@/components/indicador-scroll";
import { boton, campo, cx, MensajeError } from "@/components/ui";
import { SEVERIDAD } from "./estado";
import { ORDEN_GRAVEDAD } from "./reproduccion";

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
/** El motivo se lee después en el registro: al menos 20 caracteres y 4 palabras. */
export const MIN_MOTIVO = 20;
export const MIN_PALABRAS_MOTIVO = 4;
export const AVISO_MOTIVO = "Explica por qué, para que quien lea el registro lo entienda (p. ej. qué norma, qué costo o qué plazo pesó)";

/** Valores de relleno que no dicen nada: cuentan como campo vacío. */
const RELLENO = new Set(["ninguna", "ninguno", "no", "-", "--", "—", "–", "n/a", "na", "n.a", "nada", "no aplica"]);

/** ¿Es un valor de relleno ("Ninguna", "n/a", "-", "nada"…)? Sin importar mayúsculas, tildes ni el punto final. */
export function esRelleno(texto: string): boolean {
  const t = texto.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase().replace(/\s+/g, " ").replace(/\.+$/, "");
  return RELLENO.has(t);
}

/** La restricción tal como se registra: vacía o de relleno es "sin restricción" (undefined). */
export const restriccionFinal = (r: string) => (esRelleno(r) ? undefined : r.trim() || undefined);

const palabras = (s: string) => s.split(/[^\p{L}\p{N}]+/u).filter(Boolean).length;

/** Qué le falta a la decisión para registrarla, en lenguaje de obra. Vacío = lista. */
export function faltantes({ decision, motivo }: { decision: string; motivo: string }): string[] {
  const f: string[] = [];
  const d = decision.trim(), m = motivo.trim();
  if (!d) f.push("escribe qué queda");
  else if (esRelleno(d)) f.push("«Qué queda» no puede ser «ninguna»: di qué se hace y dónde");
  else if (esBasura(d)) f.push("«Qué queda» no se entiende: di qué se hace y dónde");
  else if (utiles(d) < MIN_QUEDA) f.push(`«Qué queda» necesita un poco más de detalle (al menos ${MIN_QUEDA} letras)`);
  if (!m) f.push("escribe el motivo");
  else if (esRelleno(m) || esBasura(m) || m.length < MIN_MOTIVO || palabras(m) < MIN_PALABRAS_MOTIVO) f.push(AVISO_MOTIVO);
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
 * Lo que la revisión no guarda de una decisión (texto, quién, cuándo, quién cede, motivo): vive en la
 * tabla decisiones y llega por GET /revisiones/:rid/decisiones (useDecisiones). El ejemplo no vive en
 * el servidor: sus decisiones se recuerdan aquí mientras la página esté abierta.
 */
type Registro = Partial<Omit<DecisionRegistrada, "observacion" | "id">>;
const registrosEjemplo = new Map<string, Registro>();

/** Fecha y hora de una decisión, en es-CL; null si no se sabe. */
export function fechaDecision(iso?: string): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toLocaleString("es-CL", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
}

/** Nombre a mostrar desde el correo de quien decidió, sin mostrar el correo: "ana.perez@x.cl" → "Ana Perez". */
export function nombreDecisor(correo?: string): string {
  const partes = (correo ?? "").split("@")[0].split(/[._+-]+/).filter((p) => /\p{L}/u.test(p));
  if (!correo || correo === "local" || !partes.length) return "el coordinador";
  return partes.map((p) => p.replace(/\d+/g, "")).filter(Boolean).map((p) => p.charAt(0).toLocaleUpperCase("es") + p.slice(1).toLocaleLowerCase("es")).join(" ");
}

/**
 * Lo que se sabe de la decisión vigente: el texto (null si no hay, nunca el id crudo), quién, cuándo,
 * quién cede, motivo y restricción. `reg` es el registro de la tabla decisiones, si llegó.
 */
export function datosDecision(rev: Revision, o: Observacion, reg?: Registro) {
  if (!o.decision) return null;
  const nota = rev.mensajes.findLast((m) => m.tipo === "nota" && m.texto.startsWith(`Decisión ${o.decision} sobre ${o.id}: `));
  return {
    texto: reg?.decision ?? textoDecision(rev, o), quien: nombreDecisor(reg?.decidido_por), cuando: fechaDecision(reg?.decidido_en ?? nota?.t),
    cede: reg?.cede, motivo: reg?.motivo, restriccion: reg?.restriccion,
  };
}

/** "Decidió Ana Perez, 19 dic 2026, 10:00. Cede Eléctrica." */
export function pieDecision(d: NonNullable<ReturnType<typeof datosDecision>>): string {
  return [`Decidió ${d.quien}${d.cuando ? `, ${d.cuando}` : ""}`.replace(/\.?$/, "."), d.cede ? `Cede ${disciplina(d.cede)}.` : null].filter(Boolean).join(" ");
}

/** La decisión vigente de una observación, con lo registrado en el servidor (o en el ejemplo). */
export function useDatosDecision(rev: Revision, o: Observacion) {
  const ejemplo = rev.id === "ejemplo";
  const { data } = useDecisiones(ejemplo ? null : rev.id);
  const reg = ejemplo ? (o.decision ? registrosEjemplo.get(o.decision) : undefined) : data?.find((d) => d.observacion === o.id);
  return datosDecision(rev, o, reg);
}

/**
 * Verde de "resuelto" para lo ya decidido. No es el menta (`ok` y `acento` son el mismo menta, y el
 * menta marca la selección): es el verde azulado Okabe-Ito, apenas teñido en el fondo (8 %) para
 * que una tarjeta decidida se distinga sin competir con la elegida (fondo y borde menta).
 * El `!` del color le gana a `.rotulo`, que fija texto-3 fuera de las capas. Si DESIGN.md suma un token propio de "resuelto", va aquí.
 */
export const RESUELTO = {
  fondo: "bg-[color-mix(in_oklab,var(--color-agente-arquitecto)_8%,transparent)]",
  sello: "border-[color-mix(in_oklab,var(--color-agente-arquitecto)_55%,transparent)] text-agente-arquitecto!",
};

/** Sello de una observación: decidida (con su texto), con sugerencia del orquestador o pendiente. */
export function SelloDecision({ rev, o, apilado = false }: { rev: Revision; o: Observacion; /** Rótulo arriba y texto debajo, para columnas angostas. */ apilado?: boolean }) {
  const d = useDatosDecision(rev, o);
  const caja = cx("max-w-full gap-1.5 text-meta", apilado ? "flex flex-col items-start gap-1" : "inline-flex items-baseline");
  if (!o.decision && o.sugerencia) {
    return (
      <span className={cx(caja, "text-texto-2")}>
        <span className="rotulo shrink-0 border border-borde-fuerte px-1.5 py-px">Sugerida</span>
        <span className={cx("max-w-full", apilado ? "line-clamp-2 break-words" : "truncate")} title={o.sugerencia.decision}>{o.sugerencia.decision}</span>
      </span>
    );
  }
  if (!d) return <span className="rotulo text-texto-3">Sin decisión</span>;
  return (
    <span className={cx(caja, "text-texto")} title={[d.texto, pieDecision(d)].filter(Boolean).join(" · ")}>
      <span className={cx("rotulo shrink-0 border px-1.5 py-px", RESUELTO.sello)}>Decidida</span>
      {d.texto && <span className={cx("max-w-full", apilado ? "line-clamp-2 break-words" : "truncate")}>{d.texto}</span>}
    </span>
  );
}

/**
 * Cuenta cada vez que la observación pasa de sin decidir a decidida mientras se mira (no al cargar
 * la página). Vale el número durante un instante y luego 0: sirve de `key` para que el sello y el
 * destello de la tarjeta se animen una vez por decisión. Es estado derivado del render anterior,
 * sin efectos que lo fijen; el efecto solo lo apaga cuando ya terminó la animación.
 */
export function useRecienDecidida(decidida: boolean): number {
  const [previa, setPrevia] = useState(decidida);
  const [n, setN] = useState(0);
  const [vivo, setVivo] = useState(false);
  if (decidida !== previa) {
    setPrevia(decidida);
    if (decidida) {
      setN(n + 1);
      setVivo(true);
    }
  }
  useEffect(() => {
    if (!vivo) return;
    const id = setTimeout(() => setVivo(false), DUR.largo * 1000 + 200);
    return () => clearTimeout(id);
  }, [vivo, n]);
  return vivo ? n : 0;
}

/** La decisión registrada, completa: qué queda y, debajo, quién, cuándo, qué disciplina cede y el motivo. */
export function ResumenDecision({ rev, o, recien = 0 }: { rev: Revision; o: Observacion; /** De `useRecienDecidida`: anima el sello al registrarla. */ recien?: number }) {
  const d = useDatosDecision(rev, o);
  if (!d) return <SelloDecision rev={rev} o={o} />;
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="flex items-baseline gap-1.5 text-cuerpo text-texto">
        <span key={recien} className={cx("rotulo shrink-0 border px-1.5 py-px", RESUELTO.sello, recien > 0 && "aparece-sello")}>Decidida</span>
        {d.texto && <span className="min-w-0">{d.texto}</span>}
      </p>
      <p className="text-meta text-texto-3">{pieDecision(d)}</p>
      {d.motivo && <p className="text-meta text-texto-2">Motivo: {d.motivo}</p>}
    </div>
  );
}

/**
 * La revisión tras reabrir una observación en el ejemplo (que no vive en el servidor): queda sin
 * decidir y el hilo lo anota, igual que lo hace el orquestador.
 */
export function reabrirEnEjemplo(rev: Revision, o: Observacion): Revision {
  const n = rev.mensajes.length + 1;
  return {
    ...rev,
    observaciones: rev.observaciones.map((x) => (x.id === o.id ? { ...x, decision: null } : x)),
    mensajes: [...rev.mensajes, { n, t: new Date().toISOString(), de: "orquestador", para: "todos", tipo: "nota", texto: `Se reabrió ${o.id}: la decisión ${o.decision} deja de estar vigente.`, ref: o.id }],
  };
}

/**
 * "Decidir" o, si ya está decidida, "Editar decisión" y "Deshacer". Deshacer pide una confirmación
 * ligera en la misma línea: la observación vuelve a "sin decidir", pero nada se borra (el registro
 * agrega una reapertura y conserva el historial).
 */
export function AccionesDecision({ rev, o, alDecidir, alActualizar }: {
  rev: Revision; o: Observacion;
  /** Abre el panel de decisión; recibe el botón que lo abrió. */
  alDecidir: (desde: HTMLElement) => void;
  /** Recibe la revisión con la observación reabierta. */
  alActualizar?: (r: Revision) => void;
}) {
  const [confirmar, setConfirmar] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const si = useRef<HTMLButtonElement>(null);
  const reabrirBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirmar) si.current?.focus();
  }, [confirmar]);

  const cancelar = () => {
    setConfirmar(false);
    requestAnimationFrame(() => reabrirBtn.current?.focus());
  };
  const reabrirYa = async () => {
    if (!o.decision || !alActualizar) return;
    setEnviando(true);
    setError(null);
    try {
      if (rev.id === "ejemplo") {
        alActualizar(reabrirEnEjemplo(rev, o));
      } else {
        const r = await reabrirDecision(rev.id, o.id);
        void mutate<DecisionRegistrada[]>(claveDecisiones(rev.id), (prev = []) => prev.filter((x) => x.observacion !== o.id));
        void mutate(["agentes/revisiones", rev.proyecto_id]);
        alActualizar(r.revision);
      }
      setConfirmar(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo deshacer.");
    } finally {
      setEnviando(false);
    }
  };

  if (!o.decision) {
    return (
      <button type="button" onClick={(e) => alDecidir(e.currentTarget)} className="shrink-0 text-meta font-medium text-acento hover:underline">Decidir</button>
    );
  }
  if (confirmar) {
    return (
      <span role="group" aria-label={`Deshacer la decisión de ${o.id}`} className="flex flex-wrap items-baseline justify-end gap-x-3 gap-y-1 text-meta"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); cancelar(); } }}>
        <span className="text-texto-2">¿Vuelve a sin decidir? El historial se conserva.</span>
        <button ref={si} type="button" onClick={reabrirYa} disabled={enviando} className="font-medium text-peligro hover:underline disabled:opacity-50">
          {enviando ? "Deshaciendo…" : "Deshacer"}
        </button>
        <button type="button" onClick={cancelar} disabled={enviando} className="font-medium text-texto-2 hover:text-texto">Cancelar</button>
        {error && <span role="alert" className="basis-full text-right text-peligro">{error}</span>}
      </span>
    );
  }
  return (
    <span className="flex shrink-0 items-baseline gap-3 text-meta">
      {alActualizar && (
        <button ref={reabrirBtn} type="button" onClick={() => setConfirmar(true)} title="Deshace la decisión: la observación vuelve a quedar sin decidir y la decisión anterior queda en el historial"
          className="font-medium text-texto-2 hover:text-texto hover:underline">Deshacer</button>
      )}
      <button type="button" onClick={(e) => alDecidir(e.currentTarget)} className="font-medium text-acento hover:underline">Editar decisión</button>
    </span>
  );
}

/** Lo enfocable dentro de un contenedor, en orden de tabulación. */
const ENFOCABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * La decisión del coordinador, en un panel lateral a la derecha que no tapa el plano: arriba la
 * observación, después la discusión (quién propone qué y dónde no están de acuerdo), la sugerencia
 * del orquestador y el formulario. Se registra con la cuenta de quien decide y la próxima revisión
 * no la reabre. Cambiar de opinión es otra decisión que reemplaza a la anterior.
 *
 * No es modal: el plano sigue usable. Esc cierra (pide confirmar si hay algo escrito), Tab no sale
 * del panel, ⌘↵ o Ctrl+↵ registra. Quien lo abre devuelve el foco al cerrarse (`alCerrar`).
 */
export function HojaDecision({ rev, o, ejemplo, alDecidir, alCerrar, alVerMomento, alSiguiente }: {
  rev: Revision; o: Observacion; ejemplo: boolean; alDecidir: (r: Revision) => void; alCerrar: () => void;
  /** Lleva la reproducción al momento en que se levantó la observación. */
  alVerMomento?: () => void;
  /** Abre el panel de otra observación (la siguiente sin decidir). Sin esto, el panel se cierra al registrar. */
  alSiguiente?: (id: string) => void;
}) {
  const involucradas = [...new Set([o.rol, ...o.respuestas.map((r) => r.rol)])].map((r) => DE_ROL[r]);
  const previa = useDatosDecision(rev, o);
  const s = o.decision ? null : o.sugerencia;
  const [inicial] = useState(() => ({ decision: previa?.texto ?? "", cede: previa ? previa.cede ?? "" : cedePropuesto(o), motivo: previa?.motivo ?? "", restriccion: previa?.restriccion ?? "" }));
  const [decision, setDecision] = useState(inicial.decision);
  const [cede, setCede] = useState(inicial.cede);
  const [motivo, setMotivo] = useState(inicial.motivo);
  const [restriccion, setRestriccion] = useState(inicial.restriccion);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirmar, setConfirmar] = useState(false);
  /** Registrada: cuántas quedan sin decidir y cuál sigue (gravedad alta primero, como la lista). */
  const [hecho, setHecho] = useState<{ quedan: number; sig?: string } | null>(null);
  const siguienteRef = useRef<HTMLButtonElement>(null);
  const cierre = useRef(0);
  useEffect(() => () => clearTimeout(cierre.current), []);
  const panel = useRef<HTMLElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const forma = useRef<HTMLFormElement>(null);
  const falta = faltantes({ decision, motivo });
  const listo = falta.length === 0;
  // El aviso del motivo aparece junto al campo recién cuando se escribió algo que no alcanza.
  const motivoFlojo = motivo.trim() !== "" && falta.includes(AVISO_MOTIVO);
  const escrito = decision !== inicial.decision || motivo !== inicial.motivo || restriccion !== inicial.restriccion || cede !== inicial.cede;
  const [reducido] = useState(movimientoReducido);

  // Al abrir, el foco va al título: se lee qué se está decidiendo antes de escribir.
  useEffect(() => {
    titulo.current?.focus({ preventScroll: true });
  }, [o.id]);

  const intentarCerrar = () => {
    if (enviando) return;
    if (hecho) return alCerrar();
    if (confirmar) return setConfirmar(false);
    if (escrito) return setConfirmar(true);
    alCerrar();
  };
  const alEscape = useEffectEvent(intentarCerrar);
  // Esc cierra el panel esté donde esté el foco (también si se fue al plano), antes que cualquier
  // otro atajo de la página.
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      alEscape();
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, []);
  // Al pedir confirmación, el foco va a la pregunta.
  const pregunta = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (confirmar) pregunta.current?.focus();
  }, [confirmar]);

  const teclas = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      forma.current?.requestSubmit();
      return;
    }
    if (e.key !== "Tab" || !panel.current) return;
    const todos = [...panel.current.querySelectorAll<HTMLElement>(ENFOCABLE)].filter((el) => el.offsetParent !== null);
    if (!todos.length) return;
    const [primero, ultimo] = [todos[0], todos[todos.length - 1]];
    const activo = document.activeElement;
    if (e.shiftKey && (activo === primero || activo === titulo.current)) {
      e.preventDefault();
      ultimo.focus();
    } else if (!e.shiftKey && activo === ultimo) {
      e.preventDefault();
      primero.focus();
    }
  };

  /** Tras registrar: sin `alSiguiente`, cierra; con él, ofrece la siguiente sin decidir (o avisa que no quedan y cierra). */
  const terminar = (nueva: Revision) => {
    if (!alSiguiente) return alCerrar();
    const pendientes = nueva.observaciones.filter((x) => !x.decision && x.id !== o.id)
      .sort((a, b) => ORDEN_GRAVEDAD[a.severidad] - ORDEN_GRAVEDAD[b.severidad]);
    setHecho({ quedan: pendientes.length, sig: pendientes[0]?.id });
    setConfirmar(false);
    if (pendientes.length === 0) cierre.current = window.setTimeout(alCerrar, 1600);
    else requestAnimationFrame(() => siguienteRef.current?.focus({ preventScroll: true }));
  };
  const enviar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!listo || enviando) return;
    const cuerpo = {
      observacion: o.id, decision: decision.trim().replace(/\s+/g, " "), motivo: motivo.trim(),
      cede: cede || undefined, restriccion: restriccionFinal(restriccion), reemplaza: o.decision ?? undefined,
    };
    setEnviando(true);
    setError(null);
    try {
      if (ejemplo) {
        // En el ejemplo la decisión vive solo en esta página: se arma igual que la del servidor.
        const id = `ejemplo-${rev.mensajes.length + 1}`;
        const n = rev.mensajes.length + 1;
        const t = new Date().toISOString();
        registrosEjemplo.set(id, { decision: cuerpo.decision, decidido_por: "local", decidido_en: t, cede: cuerpo.cede, motivo: cuerpo.motivo, restriccion: cuerpo.restriccion });
        const nuevaRev: Revision = {
          ...rev,
          observaciones: rev.observaciones.map((x) => (x.id === o.id ? { ...x, decision: id } : x)),
          mensajes: [...rev.mensajes, { n, t, de: "orquestador", para: "todos", tipo: "nota", texto: `Decisión ${id} sobre ${o.id}: ${cuerpo.decision}`, ref: o.id }],
        };
        alDecidir(nuevaRev);
        terminar(nuevaRev);
        return;
      }
      const r = await decidir(rev.id, cuerpo);
      const d = r.decision as { id: string } & Registro;
      const nueva: DecisionRegistrada = {
        observacion: o.id, id: d.id, decision: d.decision ?? cuerpo.decision, motivo: d.motivo ?? cuerpo.motivo,
        decidido_por: d.decidido_por ?? "local", decidido_en: d.decidido_en ?? new Date().toISOString(), cede: d.cede ?? cuerpo.cede, restriccion: d.restriccion ?? cuerpo.restriccion,
      };
      // Se muestra al tiro y se revalida contra el servidor.
      void mutate<DecisionRegistrada[]>(claveDecisiones(rev.id), (prev = []) => [...prev.filter((x) => x.observacion !== o.id), nueva]);
      alDecidir(r.revision);
      terminar(r.revision);
    } catch (err) {
      setError(err);
    } finally {
      setEnviando(false);
    }
  };

  const discrepancia = hayDiscrepancia(o);
  const idTitulo = `hoja-${o.id}`;
  return (
    <>
    {/* Fondo: oscurece la página detrás del panel; un clic cierra igual que Cancelar (con su confirmación). */}
    <motion.div aria-hidden className="fixed inset-0 z-50 bg-black/40" onClick={() => intentarCerrar()}
      initial={reducido ? false : { opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: reducido ? 0 : DUR.corto } }}
      transition={{ duration: reducido ? 0 : DUR.medio, ease: EASE.entrada }} />
    <motion.aside ref={panel} role="dialog" aria-modal="false" aria-labelledby={idTitulo} onKeyDown={teclas}
      initial={reducido ? false : { opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={reducido ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, x: 16 }}
      transition={{ duration: reducido ? 0 : DUR.medio, ease: EASE.entrada }}
      className="fixed bottom-0 right-0 top-0 z-50 flex w-full max-w-96 flex-col border-l border-borde-fuerte bg-superficie">
      <header className="flex items-start justify-between gap-3 border-b border-borde p-4">
        <div className="min-w-0 space-y-2">
          <p className="rotulo flex flex-wrap items-center gap-2">
            {o.decision ? "Editar decisión" : "Decidir"} · <span className="font-mono normal-case tracking-normal">{o.id}</span>
            {ejemplo && <span>· ejemplo, no se guarda</span>}
          </p>
          <h2 id={idTitulo} ref={titulo} tabIndex={-1} className="text-titulo-s font-semibold text-texto">{o.titulo}</h2>
          <p className="flex flex-wrap items-center gap-2 text-meta text-texto-2">
            <span className={cx("px-1.5 py-0.5 font-mono text-rotulo font-medium uppercase ring-1 ring-inset", SEVERIDAD[o.severidad])}>{o.severidad}</span>
            <span>{NOMBRE[o.rol]}</span>
            {o.ubicacion?.recinto && <span>· {o.ubicacion.recinto}</span>}
          </p>
        </div>
        <button type="button" onClick={() => intentarCerrar()} title="Cerrar (Esc)" aria-label="Cerrar el panel de decisión"
          className="flex shrink-0 items-center gap-1.5 px-1 py-0.5 text-meta text-texto-3 hover:text-texto">
          <svg viewBox="0 0 10 10" className="size-2.5" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden><path d="m2 2 6 6M8 2 2 8" /></svg>
          <span className="font-mono">Esc</span>
        </button>
      </header>

      <form ref={forma} id={`decision-${o.id}`} onSubmit={enviar} aria-busy={enviando} className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 overflow-y-auto">
          <section className="space-y-3 border-b border-borde p-4" aria-label="La discusión">
            <p className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="rotulo">La discusión</span>
              {discrepancia && <span className="text-meta font-medium text-aviso">No están de acuerdo</span>}
            </p>
            <ul className="space-y-3">
              <li className="text-meta text-texto-2">
                <span className="font-medium text-texto">{NOMBRE[o.rol]}</span> <span className="text-texto-3">observó</span>: {o.detalle || o.titulo}
                {alVerMomento && <> <button type="button" onClick={alVerMomento} className="text-acento hover:underline">Ver ese momento</button></>}
              </li>
              {o.respuestas.map((p, i) => (
                <li key={i} className="flex items-start gap-3 text-meta">
                  <span className="min-w-0 flex-1 text-texto-2">
                    <span className="font-medium text-texto">{NOMBRE[p.rol]}</span>{" "}
                    <span className={cx("font-medium", p.postura === "objeta" ? "text-peligro" : p.postura === "interferencia" ? "text-aviso" : "text-ok")}>{POSTURA_CORTA[p.postura]}</span>: {p.texto}
                  </span>
                  <button type="button" className="shrink-0 text-acento hover:underline" onClick={() => setDecision(p.texto)} title="Copia esta propuesta en «Qué queda»">
                    Usar
                  </button>
                </li>
              ))}
              {o.respuestas.length === 0 && <li className="text-meta text-aviso">Ningún otro especialista respondió: revísala tú antes de aceptarla.</li>}
            </ul>
          </section>

          {previa && (
            <section className="space-y-1 border-b border-borde p-4" aria-label="Decisión vigente">
              <p className="rotulo">Decisión vigente</p>
              <p className="text-cuerpo text-texto">{previa.texto ?? "Decidida"}</p>
              <p className="text-meta text-texto-3">{pieDecision(previa)}</p>
              {previa.motivo && <p className="text-meta text-texto-2">Motivo: {previa.motivo}</p>}
            </section>
          )}

          {s && (
            <section className="space-y-2 border-b border-borde p-4" aria-label="Sugerencia del orquestador">
              <p className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="rotulo">Sugerencia del orquestador</span>
                <button type="button" className="text-meta font-medium text-acento hover:underline"
                  onClick={() => { setDecision(s.decision); if (!motivo.trim()) setMotivo(s.motivo); if (s.cede) setCede(s.cede); }}>
                  Usar la sugerencia
                </button>
              </p>
              <p className="text-cuerpo text-texto">{s.decision}</p>
              <p className="text-meta text-texto-2">{[s.cede ? `Cede ${disciplina(s.cede)}` : null, s.motivo].filter(Boolean).join(" · ")}</p>
            </section>
          )}

          <div className="space-y-4 p-4">
            <label className="block text-cuerpo">
              <span className="mb-1 block font-medium text-texto">Qué queda</span>
              <input className={campo} value={decision} onChange={(e) => setDecision(e.target.value)} placeholder="Qué queda en el plano, en una frase" />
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
              <textarea className={cx(campo, "h-20 resize-y")} value={motivo} onChange={(e) => setMotivo(e.target.value)}
                aria-invalid={motivoFlojo || undefined} aria-describedby={motivoFlojo ? `motivo-${o.id}` : undefined}
                placeholder="p. ej. Mover el tablero 60 cm cuesta menos que desviar la matriz de gas y cumple la distancia de la NCh Elec. 4/2003" />
              {motivoFlojo && <span id={`motivo-${o.id}`} className="mt-1 block text-meta text-aviso">{AVISO_MOTIVO}.</span>}
            </label>
            <label className="block text-cuerpo">
              <span className="mb-1 block font-medium text-texto">Restricción para el resto del proyecto <span className="font-normal text-texto-3">(opcional)</span></span>
              <input className={campo} value={restriccion} onChange={(e) => setRestriccion(e.target.value)} placeholder="Ninguna canalización eléctrica a menos de 30 cm del gas"
                aria-describedby={`restriccion-${o.id}`} />
              <span id={`restriccion-${o.id}`} className="mt-1 block text-meta text-texto-3">
                {esRelleno(restriccion) ? "Se registra sin restricción." : "Déjala vacía si no hay restricción."}
              </span>
            </label>
            {error != null && (
              <MensajeError error={error} servicio="agentes">
                <span className="text-texto-2">No se registró. Lo que escribiste sigue aquí: vuelve a intentar.</span>
              </MensajeError>
            )}
          </div>
          <IndicadorScroll />
        </div>

        {/* Barra fija al pie: los botones no bajan cuando crece el motivo. */}
        <footer className="space-y-2 border-t border-borde bg-superficie p-4">
          {hecho ? (
            <div className="space-y-3" role="status">
              <p className="text-cuerpo text-texto">
                <span className={cx("rotulo mr-2 border px-1.5 py-px", RESUELTO.sello)}>Registrada</span>
                {hecho.quedan === 0 ? "Todas decididas." : `Quedan ${hecho.quedan} sin decidir.`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {hecho.sig && alSiguiente && (
                  <button ref={siguienteRef} type="button" className={boton.primario} onClick={() => alSiguiente(hecho.sig!)}>Siguiente sin decidir →</button>
                )}
                <button type="button" className={boton.secundario} onClick={alCerrar}>Cerrar</button>
              </div>
            </div>
          ) : confirmar ? (
            <div className="space-y-3" role="alertdialog" aria-label="Descartar lo escrito">
              <p className="text-cuerpo text-texto">¿Cerrar sin registrar? Se pierde lo que escribiste.</p>
              <div className="flex flex-wrap items-center gap-2">
                <button ref={pregunta} type="button" className={boton.secundario} onClick={() => setConfirmar(false)}>Seguir editando</button>
                <button type="button" className={boton.peligro} onClick={alCerrar}>Descartar y cerrar</button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <button type="submit" className={boton.primario} disabled={!listo || enviando} aria-describedby={`falta-${o.id}`}>
                  {enviando ? "Registrando…" : o.decision ? "Registrar cambio" : "Registrar decisión"}
                </button>
                <button type="button" className={boton.secundario} onClick={() => intentarCerrar()} disabled={enviando}>Cancelar</button>
                <kbd className="ml-auto font-mono text-meta text-texto-3" title="⌘↵ o Ctrl+↵ registra">⌘↵</kbd>
              </div>
              <p id={`falta-${o.id}`} className="text-meta text-texto-3" aria-live="polite">
                {listo ? "Queda con tu cuenta y la próxima revisión no la reabre." : `Para registrar: ${falta.map((x) => (x === AVISO_MOTIVO ? "un motivo que se entienda (ver arriba)" : x)).join(" · ")}.`}
              </p>
            </>
          )}
        </footer>
      </form>
    </motion.aside>
    </>
  );
}

const POSTURA_CORTA: Record<Observacion["respuestas"][number]["postura"], string> = { de_acuerdo: "de acuerdo", objeta: "objeta", interferencia: "interferencia" };
