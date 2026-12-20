import { it, expect } from "vitest";
import { comprobarPaso, medirPaso, ejeRectangular } from "../src/paso-muro";
const m = { x: 0, y: 0, u: 0, v: 3, z: 0, alto: 2.6, base: 3, ancho: 0.08, clase: "IFCWALL" };
const t = { ...m, x: -0.5, y: 1, u: 1, v: 1, z: 0.55, zFin: 0.55, clase: "IFCPIPESEGMENT" };
it("separa el recorrido transversal de la profundidad de separación", () => {
  const p = medirPaso(t, m)!;
  expect(p.angulo).toBe(90);
  expect(p.transversal).toBe(true);
  expect(p.longitud).toBeCloseTo(0.08);
  expect(comprobarPaso(m, t)).toContain("80.0 mm");
});
it("distingue paralelismo, tangencia y extremos dentro del muro", () => {
  const paralelo = { ...t, x: 0, u: 0, v: 2 };
  expect(medirPaso(paralelo, m)).toMatchObject({ angulo: 0, longitud: 1, transversal: false });
  expect(medirPaso({ ...paralelo, x: 0.04, u: 0.04 }, m)?.longitud).toBe(0);
  expect(medirPaso({ ...t, u: 0 }, m)?.longitud).toBeCloseTo(0.04);
  expect(medirPaso({ ...t, y: 4, v: 4 }, m)?.planta).toBe(false);
  expect(medirPaso({ ...t, base: 0 }, m)?.longitud).toBe(0);
  expect(medirPaso({ ...t, u: t.x }, m)).toBeUndefined();
});
it("mide recorridos oblicuos con pendiente y respeta el recorte vertical", () => {
  expect(medirPaso({ ...t, v: 2.5, zFin: 2.05 }, m)?.longitud).toBeCloseTo(0.08 * Math.sqrt(3));
  const p = medirPaso({ ...t, z: -0.5, zFin: 1 }, m)!;
  expect(p.longitud).toBeCloseTo(0.04 * Math.sqrt(2));
  expect(p.transversal).toBe(false);
});
it("reconoce muros rectangulares rotados y rechaza huellas ambiguas", () => {
  const p = ejeRectangular([0, 0, 3, 4, 2.84, 4.12, -0.16, 0.12, 0, 0])!;
  expect(p.anchoCAD).toBeCloseTo(0.2);
  expect(p.x).toBeCloseTo(-0.08);
  expect(ejeRectangular([0, 0, 3, 0, 3, 2, 0, 2])).toBeUndefined();
  expect(ejeRectangular([0, 0, 3, 0, 3, 0.2, 0, 0.12])).toBeUndefined();
});
