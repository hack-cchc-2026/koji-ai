import { describe, expect, it } from "vitest";
import { LIMITES } from "../src/config";
import { capasDeRol, planoDeRevision, planoParaRol } from "../src/expediente";
import { plano } from "./fixtures";

describe("capasDeRol", () => {
  it("sin lectura de IA, por el nombre de la capa", () => {
    expect([...capasDeRol(plano, "electrico")]).toEqual(["E-ENCHUFES"]);
    expect([...capasDeRol(plano, "gas")]).toEqual(["GAS-RED"]);
    expect([...capasDeRol(plano, "sanitario")]).toEqual(["SAN-AP"]);
  });
  it("con lectura de IA, manda la clasificación de la IA", () => {
    const x = { ...plano, ia: { modelo: "m", resumen: "r", recintos: [], alertas: [], capas: [{ capa: "A-MUROS", disciplina: "electrico" as const, descripcion: "" }] } };
    expect([...capasDeRol(x, "electrico")]).toEqual(["A-MUROS"]);
  });
});

describe("planoParaRol", () => {
  it("incluye recintos en m² y solo los textos de su disciplina", () => {
    const md = planoParaRol(plano, "electrico");
    expect(md).toContain("COCINA: 6.00 m²");
    expect(md).toContain('"E1 16A"');
    expect(md).toContain("ENCHUFE_DOBLE: 3");
    expect(planoParaRol(plano, "gas")).not.toContain("E1 16A");
  });
});

it("planoDeRevision: la evidencia larga achica los resúmenes y el total no pasa de max_plano_md", () => {
  const p = { nombre: "A.dxf", x: plano };
  const corta = planoDeRevision([p, p], "C1 · a × b en 1.0000, 1.0000 · X × Y · SIN PASADA a menos de 1 m", "sanitario");
  const larga = planoDeRevision([p, p], "x".repeat(LIMITES.max_evidencia), "sanitario");
  expect(larga.length).toBeLessThanOrEqual(LIMITES.max_plano_md + 300);
  expect(corta.length).toBeLessThanOrEqual(2 * LIMITES.max_resumen_plano + 400);
});
