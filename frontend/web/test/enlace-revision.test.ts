// Enlaces directos a una observación (src/components/agentes/enlace-revision.ts). Corre con `bun test`.

import { describe, expect, it } from "bun:test";

import { conObs, leerEnlace } from "../src/components/agentes/enlace-revision";

const ids = ["san-1", "ele-1"];
const leer = (q: string, o: { con3d?: boolean; conPlano?: boolean } = {}) =>
  leerEnlace(new URLSearchParams(q), { ids, con3d: o.con3d ?? false, conPlano: o.conPlano ?? true });

describe("leerEnlace", () => {
  it("toma una observación que existe", () => {
    expect(leer("obs=san-1")).toEqual({ obs: "san-1", vista: null });
  });
  it("ignora un id que no existe o vacío", () => {
    expect(leer("obs=nada").obs).toBeNull();
    expect(leer("obs=").obs).toBeNull();
    expect(leerEnlace(null, { ids, con3d: true, conPlano: true })).toEqual({ obs: null, vista: null });
  });
  it("el 3D solo si hay modelo", () => {
    expect(leer("vista=modelo").vista).toBeNull();
    expect(leer("vista=modelo", { con3d: true }).vista).toBe("modelo");
  });
  it("el plano solo si hay plano; la mesa siempre", () => {
    expect(leer("vista=plano", { conPlano: false }).vista).toBeNull();
    expect(leer("vista=mesa", { conPlano: false }).vista).toBe("mesa");
    expect(leer("vista=Mesa").vista).toBe("mesa");
    expect(leer("vista=otra").vista).toBeNull();
  });
});

describe("conObs", () => {
  it("pone, reemplaza y quita obs sin tocar lo demás", () => {
    expect(conObs("", "san-1")).toBe("?obs=san-1");
    expect(conObs("?vista=mesa&obs=ele-1", "san-1")).toBe("?vista=mesa&obs=san-1");
    expect(conObs("?vista=mesa&obs=ele-1", null)).toBe("?vista=mesa");
    expect(conObs("?obs=ele-1", null)).toBe("");
  });
});
