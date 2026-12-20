// Copiado tal cual de docs/archivos/contrato.md. Si cambia el contrato, cambia esto.

export type TipoDocumento = "plano" | "norma";
export type Alcance = "general" | "local";
export type EstadoVersion = "en_cola" | "procesando" | "listo" | "error";

export interface Usuario { id: string; nombre: string; rol: string }

export interface Proyecto {
  id: string; nombre: string; descripcion: string;
  creado_en: string; creado_por: Usuario;          // ISO 8601
  n_planos: number; n_normas: number; actualizado_en: string;
}

export interface Version {
  id: string; documento_id: string; numero: number;
  archivo: string; tamano: number; sha256: string;
  mensaje: string; subido_por: Usuario; subido_en: string;
  version_base: number | null; conflicto: boolean;
  estado: EstadoVersion; error: string | null; procesado_en: string | null;
  resumen: ResumenVersion | null;                  // null hasta que esté lista
}

export type ResumenVersion =
  | { tipo: "plano"; capas: number; entidades: number; textos: number; recintos: number; bloques: number; version_cad: string }
  | { tipo: "norma"; caracteres: number; fragmentos: number; paginas: number | null; titulo: string | null };

export interface Documento {
  id: string; proyecto_id: string; tipo: TipoDocumento; nombre: string;
  alcance: Alcance | null;                         // null en planos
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
  id: number; posicion: number | null;             // 1 = el siguiente; null si ya no espera
  estado: "pendiente" | "tomado" | "hecho" | "error";
  intentos: number; creado_en: string;
  version: { id: string; numero: number };
  documento: { id: string; nombre: string; tipo: TipoDocumento };
  proyecto: { id: string; nombre: string };
}

// ---- Extracción de planos (lo que lee el agente) ----
export type Geo =
  | { k: "l"; p: [number, number, number, number] }           // línea
  | { k: "p"; p: number[]; cerrada: boolean }                  // polilínea, xy planos
  | { k: "c"; c: [number, number]; r: number }                 // círculo
  | { k: "a"; c: [number, number]; r: number; a0: number; a1: number } // arco, radianes
  | { k: "t"; p: [number, number]; s: string; h: number };     // texto

export interface EntidadPlano {
  h: string;          // handle del DWG (estable entre guardados del mismo dibujo)
  t: string;          // tipo: LINE, LWPOLYLINE, TEXT, INSERT, DIMENSION...
  c: string;          // capa
  g: string;          // huella de la geometría y propiedades (para detectar cambios)
  b: [number, number, number, number] | null; // caja: minx, miny, maxx, maxy
  geo?: Geo;          // solo tipos dibujables
  partes?: Geo[];     // solo INSERT: geometría del bloque en coordenadas del dibujo
}

export interface PlanoExtraccion {
  tipo: "plano"; formato: "dwg" | "dxf"; version_cad: string; unidades: string;
  limites: [number, number, number, number] | null;
  capas: { nombre: string; entidades: number; color: number | null; apagada: boolean }[];
  conteo_por_tipo: Record<string, number>;
  textos: { texto: string; capa: string; x: number; y: number; altura: number | null }[];
  cotas: { valor: number | null; texto: string | null; capa: string; x: number; y: number }[];
  bloques: { nombre: string; cantidad: number; ejemplos: { x: number; y: number; capa: string }[] }[];
  recintos: { capa: string; area: number; perimetro: number; vertices: number; centro: [number, number]; etiqueta: string | null }[];
  entidades: EntidadPlano[];
  resumen_md: string;  // resumen en Markdown pensado para el agente
  advertencias: string[];
  ia?: LecturaIA | null; // lectura con IA del preprocesamiento; ausente en extracciones antiguas
}

export type Disciplina = "electrico" | "sanitario" | "gas" | "arquitecto" | "estructura" | "otra";
export interface LecturaIA {
  modelo: string;
  resumen: string;
  capas: { capa: string; disciplina: Disciplina; descripcion: string }[];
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
  fragmento: Fragmento; extracto: string;          // extracto con <mark>…</mark>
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
  svg: string;         // ambas versiones superpuestas: gris sin cambio, verde agregado, rojo eliminado, ámbar modificado
  metodo: "handle" | "huella"; // por handle; si casi ningún handle coincide, por huella de geometría
  zonas: ZonaCambio[]; // cambios agrupados por cercanía, en orden de lectura (arriba-izquierda primero)
  cambios: { agregadas: string[]; eliminadas: string[]; modificadas: string[] }; // handles: agregadas y modificadas de B, eliminadas de A
}
export interface ComparacionNorma {
  tipo: "norma"; a: Version; b: Version;
  resumen: { lineas_agregadas: number; lineas_eliminadas: number; fragmentos_cambiados: number };
  bloques: { titulo: string | null; lineas: { tipo: "+" | "-" | " "; texto: string; na: number | null; nb: number | null }[] }[];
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
