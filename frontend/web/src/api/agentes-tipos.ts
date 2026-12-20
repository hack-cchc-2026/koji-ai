// Tipos de la granja de agentes. Los mismos que backend/agentes/src/tipos.ts.

export type Rol = "electrico" | "sanitario" | "gas" | "arquitecto";
export type Autor = Rol | "orquestador";
export type EstadoRevision = "preparando" | "en_curso" | "consolidando" | "terminada" | "vencida" | "detenida" | "error";
export type EstadoAgente = "esperando" | "trabajando" | "entregó" | "sin_presupuesto" | "error";
export type Severidad = "alta" | "media" | "baja";
export type Postura = "de_acuerdo" | "objeta" | "interferencia";

export interface Observacion {
  id: string; rol: Rol; ronda: number; titulo: string; detalle: string; severidad: Severidad;
  norma: string | null;
  ubicacion: { recinto: string | null; x: number | null; y: number | null } | null;
  respuestas: { rol: Rol; postura: Postura; texto: string }[];
  /** Id de la decisión del coordinador sobre esta observación, si ya la hay. */
  decision?: string | null;
  /** Decisión que propone el orquestador al consolidar; las revisiones anteriores no la traen. */
  sugerencia?: { decision: string; cede: string | null; motivo: string } | null;
  /** Punto en coordenadas del IFC (metros, Z arriba), si el exportador lo entrega. */
  posicion?: [number, number, number] | null;
  /** Los elementos del IFC que chocan, por GUID (contrato propuesto para el modelo 3D). */
  categoria3d?: "Conflictos 3D" | "Requieren verificación" | "Descartados";
  elementos?: { guid: string; clase?: string; handle?: string }[] | null;
}

export interface Mensaje {
  n: number; t: string; de: Autor; para: Autor[] | "todos";
  tipo: "nota" | "observacion" | "respuesta" | "resumen" | "error";
  texto: string; ref: string | null;
}

/** Un paso del plan de "Generar v2 con IA" (backend/agentes/src/planificador-v2.ts), en coordenadas del plano. */
export type DibujoV2 =
  | { k: "nube" }
  /** `forma`: qué se agrega (los planes anteriores no la traen: se deduce del rótulo). */
  | { k: "agregar"; x: number; y: number; rotulo: string; forma?: FormaV2 }
  | { k: "texto"; x: number; y: number; antes: string; despues: string }
  | { k: "mover"; x0: number; y0: number; x: number; y: number; rotulo: string };
export interface PasoV2 {
  id: string; x: number; y: number; severidad: Severidad;
  /** Los planes anteriores a la mezcla no lo traen: eran todos de decisiones o todos de sugerencias. */
  origen?: FuenteV2;
  accion: string; capa: string; aplicado: boolean; motivo: string | null; dibujo: DibujoV2; porque: string | null;
}
/** De dónde salen las órdenes del plan: decisiones del coordinador o, sin ninguna, sugerencias de los agentes. */
/** Qué se agrega en la v2, para dibujarlo con su forma (backend: planificador-v2.FORMAS_V2). */
export type FormaV2 = "ducto" | "pasada" | "camara" | "tabique" | "trazado" | "artefacto" | "marca";
export type OrigenV2 = "decisiones" | "sugerencias" | "mixto";
/** De dónde sale un paso: la decisión del coordinador o, sin decisión, la sugerencia de los agentes. */
export type FuenteV2 = "decision" | "sugerencia";
export interface PlanV2 { n: number; origen: OrigenV2; fecha: string; usuario: string; modelo: string; tokens: number; pasos: PasoV2[] }

export interface Revision {
  /** Último plan de "Generar v2 con IA" y cuántos se generaron (máximo 3 por revisión). */
  planV2?: PlanV2;
  planesV2?: number;
  /** Unidad con que se generó el IFC, si se corrigió a mano (si no, la del plano). */
  unidad_ifc?: string;
  modelo3d?: { docs: {id:string;nombre:string;rol:string}[] };
  auditoriaCAD?: {fecha:string; hallazgo:string; informe:string; cambios?:{guid:string;nuevo:string;antes:number[];despues:number[]}[]}[];
  id: string; proyecto_id: string; version_id: string; version_ids?: string[]; plano: string;
  estado: EstadoRevision; ronda: number; max_rondas: number;
  agentes: { rol: Rol; estado: EstadoAgente; tokens: number; llamadas: number }[];
  mensajes: Mensaje[]; observaciones: Observacion[]; resumen: string | null;
  tokens: number; max_tokens: number; creado_por: string | null;
  iniciado_en: string | null; vence_en: string | null; terminado_en: string | null;
}

export interface RevisionFila {
  id: string; proyecto_id: string; version_id: string; plano: string; estado: EstadoRevision;
  creado_por: string | null; creado_en: string; terminado_en: string | null;
  n_observaciones: number; tokens: number;
}

export interface Contexto {
  proyecto_id: string; rol: Rol; markdown: string; fuentes: string[];
  actualizado_por: string | null; actualizado_en: string;
}
