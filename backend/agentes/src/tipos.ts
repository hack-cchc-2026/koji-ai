// Tipos de la granja de agentes. Los mismos en frontend/web/src/api/agentes-tipos.ts.
import type { EspecialistaAgent } from "./agentes/especialista";
import type { OrquestadorAgent } from "./agentes/orquestador";

export interface Env {
  OrquestadorAgent: DurableObjectNamespace<OrquestadorAgent>;
  EspecialistaAgent: DurableObjectNamespace<EspecialistaAgent>;
  DB: D1Database;
  FILES: Fetcher;
  LLM_BASE_URL: string;
  LLM_MODELO_ESPECIALISTA: string;
  LLM_MODELO_ORQUESTADOR: string;
  /** Para lo que espera una persona o una tool del MCP (integrar archivos locales). */
  LLM_MODELO_RAPIDO: string;
  OPENCODE_API_KEY?: string;
}

export type Rol = "electrico" | "sanitario" | "gas" | "arquitecto";
export type Autor = Rol | "orquestador";

export type EstadoRevision = "preparando" | "en_curso" | "consolidando" | "terminada" | "vencida" | "detenida" | "error";
export type EstadoAgente = "esperando" | "trabajando" | "entregó" | "sin_presupuesto" | "error";
export type Severidad = "alta" | "media" | "baja";
export type Postura = "de_acuerdo" | "objeta" | "interferencia";

export interface Ubicacion {
  recinto: string | null;
  x: number | null;
  y: number | null;
}

export interface Respuesta {
  rol: Rol;
  postura: Postura;
  texto: string;
}

export interface Observacion {
  posicion?: number[];
  controlCAD?: {doc:string;handles:string[]};
  categoria3d?: "Conflictos 3D" | "Requieren verificación" | "Descartados";
  elementos?: {guid:string;clase:string;handle:string}[];
  id: string; // "ele-1", "gas-3"...
  rol: Rol;
  ronda: number;
  titulo: string;
  detalle: string;
  severidad: Severidad;
  norma: string | null; // artículo o norma citada, tal cual la escribió el agente
  ubicacion: Ubicacion | null;
  respuestas: Respuesta[];
  /** Id de la decisión del coordinador sobre esta observación (tabla decisiones), si ya la hay. */
  decision?: string | null;
  /** Id de la fila de reapertura, si el coordinador la reabrió: la próxima decisión la reemplaza. */
  reabierta?: string | null;
  /** Decisión que propone el orquestador al consolidar. El coordinador la acepta, la ajusta o no. */
  sugerencia?: Sugerencia | null;
}

export interface Sugerencia {
  decision: string;
  /** Disciplina que cede (nombres de la tabla decisiones), o null si ninguna. */
  cede: string | null;
  motivo: string;
}

/** Lo que se ve en la conversación de la revisión. */
export interface Mensaje {
  n: number;
  t: string;
  de: Autor;
  para: Autor[] | "todos";
  tipo: "nota" | "observacion" | "respuesta" | "resumen" | "error";
  texto: string;
  ref: string | null; // id de la observación a la que se refiere
}

export interface AgenteEnRevision {
  rol: Rol;
  estado: EstadoAgente;
  tokens: number;
  llamadas: number;
}

export interface Revision {
  desvio?: import("./desvio").Aprobacion;
  /** Último plan de "Generar v2 con IA" (planificador-v2.ts) y cuántos se generaron. */
  planV2?: import("./planificador-v2").PlanV2;
  planesV2?: number;
  controlPlanta?: Pick<ReturnType<typeof import("./cruces-planta").cruzarPlantas>, "sinModelo" | "parcial" | "recuperados">;
  auditoriaCAD?: {fecha:string; hallazgo:string; informe:string; cambios?:{guid:string; nuevo:string; antes:number[]; despues:number[]}[]; retirados?:Observacion[]}[];
  modelo3d?: {contornosEstructurales?:boolean;cotas?:import("./relectura-cad").CotaCAD[];docs:import("./modelo-3d").Documento3d[];altura?:number;anclas:Record<string,number[]>};
  id: string;
  proyecto_id: string;
  version_id: string;
  version_ids?: string[];
  puntos?: number[];
  unidad_ifc?: string;
  archivos?: string[];
  plano: string;
  estado: EstadoRevision;
  ronda: number;
  max_rondas: number;
  agentes: AgenteEnRevision[];
  mensajes: Mensaje[];
  observaciones: Observacion[];
  /** Cruces de la comparación de dos planos (C1…): anclan las observaciones repetidas. */
  cruces?: { id: string; x: number; y: number }[];
  /** 1 m en unidades del plano principal, para ubicar una observación junto a un cruce. */
  radio_cruce?: number | null;
  resumen: string | null;
  tokens: number;
  max_tokens: number;
  creado_por: string | null;
  iniciado_en: string | null;
  vence_en: string | null;
  terminado_en: string | null;
}

export interface RevisionFila {
  id: string;
  proyecto_id: string;
  version_id: string;
  plano: string;
  estado: EstadoRevision;
  creado_por: string | null;
  creado_en: string;
  terminado_en: string | null;
  n_observaciones: number;
  tokens: number;
}

export interface Contexto {
  proyecto_id: string;
  rol: Rol;
  markdown: string;
  fuentes: string[]; // normas que se usaron para generarlo
  actualizado_por: string | null;
  actualizado_en: string;
}

/** Lo que el orquestador le entrega a un especialista en cada ronda. */
export interface Encargo {
  revision_id: string;
  version_ids?: string[];
  rol: Rol;
  ronda: number;
  contexto_md: string;
  plano_md: string;
  normas_md: string;
  /** Decisiones vigentes del coordinador que tocan su disciplina y restricciones ("" si no hay). */
  decisiones_md: string;
  /** Ronda 2+: lo que dijeron los otros especialistas. */
  otras: Observacion[];
  /** Los planos traen capas de su disciplina. Si es false, en la ronda 2 solo responde (sin observaciones nuevas). */
  con_capas?: boolean;
}

/** Lo que el especialista devuelve al terminar una ronda. */
export interface Entrega {
  rol: Rol;
  ronda: number;
  observaciones: Omit<Observacion, "id" | "rol" | "ronda" | "respuestas">[];
  respuestas: { observacion: string; postura: Postura; texto: string }[];
  tokens: number;
  llamadas: number;
  sin_presupuesto: boolean;
  error: string | null;
}

// ---- Lo mínimo que se lee de koji-ai-files (docs/archivos/contrato.md) ----

export type Geo =
  | { k: "l"; p: [number, number, number, number] }
  | { k: "p"; p: number[]; cerrada: boolean }
  | { k: "c"; c: [number, number]; r: number }
  | { k: "a"; c: [number, number]; r: number; a0: number; a1: number }
  | { k: "t"; p: [number, number]; s: string; h: number };

export interface LecturaIA {
  modelo: string;
  resumen: string;
  capas: { capa: string; disciplina: Rol | "estructura" | "otra"; descripcion: string }[];
  recintos: { etiqueta: string; uso: string }[];
  alertas: string[];
}

export interface PlanoExtraccion {
  tipo: "plano";
  unidades: string;
  limites: [number, number, number, number] | null;
  capas: { nombre: string; entidades: number }[];
  textos: { texto: string; capa: string; x: number; y: number }[];
  bloques: { nombre: string; cantidad: number; ejemplos: { x: number; y: number; capa: string }[] }[];
  recintos: { capa: string; area: number; perimetro: number; centro: [number, number]; etiqueta: string | null }[];
  entidades: { h: string; t: string; c: string; b?: [number,number,number,number] | null; g?: string; geo?: Geo; partes?: Geo[]; bloqueCad?: { nombre: string; punto: [number,number] } }[];
  resumen_md: string;
  ia?: LecturaIA | null;
}

export interface ResultadoBusqueda {
  documento: { id: string; nombre: string };
  fragmento: { titulo: string | null; texto: string; pagina: number | null };
}
