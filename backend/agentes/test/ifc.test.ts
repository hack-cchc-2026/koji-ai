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
  const electrico = { ...revision([obs({ id: "e1", rol: "electrico" })]), plano: "ELECTRICO Canalizacion Dpto.dwg" };
  function exportar(capa: string, etiqueta: string | null, unidades = "mm") {
    return generarIfc(electrico, {
      ...plano, unidades,
      recintos: [{ ...plano.recintos[0], capa, etiqueta }],
      entidades: [{ ...plano.entidades[0], c: capa }],
    }, "Prueba");
  }

  it.each(["ENCHUFE DOBLE 10/16A SINTHESI S17", "REQUIEREN CERTIFICACION PARA SU USO,"])(
    "descarta la nota de Revit %s incluso en capa de recintos", (nota) => {
      expect(exportar("A-RECINTOS", nota)).not.toContain("IFCSPACE(");
    });

  it.each(["0", "COTAS", "Simbología", "VIÑETA", "FORMATO", "CAJETÍN", "LEYENDA", "E-ENCHUFES"])(
    "no interpreta la capa %s como habitación de planta eléctrica", (capa) => {
      expect(exportar(capa, "COCINA")).not.toContain("IFCSPACE(");
    });

  it("conserva los trazos eléctricos y las observaciones sin fabricar habitaciones ni ductos", () => {
    const s = exportar("01.- Canalizacion Deptos", null);
    expect(s).not.toContain("IFCSPACE(");
    expect(s).not.toContain("IFCCABLECARRIERSEGMENT(");
    expect(s).toContain("'Annotation','Curve3D'");
    expect(s).toContain("IfcCableCarrierSegment");
    expect(s).toContain("Koji_Observacion");
    expect(s).toContain("'CandidatosOmitidos',$,IFCINTEGER(1)");
    expect(exportar("Simbología Enchufes", null)).not.toContain("Curve3D");
  });

  it("no supone metros ni exporta recintos de área diminuta o sin contorno", () => {
    expect(() => exportar("A-RECINTOS", null, "sin unidad")).toThrow(/unidades/);
    expect(exportar("A-RECINTOS", null, " MM ")).toContain("IFCAREAMEASURE(6.)");
    const diminuto = { ...plano.recintos[0], area: 0.005, centro: [0.025, 0.05] as [number, number] };
    expect(generarIfc(electrico, { ...plano, recintos: [diminuto],
      entidades: [{ ...plano.entidades[0], geo: { k: "p", cerrada: true, p: [0,0,0.05,0,0.05,0.1,0,0.1] } }],
    }, "Prueba")).not.toContain("IFCSPACE(");
    expect(generarIfc(electrico, { ...plano, entidades: [] }, "Prueba")).not.toContain("IFCSPACE(");
  });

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

describe("generarIfc: muros e instalaciones", () => {
  const conMuro = {
    ...plano,
    entidades: [
      ...plano.entidades,
      // Muro de 4 m × 0,2 m en capa de estructura, repetido en arquitectura: se exporta una vez.
      { h: "m1", t: "LWPOLYLINE", c: "E-MURO", geo: { k: "p" as const, p: [1000, 3000, 5000, 3000, 5000, 3200, 1000, 3200], cerrada: true } },
      { h: "m2", t: "LWPOLYLINE", c: "A-MURO-HA", geo: { k: "p" as const, p: [1000, 3000, 5000, 3000, 5000, 3200, 1000, 3200], cerrada: true } },
      // Cañería que cruza el muro y un circuito eléctrico.
      { h: "s1", t: "LWPOLYLINE", c: "S-AP-FRIA", geo: { k: "p" as const, p: [3000, 2500, 3000, 3800], cerrada: false } },
      { h: "e1", t: "LINE", c: "EL-CIRC", geo: { k: "l" as const, p: [1500, 1500, 2500, 1500] as [number, number, number, number] } },
    ],
  };
  const ifc = generarIfc(revision([obs({ id: "s1", rol: "sanitario" })]), conMuro, "Prueba");

  it("exporta el muro de estructura una sola vez, como IfcWall extruido", () => {
    expect(ifc.match(/IFCWALL\(/g)).toHaveLength(1);
    expect(ifc).toContain("'Koji_Muro'");
  });

  it("no toma como muro un recinto dibujado en capa de muros", () => {
    expect(ifc.match(/IFCSPACE\(/g)).toHaveLength(2);
  });

  it("exporta cañería y circuito a su cota de referencia", () => {
    expect(ifc).toContain("IFCCARTESIANPOINT((2.,1.5,0.3))");
    expect(ifc).toContain("IFCCARTESIANPOINT((0.5,0.5,2.3))");
    expect(ifc).toContain("'S-AP-FRIA'");
  });
});
