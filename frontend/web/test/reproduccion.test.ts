// Reproducción de una revisión de agentes (src/components/agentes/reproduccion.ts), con la
// revisión de ejemplo. Corre con `bun test`.

import { describe, expect, it } from "bun:test";

import { armarLinea, estado, PASO, posicion, ubicar, VIAJE } from "../src/components/agentes/reproduccion";
import { PLANO_EJEMPLO, REVISION_EJEMPLO } from "../src/lib/revision-ejemplo";

const linea = armarLinea(REVISION_EJEMPLO);

describe("línea de tiempo", () => {
  it("un paso por mensaje, en orden", () => {
    expect(linea.pasos.map((p) => p.m.n)).toEqual(REVISION_EJEMPLO.mensajes.map((m) => m.n));
    for (let i = 1; i < linea.pasos.length; i++) expect(linea.pasos[i].t - linea.pasos[i - 1].t).toBeGreaterThanOrEqual(PASO - 1e-9);
  });

  it("marca las rondas y la consolidación", () => {
    expect(linea.rondas.map((r) => r.nombre)).toEqual(["Ronda 1", "Ronda 2", "Consolidación"]);
  });

  it("enlaza respuestas con su observación y su postura", () => {
    const r = linea.pasos.find((p) => p.m.n === 9)!;
    expect(r.obs?.id).toBe("arq-2");
    expect(r.postura).toBe("interferencia");
  });
});

describe("ubicación y cursores", () => {
  it("usa las coordenadas y, si no hay, el centro del recinto", () => {
    const o = REVISION_EJEMPLO.observaciones[0];
    expect(ubicar(o, PLANO_EJEMPLO)).toEqual([2.3, 3.65]);
    const soloRecinto = { ...o, ubicacion: { recinto: "Cocina", x: null, y: null } };
    expect(ubicar(soloRecinto, PLANO_EJEMPLO)).toEqual([6.2, 5.5]);
    expect(ubicar({ ...o, ubicacion: null }, PLANO_EJEMPLO)).toBeNull();
  });

  it("el cursor aparece al viajar a su primer elemento y llega a tiempo", () => {
    const primero = linea.pasos.find((p) => p.m.de === "arquitecto")!;
    expect(posicion("arquitecto", primero.t - VIAJE - 0.1, linea, PLANO_EJEMPLO)).toBeNull();
    expect(posicion("arquitecto", primero.t, linea, PLANO_EJEMPLO)).toEqual([2.3, 3.65]);
  });
});

describe("respuestas sobre el plano", () => {
  it("quien responde se queda donde estaba", () => {
    const r = linea.pasos.find((p) => p.m.n === 12)!; // eléctrico responde por la logia
    expect(posicion("electrico", r.t, linea, PLANO_EJEMPLO)).toEqual([8.3, 2.25]);
  });

  it("un agente que solo responde entra al lado de lo que responde", () => {
    const r = linea.pasos.find((p) => p.m.n === 9)!; // gas, por la logia (8; 6,45)
    const [x, y] = posicion("gas", r.t, linea, PLANO_EJEMPLO)!;
    expect(x).toBeGreaterThan(8);
    expect(y).toBeLessThan(6.45);
  });
});

describe("estados", () => {
  it("gas espera la ronda 1 y trabaja en la ronda 2", () => {
    expect(estado("gas", 10, linea, REVISION_EJEMPLO)).toBe("esperando");
    const r2 = linea.rondas[1].t;
    expect(estado("gas", r2 + 0.5, linea, REVISION_EJEMPLO)).toBe("trabajando");
  });

  it("al final manda el estado real", () => {
    expect(estado("electrico", linea.dur, linea, REVISION_EJEMPLO)).toBe("entregó");
    expect(estado("orquestador", linea.dur, linea, REVISION_EJEMPLO)).toBe("terminó");
  });
});
