import { it, expect } from "vitest";
import { agruparPatrones } from "../src/patrones-3d";
import type { Resultado } from "../../../frontend/web/src/lib/clasificar-3d";

function caso(nivel: number): Resultado {
  const a = {
    guid: "a" + nivel,
    nivel,
    base: nivel * 2.75,
    x: 1,
    y: 2,
    u: 5,
    v: 2,
    z: 0,
    alto: 2.6,
    ancho: 0.12,
    clase: "IFCWALL",
    doc: { id: "arq", nombre: "A", rol: "arquitectura" },
    capa: "Muro",
    h: "m" + nivel,
    color: "arquitectura",
    criterio: "",
  };
  const b = {
    ...a,
    guid: "b" + nivel,
    doc: { id: "san", nombre: "B", rol: "alcantarillado" },
    clase: "IFCPIPESEGMENT",
    capa: "Drenaje",
    x: 2,
    u: 2,
    y: 1,
    v: 3,
    z: 0.4,
    zFin: 0.38,
    ancho: 0.1,
    alto: 2,
    color: "saneamiento",
    h: "t" + nivel,
  };
  return { a, b, estado: "Revisar", regla: "paso", mm: 12.4, motivo: "comprobar" };
}
it("reúne pisos equivalentes incluso con el par invertido y conserva las decisiones", () => {
  const a = caso(0),
    b = caso(1),
    c = caso(3);
  c.a.x += 0.0001;
  const r = agruparPatrones([a, { ...b, a: b.b, b: b.a }, c]);
  expect(r.resumen).toEqual({ pares: 3, abiertos: 3, patrones: 1, agrupados: 3, individuales: 0, casos: 1 });
  expect(r.patrones).toEqual(agruparPatrones([c, b, a]).patrones);
  expect(r.patrones[0].miembros.map((m) => m.nivel)).toEqual([0, 1, 3]);
  expect(r.pares.every((p) => p.estado === "Revisar" && p.patron === r.patrones[0].id)).toBe(true);
});
it("no combina pares de una planta ni asignaciones ambiguas ni cruces verticales", () => {
  const a = caso(0),
    b = caso(1),
    c = caso(0);
  c.b.guid = "otra";
  expect(agruparPatrones([a, c]).patrones).toHaveLength(0);
  expect(agruparPatrones([a, b, c]).patrones).toHaveLength(0);
  b.b.nivel = 2;
  expect(agruparPatrones([a, b]).patrones).toHaveLength(0);
});
it("separa cambios de estado, motivo, solape, geometría, origen o puertos", () => {
  for (const cambio of [
    (p: Resultado) => (p.estado = "Conflicto probable"),
    (p: Resultado) => (p.regla = "otra"),
    (p: Resultado) => (p.mm += 2),
    (p: Resultado) => (p.a.x += 0.002),
    (p: Resultado) => (p.b.doc.id = "otra"),
    (p: Resultado) => (p.b.puertos = [[2, 1, 1]]),
  ]) {
    const b = caso(2);
    cambio(b);
    expect(agruparPatrones([caso(0), b]).resumen.casos).toBe(2);
  }
});
it("solo excluye conexiones compatibles y mantiene abiertos los falsos positivos probables", () => {
  const a = caso(0),
    b = caso(1);
  a.estado = "Conexión directa";
  a.a.clase = "IFCPIPEFITTING";
  b.estado = "Falso positivo probable";
  const r = agruparPatrones([a, b]);
  expect(r.pares).toHaveLength(2);
  expect(r.resumen.abiertos).toBe(1);
  expect(r.resumen.casos).toBe(1);
});
