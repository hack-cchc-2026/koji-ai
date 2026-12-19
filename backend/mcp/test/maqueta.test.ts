import { describe, expect, test } from "bun:test";
import type { EntidadPlano, PlanoExtraccion } from "../src/archivos";
import { armarMaqueta } from "../src/maqueta";

const plano = (entidades: EntidadPlano[], extra: Partial<PlanoExtraccion> = {}): PlanoExtraccion => ({
  tipo: "plano", formato: "dxf", version_cad: "AC1032", unidades: "m", limites: null, capas: [], conteo_por_tipo: {},
  textos: [], cotas: [], bloques: [], recintos: [], entidades, resumen_md: "", advertencias: [], ...extra,
});
const e = (h: string, capa: string, geo: EntidadPlano["geo"], b: EntidadPlano["b"], partes?: EntidadPlano["partes"]): EntidadPlano => ({
  h, t: "X", c: capa, g: "g", b, geo, ...(partes ? { partes } : {}),
});

describe("armarMaqueta", () => {
  test("centra en el dibujo y separa líneas de cuerpos cerrados por capa", () => {
    const m = armarMaqueta(plano([
      e("1", "MUROS", { k: "l", p: [1000, 2000, 1010, 2000] }, [1000, 2000, 1010, 2000]),
      e("2", "TUBERIA AP", { k: "p", p: [1000, 2000, 1010, 2000, 1010, 2010], cerrada: false }, [1000, 2000, 1010, 2010]),
      e("3", "MUROS", { k: "p", p: [1000, 2000, 1002, 2000, 1002, 2002, 1000, 2002], cerrada: true }, [1000, 2000, 1002, 2002]),
      e("4", "TEXTOS", { k: "t", p: [1000, 2000], s: "hola", h: 1 }, [1000, 2000, 1001, 2001]),
    ]));
    expect(m.centro).toEqual([1005, 2005]);
    expect(m.tamano).toBe(10);
    const muros = m.capas.find((c) => c.nombre === "MUROS")!;
    expect(muros.disciplina).toBe("estructura");
    expect(muros.lineas).toEqual([-5, -5, 5, -5]);
    expect(muros.cuerpos).toEqual([[-5, -5, -3, -5, -3, -3, -5, -3]]);
    const tuberia = m.capas.find((c) => c.nombre === "TUBERIA AP")!;
    expect(tuberia.disciplina).toBe("sanitaria");
    expect(tuberia.lineas).toEqual([-5, -5, 5, -5, 5, -5, 5, 5]);
    expect(m.capas.some((c) => c.nombre === "TEXTOS")).toBe(false);
  });

  test("la altura del muro es 2,4 m en las unidades del plano, acotada a su tamaño", () => {
    const altura = (largo: number, unidades: string) =>
      armarMaqueta(plano([e("1", "MUROS", { k: "l", p: [0, 0, largo, 0] }, [0, 0, largo, 0])], { unidades })).altura;
    expect(altura(30, "m")).toBeCloseTo(2.4);
    expect(altura(30_000, "mm")).toBeCloseTo(2400);
    expect(altura(925, "mm")).toBeCloseTo(74); // unidades mal declaradas: 8 % del dibujo
    expect(altura(40_000, "m")).toBeCloseTo(400); // un trazado de kilómetros: 1 % del dibujo
    expect(altura(100, "sin especificar")).toBeCloseTo(3);
  });

  test("no dibuja lo que quedó perdido lejos del resto", () => {
    const cerca = Array.from({ length: 100 }, (_, i) => e(`c${i}`, "MUROS", { k: "l", p: [i, 0, i + 1, 0] }, [i, 0, i + 1, 0]));
    const perdida = e("x", "MUROS", { k: "l", p: [1e6, 1e6, 1e6 + 1, 1e6] }, [1e6, 1e6, 1e6 + 1, 1e6]);
    const m = armarMaqueta(plano([...cerca, perdida]));
    expect(m.tamano).toBe(100);
    expect(m.omitidas).toBe(1);
    expect(m.capas[0].lineas).toHaveLength(400);
  });

  test("los bloques se dibujan con sus partes y los círculos como cuerpos", () => {
    const m = armarMaqueta(plano([
      e("1", "COLUMNAS", undefined, [0, 0, 1, 1], [{ k: "c", c: [0.5, 0.5], r: 0.5 }, { k: "l", p: [0, 0, 1, 1] }]),
    ]));
    const [capa] = m.capas;
    expect(capa.cuerpos).toHaveLength(1);
    expect(capa.cuerpos[0]).toHaveLength(64); // 32 tramos
    expect(capa.lineas).toEqual([-0.5, -0.5, 0.5, 0.5]);
  });

  test("con el tope lleno corta primero las instalaciones y lo informa", () => {
    const m = armarMaqueta(plano([
      e("1", "TUBERIA", { k: "l", p: [0, 0, 1, 0] }, [0, 0, 1, 0]),
      e("2", "MUROS", { k: "l", p: [0, 1, 1, 1] }, [0, 1, 1, 1]),
    ]), 4);
    expect(m.capas.map((c) => c.nombre)).toEqual(["MUROS"]);
    expect(m.omitidas).toBe(1);
  });

  test("trae los choques con su punto relativo al centro", () => {
    const rect = (h: string, capa: string, x: number) =>
      e(h, capa, { k: "p", p: [x, 0, x + 10, 0, x + 10, 10, x, 10], cerrada: true }, [x, 0, x + 10, 10]);
    const m = armarMaqueta(plano([rect("1", "MURO", 0), rect("2", "TUBERIA", 5)]));
    expect(m.choques).toHaveLength(1);
    expect(m.choques[0]).toMatchObject({ nivel: "grave", a: "MURO", b: "TUBERIA" });
    expect(m.choques[0].punto[0]).toBeGreaterThan(-2.5);
    expect(m.choques[0].punto[0]).toBeLessThan(2.5);
  });
});
