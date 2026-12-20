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

export interface Revision {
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
