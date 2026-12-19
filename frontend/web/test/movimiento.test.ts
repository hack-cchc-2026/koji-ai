// Los tokens de movimiento viven dos veces: en globals.css (CSS) y en src/lib/movimiento.ts (JS,
// para Motion y el canvas). Esta prueba avisa si se separan. Corre con `bun test`.

import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";

import { curva, DUR, EASE } from "../src/lib/movimiento";

const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const valor = (nombre: string) => css.match(new RegExp(`${nombre}:\\s*([^;]+);`))?.[1].trim();

describe("tokens de movimiento", () => {
  it("las duraciones de JS son las de globals.css", () => {
    for (const [k, s] of Object.entries(DUR)) expect(valor(`--dur-${k}`)).toBe(`${Math.round(s * 1000)}ms`);
  });

  it("las curvas de JS son las de globals.css", () => {
    const nombres: Record<keyof typeof EASE, string> = {
      estandar: "--ease-estandar", entrada: "--ease-entrada", salida: "--ease-salida", enfasis: "--ease-enfasis", enfasisSalida: "--ease-enfasis-salida",
    };
    for (const [k, v] of Object.entries(EASE)) expect(valor(nombres[k as keyof typeof EASE])).toBe(`cubic-bezier(${v.join(", ")})`);
  });

  it("la curva parte en 0, llega a 1 y nunca retrocede", () => {
    for (const v of Object.values(EASE)) {
      const f = curva(v);
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
      let antes = 0;
      for (let t = 0.05; t < 1; t += 0.05) {
        const y = f(t);
        expect(y).toBeGreaterThanOrEqual(antes - 1e-6);
        antes = y;
      }
    }
  });

  it("la curva enfática sale rápido: a la mitad ya va casi al final", () => {
    expect(curva(EASE.enfasis)(0.5)).toBeGreaterThan(0.85);
  });
});
