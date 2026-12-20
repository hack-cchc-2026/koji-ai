import { it, expect } from "vitest";
import { medirEntrepisos } from "../src/geometria-cortes";
import { losasPorNivel } from "../src/losas-3d";
import type { Planta } from "../src/evidencia-3d";
import type { PlanoExtraccion } from "../src/tipos";
import { plano } from "./fixtures";

function edificio(espesores: number[], escala: number, niveles = 3, capa = "E-Sección") {
  const entidades: PlanoExtraccion["entidades"] = [];
  const punto = (n: number) => n / escala;
  function linea(x: number, y: number, u: number, v: number) {
    entidades.push({
      h: String(entidades.length),
      c: capa,
      t: "LINE",
      geo: { k: "l", p: [punto(u), punto(v), punto(x), punto(y)] },
    });
  }
  for (const [i, e] of espesores.entries()) {
    const x = -34 + i * 6,
      u = x + 3.7;
    for (let j = 0; j <= niveles; j++) {
      const y = -18 + j * 3.1;
      for (const a of [x, u]) linea(a, y - 3.1 + e, a, y);
      if (j < niveles) {
        linea(x, y, u, y);
        linea(x, y + e, u, y + e);
      }
    }
  }
  return { ...plano, entidades: entidades.reverse() };
}
it("mide caras consecutivas con coordenadas negativas, unidades y espesores distintos", () => {
  for (const escala of [1, 0.01, 0.001])
    for (const e of [0.11, 0.175, 0.24]) {
      const r = medirEntrepisos(edificio([e, e], escala, 2), escala, 3.1);
      expect(r?.valor).toBe(e);
      expect(r?.pares).toBe(4);
      expect(r?.aviso).toBeUndefined();
    }
  const ver = medirEntrepisos(edificio([0.19], 1), 1, 2.8);
  expect(ver?.valor).toBe(0.19);
  expect(ver?.aviso).toContain("difiere");
});
it("no usa pares aislados, duplicados, tramas sin apoyo, fundaciones ni espesores incompatibles", () => {
  const x = edificio([0.16], 1, 2);
  expect(medirEntrepisos({ ...x, entidades: [...x.entidades, ...x.entidades] }, 1, 3.1)).toBeUndefined();
  const y = edificio([0.2, 0.2], 1);
  expect(
    medirEntrepisos(
      { ...y, entidades: y.entidades.filter((e) => e.geo?.k === "l" && e.geo.p[1] === e.geo.p[3]) },
      1,
      3.1,
    ),
  ).toBeUndefined();
  for (const c of ["Cotas-Elevaciones", "Corte fundación", "Ejes", "Elevación escalera"])
    expect(medirEntrepisos(edificio([0.16, 0.16], 1, 3, c), 1, 3.1)).toBeUndefined();
  expect(medirEntrepisos(edificio([0.17, 0.22], 1), 1, 3.1)?.aviso).toContain("distintos");
});
it("respeta la base, la cubierta y el dato estructural local del nivel", () => {
  const base: Planta = { tipo: false, ancho: 8, fondo: 4, x: 0, y: 0, tramos: [], rotulos: [], marcas: [] };
  const tipo: Planta = { ...base, tipo: true, medicion: medirEntrepisos(edificio([0.18], 1), 1, 3.1) };
  const medir = () => losasPorNivel([base, tipo]).map((d) => d.espesor);
  expect(medir()).toEqual([0.15, 0.18, 0.15]);
  tipo.nivelesTipo = [3, 4];
  expect(medir()).toEqual([0.15, 0.18, 0.18]);
  tipo.losas = { piso: { espesores: [{ valor: 0.21, fuente: "nota local" }], reservas: [] } };
  expect(medir()).toEqual([0.15, 0.21, 0.18]);
  expect(base.avisosLosa?.length).toBeGreaterThan(0);
});
