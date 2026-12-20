import type { Contexto, PlanV2, Revision, RevisionFila, Rol } from "./agentes-tipos";
import { apiFetch } from "./client";

/** Cliente de la granja de agentes (Worker koji-ai-agentes, /api/agentes/*). */
const BASE = "/agentes";

const enviar = <T>(metodo: "POST" | "PUT" | "DELETE", path: string, body?: unknown) =>
  apiFetch<T>(`${BASE}${path}`, {
    method: metodo,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

export const revisarPlanoCAD = (rid:string,observacion:string) => enviar<Revision>("POST",`/revisiones/${encodeURIComponent(rid)}/revisar-cad`,{observacion});
export const consultarModelo = (rid:string,observacion:string) => enviar<Revision>("POST",`/revisiones/${encodeURIComponent(rid)}/consultar-3d`,{observacion});
export const getContextos = (pid: string) =>
  apiFetch<{ rol: Rol; contexto: Contexto | null }[]>(`${BASE}/proyectos/${pid}/contextos`);
export const generarContexto = (pid: string, rol: Rol) => enviar<Contexto>("POST", `/proyectos/${pid}/contextos/${rol}/generar`);
export const guardarContexto = (pid: string, rol: Rol, markdown: string) =>
  enviar<Contexto>("PUT", `/proyectos/${pid}/contextos/${rol}`, { markdown });

export const getRevisiones = (pid: string) => apiFetch<RevisionFila[]>(`${BASE}/proyectos/${pid}/revisiones`);
export const iniciarRevision = (pid: string, versionId: string, segundo?: string, puntos?: number[], unidad_ifc?: string) =>
  enviar<Revision>("POST", `/proyectos/${pid}/revisiones`, { puntos, unidad_ifc, version_ids: segundo ? [versionId, segundo] : [versionId] });
export const getRevision = (rid: string) => apiFetch<Revision>(`${BASE}/revisiones/${rid}`);
export const detenerRevision = (rid: string) => enviar<Revision>("POST", `/revisiones/${rid}/detener`);
/** "Generar v2 con IA": el planificador propone y el backend valida. Máximo 3 por revisión. */
export const generarPlanV2 = (rid: string) => enviar<PlanV2>("POST", `/revisiones/${encodeURIComponent(rid)}/plan-v2`);
export const urlIfc = (rid: string) => `/api${BASE}/revisiones/${rid}/revision.ifc`;

/** Lo que decide el coordinador sobre una observación. `reemplaza` = id de la decisión anterior, si cambia de opinión. */
export interface NuevaDecision {
  observacion: string; decision: string; motivo: string; cede?: string; restriccion?: string; reemplaza?: string;
}
export const decidir = (rid: string, d: NuevaDecision) =>
  enviar<{ decision: { id: string }; revision: Revision }>("POST", `/revisiones/${rid}/decisiones`, d);

/**
 * Reabre una observación decidida: vuelve a quedar sin decidir. No borra nada: el registro agrega una
 * fila de reapertura que reemplaza a la decisión vigente, y el historial se conserva.
 */
export const reabrirDecision = (rid: string, observacion: string) =>
  enviar<{ reabierta: { id: string } | null; revision: Revision }>("DELETE", `/revisiones/${encodeURIComponent(rid)}/decisiones/${encodeURIComponent(observacion)}`);

/** La decisión vigente de una observación, tal como queda en la tabla decisiones. `decidido_por` es un correo (o "local"). */
export interface DecisionRegistrada {
  observacion: string; id: string; decision: string; motivo: string; decidido_por: string; decidido_en: string; cede?: string; restriccion?: string;
}
export const getDecisiones = (rid: string) => apiFetch<DecisionRegistrada[]>(`${BASE}/revisiones/${encodeURIComponent(rid)}/decisiones`);

export const ROLES: Rol[] = ["electrico", "sanitario", "gas", "arquitecto"];
export const NOMBRE: Record<Rol | "orquestador", string> = {
  orquestador: "Orquestador",
  electrico: "Eléctrico",
  sanitario: "Sanitario",
  gas: "Gas",
  arquitecto: "Arquitecto",
};
export const enCurso = (e: Revision["estado"]) => e === "preparando" || e === "en_curso" || e === "consolidando";
