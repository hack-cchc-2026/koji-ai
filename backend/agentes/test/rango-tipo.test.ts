import { expect, it } from "vitest";
import { rangoTipo } from "../src/modelo-3d";
const niveles = (...rotulos: string[]) => rangoTipo(rotulos.map((texto) => ({ texto, capa: "titulo", x: 0, y: -10 })));
it("expande un título inequívoco aunque esté fuera de la planta", () => {
  expect(niveles("PLANTA TIPO PISOS 4 AL 7 · ESC. 1:50")).toEqual([4, 5, 6, 7]);
  expect(niveles("Piso tipo niveles 8–9")).toEqual([8, 9]);
});
it("no multiplica vistas ambiguas ni sustituye pisos con NPT", () => {
  const titulo = "Planta tipo pisos 2 a 6";
  expect(niveles(titulo, "Piso 2 NPT +3.00 m")).toEqual([]);
  expect(niveles(titulo, "Planta tipo pisos 7 a 8")).toEqual([]);
  for (const texto of [
    "PLANTA TIPO",
    "Planta tipo pisos 9 a 4",
    "Planta tipo pisos 1 a 50",
    "Planta tipo pisos 2 a 6 excepto 3",
  ])
    expect(niveles(texto)).toEqual([]);
});
