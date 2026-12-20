// Tipos del estudio de proyectos de una empresa. Los mismos que backend/mcp/src/estudios.ts.

export type Fase = "inventario" | "calidad" | "evidencia" | "sintesis" | "resultado";
export type Confianza = "alta" | "media" | "baja";

export interface Calidad { versiones: number; actas: number; especificaciones: number; trazabilidad: number }

export interface ProyectoEstudio {
  nombre: string; carpeta: string | null; periodo: string | null;
  archivos: { planos: number; pdf: number; word: number; planillas: number; otros: number };
  documentos: { versiones_planos: number; actas: number; rdis: number; especificaciones: number; memorias: number };
  disciplinas: string[]; calidad: Calidad; puntaje: number; apto: boolean; nota: string; revisado_en: string;
}

export interface Caso {
  id: string; proyecto: string; interferencia: string; disciplinas: string[]; cede: string | null;
  como: string; motivo: string; decidido_por: string | null; fuente: string; cita: string | null;
  confianza: Confianza; registrado_en: string;
}

export interface Criterio {
  enunciado: string; tipo: "prioridad" | "holgura" | "maniobra_preferida" | "prohibicion" | "otro";
  evidencia: string[]; fuentes: string[]; soporte_casos: number; proyectos: number; confianza: Confianza;
}

export interface Resultado {
  calidad_global: { nivel: "alta" | "media" | "baja" | "insuficiente"; explicacion: string };
  perfiles: { disciplina: string; resumen: string; criterios: Criterio[] }[];
  coordinador: { resumen: string; criterios: Criterio[] };
  patrones: { interferencia: string; resolucion: string; casos: string[] }[];
  limitaciones: string[];
  evidencia_descartada: string[];
}

export interface Evento {
  n: number; t: string; fase: Fase; tipo: "inicio" | "avance" | "proyecto" | "casos" | "conclusion";
  mensaje: string; archivos_leidos: number;
}

export interface Estudio {
  id: string; nombre: string; carpeta: string; estado: "en_curso" | "terminado"; fase: Fase;
  proyectos: ProyectoEstudio[]; resultado: Resultado | null; creado_por: string;
  creado_en: string; actualizado_en: string; terminado_en: string | null;
}

export interface Metricas {
  proyectos: number; aptos: number; archivos: number;
  por_tipo: ProyectoEstudio["archivos"]; documentos: ProyectoEstudio["documentos"];
  archivos_leidos: number; casos: number; casos_por_disciplina: Record<string, number>;
  cesiones: { cede: string; ante: string; veces: number }[];
  calidad_promedio: Calidad | null; criterios: number;
  criterios_por_confianza: Record<Confianza, number>; duracion_s: number | null;
}

export interface EstudioDetalle extends Estudio { eventos: Evento[]; casos: Caso[]; metricas: Metricas; aplicaciones?: Aplicacion[] }

export type RolAgente = "electrico" | "sanitario" | "gas" | "arquitecto";

/** Criterios del estudio que una persona aprobó para los agentes de un proyecto (backend/agentes/src/aplicaciones.ts). */
export interface Aplicacion {
  id: string;
  estudio_id: string;
  proyecto_id: string;
  criterios: { clave: string; disciplina: string; enunciado: string; confianza: Confianza; soporte_casos: number; proyectos: number }[];
  roles: { rol: RolAgente; criterios: number }[];
  aprobado_por: string;
  aprobado_en: string;
  /** Claves que esta aprobación retiró respecto de la anterior del mismo proyecto (las calcula el backend al listar). */
  retirados?: string[];
}
