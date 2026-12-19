import { expect, it } from "bun:test";
import { clasificar, revisar } from "../src/lib/clasificar-3d";
import { detectar, type Pieza } from "../src/lib/solapes-3d";

const muro: Pieza = {
  guid: "m",
  doc: { id: "a", rol: "arquitectura", nombre: "otra planta" },
  h: "001",
  criterio: "",
  capa: "panel",
  color: "arquitectura",
  clase: "IFCWALL",
  nivel: 0,
  base: 0,
  x: 0,
  y: 0,
  u: 4,
  v: 0,
  z: 0,
  alto: 3,
  ancho: 0.2,
};
function tramo(guid: string, x: number, y: number, u: number, v: number, z = 1): Pieza {
  return {
    ...muro,
    guid,
    clase: "IFCPIPESEGMENT",
    color: "fria",
    x,
    y,
    u,
    v,
    z,
    zFin: z,
    alto: Math.hypot(u - x, v - y),
    ancho: 0.1,
    puertos: [
      [x, y, z],
      [u, v, z],
    ],
  };
}
it("detecta penetración en ambos sentidos y separa un empotramiento", () => {
  const a = tramo("t", 2, -1, 2, 1);
  expect(revisar([muro, a])[0].regla).toBe("atraviesa");
  expect(revisar([tramo("t", 2, 1, 2, -1), muro])[0].estado).toBe("Conflicto probable");
  expect(revisar([muro, tramo("t", 2, 0, 2, 1)])[0].estado).toBe("Revisar");
  expect(revisar([muro, tramo("t", -0.95, -1, 1.05, 1)])[0].estado).toBe("Revisar");
});
it("descarta contacto tangencial, separación por altura y hueco cóncavo", () => {
  expect(detectar([muro, { ...muro, guid: "b", y: 0.2, v: 0.2 }])).toHaveLength(0);
  expect(detectar([muro, tramo("t", 2, -1, 2, 1, 4)])).toHaveLength(0);
  const losa: Pieza = {
    ...muro,
    clase: "IFCSLAB",
    perfil: [
      [0, 0],
      [3, 0],
      [3, 1],
      [1, 1],
      [1, 3],
      [0, 3],
    ],
  };
  expect(detectar([losa, tramo("t", 2, 2, 2, 2.5)])).toHaveLength(0);
  expect(revisar([losa, tramo("t", 0.5, 2, 0.5, 2.5)])[0].estado).toBe("Revisar");
});
it("distingue la misma ubicación en otra red y no conecta tres bocas", () => {
  const a = tramo("a", 0, 0, 1, 0),
    b = tramo("b", 1, 0, 1, 1);
  expect(revisar([a, b])[0].estado).toBe("Conexión directa");
  expect(revisar([a, { ...b, color: "caliente" }])[0].estado).not.toBe("Conexión directa");
  const c = tramo("c", 1, 0, 1, -1);
  expect(revisar([a, b, c]).every((p) => p.estado !== "Conexión directa")).toBeTrue();
});
it("reconoce una unión local con codo y mantiene los cruces ajenos", () => {
  const a = tramo("a", 0, 0, 1, 0),
    b = tramo("b", 1.01, 0.01, 1.01, 1);
  const c: Pieza = {
    ...a,
    guid: "c",
    clase: "IFCPIPEFITTING",
    x: 1.01,
    y: 0,
    z: 0.99,
    alto: 0.02,
    puertos: [
      [1, 0, 1],
      [1.01, 0.01, 1],
    ],
  };
  const par = { a, b, mm: 5 };
  expect(clasificar([a, b, c], [par])[0].regla).toBe("accesorio");
  expect(clasificar([a, b], [par])[0].regla).toBe("aislado");
  const otra = { ...b, color: "caliente" };
  expect(clasificar([a, otra], [{ ...par, b: otra }])[0].estado).toBe("Conflicto probable");
});
it("rechaza modelos vacíos o con GUID no únicos", () => {
  expect(() => revisar([])).toThrow();
  expect(() => revisar([muro, muro])).toThrow();
});
it("identifica una válvula enterrada y diferencia el acceso lateral", () => {
  const v: Pieza = { ...tramo("v", 1, 0, 1, 0), clase: "IFCVALVE", alto: 0.1 };
  expect(revisar([v, muro])[0].regla).toBe("acceso");
  expect(revisar([{ ...v, y: 0.09 }, muro])[0].estado).toBe("Revisar");
});
