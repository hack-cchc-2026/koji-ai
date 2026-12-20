import { expect, it } from "bun:test";
import { disciplinaIfc } from "../src/lib/planos-ifc";

it("reconoce abreviaturas CAD separadas por guiones bajos, puntos y números", () => {
  expect(["ARQ", "EST", "AGUA", "ALC"].map(codigo => disciplinaIfc("Obra_42_" + codigo + ".dxf")))
    .toEqual(["arquitectura", "estructura", "agua", "alcantarillado"]);
  expect(disciplinaIfc("Edificio-EST02.dwg")).toBe("estructura");
  expect(disciplinaIfc("Red de desagüe")).toBe("alcantarillado");
});

it("evita seleccionar archivos ambiguos y coincidencias parciales", () => {
  expect(disciplinaIfc("ARQ_EST.dxf")).toBeUndefined();
  expect(disciplinaIfc("Parque_Estacionamiento.dwg")).toBeUndefined();
});
