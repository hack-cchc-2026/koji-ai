// Lo que geometria_plano entrega al panel (ui/plano.ts). Sin imports: lo compilan el Worker y el panel.

export type DisciplinaMaqueta = "estructura" | "arquitectura" | "sanitaria" | "electrica" | "clima" | "gas" | "otra";
export type NivelChoque = "grave" | "medio" | "agudo";

export interface CapaMaqueta {
  nombre: string;
  disciplina: DisciplinaMaqueta;
  /** Segmentos sueltos: x1, y1, x2, y2, x1, y1… */
  lineas: number[];
  /** Contornos cerrados (polilíneas cerradas, círculos): x, y, x, y… */
  cuerpos: number[][];
}

export interface ChoqueMaqueta {
  nivel: NivelChoque;
  punto: [number, number];
  a: string;
  b: string;
  area?: number;
}

export interface Maqueta {
  unidades: string;
  /** Centro del dibujo: las coordenadas de la maqueta son relativas a él. */
  centro: [number, number];
  /** Lado mayor del dibujo. */
  tamano: number;
  /** Altura de un muro, en unidades del dibujo (2,4 m, acotada al tamaño del dibujo). */
  altura: number;
  capas: CapaMaqueta[];
  choques: ChoqueMaqueta[];
  /** Entidades sin dibujar: lejos del resto del dibujo o pasado el tope de tamaño. */
  omitidas: number;
}

/** Orden de los niveles en la vista explotada: la obra gruesa abajo, las instalaciones encima. */
export const NIVELES: DisciplinaMaqueta[] = ["estructura", "arquitectura", "otra", "sanitaria", "electrica", "clima", "gas"];
