// La memoria que declara LibreDWG tiene que caber en un Worker (128 MB). Ver scripts/memoria-wasm.mjs.
import { describe, expect, it } from "vitest";
// @ts-expect-error: módulo .mjs del script de instalación, sin tipos.
import { leerMemoria, limitarMemoria } from "../scripts/memoria-wasm.mjs";

const MB = 1024 * 1024;

// node:fs sin tipos de Node (el proyecto usa los de Workers). Vitest corre en backend/files.
const fs = (await import("node:fs" as string)) as { existsSync(r: string): boolean; readFileSync(r: string): Uint8Array };
const VENDOR = "src/vendor/libredwg-web.wasm";

/** Módulo mínimo: solo una memoria exportada (inicial y máxima en páginas). */
const modulo = (inicial: number[], maxima: number[]) =>
  Uint8Array.from([
    0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00,
    5, 2 + inicial.length + maxima.length, 1, 1, ...inicial, ...maxima,
    7, 5, 1, 1, 0x6d, 2, 0, // export "m" = memoria 0
  ]);

describe("memoria del .wasm", () => {
  it("lee y cambia la memoria, y el módulo sigue siendo válido", async () => {
    const original = modulo([0x80, 0x80, 0x01], [0x80, 0x80, 0x04]); // 16384 y 65536 páginas: 1 GB y 4 GB
    expect(leerMemoria(original)).toEqual({ inicial: 1024 * MB, maxima: 4096 * MB });
    const chico = limitarMemoria(original, 16 * MB, 96 * MB);
    expect(leerMemoria(chico)).toEqual({ inicial: 16 * MB, maxima: 96 * MB });
    // En Node (vitest) instantiate con bytes devuelve { module, instance }; los tipos son los de Workers.
    const { instance } = (await WebAssembly.instantiate(chico)) as unknown as { instance: WebAssembly.Instance };
    const m = instance.exports.m as WebAssembly.Memory;
    expect(m.buffer.byteLength).toBe(16 * MB);
    m.grow(1);
    expect(() => m.grow(96 * 16)).toThrow(); // pasar el máximo falla en vez de pedir más
  });

  it("rechaza tamaños que no son páginas enteras", () => {
    expect(() => limitarMemoria(modulo([1], [2]), 1000, 96 * MB)).toThrow(/páginas/);
  });

  // src/vendor lo genera el postinstall (make install). Si se actualiza LibreDWG, esto avisa.
  it.runIf(fs.existsSync(VENDOR))("LibreDWG instalado cabe en un Worker", () => {
    const m = leerMemoria(fs.readFileSync(VENDOR));
    expect(m.inicial).toBeLessThanOrEqual(16 * MB);
    expect(m.maxima).toBeLessThanOrEqual(96 * MB);
  });
});
