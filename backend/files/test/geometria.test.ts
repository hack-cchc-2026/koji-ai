import { describe, expect, it } from "vitest";
import { areaConSigno, cajaDeArco, centroide, huella, perimetro, puntoEnPoligono, type Punto } from "../src/geometria";

const cuadrado: Punto[] = [[0, 0], [4, 0], [4, 3], [0, 3]];

describe("área (shoelace) y perímetro", () => {
  it("rectángulo de 4 × 3", () => {
    expect(areaConSigno(cuadrado)).toBe(12);
    expect(areaConSigno([...cuadrado].reverse())).toBe(-12);
    expect(perimetro(cuadrado)).toBe(14);
    expect(perimetro(cuadrado, false)).toBe(11);
  });
  it("polígono en L", () => {
    const l: Punto[] = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 5], [0, 5]];
    expect(Math.abs(areaConSigno(l))).toBe(6 * 2 + 2 * 3);
  });
  it("centroide del rectángulo y de un polígono degenerado", () => {
    expect(centroide(cuadrado)).toEqual([2, 1.5]);
    expect(centroide([[0, 0], [2, 0], [4, 0]])).toEqual([2, 0]);
  });
});

describe("punto en polígono", () => {
  const l: Punto[] = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 5], [0, 5]];
  it("dentro y fuera de una L (la parte cóncava queda fuera)", () => {
    expect(puntoEnPoligono([1, 1], l)).toBe(true);
    expect(puntoEnPoligono([1, 4], l)).toBe(true);
    expect(puntoEnPoligono([4, 4], l)).toBe(false);
    expect(puntoEnPoligono([7, 1], l)).toBe(false);
  });
});

describe("caja de arco", () => {
  it("cuarto de círculo de 0 a 90°", () => {
    const [x0, y0, x1, y1] = cajaDeArco(0, 0, 1, 0, Math.PI / 2);
    expect([x0, y0, x1, y1].map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([0, 0, 1, 1]);
  });
  it("arco que cruza 0° (de 270° a 90°)", () => {
    const [x0, y0, x1, y1] = cajaDeArco(0, 0, 2, (3 * Math.PI) / 2, Math.PI / 2);
    expect([x0, y0, x1, y1].map((v) => Math.round(v * 1e9) / 1e9 + 0)).toEqual([0, -2, 2, 2]);
  });
});

describe("huella", () => {
  it("es estable y distingue textos", () => {
    expect(huella("abc")).toBe(huella("abc"));
    expect(huella("abc")).not.toBe(huella("abd"));
    expect(huella("abc")).toMatch(/^[0-9a-f]{16}$/);
  });
});
