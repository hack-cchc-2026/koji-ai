import { expect, it } from "vitest";
import { conectarArtefactos } from "../src/terminales-3d";
import type { Planta } from "../src/evidencia-3d";
import type { Pieza } from "../src/solidos-ifc";
const doc = { rol: "arquitectura" as const, id: "a", nombre: "planta" };
const caja = { x: 2, y: 1, u: 2.6, v: 1.4, h: "99", capa: "Aparatos", doc };
function generar(nombre: string, redes: string[], wc = false) {
  const pl: Planta = {
    x: 0,
    y: 0,
    ancho: 6,
    fondo: 4,
    tipo: false,
    tramos: [],
    marcas: [],
    artefactos: [{ ...caja, nombre }],
    rotulos: wc ? [{ x: 1.8, y: 1.2, texto: "WC", rol: "alcantarillado" }] : [],
  };
  const piezas: Pieza[] = redes.map((color, i) => {
    const z = color === "saneamiento" ? -0.2 : 0.4;
    return {
      ...caja,
      clase: "IFCPIPESEGMENT",
      alto: 1,
      ancho: 0.02,
      color,
      z,
      zFin: z,
      criterio: "",
      puertos: [
        [2.3 + i * 0.01, 1.2, z],
        [4, 1.2, z],
      ],
    };
  });
  conectarArtefactos([pl], [piezas], 3);
  return piezas;
}
it("separa redes y añade la conexión de descarga", () => {
  const piezas = generar("lavamanos", ["fria", "caliente", "saneamiento"]);
  expect(piezas.at(-1)?.redes).toEqual(["fria", "caliente", "saneamiento"]);
  expect(piezas.at(-2)?.zFin).toBe(0);
});
it("requiere evidencia para un bloque anónimo y excluye caliente del WC", () => {
  expect(generar("*U123", ["fria"])).toHaveLength(1);
  expect(generar("*U123", ["fria", "caliente"], true).at(-1)?.redes).toEqual(["fria"]);
});
it("deja libres los extremos de igual plausibilidad", () => {
  expect(generar("sink", ["fria", "fria"]).at(-1)?.puertos).toBeUndefined();
});
