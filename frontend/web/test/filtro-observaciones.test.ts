import { describe, expect, test } from "bun:test";

import type { Observacion } from "@/api/agentes-tipos";
import { filtrando, filtrarObservaciones, SIN_FILTRO } from "@/components/agentes/observaciones";

const o = (id: string, extra: Partial<Observacion>): Observacion => ({
  id, rol: "electrico", ronda: 1, titulo: "", detalle: "", severidad: "media", norma: null, ubicacion: null, respuestas: [], ...extra,
});
const lista = [
  o("E-1", { titulo: "Tablero junto al medidor de gas", severidad: "alta", ubicacion: { recinto: "Cocina" } as Observacion["ubicacion"] }),
  o("S-2", { rol: "sanitario", titulo: "Bajada sin ventilación", detalle: "Falta la ventilación del baño", severidad: "media", decision: "d-1" }),
  o("G-3", { rol: "gas", titulo: "Ducto de evacuación", severidad: "baja", norma: "NCh 2245" }),
];
const ids = (f: Partial<typeof SIN_FILTRO>) => filtrarObservaciones(lista, { ...SIN_FILTRO, ...f }).map((x) => x.id);

describe("filtrarObservaciones", () => {
  test("sin filtros, todas y en el mismo orden", () => {
    expect(ids({})).toEqual(["E-1", "S-2", "G-3"]);
    expect(filtrando(SIN_FILTRO)).toBe(false);
  });

  test("busca en título, cuerpo, ID, recinto y norma, sin tildes ni mayúsculas", () => {
    expect(ids({ texto: "medidor" })).toEqual(["E-1"]);
    expect(ids({ texto: "VENTILACION" })).toEqual(["S-2"]);
    expect(ids({ texto: "g-3" })).toEqual(["G-3"]);
    expect(ids({ texto: "cocina" })).toEqual(["E-1"]);
    expect(ids({ texto: "2245" })).toEqual(["G-3"]);
  });

  test("varias palabras: deben estar todas", () => {
    expect(ids({ texto: "baño ventilación" })).toEqual(["S-2"]);
    expect(ids({ texto: "baño tablero" })).toEqual([]);
  });

  test("por especialidad y gravedad", () => {
    expect(ids({ rol: "gas" })).toEqual(["G-3"]);
    expect(ids({ gravedad: ["alta", "baja"] })).toEqual(["E-1", "G-3"]);
  });

  test("por estado: sin decidir, decididas, todas", () => {
    expect(ids({ estado: "pendientes" })).toEqual(["E-1", "G-3"]);
    expect(ids({ estado: "decididas" })).toEqual(["S-2"]);
    expect(filtrando({ ...SIN_FILTRO, estado: "decididas" })).toBe(true);
  });

  test("los filtros se suman", () => {
    expect(ids({ estado: "pendientes", gravedad: ["alta"], texto: "gas" })).toEqual(["E-1"]);
  });
});
