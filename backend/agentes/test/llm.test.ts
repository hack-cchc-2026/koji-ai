import { describe, expect, it } from "vitest";
import { z } from "zod";
import { extraerJson, pedirJson, validarJson, type ConfigLLM } from "../src/llm";

const respuesta = (content: string, total_tokens = 100) =>
  new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { total_tokens } }));

function cfg(respuestas: string[], vistas: unknown[] = []): ConfigLLM {
  let i = 0;
  return {
    base_url: "https://llm.test/v1/",
    modelo: "m",
    api_key: "k",
    max_tokens: 10,
    timeout_ms: 1000,
    fetch: (async (_url: string, init: RequestInit) => {
      vistas.push(JSON.parse(init.body as string));
      return respuesta(respuestas[i++] ?? "");
    }) as unknown as typeof fetch,
  };
}

const esquema = z.object({ n: z.number() });

describe("extraerJson", () => {
  it("quita bloques ```json y texto alrededor", () => {
    expect(extraerJson('Claro:\n```json\n{"n": 1}\n```')).toEqual({ n: 1 });
    expect(extraerJson('pienso... {"n": 2} listo')).toEqual({ n: 2 });
  });
  it("falla sin JSON", () => {
    expect(() => extraerJson("nada")).toThrow();
  });
});

describe("validarJson", () => {
  it("informa el campo que no cumple", () => {
    const r = validarJson('{"n": "x"}', esquema);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain("n");
  });
});

describe("pedirJson", () => {
  it("reintenta una vez si el JSON no es válido y suma el uso", async () => {
    const vistas: any[] = [];
    const uso = { tokens: 0, llamadas: 0 };
    const v = await pedirJson(cfg(['{"n":"uno"}', '{"n":1}'], vistas), { sistema: "s", usuario: "u", esquema, max_llamadas: 2 }, uso);
    expect(v).toEqual({ n: 1 });
    expect(uso).toEqual({ tokens: 200, llamadas: 2 });
    expect(vistas[1].messages.at(-1).content).toContain("no es válida");
    expect(vistas[0].model).toBe("m");
  });
  it("no pasa del máximo de llamadas", async () => {
    const uso = { tokens: 0, llamadas: 0 };
    await expect(pedirJson(cfg(["no", "no", "no"]), { sistema: "s", usuario: "u", esquema, max_llamadas: 2 }, uso)).rejects.toThrow(/JSON válido/);
    expect(uso.llamadas).toBe(2);
  });
  it("falla claro si el modelo no devuelve texto (se le fueron los tokens razonando)", async () => {
    await expect(pedirJson(cfg([""]), { sistema: "s", usuario: "u", esquema, max_llamadas: 1 }, { tokens: 0, llamadas: 0 })).rejects.toThrow(/razonando/);
  });
  it("sin clave no llama", async () => {
    await expect(pedirJson({ ...cfg([]), api_key: undefined }, { sistema: "s", usuario: "u", esquema, max_llamadas: 1 }, { tokens: 0, llamadas: 0 })).rejects.toThrow(/OPENCODE_API_KEY/);
  });
});
