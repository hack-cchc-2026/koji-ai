import { expect, it } from "vitest";
import { reticulas } from "../src/reticulas";
import { federar } from "../src/federacion";
import { proyectoIfc, unidadProyecto } from "../src/proyecto-ifc";
import { plano } from "./fixtures";

it("documenta la unidad y el ajuste de cada grupo en el IFC de proyecto", async () => {
  const base = planta();
  base.entidades.push(...puertas([70, 80, 90, 100, 75, 88]).entidades);
  const planos = [base, planta(10), puertas([80])];
  const docs = planos.map((_, i) => ({ id: String(i), nombre: "Vista " + i }));
  let ifc = "";
  for await (const parte of proyectoIfc(
    "p",
    "Demo",
    docs,
    async (id) => planos[Number(id)],
  ))
    ifc += parte;
  expect(ifc.match(/Muzubi_Coordinacion/g)).toHaveLength(3);
  expect(ifc).toContain("UnidadBaseAplicada',$,IFCTEXT('cm')");
  expect(ifc).toContain("9 ejes y 4 muros");
  expect(ifc).toContain("Referencia independiente");
});

function puertas(radios: number[]): typeof plano {
  return {
    ...plano,
    entidades: radios.map((r, i) => ({
      h: String(i),
      c: "A-DOOR",
      t: "ARC",
      geo: { k: "a", c: [i, 0], r, a0: 0, a1: Math.PI / 2 },
    })),
  };
}

it("estima unidades con consenso y respeta la selección manual", () => {
  const x = puertas([70, 80, 90, 100, 75, 88]);
  expect(unidadProyecto(x).unidad).toBe("cm");
  expect(unidadProyecto(x, "m").unidad).toBe("m");
  expect(unidadProyecto(puertas([0.8, 0.7, 0.9, 0.8, 0.9, 0.8])).unidad).toBe(
    "m",
  );
});

it("conserva la unidad declarada ante muestras escasas o mixtas", () => {
  expect(unidadProyecto(puertas([80, 90])).unidad).toBe("mm");
  expect(unidadProyecto(puertas([80, 90, 70, 0.8, 0.9, 0.7])).unidad).toBe(
    "mm",
  );
});

function planta(escala = 1, giro = 0, falta = -1, margen = 1, offset = 0) {
  const entidades: typeof plano.entidades = [];
  function linea(c: string, x: number, y: number, u: number, v: number) {
    const punto = (x: number, y: number) => [
      offset + escala * (x * Math.cos(giro) - y * Math.sin(giro)),
      escala * (x * Math.sin(giro) + y * Math.cos(giro)),
    ];
    entidades.push({
      h: String(entidades.length),
      t: "LINE",
      c,
      geo: {
        k: "l",
        p: [...punto(x, y), ...punto(u, v)] as [number, number, number, number],
      },
    });
  }
  for (const x of [0, 2, 5, 9, 13])
    if (x !== falta) linea("GRID", x, -margen, x, 8 + margen);
  for (const y of [0, 1, 4, 8]) linea("GRID", -margen, y, 13 + margen, y);
  for (const x of [3, 4, 6, 7]) linea("WALL", x, 1, x, 6);
  return { ...plano, entidades };
}

it("exporta los ejes de ambas vistas y excluye marcos exteriores", () => {
  const x = planta();
  x.entidades.push({
    h: "marco",
    t: "LWPOLYLINE",
    c: "WALL",
    geo: { k: "p", cerrada: true, p: [-30, -30, 30, -30, 30, 30, -30, 30] },
  });
  const par = federar(
    {},
    { id: "a", nombre: "A", x },
    { id: "b", nombre: "B", x: planta(10) },
  );
  expect(par.x.entidades.some((e) => e.h === "marco")).toBe(false);
  expect(
    par.x.entidades.filter((e) => par.fuentes.get(e.c)?.capa === "GRID"),
  ).toHaveLength(18);
});

it.each([
  [100, 0, 5],
  [0.001, Math.PI / 2, 0],
  [10, 0.37, 13],
  [1, -0.5, -1],
])(
  "ajusta escala %f, giro %f y eje ausente %i con extremos distintos",
  (s, g, f) => {
    const r = reticulas(planta(), planta(s, g, f, 4, 30));
    expect(r).toHaveLength(1);
    const ajuste = r![0];
    expect(ajuste.escala * s).toBeCloseTo(1, 5);
    expect(Math.cos(ajuste.angulo + g)).toBeCloseTo(1, 6);
    expect(
      ajuste.tx + 30 * ajuste.escala * Math.cos(ajuste.angulo),
    ).toBeCloseTo(0, 4);
    expect(
      ajuste.ty + 30 * ajuste.escala * Math.sin(ajuste.angulo),
    ).toBeCloseTo(0, 4);
    expect(ajuste.muros).toBe(4);
  },
);
it("descarta destinos y orígenes duplicados", () => {
  const a = planta(),
    doble = {
      ...a,
      entidades: [...a.entidades, ...planta(1, 0, -1, 1, 40).entidades],
    };
  expect(reticulas(a, doble)).toEqual([]);
  expect(reticulas(doble, a)).toEqual([]);
});
it("exige muros además de ejes", () => {
  const a = planta();
  expect(
    reticulas(a, {
      ...a,
      entidades: a.entidades.filter((e) => e.c === "GRID"),
    }),
  ).toEqual([]);
});
