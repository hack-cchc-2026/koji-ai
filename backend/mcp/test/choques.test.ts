import { describe, expect, test } from "bun:test";
import type { EntidadPlano, Geo } from "../src/archivos";
import { detectarChoques, disciplinaDe, nivelDe } from "../src/choques";

let n = 0;
function entidad(geo: Geo, capa = "0"): EntidadPlano {
  const xs: number[] = [];
  const ys: number[] = [];
  if (geo.k === "c" || geo.k === "a") {
    xs.push(geo.c[0] - geo.r, geo.c[0] + geo.r);
    ys.push(geo.c[1] - geo.r, geo.c[1] + geo.r);
  } else if (geo.k !== "t") {
    for (let i = 0; i < geo.p.length; i += 2) {
      xs.push(geo.p[i]);
      ys.push(geo.p[i + 1]);
    }
  }
  const tipo = { l: "LINE", p: "LWPOLYLINE", c: "CIRCLE", a: "ARC", t: "TEXT" }[geo.k];
  return { h: `h${n++}`, t: tipo, c: capa, g: "g", b: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], geo };
}

const rectangulo = (x: number, y: number, ancho: number, alto: number, capa?: string) =>
  entidad({ k: "p", p: [x, y, x + ancho, y, x + ancho, y + alto, x, y + alto], cerrada: true }, capa);
const linea = (x0: number, y0: number, x1: number, y1: number, capa?: string) => entidad({ k: "l", p: [x0, y0, x1, y1] }, capa);
const choques = (entidades: EntidadPlano[]) => detectarChoques(entidades).choques;

describe("superposición de cuerpos", () => {
  test("áreas superpuestas chocan y se informa el área", () => {
    const [choque] = choques([rectangulo(0, 0, 10, 10), rectangulo(5, 5, 10, 10)]);
    expect(choque.regla).toBe("superposicion");
    expect(choque.area).toBeCloseTo(25);
    expect(choque.punto[0]).toBeCloseTo(7.5);
  });

  test("tocarse en el borde no es choque", () => {
    expect(choques([rectangulo(0, 0, 10, 10), rectangulo(10, 0, 10, 10)])).toEqual([]);
  });

  test("círculo contra rectángulo", () => {
    const [choque] = choques([rectangulo(0, 0, 10, 10), entidad({ k: "c", c: [10, 5], r: 2 })]);
    expect(choque.area).toBeCloseTo((Math.PI * 4) / 2, 1);
  });

  test("cuerpo cóncavo: entrar en la muesca de una U no es choque", () => {
    const u = entidad({ k: "p", p: [0, 0, 9, 0, 9, 9, 6, 9, 6, 3, 3, 3, 3, 9, 0, 9], cerrada: true });
    expect(choques([u, rectangulo(4, 4, 1, 1)])).toEqual([]);
    expect(choques([u, rectangulo(4, 2, 1, 2)])[0].area).toBeCloseTo(1);
  });

  test("líneas y polilíneas abiertas no son cuerpos", () => {
    expect(choques([rectangulo(0, 0, 10, 10), linea(-5, 5, 15, 5)])).toEqual([]);
  });
});

describe("bloques", () => {
  // Bloque ya expandido por la extracción: rectángulo de 2 × 2 con un círculo adentro y una línea.
  const bloque = (x: number, y: number, capa = "EQUIPOS"): EntidadPlano => ({
    h: `b${n++}`, t: "INSERT", c: capa, g: "g", b: [x, y, x + 2, y + 2],
    partes: [
      { k: "p", p: [x, y, x + 2, y, x + 2, y + 2, x, y + 2], cerrada: true },
      { k: "c", c: [x + 1, y + 1], r: 0.5 },
      { k: "l", p: [x, y, x + 2, y + 2] },
    ],
  });

  test("un bloque es un solo cuerpo: sus partes no chocan entre sí", () => {
    expect(choques([bloque(0, 0)])).toEqual([]);
  });

  test("el área de un bloque es la unión de sus partes cerradas", () => {
    const [choque] = choques([bloque(0, 0), rectangulo(1, 0, 5, 5)]);
    expect(choque.a.tipo).toBe("INSERT");
    expect(choque.area).toBeCloseTo(2);
  });

  test("un fierro que atraviesa una tubería dibujada como bloque choca", () => {
    expect(choques([bloque(0, 0, "TUBERIAS"), linea(1, -5, 1, 5, "FIERROS")])).toHaveLength(1);
  });
});

describe("fierro contra tubería", () => {
  test("un fierro que atraviesa una tubería choca", () => {
    const tuberia = rectangulo(0, 0, 10, 2, "TUBERIAS");
    const [choque] = choques([tuberia, linea(5, -5, 5, 5, "FIERROS")]);
    expect(choque.regla).toBe("fierro_tuberia");
    expect(choque.b.handle).toBe(tuberia.h);
  });

  test("tubería dibujada con una línea", () => {
    const [choque] = choques([linea(0, 0, 10, 0, "Cañeria"), linea(5, -5, 5, 5, "fierro")]);
    expect(choque.punto[0]).toBeCloseTo(5);
    expect(choque.punto[1]).toBeCloseTo(0);
  });

  test("un fierro puede cruzar otros cuerpos", () => {
    expect(choques([rectangulo(0, 0, 10, 10, "LOSA"), linea(5, -5, 5, 15, "FIERROS")])).toEqual([]);
  });

  test("llegar al borde de la tubería o correr por él no es choque", () => {
    const tuberia = rectangulo(0, 0, 10, 2, "TUBERIAS");
    expect(choques([tuberia, linea(5, -5, 5, 0, "FIERROS")])).toEqual([]);
    expect(choques([tuberia, linea(-2, 0, 12, 0, "FIERROS")])).toEqual([]);
  });

  test("un fierro completamente dentro de la tubería choca", () => {
    expect(choques([rectangulo(0, 0, 10, 2, "TUBERIAS"), linea(2, 1, 8, 1, "FIERROS")])).toHaveLength(1);
  });

  test("las capas se pueden cambiar", () => {
    const entidades = [rectangulo(0, 0, 10, 2, "AGUA"), linea(5, -5, 5, 5, "ACERO")];
    expect(detectarChoques(entidades).choques).toEqual([]);
    expect(detectarChoques(entidades, "acero", "agua").choques).toHaveLength(1);
  });
});

describe("niveles", () => {
  test("la disciplina sale del nombre de la capa", () => {
    expect(disciplinaDe("TUBERIA-GAS")).toBe("gas");
    expect(disciplinaDe("Gasfiteria")).toBe("sanitaria");
    expect(disciplinaDe("I-Cañerías AP")).toBe("sanitaria");
    expect(disciplinaDe("DUCTO-CLIMA")).toBe("clima");
    expect(disciplinaDe("E-Bandejas")).toBe("electrica");
    expect(disciplinaDe("MUROS")).toBe("estructura");
    expect(disciplinaDe("Tabiques")).toBe("arquitectura");
    expect(disciplinaDe("Capa1")).toBe("otra");
  });

  test("matriz de niveles", () => {
    expect(nivelDe("fierro_tuberia", "estructura", "sanitaria")).toBe("grave");
    expect(nivelDe("superposicion", "estructura", "electrica")).toBe("grave");
    expect(nivelDe("superposicion", "sanitaria", "electrica")).toBe("medio");
    expect(nivelDe("superposicion", "sanitaria", "sanitaria")).toBe("medio");
    expect(nivelDe("superposicion", "estructura", "estructura")).toBe("medio");
    expect(nivelDe("superposicion", "arquitectura", "gas")).toBe("agudo");
    expect(nivelDe("superposicion", "otra", "estructura")).toBe("agudo");
    expect(nivelDe("tuberia_muro", "sanitaria", "estructura")).toBe("grave");
    expect(nivelDe("tuberia_muro", "sanitaria", "arquitectura")).toBe("medio");
  });

  test("cada choque lleva el nivel de sus disciplinas", () => {
    const [choque] = choques([rectangulo(0, 0, 10, 10, "MUROS"), rectangulo(5, 5, 10, 1, "TUBERIAS")]);
    expect(choque.nivel).toBe("grave");
    expect(choque.a.disciplina).toBe("estructura");
  });
});

describe("grupos", () => {
  const grupos = (entidades: EntidadPlano[]) => detectarChoques(entidades).grupos;
  // Cañería de tres tramos encadenados (x de 0 a 12) que atraviesa un muro (x de 3 a 9).
  const canieria = [rectangulo(0, 4, 4, 1, "TUBERIAS"), rectangulo(4, 4, 4, 1, "TUBERIAS"), rectangulo(8, 4, 4, 1, "TUBERIAS")];

  test("los tramos encadenados de una cañería que cruzan un muro son un solo evento", () => {
    const muro = rectangulo(3, 0, 6, 10, "MUROS");
    const [grupo, ...otros] = grupos([...canieria, muro]);
    expect(otros).toEqual([]);
    expect(grupo.choques).toBe(3);
    expect(grupo.area).toBeCloseTo(6);
    expect(grupo.nivel).toBe("grave");
    const lados = [grupo.a, grupo.b].sort((x, y) => x.capa.localeCompare(y.capa));
    expect(lados[0]).toMatchObject({ capa: "MUROS", elementos: 1, handles: [muro.h] });
    expect(lados[1]).toMatchObject({ capa: "TUBERIAS", elementos: 3 });
  });

  test("la misma cañería contra dos muros separados son dos eventos", () => {
    const r = grupos([...canieria, rectangulo(1, 0, 1, 10, "MUROS"), rectangulo(10, 0, 1, 10, "MUROS")]);
    expect(r.map((g) => g.choques)).toEqual([1, 1]);
  });

  test("piezas que no se tocan no se agrupan", () => {
    const separados = [rectangulo(0, 4, 3, 1, "TUBERIAS"), rectangulo(5, 4, 3, 1, "TUBERIAS")];
    expect(grupos([...separados, rectangulo(2, 0, 4, 10, "MUROS")])).toHaveLength(2);
  });

  test("los grupos vienen del más grave al más leve", () => {
    const r = grupos([
      rectangulo(0, 0, 10, 10, "TABIQUES"), rectangulo(5, 0, 10, 10, "0"),
      rectangulo(100, 0, 10, 10, "MUROS"), rectangulo(105, 0, 1, 1, "TUBERIAS"),
      rectangulo(200, 0, 10, 10, "TUBERIAS"), rectangulo(205, 0, 1, 1, "ELECTRICIDAD"),
    ]);
    expect(r.map((g) => g.nivel)).toEqual(["grave", "medio", "agudo"]);
  });
});

describe("tubería contra muro", () => {
  const detectar = (entidades: EntidadPlano[]) => detectarChoques(entidades);
  // Muro HA de 0,2 de espesor entre x=10 y x=10,2.
  const muro = () => rectangulo(10, 0, 0.2, 5, "MUROS-HA");

  test("una tubería de línea que cruza un muro cerrado es un solo choque grave entre sus caras", () => {
    const m = muro();
    const tubo = linea(9, 2, 11, 2, "ALCANTARILLADO-TUBERIA");
    const r = detectar([m, tubo]);
    expect(r.choques).toHaveLength(1);
    expect(r.grupos).toHaveLength(1);
    const [g] = r.grupos;
    expect(g).toMatchObject({ regla: "tuberia_muro", nivel: "grave", choques: 1 });
    expect(g.a.handles).toEqual([tubo.h]);
    expect(g.b.handles).toEqual([m.h]);
    expect(g.punto[0]).toBeCloseTo(10.1);
    expect(g.punto[1]).toBeCloseTo(2);
    expect(g.pasada).toBeUndefined();
    expect(r.muros).toBe(1);
  });

  test("un muro de dos líneas sueltas: las dos caras son un solo evento", () => {
    const caras = [linea(10, 0, 10, 5, "MUROS"), linea(10.2, 0, 10.2, 5, "MUROS")];
    const [g, ...otros] = detectar([...caras, linea(9, 2, 11, 2, "TUBERIAS")]).grupos;
    expect(otros).toEqual([]);
    expect(g).toMatchObject({ regla: "tuberia_muro", nivel: "grave", choques: 2 });
    expect(g.b.elementos).toBe(2);
    expect(g.punto[0]).toBeCloseTo(10.1);
  });

  test("dos muros separados que cruza la misma tubería son dos eventos", () => {
    const r = detectar([muro(), rectangulo(13, 0, 0.2, 5, "MUROS-HA"), linea(9, 2, 14, 2, "TUBERIAS")]);
    expect(r.grupos.map((g) => g.punto[0].toFixed(1))).toEqual(["10.1", "13.1"]);
  });

  test("pasar por el vano de una puerta no es choque", () => {
    // Muro con vano entre y=2 e y=3: dos paños.
    const panos = [rectangulo(10, 0, 0.2, 2, "MUROS-HA"), rectangulo(10, 3, 0.2, 2, "MUROS-HA")];
    expect(detectar([...panos, linea(9, 2.5, 11, 2.5, "TUBERIAS")]).choques).toEqual([]);
  });

  test("el cruce por una pasada dibujada es agudo, lleva la pasada y la pasada no choca con el muro", () => {
    const pasada = entidad({ k: "c", c: [10.1, 2], r: 0.08 }, "PASADAS");
    const r = detectar([muro(), pasada, linea(9, 2, 11, 2, "TUBERIAS")]);
    expect(r.choques).toHaveLength(1);
    const [g] = r.grupos;
    expect(g).toMatchObject({ regla: "tuberia_muro", nivel: "agudo", pasada: { handle: pasada.h, capa: "PASADAS" } });
    expect(r.choques.some((c) => c.regla === "superposicion")).toBe(false);
  });

  test("una pasada lejos del cruce no lo cubre", () => {
    const r = detectar([muro(), entidad({ k: "c", c: [10.1, 4], r: 0.08 }, "PASADAS"), linea(9, 2, 11, 2, "TUBERIAS")]);
    expect(r.grupos[0]).toMatchObject({ nivel: "grave" });
    expect(r.grupos[0].pasada).toBeUndefined();
  });

  test("contra un tabique es medio", () => {
    const [g] = detectar([rectangulo(10, 0, 0.1, 5, "TABIQUES"), linea(9, 2, 11, 2, "TUBERIAS")]).grupos;
    expect(g).toMatchObject({ regla: "tuberia_muro", nivel: "medio" });
  });

  test("cámaras, artefactos y textos de la red no son tubos", () => {
    const red = [linea(9, 2, 11, 2, "ALCANTARILLADO-TUBERIA-CAMARAS"), linea(9, 3, 11, 3, "TUBERIA-ARTEFACTOS")];
    expect(detectar([muro(), ...red]).choques).toEqual([]);
  });

  test("llegar a la cara del muro no es choque", () => {
    expect(detectar([muro(), linea(9, 2, 10, 2, "TUBERIAS")]).choques).toEqual([]);
  });

  test("una tubería que termina dentro del muro choca en la cara que cruza", () => {
    const [c] = detectar([muro(), linea(9, 2, 10.1, 2, "TUBERIAS")]).choques;
    expect(c.regla).toBe("tuberia_muro");
    expect(c.punto[0]).toBeCloseTo(10);
  });
});
