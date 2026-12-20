import { it, expect } from "vitest";
import { conectar } from "../src/redes-3d";
import { huella, type Planta, type Contorno } from "../src/evidencia-3d";
import type { Pieza } from "../src/solidos-ifc";
const doc = { id: "a", nombre: "agua", rol: "agua" as const };
const planta = (): Planta => ({ x: 0, y: 0, ancho: 6, fondo: 4, tipo: false, tramos: [], marcas: [], rotulos: [] });
const tubo = (x: number, y: number, u: number, v: number, color = "fria"): Pieza => ({
  x,
  y,
  u,
  v,
  color,
  doc,
  h: "1",
  capa: "agua",
  ancho: 0.025,
  alto: Math.hypot(u - x, v - y),
  clase: "IFCPIPESEGMENT",
  z: 0.4,
  criterio: "",
});
it("separa cruces sin extremos y redes distintas", () => {
  const listas = [[tubo(0, 1, 3, 1), tubo(1, 0, 1, 2), tubo(2, 1, 2, 2, "caliente")]];
  conectar([planta()], listas, 3);
  expect(listas[0]).toHaveLength(3);
});
it("divide una derivación, consolida solapes y reconoce válvula y diámetro", () => {
  const pl = planta();
  pl.marcas.push({ x: 2, y: 1, tipo: "valvula", h: "V", capa: "agua" });
  pl.rotulos.push({ x: 0.5, y: 1.1, texto: "PPR 32mm", rol: "agua" });
  const listas = [[tubo(0, 1, 3, 1), tubo(0, 1, 1, 1), tubo(1, 1, 1, 2)]];
  conectar([pl], listas, 3);
  expect(listas[0].filter((p) => p.clase === "IFCPIPESEGMENT")).toHaveLength(4);
  expect(listas[0].find((p) => p.tipo === "JUNCTION")?.puertos).toHaveLength(3);
  expect(listas[0].find((p) => p.clase === "IFCVALVE")?.h).toBe("V");
  expect(listas[0][0].ancho).toBe(0.032);
});
it("exige corroboración del perímetro y descarta polígonos cruzados", () => {
  const a: Contorno = {
    doc: { ...doc, rol: "arquitectura" },
    h: "1",
    capa: "muros",
    p: [
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4],
    ],
  };
  expect(huella(planta(), [a])).toBeUndefined();
  expect(huella(planta(), [a, { ...a, doc: { ...doc, rol: "estructura" } }])).toBe(a);
  expect(
    huella(planta(), [
      {
        ...a,
        capa: "losa",
        p: [
          [0, 0],
          [6, 4],
          [6, 0],
          [0, 4],
        ],
      },
    ]),
  ).toBeUndefined();
});
it("una bajante exige correspondencia única en ambas plantas", () => {
  const niveles = [planta(), planta()];
  for (const p of niveles) p.marcas.push({ tipo: "bajante", x: 1, y: 1, h: "B", capa: "sanitaria", diametro: 0.11 });
  const generar = () => {
    const listas = [[{ ...tubo(1, 1, 2, 1, "saneamiento"), z: -0.18 }], []];
    conectar(niveles, listas, 3);
    return listas[0].filter((p) => p.alto > 2);
  };
  expect(generar()).toHaveLength(1);
  niveles[1].marcas.push({ ...niveles[1].marcas[0], x: 1.03 });
  expect(generar()).toHaveLength(0);
});

it("un ramal sanitario corto no reduce el diámetro ni invierte los tramos", () => {
  const red = (x: number, y: number, u: number, v: number, d = 0.11) => ({
    ...tubo(x, y, u, v, "saneamiento"),
    ancho: d,
    z: -0.2,
  });
  const original = [red(0, 1, 2, 1), red(1, 1, 1, 1.08, 0.05), red(1, 1.08, 1.6, 1.08, 0.05)];
  for (const orden of [original, original.slice().reverse()]) {
    const listas: Pieza[][] = [structuredClone(orden)];
    conectar([planta()], listas, 3);
    const [lista] = listas;
    const junta = lista.find((p) => p.tipo === "JUNCTION")!;
    expect(junta.ancho).toBeGreaterThanOrEqual(0.11);
    expect(junta.criterio).toContain("tramo corto");
    expect(junta.puertos).toHaveLength(3);
    const tubos = lista.filter((p) => p.clase === "IFCPIPESEGMENT");
    for (const p of tubos) expect(p.alto).toBeGreaterThan(0);
    for (const q of junta.puertos!)
      expect(tubos.filter((t) => t.puertos?.some((v) => v.every((n, i) => n === q[i])))).toHaveLength(1);
    const ramal = tubos.find((p) => p.x === 1 && p.u === 1)!;
    expect(ramal.v).toBeGreaterThan(ramal.y);
    expect(ramal.alto).toBeGreaterThanOrEqual(0.008 - 1e-9);
  }
});
