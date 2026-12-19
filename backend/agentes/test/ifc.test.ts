import { describe, expect, it } from "vitest";
import { generarIfc, guidIfc, texto } from "../src/ifc";
import { obs, plano, revision } from "./fixtures";

describe("guidIfc", () => {
  it("22 caracteres del alfabeto IFC, determinista y distinto por semilla", () => {
    const a = guidIfc("x");
    expect(a).toMatch(/^[0-3][0-9A-Za-z_$]{21}$/);
    expect(guidIfc("x")).toBe(a);
    expect(guidIfc("y")).not.toBe(a);
  });
});

describe("texto", () => {
  it("escapa comillas, barras y lo no ASCII", () => {
    expect(texto("Baño 'A'\\")).toBe("'Ba\\X2\\00F1\\X0\\o ''A''\\\\'");
    expect(texto(null)).toBe("$");
  });
});

describe("generarIfc", () => {
  const ifc = generarIfc(
    revision([
      obs({ id: "ele-1", rol: "electrico", titulo: "Enchufe sin diferencial", ubicacion: { recinto: "BAÑO", x: null, y: null } }),
      obs({ id: "gas-1", rol: "gas", ubicacion: { recinto: null, x: 2000, y: 1500 }, respuestas: [{ rol: "electrico", postura: "interferencia", texto: "A 20 cm del enchufe" }] }),
    ]),
    plano,
    "Proyecto demo",
  );

  it("es STEP IFC4 con numeración consecutiva", () => {
    expect(ifc.startsWith("ISO-10303-21;")).toBe(true);
    expect(ifc).toContain("FILE_SCHEMA(('IFC4'));");
    const ids = [...ifc.matchAll(/^#(\d+)=/gm)].map((m) => Number(m[1]));
    expect(ids).toEqual(ids.map((_, i) => i + 1));
  });

  it("todas las referencias apuntan a entidades que existen", () => {
    const n = [...ifc.matchAll(/^#(\d+)=/gm)].length;
    for (const m of ifc.matchAll(/#(\d+)(?!=)/g)) expect(Number(m[1])).toBeLessThanOrEqual(n);
  });

  it("un IfcSpace con geometría por recinto, en metros desde la esquina del plano", () => {
    expect(ifc.match(/IFCSPACE\(/g)).toHaveLength(2);
    expect(ifc.match(/IFCEXTRUDEDAREASOLID\(/g)).toHaveLength(2);
    expect(ifc).toContain("IFCCARTESIANPOINT((3.,2.))"); // (4000,3000) mm - (1000,1000)
    expect(ifc).toContain("IFCAREAMEASURE(6.)");
  });

  it("una IfcAnnotation por observación con su Pset y un grupo por disciplina", () => {
    expect(ifc.match(/IFCANNOTATION\(/g)).toHaveLength(2);
    expect(ifc.match(/'Koji_Observacion'/g)).toHaveLength(2);
    expect(ifc).toContain("Observaciones Especialista el\\X2\\00E9\\X0\\ctrico");
    expect(ifc).toContain("A 20 cm del enchufe");
    // ele-1 va al centro del BAÑO: (5000,2000) mm → (4,1) m, a 2,5 m de altura
    expect(ifc).toContain("IFCCARTESIANPOINT((4.,1.,2.5))");
  });
});
