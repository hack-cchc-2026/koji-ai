// Lectura del IFC de una revisión para el visor (src/lib/ifc.ts).
// El fixture lo genera backend/agentes/src/ifc.ts con test/fixtures.ts de ese paquete: Cocina 3x2 m,
// Baño 2x2 m, una canalización eléctrica y dos observaciones (ele-1 en el Baño, gas-1 en la Cocina).
// Corre con `bun test`.

import { beforeAll, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { IfcAPI } from "web-ifc";

import { leerModelo, type ModeloIfc } from "../src/lib/ifc";

const leer = (ruta: string) => new Uint8Array(readFileSync(new URL(ruta, import.meta.url)));

describe("leerModelo", () => {
  let m: ModeloIfc;
  beforeAll(async () => {
    const api = new IfcAPI();
    await api.Init();
    m = leerModelo(api, leer("./fixtures/revision.ifc"));
  });

  it("un sólido por recinto, con su transformación", () => {
    expect(m.recintos).toHaveLength(2);
    for (const r of m.recintos) {
      expect(r.posiciones.length % 3).toBe(0);
      expect(r.indices.length).toBeGreaterThan(0);
      expect(r.matriz).toHaveLength(16);
    }
  });

  it("los trazos CAD en metros, con Y hacia arriba", () => {
    expect(m.trazos).toEqual([
      [
        [0.5, 0, -0.5],
        [2.5, 0, -0.5],
        [2.5, 0, -1.5],
      ],
    ]);
  });

  it("un pin por observación en el centro de su recinto, a la altura del piso", () => {
    expect(m.pines.get("ele-1")).toEqual([4, 2.5, -1]);
    expect(m.pines.get("gas-1")).toEqual([1.5, 2.5, -1]);
  });
});

it("public/web-ifc/web-ifc.wasm es el de la versión instalada de web-ifc", () => {
  const hash = (ruta: string) => createHash("sha256").update(leer(ruta)).digest("hex");
  expect(hash("../public/web-ifc/web-ifc.wasm")).toBe(hash("../node_modules/web-ifc/web-ifc.wasm"));
});
