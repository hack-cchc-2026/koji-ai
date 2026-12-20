import type { Revision } from "@/api/agentes-tipos";
import type { EntidadPlano, Geo, PlanoExtraccion } from "@/api/archivos-tipos";

/**
 * Revisión de ejemplo, con un plano de departamento dibujado aquí. Se abre en
 * /proyectos/[pid]/revisiones/ejemplo: sirve para probar la vista sin gastar tokens y como
 * respaldo en una demo. Tiene la misma forma que una revisión real del Worker de agentes; el
 * contenido es inventado y la pantalla lo dice.
 *
 * Coordenadas en metros, y hacia arriba (como un DWG). El departamento mide 11 × 7 m.
 */

const ALTO = 7;
let n = 0x200;
const caja = (g: Geo): [number, number, number, number] => {
  switch (g.k) {
    case "l": return [Math.min(g.p[0], g.p[2]), Math.min(g.p[1], g.p[3]), Math.max(g.p[0], g.p[2]), Math.max(g.p[1], g.p[3])];
    case "p": {
      const xs = g.p.filter((_, i) => i % 2 === 0);
      const ys = g.p.filter((_, i) => i % 2 === 1);
      return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    }
    case "c": case "a": return [g.c[0] - g.r, g.c[1] - g.r, g.c[0] + g.r, g.c[1] + g.r];
    case "t": return [g.p[0], g.p[1], g.p[0] + g.s.length * g.h * 0.6, g.p[1] + g.h];
  }
};
const ent = (t: string, c: string, geo: Geo): EntidadPlano => ({ h: (n++).toString(16).toUpperCase(), t, c, g: `ej${n}`, b: caja(geo), geo });
/** Rectángulo dado con y hacia abajo desde el borde superior (más fácil de leer). */
const rect = (c: string, x0: number, y0: number, x1: number, y1: number) =>
  ent("LWPOLYLINE", c, { k: "p", p: [x0, ALTO - y0, x1, ALTO - y0, x1, ALTO - y1, x0, ALTO - y1], cerrada: true });
const linea = (c: string, pts: [number, number][]) => ent("LWPOLYLINE", c, { k: "p", p: pts.flatMap(([x, y]) => [x, ALTO - y]), cerrada: false });
const texto = (c: string, x: number, y: number, s: string, h = 0.18) => ent("TEXT", c, { k: "t", p: [x, ALTO - y], s, h });

const RECINTOS: { n: string; r: [number, number, number, number] }[] = [
  { n: "Estar-comedor", r: [0, 0, 5, 4.4] },
  { n: "Cocina", r: [5, 0, 7.4, 3] },
  { n: "Logia", r: [7.4, 0, 8.6, 3] },
  { n: "Dormitorio 1", r: [8.6, 0, 11, 7] },
  { n: "Baño", r: [5, 3, 7, 5] },
  { n: "Hall", r: [7, 3, 8.6, 5] },
  { n: "Pasillo", r: [5, 5, 8.6, 7] },
  { n: "Dormitorio 2", r: [0, 4.4, 5, 7] },
];

const entidades: EntidadPlano[] = [
  rect("ARQ-MUROS", -0.15, -0.15, 11.15, 7.15),
  ...RECINTOS.map(({ r }) => rect("ARQ-MUROS", ...r)),
  ...RECINTOS.map(({ n: nombre, r }) => texto("ARQ-TEXTOS", (r[0] + r[2]) / 2 - nombre.length * 0.055, (r[1] + r[3]) / 2, nombre.toUpperCase())),
  rect("ARQ-MUROS", 7, 3, 7.4, 3.8), // shaft
  // ventanas: el estar, la cocina y el dormitorio 1; la logia no tiene
  ...[[1, 4], [5.6, 6.8], [9.2, 10.4]].flatMap(([a, b]) => [linea("ARQ-VENTANAS", [[a, -0.08], [b, -0.08]]), linea("ARQ-VENTANAS", [[a, 0.08], [b, 0.08]])]),
  ent("ARC", "ARQ-PUERTAS", { k: "a", c: [7, ALTO - 4.2], r: 0.7, a0: 0, a1: Math.PI / 2 }),
  ent("ARC", "ARQ-PUERTAS", { k: "a", c: [5, ALTO - 6], r: 0.8, a0: -Math.PI / 2, a1: 0 }),
  ent("ARC", "ARQ-PUERTAS", { k: "a", c: [8.6, ALTO - 5.6], r: 0.8, a0: Math.PI / 2, a1: Math.PI }),
  texto("ARQ-COTAS", 1.6, 3.4, "h cielo = 2,35"),
  // sanitario
  rect("SAN-ARTEFACTOS", 5.1, 3.1, 6.8, 3.8), // tina
  ent("CIRCLE", "SAN-ARTEFACTOS", { k: "c", c: [5.45, ALTO - 4.55], r: 0.18 }), // WC
  rect("SAN-ARTEFACTOS", 6.3, 4.5, 6.7, 4.8), // lavamanos
  rect("SAN-ARTEFACTOS", 5.2, 0.15, 7.2, 0.75), // mueble de cocina
  linea("SAN-ALC", [[5.45, 4.4], [5.45, 3.4], [7.2, 3.4]]),
  ent("CIRCLE", "SAN-CALEFON", { k: "c", c: [8, ALTO - 0.55], r: 0.2 }),
  // eléctrico
  ent("CIRCLE", "ELE-ENCHUFES", { k: "c", c: [6.6, ALTO - 3.95], r: 0.08 }),
  rect("ELE-TABLERO", 8.15, 4.65, 8.45, 4.85),
  linea("ELE-CANALIZACION", [[8.3, 4.6], [8.3, 1.3], [7.9, 1.3], [7.9, 0.9]]),
];

const capas = [...new Set(entidades.map((e) => e.c))].map((nombre) => ({
  nombre, entidades: entidades.filter((e) => e.c === nombre).length, color: nombre.startsWith("ARQ") ? 7 : nombre.startsWith("SAN") ? 4 : 2, apagada: false,
}));

export const PLANO_EJEMPLO: PlanoExtraccion = {
  tipo: "plano", formato: "dxf", version_cad: "ejemplo", unidades: "m", limites: [-0.15, -0.15, 11.15, 7.15],
  capas,
  conteo_por_tipo: {},
  textos: [], cotas: [], bloques: [],
  recintos: RECINTOS.map(({ n: etiqueta, r }) => ({
    capa: "ARQ-MUROS", etiqueta, vertices: 4,
    area: (r[2] - r[0]) * (r[3] - r[1]), perimetro: 2 * (r[2] - r[0] + r[3] - r[1]),
    centro: [(r[0] + r[2]) / 2, ALTO - (r[1] + r[3]) / 2],
  })),
  entidades,
  resumen_md: "",
  advertencias: [],
};

const hora = (s: number) => new Date(Date.UTC(2026, 11, 19, 15, 0, s)).toISOString();

export const REVISION_EJEMPLO: Revision = {
  id: "ejemplo", proyecto_id: "ejemplo", version_id: "ejemplo", plano: "Departamento tipo (ejemplo)",
  estado: "terminada", ronda: 2, max_rondas: 2,
  agentes: [
    { rol: "electrico", estado: "entregó", tokens: 24180, llamadas: 6 },
    { rol: "sanitario", estado: "entregó", tokens: 21950, llamadas: 5 },
    { rol: "gas", estado: "entregó", tokens: 9870, llamadas: 2 },
    { rol: "arquitecto", estado: "entregó", tokens: 26400, llamadas: 6 },
  ],
  observaciones: [
    {
      id: "arq-1", rol: "arquitecto", ronda: 1, severidad: "alta", titulo: "Altura de cielo bajo el mínimo en el estar",
      detalle: "El plano anota 2,35 m de cielo en el estar-comedor. La ordenanza v2 subió el mínimo a 2,40 m en recintos habitables.",
      norma: "Ordenanza Los Aromos v2, art. 4.1.2", ubicacion: { recinto: "Estar-comedor", x: 2.3, y: 3.65 }, respuestas: [],
      sugerencia: { decision: "Subir el cielo del estar-comedor a 2,40 m", cede: "arquitectura", motivo: "Ningún especialista necesita ese espacio sobre el cielo y la ordenanza v2 no admite menos." },
    },
    {
      id: "ele-1", rol: "electrico", ronda: 1, severidad: "alta", titulo: "Enchufe junto a la tina",
      detalle: "El enchufe del baño queda pegado a la tina, dentro de la zona donde no se permiten tomas de corriente.",
      norma: "NCh Elec. 4/2003", ubicacion: { recinto: "Baño", x: 6.6, y: 3.05 },
      respuestas: [{ rol: "sanitario", postura: "de_acuerdo", texto: "Si el enchufe pasa al muro del pasillo no topa con la descarga." }],
      sugerencia: { decision: "El enchufe del baño pasa al muro del pasillo", cede: "electrica", motivo: "Sale de la zona prohibida y Sanitario confirma que no topa con la descarga." },
    },
    {
      id: "san-1", rol: "sanitario", ronda: 1, severidad: "media", titulo: "Descarga del WC sin ventilación al shaft",
      detalle: "La descarga del WC llega al shaft, pero no se dibuja su ventilación.",
      norma: "RIDAA", ubicacion: { recinto: "Baño", x: 7.2, y: 3.6 },
      respuestas: [{ rol: "gas", postura: "objeta", texto: "Esa ventilación no puede compartir ducto con la evacuación del calefón." }],
      sugerencia: { decision: "Ventilación del WC por un ducto propio en el shaft, separado de la evacuación del calefón", cede: "sanitaria", motivo: "Resuelve la falta de ventilación sin compartir ducto con el gas, como objetó Gas." },
    },
    {
      id: "arq-2", rol: "arquitecto", ronda: 1, severidad: "alta", titulo: "Logia con calefón sin ventilación al exterior",
      detalle: "La logia no tiene ventana ni celosía hacia afuera y en ella va el calefón.",
      norma: "OGUC", ubicacion: { recinto: "Logia", x: 8, y: 6.45 }, decision: "cesion-electrico-gas",
      respuestas: [
        { rol: "gas", postura: "interferencia", texto: "Además la canalización eléctrica sube por la logia justo por donde debe ir la cañería de gas del calefón." },
        { rol: "electrico", postura: "de_acuerdo", texto: "Puedo bajar la canalización por el hall y alejarla del gas." },
      ],
    },
    {
      id: "ele-2", rol: "electrico", ronda: 1, severidad: "baja", titulo: "Tablero detrás de la puerta del dormitorio",
      detalle: "Con la puerta abierta, el tablero del hall queda tapado.",
      norma: "NCh Elec. 4/2003", ubicacion: { recinto: "Hall", x: 8.3, y: 2.25 },
      respuestas: [{ rol: "arquitecto", postura: "objeta", texto: "Mover el tablero deja el hall muy angosto; mejor cambiar el giro de la puerta." }],
      sugerencia: { decision: "Cambiar el giro de la puerta del dormitorio; el tablero se queda donde está", cede: "arquitectura", motivo: "Deja el tablero a la vista sin angostar el hall." },
    },
  ],
  mensajes: [
    { n: 1, t: hora(0), de: "orquestador", para: "todos", tipo: "nota", texto: "Ronda 1: revisen la planta. Cada uno recibe las capas de su disciplina y sus normas.", ref: null },
    { n: 2, t: hora(4), de: "orquestador", para: ["gas"], tipo: "nota", texto: "Este plano no trae capas de gas: espero a la ronda 2 para responder a los demás.", ref: null },
    { n: 3, t: hora(41), de: "arquitecto", para: ["orquestador"], tipo: "observacion", texto: "Altura de cielo bajo el mínimo en el estar", ref: "arq-1" },
    { n: 4, t: hora(58), de: "electrico", para: ["orquestador"], tipo: "observacion", texto: "Enchufe junto a la tina", ref: "ele-1" },
    { n: 5, t: hora(66), de: "sanitario", para: ["orquestador"], tipo: "observacion", texto: "Descarga del WC sin ventilación al shaft", ref: "san-1" },
    { n: 6, t: hora(79), de: "arquitecto", para: ["orquestador"], tipo: "observacion", texto: "Logia con calefón sin ventilación al exterior", ref: "arq-2" },
    { n: 7, t: hora(92), de: "electrico", para: ["orquestador"], tipo: "observacion", texto: "Tablero detrás de la puerta del dormitorio", ref: "ele-2" },
    { n: 8, t: hora(110), de: "orquestador", para: "todos", tipo: "nota", texto: "Ronda 2: respondan a las observaciones de los demás.", ref: null },
    { n: 9, t: hora(131), de: "gas", para: ["arquitecto"], tipo: "respuesta", texto: "Además la canalización eléctrica sube por la logia justo por donde debe ir la cañería de gas del calefón.", ref: "arq-2" },
    { n: 10, t: hora(140), de: "gas", para: ["sanitario"], tipo: "respuesta", texto: "Esa ventilación no puede compartir ducto con la evacuación del calefón.", ref: "san-1" },
    { n: 11, t: hora(149), de: "sanitario", para: ["electrico"], tipo: "respuesta", texto: "Si el enchufe pasa al muro del pasillo no topa con la descarga.", ref: "ele-1" },
    { n: 12, t: hora(157), de: "electrico", para: ["arquitecto"], tipo: "respuesta", texto: "Puedo bajar la canalización por el hall y alejarla del gas.", ref: "arq-2" },
    { n: 13, t: hora(168), de: "arquitecto", para: ["electrico"], tipo: "respuesta", texto: "Mover el tablero deja el hall muy angosto; mejor cambiar el giro de la puerta.", ref: "ele-2" },
    { n: 14, t: hora(190), de: "orquestador", para: "todos", tipo: "resumen", texto: "5 observaciones, 3 graves. Interferencia entre gas y eléctrico en la logia: la canalización baja por el hall y deja libre el recorrido del gas.", ref: null },
  ],
  resumen: "5 observaciones, 3 graves.\n\nLo más urgente es la logia: no tiene ventilación para el calefón y la canalización eléctrica ocupa el recorrido del gas. Eléctrico propone bajarla por el hall.\n\nAdemás: la altura de cielo del estar (2,35 m) no cumple el mínimo de la ordenanza v2 (2,40 m).",
  tokens: 82400, max_tokens: 150000, creado_por: "ejemplo",
  iniciado_en: hora(0), vence_en: null, terminado_en: hora(195),
};
