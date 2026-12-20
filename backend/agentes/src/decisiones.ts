// Decisiones del coordinador de proyecto (tabla decisiones, 0005_decisiones.sql). Las lee y escribe
// el mismo registro que usa el MCP (registrar_decision, read_decisiones). Aquí:
// - Leer: las decisiones vigentes del proyecto van al encargo de cada especialista y al resumen,
//   para que no reabran lo ya decidido y respeten las restricciones.
// - Escribir: el coordinador decide sobre una observación de una revisión.
import { z } from "zod";
import { DISCIPLINA, RegistroDecisiones, type NuevaDecision } from "../../mcp/src/decisiones";
import { LIMITES } from "./config";
import type { Observacion, Revision, Rol, Sugerencia } from "./tipos";

export { RegistroDecisiones };
export { ErrorParaModelo as ErrorDecision } from "../../mcp/src/tools/comun";

/** Disciplina de cada rol, con los nombres de detect_choques y de la tabla decisiones. */
export const DISCIPLINA_DE_ROL: Record<Rol, string> = {
  electrico: "electrica",
  sanitario: "sanitaria",
  gas: "gas",
  arquitecto: "arquitectura",
};

/** Lo que el orquestador propone decidir sobre una observación, tal como lo pide al LLM. */
export const SUGERENCIA = z.object({
  observacion: z.string().describe("id de la observación"),
  decision: z.string().min(3).describe("qué queda: la solución concreta"),
  cede: z.string().nullable().describe("disciplina que cede: estructura, sanitaria, electrica, clima, gas o arquitectura; null si ninguna"),
  motivo: z.string().min(3).describe("por qué esta solución y no las otras"),
});

/**
 * Pone en cada observación la sugerencia del orquestador. Se ignoran las de ids que no existen y
 * las de observaciones ya decididas; una disciplina que no existe queda como null.
 */
export function aplicarSugerencias(obs: Observacion[], sugerencias: z.infer<typeof SUGERENCIA>[]): Observacion[] {
  const por = new Map(sugerencias.map((s) => [s.observacion, s]));
  return obs.map((o) => {
    const s = por.get(o.id);
    if (!s || o.decision) return o;
    const cede = DISCIPLINA.safeParse(s.cede).success ? s.cede : null;
    const sugerencia: Sugerencia = { decision: s.decision.trim(), cede, motivo: s.motivo.trim() };
    return { ...o, sugerencia };
  });
}

/**
 * Texto con que se registra la reapertura de una observación. El registro es solo de agregar (como
 * git): reabrir no borra nada, agrega una fila que `reemplaza` a la decisión vigente con este texto,
 * y desde ahí la observación vuelve a estar sin decidir. Sin migración: la marca vive en `decision`.
 */
export const REABIERTA = "(reabierta: sin decisión vigente)";
export const esReabierta = (d: { decision: string }) => d.decision === REABIERTA;

/** Una decisión tal como la devuelve RegistroDecisiones.listar. */
export interface Decision {
  id: string;
  asunto: string;
  decision: string;
  motivo: string;
  disciplinas: string[];
  cede?: string;
  restriccion?: string;
}

const linea = (d: Decision) =>
  `- ${d.id}: ${d.asunto} → ${d.decision}${d.cede ? ` (cede ${d.cede})` : ""}. Motivo: ${d.motivo}`;

const recortar = (s: string) => (s.length > LIMITES.max_decisiones_md ? s.slice(0, LIMITES.max_decisiones_md) + "\n… (recortado)" : s);

/**
 * Markdown de las decisiones vigentes para un especialista (rol) o para el coordinador (sin rol):
 * todas las restricciones, y las decisiones que involucran su disciplina (o todas, sin rol).
 * Vacío si no hay ninguna.
 */
export function decisionesMd(todas: Decision[], rol?: Rol): string {
  const decisiones = todas.filter((d) => !esReabierta(d));
  if (!decisiones.length) return "";
  const restricciones = decisiones.filter((d) => d.restriccion);
  const propias = rol ? decisiones.filter((d) => d.disciplinas.includes(DISCIPLINA_DE_ROL[rol]) || d.cede === DISCIPLINA_DE_ROL[rol]) : decisiones;
  const l: string[] = [];
  if (restricciones.length) l.push("## Restricciones vigentes", ...restricciones.map((d) => `- ${d.restriccion} (${d.id})`));
  if (propias.length) {
    if (l.length) l.push("");
    l.push(rol ? "## Decisiones que involucran tu disciplina" : "## Decisiones vigentes", ...propias.slice(0, LIMITES.max_decisiones).map(linea));
  }
  return recortar(l.join("\n"));
}

/** Una fila de RegistroDecisiones.listar con lo que muestra la revisión (decidido_por es un correo, o "local"). */
export interface DecisionLeida {
  id: string;
  decision: string;
  motivo: string;
  decidido_por: string;
  decidido_en: string;
  cede?: string;
  restriccion?: string;
  reemplazada_por?: string;
}

/** La decisión vigente de una observación de la revisión. */
export interface DecisionDeObservacion {
  observacion: string;
  id: string;
  decision: string;
  motivo: string;
  decidido_por: string;
  decidido_en: string;
  cede?: string;
  restriccion?: string;
}

/**
 * Las decisiones vigentes de las observaciones de una revisión. Cada observación guarda el id de la
 * decisión que se marcó en ella; si después otra la reemplazó, vale la última de la cadena.
 * `todas` son las del proyecto, con las reemplazadas (listar con incluir_reemplazadas).
 */
export function decisionesDeRevision(obs: Pick<Observacion, "id" | "decision">[], todas: DecisionLeida[]): DecisionDeObservacion[] {
  const por = new Map(todas.map((d) => [d.id, d]));
  const salida: DecisionDeObservacion[] = [];
  for (const o of obs) {
    let d = o.decision ? por.get(o.decision) : undefined;
    for (let i = 0; d?.reemplazada_por && i < todas.length; i++) d = por.get(d.reemplazada_por) ?? d;
    if (!d || esReabierta(d)) continue;
    const { id, decision, motivo, decidido_por, decidido_en, cede, restriccion } = d;
    salida.push({ observacion: o.id, id, decision, motivo, decidido_por, decidido_en, ...(cede ? { cede } : {}), ...(restriccion ? { restriccion } : {}) });
  }
  return salida;
}

/**
 * La decisión vigente de una observación (siguiendo la cadena de reemplazos), o null si no tiene o
 * si ya está reabierta. Es la que reemplaza la fila de reapertura.
 */
export function vigenteDeObservacion(o: Pick<Observacion, "id" | "decision">, todas: DecisionLeida[]): DecisionDeObservacion | null {
  return decisionesDeRevision([o], todas)[0] ?? null;
}

/** Lo que manda el coordinador al decidir sobre una observación. */
export interface CuerpoDecision {
  observacion: string;
  decision: string;
  motivo: string;
  cede?: string;
  restriccion?: string;
  reemplaza?: string;
}

/**
 * Arma la decisión desde una observación: el asunto es su título, las disciplinas son la del autor
 * y las de quienes respondieron, y las propuestas son la observación y cada respuesta.
 */
export function decisionDesdeObservacion(
  rev: Pick<Revision, "proyecto_id">,
  o: Observacion,
  c: CuerpoDecision,
  plano: { documento_id: string; numero: number },
): NuevaDecision {
  const disciplinas = [...new Set([o.rol, ...o.respuestas.map((r) => r.rol)].map((r) => DISCIPLINA_DE_ROL[r]))];
  return {
    proyecto: rev.proyecto_id,
    documento: plano.documento_id,
    version: plano.numero,
    asunto: `${o.titulo} (${o.id})`,
    disciplinas,
    propuestas: [
      { disciplina: DISCIPLINA_DE_ROL[o.rol], propuesta: o.detalle },
      ...o.respuestas.map((r) => ({ disciplina: DISCIPLINA_DE_ROL[r.rol], propuesta: `${r.postura}: ${r.texto}` })),
    ],
    decision: c.decision,
    cede: c.cede,
    motivo: c.motivo,
    restriccion: c.restriccion,
    reemplaza: c.reemplaza,
  };
}
