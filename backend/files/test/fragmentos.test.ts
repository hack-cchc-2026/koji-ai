import { describe, expect, it } from "vitest";
import { consultaFts, cortarEnFragmentos, tituloDeLinea } from "../src/fragmentos";

describe("tituloDeLinea", () => {
  it("reconoce artículos y títulos Markdown", () => {
    expect(tituloDeLinea("Artículo 4.1.2. Altura mínima")).toBe("Artículo 4.1.2. Altura mínima");
    expect(tituloDeLinea("ARTÍCULO 12 Estacionamientos")).toBe("ARTÍCULO 12 Estacionamientos");
    expect(tituloDeLinea("Art. 5°.- Antejardines")).toBe("Art. 5°.- Antejardines");
    expect(tituloDeLinea("**Artículo 3 bis.** Texto")).toBe("Artículo 3 bis. Texto");
    expect(tituloDeLinea("## Título II")).toBe("Título II");
  });
  it("no confunde una cita dentro de un párrafo", () => {
    expect(tituloDeLinea("según el artículo 5 de la ley")).toBeNull();
    expect(tituloDeLinea("Las mansardas se regirán por el Artículo 4.1.3.")).toBeNull();
    expect(tituloDeLinea("Artículos varios")).toBeNull();
  });
});

describe("cortarEnFragmentos", () => {
  const md = [
    "# Ordenanza",
    "Introducción.",
    "",
    "Artículo 1. Ámbito",
    "Se aplica al sector centro.",
    "",
    "ARTÍCULO 2. Alturas",
    "La altura mínima es 2,35 m.",
    "",
    "Art. 3. Antejardines",
    "Mínimo 3 m.",
  ].join("\n");

  it("corta por artículo y conserva el título en el texto", () => {
    const f = cortarEnFragmentos(md);
    expect(f.map((x) => x.titulo)).toEqual(["Ordenanza", "Artículo 1. Ámbito", "ARTÍCULO 2. Alturas", "Art. 3. Antejardines"]);
    expect(f[2].texto).toBe("ARTÍCULO 2. Alturas\nLa altura mínima es 2,35 m.");
    expect(f.map((x) => x.orden)).toEqual([0, 1, 2, 3]);
    expect(f.every((x) => x.pagina === null)).toBe(true);
  });

  it("anota la página según dónde empieza cada fragmento", () => {
    const pag1 = "Artículo 1. Uno\nTexto uno.\n\n";
    const pag2 = "Artículo 2. Dos\nTexto dos.\n\n";
    const f = cortarEnFragmentos(pag1 + pag2, [0, pag1.length]);
    expect(f.map((x) => x.pagina)).toEqual([1, 2]);
  });

  it("sin títulos, corta en trozos de ~1.500 caracteres entre párrafos", () => {
    const parrafo = "palabra ".repeat(60).trim(); // ~480 caracteres
    const texto = Array(10).fill(parrafo).join("\n\n");
    const f = cortarEnFragmentos(texto);
    expect(f.length).toBeGreaterThan(2);
    expect(f.every((x) => x.titulo === null && x.texto.length <= 1500)).toBe(true);
    expect(f.map((x) => x.texto).join(" ").replace(/\s+/g, " ")).toBe(texto.replace(/\s+/g, " "));
  });
});

describe("consultaFts", () => {
  it("cita cada palabra y deja la última como prefijo", () => {
    expect(consultaFts("altura mínima")).toBe('"altura" "mínima"*');
    expect(consultaFts("artículo 4.1.2")).toBe('"artículo" "4.1.2"*');
  });
  it("neutraliza operadores y comillas", () => {
    expect(consultaFts('"; DROP TABLE x -- OR NEAR(')).toBe('"DROP" "TABLE" "x" "OR" "NEAR"*');
    expect(consultaFts("  ?? ")).toBeNull();
  });
});
