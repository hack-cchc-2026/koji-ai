import { describe, expect, it } from "vitest";
import { avisoSinIA, extraerJson, leerConIA, normalizarLectura, promptLectura } from "../src/lectura-ia";
import type { PlanoExtraccion } from "../src/tipos";

const x = {
  tipo: "plano", formato: "dwg", version_cad: "AC1032", unidades: "mm", limites: null,
  capas: [
    { nombre: "E-ENCHUFES", entidades: 5, color: null, apagada: false },
    { nombre: "A-MUROS", entidades: 9, color: null, apagada: false },
  ],
  conteo_por_tipo: {}, cotas: [], entidades: [], resumen_md: "", advertencias: [],
  textos: [{ texto: "BAÑO", capa: "A-MUROS", x: 0, y: 0, altura: 200 }],
  bloques: [{ nombre: "ENCHUFE", cantidad: 5, ejemplos: [{ x: 0, y: 0, capa: "E-ENCHUFES" }] }],
  recintos: [{ capa: "A-MUROS", area: 1, perimetro: 4, vertices: 4, centro: [0, 0], etiqueta: "BAÑO" }],
} satisfies PlanoExtraccion;

describe("promptLectura", () => {
  it("lista capas con sus textos y bloques, y las etiquetas de recintos", () => {
    const p = promptLectura(x);
    expect(p).toContain('- A-MUROS (9) textos: "BAÑO"');
    expect(p).toContain("- E-ENCHUFES (5) bloques: ENCHUFE");
    expect(p).toContain("Etiquetas de recintos: BAÑO");
  });
});

describe("normalizarLectura", () => {
  it("descarta capas y recintos que no existen y disciplinas desconocidas", () => {
    const l = normalizarLectura(
      {
        resumen: "Planta eléctrica",
        capas: [
          { capa: "E-ENCHUFES", disciplina: "electrico", descripcion: "enchufes" },
          { capa: "INVENTADA", disciplina: "gas", descripcion: "" },
          { capa: "A-MUROS", disciplina: "muros", descripcion: "" },
          { capa: "E-ENCHUFES", disciplina: "gas", descripcion: "repetida" },
        ],
        recintos: [{ etiqueta: "BAÑO", uso: "baño" }, { etiqueta: "LIVING", uso: "estar" }],
        alertas: ["Falta cuadro de cargas", 3],
      },
      x,
      "m",
    );
    expect(l).toEqual({
      modelo: "m",
      resumen: "Planta eléctrica",
      capas: [
        { capa: "E-ENCHUFES", disciplina: "electrico", descripcion: "enchufes" },
        { capa: "A-MUROS", disciplina: "otra", descripcion: "" },
      ],
      recintos: [{ etiqueta: "BAÑO", uso: "baño" }],
      alertas: ["Falta cuadro de cargas"],
    });
  });
  it("sin resumen no hay lectura", () => {
    expect(normalizarLectura({ capas: [] }, x, "m")).toBeNull();
    expect(normalizarLectura(null, x, "m")).toBeNull();
  });
});

describe("leerConIA", () => {
  it("sin clave no llama", async () => {
    await expect(leerConIA({}, x)).rejects.toThrow(/OPENCODE_API_KEY/);
  });
  it("lee el JSON aunque venga en un bloque ```json", async () => {
    const f = (async () =>
      Response.json({ choices: [{ message: { content: '```json\n{"resumen":"ok","capas":[],"recintos":[],"alertas":[]}\n```' } }] })) as unknown as typeof fetch;
    const l = await leerConIA({ OPENCODE_API_KEY: "k" }, x, f);
    expect(l.resumen).toBe("ok");
    expect(l.modelo).toBe("glm-5.3-flash");
  });
  it("extraerJson devuelve null si no hay JSON", () => {
    expect(extraerJson("sin json")).toBeNull();
  });
});

describe("avisoSinIA", () => {
  it("dice en español que la IA no respondió a tiempo", () => {
    const e = new DOMException("The operation was aborted due to timeout", "TimeoutError");
    expect(avisoSinIA(e)).toBe("La clasificación con IA no respondió a tiempo; se usaron los nombres de capa. Puedes reprocesar el plano.");
  });
  it("y que falló si el error es otro", () => {
    expect(avisoSinIA(new Error("401"))).toBe("La clasificación con IA falló; se usaron los nombres de capa. Puedes reprocesar el plano.");
  });
});
