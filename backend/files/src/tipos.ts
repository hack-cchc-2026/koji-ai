// Tipos del contrato (docs/archivos/contrato.md). Los mismos que usa el frontend.
import type { EnvIA } from "./lectura-ia";

export type TipoDocumento = "plano" | "norma";
export type Alcance = "general" | "local";
export type EstadoVersion = "en_cola" | "procesando" | "listo" | "error";

export interface Usuario { id: string; nombre: string; rol: string }

export interface Proyecto {
  id: string; nombre: string; descripcion: string;
  creado_en: string; creado_por: Usuario;
  n_planos: number; n_normas: number; actualizado_en: string;
}

export interface Version {
  id: string; documento_id: string; numero: number;
  archivo: string; tamano: number; sha256: string;
  mensaje: string; subido_por: Usuario; subido_en: string;
  version_base: number | null; conflicto: boolean;
  estado: EstadoVersion; error: string | null; procesado_en: string | null;
  resumen: ResumenVersion | null;
}

export type ResumenVersion =
  | { tipo: "plano"; capas: number; entidades: number; textos: number; recintos: number; bloques: number; version_cad: string }
  | { tipo: "norma"; caracteres: number; fragmentos: number; paginas: number | null; titulo: string | null };

export interface Documento {
  id: string; proyecto_id: string; tipo: TipoDocumento; nombre: string;
  alcance: Alcance | null;
  creado_en: string; n_versiones: number; ultima_version: Version;
}

export interface ProyectoDetalle extends Proyecto { documentos: Documento[] }
export interface DocumentoDetalle extends Documento { versiones: Version[] }

export interface ResultadoSubida {
  documento: Documento; version: Version;
  nuevo_documento: boolean; conflicto: boolean; ultima_antes: number | null;
}

export interface Evento {
  tipo: "subida" | "procesado" | "error";
  documento: { id: string; nombre: string; tipo: TipoDocumento };
  version: number; usuario: Usuario | null; en: string; detalle: string;
}

export interface Trabajo {
  id: number; posicion: number | null;
  estado: "pendiente" | "tomado" | "hecho" | "error";
  intentos: number; creado_en: string;
  version: { id: string; numero: number };
  documento: { id: string; nombre: string; tipo: TipoDocumento };
  proyecto: { id: string; nombre: string };
}

// ---- Extracción de planos ----
export type Geo =
  | { k: "l"; p: [number, number, number, number] }
  | { k: "p"; p: number[]; cerrada: boolean }
  | { k: "c"; c: [number, number]; r: number }
  | { k: "a"; c: [number, number]; r: number; a0: number; a1: number }
  | { k: "t"; p: [number, number]; s: string; h: number };

export type Caja = [number, number, number, number];

export interface EntidadPlano {
  bloqueCad?: { nombre: string; punto: [number, number] };
  h: string; t: string; c: string; g: string;
  b: Caja | null;
  geo?: Geo;
  /** Solo INSERT: la geometría del bloque en coordenadas del dibujo (sin textos ni sombreados). */
  partes?: Geo[];
}

export interface PlanoExtraccion {
  tipo: "plano"; formato: "dwg" | "dxf"; version_cad: string; unidades: string;
  limites: Caja | null;
  capas: { nombre: string; entidades: number; color: number | null; apagada: boolean }[];
  conteo_por_tipo: Record<string, number>;
  textos: { texto: string; capa: string; x: number; y: number; altura: number | null }[];
  cotas: { valor: number | null; texto: string | null; capa: string; x: number; y: number }[];
  bloques: { nombre: string; cantidad: number; ejemplos: { x: number; y: number; capa: string }[] }[];
  recintos: { capa: string; area: number; perimetro: number; vertices: number; centro: [number, number]; etiqueta: string | null }[];
  entidades: EntidadPlano[];
  resumen_md: string;
  advertencias: string[];
  /** Lectura con IA del preprocesamiento (src/lectura-ia.ts). null si no se pudo; ausente en extracciones antiguas. */
  ia?: LecturaIA | null;
}

export interface LecturaIA {
  modelo: string;
  resumen: string;
  capas: { capa: string; disciplina: "electrico" | "sanitario" | "gas" | "arquitecto" | "estructura" | "otra"; descripcion: string }[];
  recintos: { etiqueta: string; uso: string }[];
  alertas: string[];
}

// ---- Extracción de normas ----
export interface Fragmento { orden: number; titulo: string | null; texto: string; pagina: number | null }
export interface NormaExtraccion {
  tipo: "norma"; alcance: Alcance; markdown: string; fragmentos: Fragmento[];
  metodo: "texto" | "unpdf" | "mammoth" | "html"; advertencias: string[];
}
export interface ResultadoBusqueda {
  documento: { id: string; nombre: string; alcance: Alcance }; version: number;
  fragmento: Fragmento; extracto: string;
}

// ---- Comparación ----
export type Comparacion = ComparacionPlano | ComparacionNorma;
/** Grupo de cambios cercanos en el plano. `caja` en coordenadas del dibujo (y hacia arriba). */
export interface ZonaCambio {
  caja: [number, number, number, number];
  agregadas: number; eliminadas: number; modificadas: number;
  capas: string[]; // hasta 3, las con más cambios
}
export interface ComparacionPlano {
  tipo: "plano"; a: Version; b: Version;
  resumen: { agregadas: number; eliminadas: number; modificadas: number; sin_cambio: number };
  por_capa: { capa: string; agregadas: number; eliminadas: number; modificadas: number }[];
  textos: { cambio: "agregado" | "eliminado" | "modificado"; antes: string | null; despues: string | null; capa: string }[];
  svg: string;
  metodo: "handle" | "huella";
  zonas: ZonaCambio[]; // cambios agrupados por cercanía, en orden de lectura (arriba-izquierda primero)
  cambios: { agregadas: string[]; eliminadas: string[]; modificadas: string[] }; // handles: agregadas y modificadas de B, eliminadas de A
}
export interface ComparacionNorma {
  tipo: "norma"; a: Version; b: Version;
  resumen: { lineas_agregadas: number; lineas_eliminadas: number; fragmentos_cambiados: number };
  bloques: { titulo: string | null; lineas: LineaDiff[] }[];
}
export interface LineaDiff { tipo: "+" | "-" | " "; texto: string; na: number | null; nb: number | null }

// ---- Entorno del Worker ----
export interface Env extends EnvIA {
  CAD?: DurableObjectNamespace;
  DB: D1Database;
  BUCKET: R2Bucket;
}

// ---- Choques (misma lógica que el MCP: backend/files/src/choques.ts) ----
export type NivelChoque = "grave" | "medio" | "agudo";
export interface LadoChoque { capa: string; disciplina: string; elementos: number; handles: string[] }
export interface GrupoChoque {
  nivel: NivelChoque; regla: "superposicion" | "fierro_tuberia" | "tuberia_muro";
  a: LadoChoque; b: LadoChoque; choques: number; area?: number;
  punto: [number, number]; // en coordenadas del dibujo
  pasada?: { handle: string; capa: string }; // tuberia_muro: el cruce cae en una pasada dibujada
}
export interface ChoquesPlano {
  grupos: GrupoChoque[]; // grave primero; hasta 200
  total: number; por_nivel: Record<NivelChoque, number>;
  revisados: { cuerpos: number; fierros: number; tuberias: number };
  advertencias: string[];
}
