// Corre con `bun test`.
import { describe, expect, it } from "bun:test";
import type { Observacion } from "../src/api/agentes-tipos";
import { marcasV2, moverDeslizador, resumenV2 } from "../src/components/agentes/marcas-v2";
import { REVISION_EJEMPLO } from "../src/lib/revision-ejemplo";

const base: Observacion = { id: "x", rol: "sanitario", ronda: 1, titulo: "", detalle: "", severidad: "alta", norma: null, ubicacion: { recinto: null, x: 1, y: 1 }, respuestas: [] };

describe("comparador v2", () => {
  it("clasifica decididas, sugeridas y abiertas según la revisión", () => {
    const m = marcasV2(REVISION_EJEMPLO.observaciones);
    expect(m.find((x) => x.id === "arq-2")?.estado).toBe("decidida");
    expect(m.find((x) => x.id === "arq-1")?.estado).toBe("sugerida");
    expect(resumenV2(m)).toEqual({ decididas: 1, sugeridas: 4, abiertas: 0, graves: 0 });
  });

  it("marca la pasada en un cruce tubería × muro, con el diámetro del manguito", () => {
    const [m] = marcasV2([{ ...base, titulo: "C1: AGUA-FRIA × E-MURO sin pasada PVC Ø110", decision: "d1" }]);
    expect(m).toMatchObject({ tipo: "pasada", rotulo: "pasada Ø160 mm", estado: "decidida" });
    const [abierta] = marcasV2([{ ...base, titulo: "C1: AGUA-FRIA × E-MURO sin pasada" }]);
    expect(abierta).toMatchObject({ tipo: "pasada", rotulo: null, estado: "abierta" });
    expect(resumenV2([abierta]).graves).toBe(1);
  });

  it("deja fuera lo que no trae ubicación", () => {
    expect(marcasV2([{ ...base, ubicacion: null }])).toEqual([]);
  });

  it("mueve el deslizador con el teclado, sin salirse de 0–100", () => {
    expect(moverDeslizador(50, "ArrowLeft")).toBe(45);
    expect(moverDeslizador(98, "ArrowRight")).toBe(100);
    expect(moverDeslizador(50, "ArrowRight", true)).toBe(70);
    expect(moverDeslizador(50, "Home")).toBe(0);
    expect(moverDeslizador(50, "a")).toBeNull();
  });
});
