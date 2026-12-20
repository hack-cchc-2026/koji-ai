import { describe, expect, test } from "bun:test";

import { coord, leerConsulta, tieneJsonLargo } from "@/lib/consulta-cad";

const muestra = [
  { texto: "MUROS Y VIGAS DE HORMIGÓN", capa: "0", x: 35.2712, y: -12.4588, altura: 0.075 },
  { texto: "RED DE GAS NATURAL", capa: "GAS", x: 10, y: 4.5, altura: 0.1 },
  { texto: "LLAVE DE PASO GAS", capa: "GAS", x: 1.005, y: 2, altura: 0.1 },
  { texto: "MEDIDOR GAS", capa: "GAS", x: 3, y: 3, altura: 0.1 },
];
const EJEMPLO =
  'Consulta {"herramienta":"buscar_textos","plano":"principal","capa":null,"contiene":"GAS","zona":null} → ' +
  JSON.stringify({ total: 11, muestra });

describe("leerConsulta", () => {
  test("buscar_textos del Registro", () => {
    const c = leerConsulta(EJEMPLO)!;
    expect(c.frase).toBe("Buscó textos con «GAS» en el plano principal");
    expect(c.resultado).toBe("11 resultados");
    expect(c.ejemplos).toEqual([
      "MUROS Y VIGAS DE HORMIGÓN · capa 0 · (35,27; −12,46)",
      "RED DE GAS NATURAL · capa GAS · (10; 4,5)",
      "LLAVE DE PASO GAS · capa GAS · (1,01; 2)",
    ]);
    expect(c.datos).toContain('"x": 35.27');
    expect(c.datos).toContain('"herramienta": "buscar_textos"');
  });

  test("respuesta recortada a 3000 caracteres: cuenta y ejemplos completos", () => {
    const c = leerConsulta(EJEMPLO.slice(0, EJEMPLO.indexOf("LLAVE")))!;
    expect(c.resultado).toBe("11 resultados");
    expect(c.ejemplos).toHaveLength(2);
    expect(c.datos).toContain("(recortada)");
  });

  test("entidades de una capa en una zona", () => {
    const c = leerConsulta(
      'Consulta {"herramienta":"read_entidades","plano":"segundo","capa":"EL-CIRC","contiene":null,"zona":[10,5,20,8.256]} → ' +
        JSON.stringify({ total: 42, muestra: [{ h: "1A", t: "LWPOLYLINE", c: "EL-CIRC", b: [11.5, 6, 12, 7] }] }),
    )!;
    expect(c.frase).toBe("Revisó la capa EL-CIRC en la zona (x 10–20, y 5–8,26) en el segundo plano");
    expect(c.resultado).toBe("42 entidades");
    expect(c.ejemplos).toEqual(["LWPOLYLINE · capa EL-CIRC · (11,5; 6)"]);
  });

  test("interferencias", () => {
    const r = { revisados: { cuerpos: 3 }, grupos: [{ nivel: "alto", regla: "tubería cruza muro", capas: ["GAS", "MUROS"], handles: [], punto: [1.234, -2] }], advertencias: [] };
    const c = leerConsulta(`Consulta {"herramienta":"detect_choques","plano":"principal","capa":"GAS","contiene":null,"zona":null} → ${JSON.stringify(r)}`)!;
    expect(c.frase).toBe("Buscó interferencias en la capa GAS en el plano principal");
    expect(c.resultado).toBe("1 cruce");
    expect(c.ejemplos).toEqual(["tubería cruza muro · GAS / MUROS · (1,23; −2)"]);
  });

  test("aviso en palabras", () => {
    const c = leerConsulta('Consulta {"herramienta":"detect_choques","plano":"principal","capa":null,"contiene":null,"zona":null} → Zona demasiado amplia. No se evaluaron choques.')!;
    expect(c.resultado).toBe("Zona demasiado amplia. No se evaluaron choques.");
  });

  test("lo que no se entiende queda como está", () => {
    expect(leerConsulta("Consulta incompleta. Conservo la revisión preliminar.")).toBeNull();
    expect(leerConsulta('Consulta {"herramienta":')).toBeNull();
    expect(leerConsulta("Reviso el plano.")).toBeNull();
  });
});

test("coord y JSON largo", () => {
  expect(coord(-12.4588)).toBe("−12,46");
  expect(tieneJsonLargo("Datos " + JSON.stringify({ muestra }))).toBe(true);
  expect(tieneJsonLargo("Leo las {3} observaciones")).toBe(false);
});
