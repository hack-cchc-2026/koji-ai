// Decisiones del coordinador de proyecto (tabla decisiones, 0005_decisiones.sql). Las lee y escribe
// el mismo registro que usa el MCP (registrar_decision, read_decisiones). Aquí:
// - Leer: las decisiones vigentes del proyecto van al encargo de cada especialista y al resumen,
//   para que no reabran lo ya decidido y respeten las restricciones.
// - Escribir: el coordinador decide sobre una observación de una revisión.
import { RegistroDecisiones, type NuevaDecision } from "../../mcp/src/decisiones";
import { LIMITES } from "./config";
import type { Observacion, Revision, Rol } from "./tipos";

export { RegistroDecisiones };
export { ErrorParaModelo as ErrorDecision } from "../../mcp/src/tools/comun";

/** Disciplina de cada rol, con los nombres de detect_choques y de la tabla decisiones. */
export const DISCIPLINA_DE_ROL: Record<Rol, string> = {
  electrico: "electrica",
  sanitario: "sanitaria",
  gas: "gas",
  arquitecto: "arquitectura",
};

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
export function decisionesMd(decisiones: Decision[], rol?: Rol): string {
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
