// Lógica pura del lienzo y de la lectura de planos (src/lib/cad.ts). Corre con `bun test`.

import { describe, expect, it } from "bun:test";

import { articuloCitado, disciplinaPorNombre, pareceFierro, recto } from "../src/lib/cad";

describe("recto (medir con Shift)", () => {
  it("lleva el punto a la horizontal cuando domina el avance en x", () => {
    expect(recto([0, 0], [10, 3])).toEqual([10, 0]);
  });
  it("lleva el punto a la vertical cuando domina el avance en y", () => {
    expect(recto([2, 2], [3, -8])).toEqual([2, -8]);
  });
});

describe("disciplinaPorNombre", () => {
  it("«Vigas» no es gas", () => {
    expect(disciplinaPorNombre("Ref-Txt-Vigas")).toBe("estructura");
    expect(disciplinaPorNombre("Est-Vigas1-P5")).toBe("estructura");
  });
  it("reconoce gas como palabra", () => {
    expect(disciplinaPorNombre("GAS-Red")).toBe("gas");
    expect(disciplinaPorNombre("inst gas")).toBe("gas");
  });
  it("instalaciones y arquitectura", () => {
    expect(disciplinaPorNombre("E-Iluminacion")).toBe("electrico");
    expect(disciplinaPorNombre("Alcantarillado")).toBe("sanitario");
    expect(disciplinaPorNombre("Elevaciones")).toBe("arquitecto");
    expect(disciplinaPorNombre("Defpoints")).toBe("otra");
  });
});

describe("articuloCitado", () => {
  it("saca el número de artículo de la cita", () => {
    expect(articuloCitado("Ordenanza Los Aromos v2, art. 4.1.2")).toBe("4.1.2");
    expect(articuloCitado("OGUC Artículo 4.1.5")).toBe("4.1.5");
  });
  it("sin artículo, nada", () => {
    expect(articuloCitado("RIDAA")).toBeUndefined();
  });
});

describe("pareceFierro", () => {
  it("las etiquetas de armadura no son recintos", () => {
    expect(pareceFierro("2Ø12 L=508")).toBe(true);
    expect(pareceFierro("24Es Ø8@10 L=82")).toBe(true);
    expect(pareceFierro("Estar-comedor")).toBe(false);
    expect(pareceFierro(null)).toBe(false);
  });
});
