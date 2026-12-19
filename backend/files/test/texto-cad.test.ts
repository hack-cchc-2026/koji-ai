import { describe, expect, it } from "vitest";
import { limpiarMtext, limpiarTexto } from "../src/texto-cad";

describe("limpiarMtext", () => {
  it("convierte \\P en salto de línea", () => {
    expect(limpiarMtext("Teksto granda.\\PAlia linio.\\PAlia pli.")).toBe("Teksto granda.\nAlia linio.\nAlia pli.");
  });
  it("quita fuentes, alineación, alturas y llaves", () => {
    expect(limpiarMtext("{\\fArial|b1|i0|c0|p34;\\A1;\\H2.5x;DORMITORIO 1}")).toBe("DORMITORIO 1");
    expect(limpiarMtext("\\A1;{\\C1;Baño} {\\W0.8;principal}")).toBe("Baño principal");
  });
  it("respeta llaves y barras escapadas, apilados y unicode", () => {
    expect(limpiarMtext("a\\{b\\}c\\\\d")).toBe("a{b}c\\d");
    expect(limpiarMtext("\\S1^2; pulg")).toBe("1/2 pulg");
    expect(limpiarMtext("Ancho\\~libre \\U+00D8")).toBe("Ancho libre Ø");
  });
  it("quita subrayados y aplica códigos %%", () => {
    expect(limpiarMtext("\\LSALA\\l %%c50 90%%d %%p5")).toBe("SALA Ø50 90° ±5");
  });
});

describe("limpiarTexto", () => {
  it("recorta espacios y códigos %%", () => {
    expect(limpiarTexto("  %%uTítulo%%u  ")).toBe("Título");
    expect(limpiarTexto("100%%%")).toBe("100%");
  });
});
