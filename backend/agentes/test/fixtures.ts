import type { Observacion, PlanoExtraccion, Revision } from "../src/tipos";

/** Plano en mm con dos recintos (Cocina 3x2 m, Baño 2x2 m) y capas de varias disciplinas. */
export const plano: PlanoExtraccion = {
  tipo: "plano",
  unidades: "mm",
  limites: [1000, 1000, 6000, 3000],
  capas: [
    { nombre: "A-MUROS", entidades: 4 },
    { nombre: "E-ENCHUFES", entidades: 3 },
    { nombre: "GAS-RED", entidades: 2 },
    { nombre: "SAN-AP", entidades: 2 },
  ],
  textos: [
    { texto: "COCINA", capa: "A-MUROS", x: 2500, y: 2000 },
    { texto: "BAÑO", capa: "A-MUROS", x: 5000, y: 2000 },
    { texto: "E1 16A", capa: "E-ENCHUFES", x: 2000, y: 1500 },
  ],
  bloques: [{ nombre: "ENCHUFE_DOBLE", cantidad: 3, ejemplos: [{ x: 2000, y: 1500, capa: "E-ENCHUFES" }] }],
  recintos: [
    { capa: "A-MUROS", area: 6_000_000, perimetro: 10_000, centro: [2500, 2000], etiqueta: "COCINA" },
    { capa: "A-MUROS", area: 4_000_000, perimetro: 8_000, centro: [5000, 2000], etiqueta: "BAÑO" },
  ],
  entidades: [
    { h: "1", t: "LWPOLYLINE", c: "A-MUROS", geo: { k: "p", p: [1000, 1000, 4000, 1000, 4000, 3000, 1000, 3000], cerrada: true } },
    { h: "2", t: "LWPOLYLINE", c: "A-MUROS", geo: { k: "p", p: [4000, 1000, 6000, 1000, 6000, 3000, 4000, 3000], cerrada: true } },
  ],
  resumen_md: "# Plano de prueba\n- Unidades: mm",
};

export const obs = (o: Partial<Observacion> & Pick<Observacion, "id" | "rol">): Observacion => ({
  ronda: 1,
  titulo: "Título",
  detalle: "Detalle",
  severidad: "media",
  norma: null,
  ubicacion: null,
  respuestas: [],
  ...o,
});

export const revision = (observaciones: Observacion[]): Revision => ({
  id: "rev-test",
  proyecto_id: "p-demo",
  version_id: "v1",
  plano: "planta.dwg",
  estado: "terminada",
  ronda: 2,
  max_rondas: 2,
  agentes: [],
  mensajes: [],
  observaciones,
  resumen: null,
  tokens: 0,
  max_tokens: 1,
  creado_por: null,
  iniciado_en: null,
  vence_en: null,
  terminado_en: "2026-12-19T12:00:00.000Z",
});
