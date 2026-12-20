import { piezas as reconstruir } from "../src/solidos-ifc";
import { it, expect } from "vitest";
import { cruzarPlantas } from "../src/cruces-planta";
import { revisionGeometrica } from "../src/mesa-3d";
import type { Resultado } from "../../../frontend/web/src/lib/clasificar-3d";
import type { Pieza } from "../../../frontend/web/src/lib/solapes-3d";

const a = { doc: { id: "agua", rol: "agua" as const, nombre: "Agua" }, h: "A", capa: "Fría", x: 0, y: 1, u: 2, v: 1 };
const b = {
  doc: { id: "est", rol: "estructura" as const, nombre: "Muro" },
  h: "B",
  capa: "Muro",
  x: 1,
  y: 0,
  u: 1,
  v: 2,
};
const piezas = [a, b].map((t) => ({ ...t, nivel: 0, ancho: 0.1, guid: t.h })) as Pieza[];
it("conserva referencias faltantes internamente y agrupa trazos coincidentes por nivel", () => {
  const r = cruzarPlantas(
    [
      [a, b, { ...a, h: "C" }],
      [a, b],
    ],
    [],
    [],
  );
  expect(r.sinModelo).toHaveLength(2);
  expect(r.sinModelo[0].handles).toEqual([["A", "C"], ["B"]]);
  expect(cruzarPlantas([[a], [b]], [], []).sinModelo).toEqual([]);
});
it("no reabre por proyección un cruce descartado entre sólidos existentes", () => {
  const r = cruzarPlantas([[a, b]], piezas, []);
  expect(r.sinModelo).toEqual([]);
  expect(r.coincidencias.size).toBe(0);
});
it("ni un grupo CAD ni una proyección ni un contacto sin volumen generan alertas", () => {
  const resultados = [{ soloPlanta: true, mm: 12 }, { mm: 0 }] as Resultado[];
  const control = { pendientes: [{ categoria: "Requieren verificación" }], avisos: [] } as unknown as Parameters<
    typeof revisionGeometrica
  >[5];
  const rev = revisionGeometrica(
    "p",
    null,
    { docs: [a.doc, b.doc], anclas: {} },
    undefined,
    resultados,
    control,
    true,
    cruzarPlantas([[a, b]], [], []),
  );
  expect(rev.observaciones).toEqual([]);
  expect(rev.controlPlanta?.sinModelo).toHaveLength(1);
});

const tubo = { ...piezas[0], clase: "IFCPIPESEGMENT", h: "dividido" };
const muro = { ...piezas[1], clase: "IFCWALL", h: "consolidado" };
it("reconoce otros identificadores solo si la misma pareja tiene geometría inequívoca", () => {
  const r = { a: tubo, b: muro, posicion: [1, 1, 0.5], mm: 10 } as Resultado;
  const control = cruzarPlantas([[a, b]], [tubo, muro], [r]);
  expect(control.recuperados).toEqual({ total: 1, conSolape: 1 });
  expect(control.coincidencias.has(r)).toBe(true);
  for (const falso of [
    { ...tubo, capa: "Otra" },
    { ...tubo, nivel: 1 },
    { ...tubo, y: 1.01, v: 1.01 },
    { ...tubo, u: 0.95 },
  ]) {
    expect(cruzarPlantas([[a, b]], [falso, muro], []).sinModelo).toHaveLength(1);
  }
  expect(cruzarPlantas([[a, b]], [tubo, muro, { ...tubo, guid: "otro" }], []).sinModelo).toHaveLength(1);
});
it("una cara interior solo corresponde a estructura con evidencia de un contorno coaxial", () => {
  const cara = { ...b, doc: { ...b.doc, id: "arq", rol: "arquitectura" as const }, x: 1.08, u: 1.08 };
  const mayor = { ...muro, ancho: 0.3 };
  const contorno = { ...b, anchoCAD: 0.16 };
  expect(cruzarPlantas([[a, cara]], [tubo, mayor], []).sinModelo).toHaveLength(1);
  expect(cruzarPlantas([[a, cara, contorno]], [tubo, mayor], []).sinModelo).toHaveLength(0);
  expect(cruzarPlantas([[a, cara, { ...contorno, v: 0.9 }]], [tubo, mayor], []).sinModelo).toHaveLength(1);
});
it("exige una boca alineada para asociar un accesorio que reemplaza al eje", () => {
  const union = { ...tubo, x: 1, u: 1, clase: "IFCPIPEFITTING" };
  expect(cruzarPlantas([[a, b]], [union, muro], []).sinModelo).toHaveLength(1);
  expect(cruzarPlantas([[a, b]], [{ ...union, puertos: [[1.03, 1, 0]] }, muro], []).recuperados).toEqual({
    total: 1,
    conSolape: 0,
  });
});

it("estructura prevalece en ambas discrepancias de espesor y solo en el intervalo común", () => {
  for (const [est, arq] of [
    [0.28, 0.12],
    [0.12, 0.28],
  ]) {
    const principal = { ...b, anchoCAD: est };
    const otro = {
      ...b,
      doc: { ...b.doc, id: "arq", rol: "arquitectura" as const },
      x: 1.07,
      u: 1.07,
      y: -1,
      v: 3,
      anchoCAD: arq,
    };
    const lateral = { ...otro, h: "vecino", x: 1.4, u: 1.4 };
    for (const entrada of [
      [principal, otro, lateral],
      [otro, lateral, principal],
    ]) {
      const salida = reconstruir(entrada, 3);
      expect(salida.filter((p) => p.doc.rol === "estructura")).toMatchObject([{ ancho: est, x: 1, y: 0, v: 2 }]);
      expect(salida.filter((p) => p.doc.rol === "arquitectura" && p.h === otro.h).map((p) => [p.y, p.v])).toEqual([
        [-1, 0],
        [2, 3],
      ]);
      expect(salida.find((p) => p.h === "vecino")).toMatchObject({ y: -1, v: 3 });
    }
  }
});

it("respeta el plano estructural con ejes rotados, invertidos y orígenes distintos", () => {
  for (const angulo of [0, Math.PI / 6, Math.PI / 2, 2.8]) {
    const dx = Math.cos(angulo),
      dy = Math.sin(angulo);
    const eje = (inicio: number, fin: number, d: number) => ({
      x: 420 + inicio * dx - d * dy,
      y: -28 + inicio * dy + d * dx,
      u: 420 + fin * dx - d * dy,
      v: -28 + fin * dy + d * dx,
    });
    const principal = { ...b, ...eje(8, 0, 0), h: "A72", anchoCAD: 0.32 };
    const arq = {
      ...b,
      doc: { id: "otro", rol: "arquitectura" as const, nombre: "Planta" },
      h: "P",
      anchoCAD: 0.1,
      ...eje(0, 8, 0.09),
    };
    const perpendicular = { ...arq, h: "Q", x: 420 - dy, y: -28 + dx, u: 420 + dy, v: -28 - dx };
    const salida = reconstruir([arq, perpendicular, principal], 3.7);
    expect(salida.map((p) => p.h).sort()).toEqual(["A72", "Q"]);
    expect(salida.find((p) => p.h === "A72")).toMatchObject({ ancho: 0.32, alto: 3.7 });
  }
});
