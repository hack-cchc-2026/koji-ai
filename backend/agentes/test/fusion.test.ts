import { describe, expect, it } from "vitest";
import { quedaPresupuesto } from "../src/agentes/prompts";
import { claveDe, FALTANTES, fusionar, type Cruce } from "../src/fusion";
import type { Observacion, Rol } from "../src/tipos";

// Cruces y observaciones tomados de la corrida rev-6ffc49f0 (demo de interferencias, en metros).
const cruces: Cruce[] = [
  { id: "C1", x: 9.2, y: 8 },
  { id: "C2", x: 10, y: 1.6 },
];

type Nueva = Omit<Observacion, "id">;
const obs = (rol: Rol, ronda: number, severidad: Observacion["severidad"], titulo: string, x: number | null = null, y: number | null = null, detalle = "Detalle."): Nueva => ({
  rol, ronda, titulo, detalle, severidad, norma: null, ubicacion: x == null ? null : { recinto: null, x, y }, respuestas: [],
});

const contador = (prefijo: string, desde = 0) => () => `${prefijo}-${++desde}`;

describe("claveDe", () => {
  it("reconoce el cruce por su id, por el texto o por la ubicación", () => {
    expect(claveDe(obs("sanitario", 1, "alta", "C1: ALCANTARILLADO-TUBERIA × MUROS-HA sin pasada (PVC Ø110) en 9.20, 8.00", 9.2, 8), cruces, 1)).toBe("C1");
    expect(claveDe(obs("arquitecto", 2, "alta", "Cruce C1 sin pasada en el plano de arquitectura"), cruces, 1)).toBe("C1");
    expect(claveDe(obs("sanitario", 1, "alta", "Cruce de alcantarillado por muro de hormigón armado sin pasada", 9.2, 8), cruces, 1)).toBe("C1");
    // El texto de la pasada está a 0,92 m del cruce C2.
    expect(claveDe(obs("sanitario", 1, "baja", "Pasada Ø160 prevista: falta lámina EST-02 y material de la camisa", 10.65, 0.95), cruces, 1)).toBe("C2");
  });

  it("la falta de información tiene su clave, y lo que no es cruce ni falta queda sin clave", () => {
    for (const t of [
      "Falta información de agua potable, ventilaciones y recintos húmedos",
      "Comprobación normativa y coordinación pendientes por falta de OGUC y de planos de otras especialidades",
      "Información faltante: agua potable, ventilaciones sanitarias, EST-02 y niveles de patio",
    ])
      expect(claveDe(obs("arquitecto", 1, "baja", t), cruces, 1)).toBe(FALTANTES);
    // Las cámaras están a más de 1 m de los cruces; "C.I. N°1" no es el cruce C1.
    expect(claveDe(obs("sanitario", 1, "baja", "Cámaras de inspección: verificar accesibilidad", 11.6, 3.9, "C.I. N°1 en 11.60,9.15"), cruces, 1)).toBeNull();
    expect(claveDe(obs("arquitecto", 1, "baja", "Vanos y alturas sin acotar en la información entregada"), cruces, 1)).toBeNull();
  });

  it("sin unidades conocidas no compara distancias", () => {
    expect(claveDe(obs("sanitario", 1, "alta", "Cruce sin pasada", 9.2, 8), cruces, null)).toBeNull();
  });
});

describe("fusionar", () => {
  it("la corrida rev-6ffc49f0 queda con una observación por cruce y una de faltantes", () => {
    const san1 = [
      obs("sanitario", 1, "alta", "Cruce de alcantarillado por muro de hormigón armado sin pasada: definir antes de hormigonar", 9.2, 8),
      obs("sanitario", 1, "baja", "Pasada Ø160 prevista: falta lámina EST-02 y material de la camisa", 10.65, 0.95),
      obs("sanitario", 1, "baja", "Cámaras de inspección: verificar accesibilidad y condición exterior", 11.6, 3.9),
      obs("sanitario", 1, "baja", "Falta información de agua potable, ventilaciones y recintos húmedos", 8.25, 6.5),
      obs("sanitario", 1, "alta", "C1: ALCANTARILLADO-TUBERIA × MUROS-HA sin pasada (PVC Ø110) en 9.20, 8.00", 9.2, 8),
      obs("sanitario", 1, "baja", "C2: ALCANTARILLADO-TUBERIA × MUROS-HA pasada prevista a verificar (PVC Ø50) en 10.00, 1.60", 10, 1.6),
    ];
    const r1 = fusionar([], san1, cruces, 1, contador("san"));
    // Los cruces anclan primero; la observación libre sobre C1 y la de la pasada pasan a respuestas.
    expect(r1.agregadas.map((o) => o.titulo.slice(0, 3))).toEqual(["C1:", "C2:", "Cám", "Fal"]);
    expect(r1.fundidas.map((f) => f.en)).toEqual(["san-1", "san-2"]);

    const arq1 = [
      obs("arquitecto", 1, "media", "Cámaras de inspección sin cota de tapa ni acreditación de accesibilidad", 11.2, 3.95),
      obs("arquitecto", 1, "baja", "Comprobación normativa y coordinación pendientes por falta de OGUC y de planos de otras especialidades"),
      obs("arquitecto", 1, "alta", "C1: ALCANTARILLADO-TUBERIA × MUROS-HA sin pasada (PVC Ø110) en 9.20, 8.00", 9.2, 8),
      obs("arquitecto", 1, "baja", "C2: ALCANTARILLADO-TUBERIA × MUROS-HA pasada prevista a verificar (PVC Ø50) en 10.00, 1.60", 10, 1.6),
    ];
    const r2 = fusionar(r1.observaciones, arq1, cruces, 1, contador("arq"));
    expect(r2.agregadas.map((o) => o.titulo.slice(0, 3))).toEqual(["Cám"]);
    expect(r2.fundidas.map((f) => [f.en, f.respuesta.rol, f.respuesta.postura])).toEqual([
      ["san-1", "arquitecto", "de_acuerdo"],
      ["san-2", "arquitecto", "de_acuerdo"],
      ["san-4", "arquitecto", "de_acuerdo"],
    ]);

    const ronda2 = [
      obs("arquitecto", 2, "alta", "Cruce C1 sin pasada en el plano de arquitectura (pilar/muro HA en 9.20, 8.00)", 9.2, 8),
      obs("sanitario", 2, "media", "C2: pasada Ø160 prevista sin material declarado y referida a lámina EST-02 ausente", 10, 1.6),
      obs("sanitario", 2, "baja", "Información faltante: agua potable, ventilaciones sanitarias, EST-02 y niveles de patio"),
      obs("sanitario", 2, "baja", "Pasadas sanitarias en tabiques y losas no representadas"),
    ];
    const r3 = fusionar(r2.observaciones, ronda2, cruces, 1, contador("x"));
    expect(r3.agregadas.map((o) => o.titulo)).toEqual(["Pasadas sanitarias en tabiques y losas no representadas"]);

    const final = r3.observaciones;
    expect(final.filter((o) => claveDe(o, cruces, 1) === "C1")).toHaveLength(1);
    expect(final.filter((o) => o.severidad === "alta")).toHaveLength(1);
    // La severidad del cruce la dictan los datos: la propuesta "media" para C2 queda como objeción.
    const c2 = final.find((o) => o.id === "san-2")!;
    expect(c2.severidad).toBe("baja");
    expect(c2.respuestas.at(-1)).toMatchObject({ rol: "sanitario", postura: "objeta" });
    expect(c2.respuestas.at(-1)!.texto).toMatch(/^Propone severidad media/);
    expect(final).toHaveLength(6);
  });

  it("una observación libre sobre un cruce sin ancla todavía queda como está", () => {
    const r = fusionar([], [obs("gas", 1, "media", "El cruce C1 no afecta la red de gas")], cruces, 1, contador("gas"));
    expect(r.agregadas).toHaveLength(1);
    // Llega después la del código: ancla ella, y la libre no se toca.
    const r2 = fusionar(r.observaciones, [obs("sanitario", 1, "alta", "C1: … sin pasada en 9.20, 8.00", 9.2, 8)], cruces, 1, contador("san"));
    expect(r2.agregadas).toHaveLength(1);
    expect(r2.observaciones).toHaveLength(2);
  });

  it("no cambia las observaciones previas que recibe", () => {
    const previa: Observacion = { ...obs("sanitario", 1, "alta", "C1: x", 9.2, 8), id: "san-1" };
    fusionar([previa], [obs("arquitecto", 1, "alta", "C1: x", 9.2, 8)], cruces, 1, contador("arq"));
    expect(previa.respuestas).toEqual([]);
  });
});

describe("quedaPresupuesto", () => {
  it("no empieza una ronda que pasaría el tope con una llamada promedio", () => {
    expect(quedaPresupuesto(0, 0, 35_000)).toBe(true);
    expect(quedaPresupuesto(20_000, 2, 35_000)).toBe(true); // 20k + 10k
    expect(quedaPresupuesto(33_000, 2, 35_000)).toBe(false); // 33k + 16,5k: es lo que pasó con el sanitario
    expect(quedaPresupuesto(35_000, 3, 35_000)).toBe(false);
  });
});
