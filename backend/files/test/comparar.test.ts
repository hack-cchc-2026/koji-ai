import { describe, expect, it } from "vitest";
import { compararNormas, compararPlanos, diffEntidades } from "../src/comparar";
import type { EntidadPlano } from "../src/tipos";

const linea = (h: string, g: string, c = "Muros"): EntidadPlano => ({ h, t: "LINE", c, g, b: [0, 0, 1, 1], geo: { k: "l", p: [0, 0, 1, 1] } });
const texto = (h: string, s: string): EntidadPlano => ({ h, t: "TEXT", c: "Textos", g: "t-" + s, b: [0, 0, 1, 1], geo: { k: "t", p: [0, 0], s, h: 1 } });

describe("diff de planos", () => {
  it("por handle: agregadas, eliminadas y modificadas", () => {
    const a = [linea("1", "a"), linea("2", "b"), linea("3", "c"), texto("4", "SALA")];
    const b = [linea("1", "a"), linea("2", "B"), linea("5", "e", "Puertas"), texto("4", "LIVING")];
    const r = compararPlanos(a, b);
    expect(r.metodo).toBe("handle");
    expect(r.resumen).toEqual({ agregadas: 1, eliminadas: 1, modificadas: 2, sin_cambio: 1 });
    expect(r.textos).toEqual([{ cambio: "modificado", antes: "SALA", despues: "LIVING", capa: "Textos" }]);
    expect(r.por_capa.find((c) => c.capa === "Muros")).toEqual({ capa: "Muros", agregadas: 0, eliminadas: 1, modificadas: 1 });
    expect(r.por_capa.find((c) => c.capa === "Puertas")?.agregadas).toBe(1);
    expect(r.svg).toContain("#56b4e9");
    expect(r.svg).toContain("#e69f00");
    expect(r.svg).toContain("stroke-dasharray");
    expect(r.svg).toContain('data-capa="eliminado"');
    expect(r.zonas.length).toBe(1);
    expect(r.cambios).toEqual({ agregadas: ["5"], eliminadas: ["3"], modificadas: ["2", "4"] });
    expect(r.zonas[0]).toMatchObject({ agregadas: 1, eliminadas: 1, modificadas: 2 });
  });

  it("agrupa los cambios lejanos en zonas distintas", () => {
    const en = (h: string, g: string, x: number): EntidadPlano => ({ h, t: "LINE", c: "Muros", g, b: [x, 0, x + 1, 1], geo: { k: "l", p: [x, 0, x + 1, 1] } });
    const base = Array.from({ length: 20 }, (_, i) => en(`s${i}`, `s${i}`, i * 5));
    const r = compararPlanos([...base, en("1", "a", 0), en("2", "b", 95)], [...base, en("1", "A", 0), en("2", "B", 95)]);
    expect(r.zonas.length).toBe(2);
    expect(r.zonas[0].caja[0]).toBeLessThan(r.zonas[1].caja[0]);
  });

  it("si casi ningún handle coincide, compara por huella (multiconjunto)", () => {
    const a = [linea("1", "a"), linea("2", "a"), linea("3", "b"), linea("4", "c")];
    const b = [linea("10", "a"), linea("11", "b"), linea("12", "d"), linea("13", "c")];
    const r = diffEntidades(a, b);
    expect(r.metodo).toBe("huella");
    expect(r.sinCambio.length).toBe(3);
    expect(r.eliminadas.map((e) => e.g)).toEqual(["a"]);
    expect(r.agregadas.map((e) => e.g)).toEqual(["d"]);
    expect(r.modificadas).toEqual([]);
  });

  it("versiones idénticas no tienen cambios", () => {
    const a = [linea("1", "a"), texto("2", "x")];
    expect(compararPlanos(a, a).resumen).toEqual({ agregadas: 0, eliminadas: 0, modificadas: 0, sin_cambio: 2 });
  });
});

describe("diff de normas", () => {
  const a = [
    "# Ordenanza", "", "Artículo 1. Ámbito", "Línea a1", "Línea a2", "Línea a3", "Línea a4", "Línea a5", "Línea a6", "Línea a7",
    "", "Artículo 2. Alturas", "La altura mínima es 2,35 m.", "Otra línea.", "",
  ].join("\n");
  const b = a.replace("Línea a2", "Línea a2 cambiada").replace("Línea a7", "Línea a7 cambiada").replace("2,35", "2,40") + "\nArtículo 3. Nuevo\nTexto nuevo.\n";

  it("cuenta líneas y agrupa por artículo con 3 líneas de contexto", () => {
    const r = compararNormas(a, b);
    expect(r.resumen).toEqual({ lineas_agregadas: 6, lineas_eliminadas: 3, fragmentos_cambiados: 3 });
    expect(r.bloques.map((x) => x.titulo)).toEqual(["Artículo 1. Ámbito", "Artículo 2. Alturas", "Artículo 3. Nuevo"]);

    // En el artículo 1 los dos cambios están a 4 líneas: el contexto se junta en un solo bloque.
    const art1 = r.bloques[0].lineas;
    expect(art1[0]).toEqual({ tipo: " ", texto: "Artículo 1. Ámbito", na: 3, nb: 3 });
    expect(art1.filter((l) => l.tipo === "-").map((l) => l.texto)).toEqual(["Línea a2", "Línea a7"]);
    expect(art1.at(-1)).toEqual({ tipo: " ", texto: "", na: 11, nb: 11 });

    const art2 = r.bloques[1].lineas;
    expect(art2.find((l) => l.tipo === "-")).toEqual({ tipo: "-", texto: "La altura mínima es 2,35 m.", na: 13, nb: null });
    expect(art2.find((l) => l.tipo === "+")).toEqual({ tipo: "+", texto: "La altura mínima es 2,40 m.", na: null, nb: 13 });
  });

  it("separa cambios lejanos dentro del mismo artículo", () => {
    const lineas = ["Artículo 1. Largo", ...Array.from({ length: 20 }, (_, i) => `l${i}`)];
    const b2 = lineas.map((l) => (l === "l1" || l === "l18" ? l + "!" : l));
    const r = compararNormas(lineas.join("\n"), b2.join("\n"));
    expect(r.bloques.length).toBe(2);
    expect(r.bloques.every((x) => x.titulo === "Artículo 1. Largo")).toBe(true);
    expect(r.resumen.fragmentos_cambiados).toBe(1);
  });

  it("textos iguales no tienen bloques", () => {
    expect(compararNormas(a, a)).toEqual({ resumen: { lineas_agregadas: 0, lineas_eliminadas: 0, fragmentos_cambiados: 0 }, bloques: [] });
  });
});
