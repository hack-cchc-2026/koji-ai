import { describe, expect, it } from "vitest";
import { htmlAMarkdown } from "../src/html";
import { leerNorma } from "../src/norma";
import { validarContenido } from "../src/validacion";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("norma en HTML", () => {
  it("convierte títulos, párrafos, listas y entidades; descarta scripts y estilos", () => {
    const md = htmlAMarkdown(
      `<html><head><title>x</title><style>p{}</style></head><body><script>alert(1)</script>
       <h2>Art&iacute;culo 4.1.2</h2><p>Los recintos tendr&aacute;n &nbsp;2,3&nbsp;m&sup2;.</p>
       <ul><li>uno</li><li>dos</li></ul><table><tr><td>A</td><td>B</td></tr></table></body></html>`,
    );
    expect(md).toContain("## Artículo 4.1.2");
    expect(md).toContain("Los recintos tendrán 2,3 m².");
    expect(md).toContain("- uno\n- dos");
    expect(md).toContain("A | B");
    expect(md).not.toMatch(/alert|p\{\}|<\w/);
  });

  it("se lee como norma y se corta en fragmentos por artículo", async () => {
    const html = `<body><h3>Artículo 1</h3><p>Texto uno.</p><h3>Artículo 2</h3><p>Texto dos.</p></body>`;
    const r = await leerNorma(bytes(html), "html", "general");
    expect(r.extraccion.metodo).toBe("html");
    expect(r.extraccion.fragmentos.length).toBeGreaterThanOrEqual(2);
  });

  it("valida que sea HTML en UTF-8", () => {
    expect(validarContenido("html", bytes("<p>hola</p>"))).toBeNull();
    expect(validarContenido("htm", bytes("solo texto"))).toMatch(/HTML/);
    expect(validarContenido("html", new Uint8Array([0xff, 0xfe, 0x3c]))).toMatch(/UTF-8/);
  });
});
