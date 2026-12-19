import { describe, expect, it } from "vitest";
import { vistaPlano } from "../src/svg";
import { extraerPlano, firmaVersion, huellaEntidad, nombreVersionCad, type BaseDwg, type DefinicionBloque, type EntidadDwg } from "../src/plano";

const comun = { layer: "Arquitectura", ownerBlockRecordSoftId: "1F", colorIndex: 256 };
const p = (x: number, y: number) => ({ x, y, z: 0 });

function base(): BaseDwg {
  return {
    header: { INSUNITS: 4 },
    tables: { LAYER: { entries: [{ name: "0", colorIndex: 7 }, { name: "Arquitectura", colorIndex: 2 }, { name: "Oculta", colorIndex: -5, off: true }] } },
    entities: [
      // Recinto de 4000 × 3000 mm (12 m²), cerrado (bandera 512 de LWPOLYLINE en LibreDWG).
      { ...comun, type: "LWPOLYLINE", handle: "A1", flag: 512, vertices: [{ x: 0, y: 0, bulge: 0 }, { x: 4000, y: 0, bulge: 0 }, { x: 4000, y: 3000, bulge: 0 }, { x: 0, y: 3000, bulge: 0 }] },
      // Recinto interior más chico: el texto "BAÑO" cae en él y no en el grande.
      { ...comun, type: "LWPOLYLINE", handle: "A2", flag: 512, vertices: [{ x: 3000, y: 2000, bulge: 0 }, { x: 4000, y: 2000, bulge: 0 }, { x: 4000, y: 3000, bulge: 0 }, { x: 3000, y: 3000, bulge: 0 }] },
      { ...comun, type: "TEXT", handle: "T1", text: "DORMITORIO", startPoint: p(1500, 1500), endPoint: p(0, 0), textHeight: 200 },
      { ...comun, type: "MTEXT", handle: "T2", text: "{\\fArial;BAÑO}", insertionPoint: p(3500, 2500), textHeight: 100 },
      { ...comun, type: "LINE", handle: "L1", startPoint: p(0, 0), endPoint: p(10, 10) },
      { ...comun, type: "CIRCLE", handle: "C1", center: p(5, 5), radius: 2 },
      { ...comun, type: "INSERT", handle: "I1", name: "PUERTA", insertionPoint: p(100, 0), attribs: [] },
      { ...comun, type: "INSERT", handle: "I2", name: "PUERTA", insertionPoint: p(200, 0), attribs: [] },
      { ...comun, type: "DIMENSION", handle: "D1", measurement: 4000, text: "", textPoint: p(2000, -300), definitionPoint: p(0, 0) },
      { ...comun, type: "VIEWPORT", handle: "V1" },
    ] as EntidadDwg[],
  };
}

describe("extraerPlano", () => {
  const x = extraerPlano(base(), "dwg", "AC1032 (AutoCAD 2018)");

  it("cuenta entidades por tipo y por capa, sin el espacio papel", () => {
    expect(x.entidades.length).toBe(9);
    expect(x.conteo_por_tipo).toMatchObject({ LWPOLYLINE: 2, TEXT: 1, MTEXT: 1, INSERT: 2, DIMENSION: 1 });
    expect(x.conteo_por_tipo.VIEWPORT).toBeUndefined();
    expect(x.capas.find((c) => c.nombre === "Arquitectura")).toEqual({ nombre: "Arquitectura", entidades: 9, color: 2, apagada: false });
    expect(x.capas.find((c) => c.nombre === "Oculta")?.apagada).toBe(true);
    expect(x.unidades).toBe("mm");
  });

  it("calcula recintos y les asigna la etiqueta del recinto más chico que contiene el texto", () => {
    const [grande, chico] = x.recintos;
    expect(grande).toMatchObject({ area: 12_000_000, perimetro: 14_000, vertices: 4, centro: [2000, 1500], etiqueta: "DORMITORIO" });
    expect(chico).toMatchObject({ area: 1_000_000, etiqueta: "BAÑO" });
  });

  it("textos limpios, cotas y bloques", () => {
    expect(x.textos.map((t) => t.texto)).toEqual(["DORMITORIO", "BAÑO"]);
    expect(x.cotas).toEqual([{ valor: 4000, texto: null, capa: "Arquitectura", x: 2000, y: -300 }]);
    expect(x.bloques).toEqual([{ nombre: "PUERTA", cantidad: 2, ejemplos: [{ x: 100, y: 0, capa: "Arquitectura" }, { x: 200, y: 0, capa: "Arquitectura" }] }]);
  });

  it("geometría y caja de las entidades dibujables", () => {
    const linea = x.entidades.find((e) => e.h === "L1")!;
    expect(linea.geo).toEqual({ k: "l", p: [0, 0, 10, 10] });
    expect(x.entidades.find((e) => e.h === "C1")!.b).toEqual([3, 3, 7, 7]);
    expect(x.entidades.find((e) => e.h === "A1")!.geo).toEqual({ k: "p", p: [0, 0, 4000, 0, 4000, 3000, 0, 3000], cerrada: true });
    expect(x.limites?.[2]).toBeGreaterThanOrEqual(4000);
  });

  it("resumen en Markdown con capas y recintos en m²", () => {
    expect(x.resumen_md).toContain("| DORMITORIO | Arquitectura | 12 m² | 14 m |");
    expect(x.resumen_md).toContain("PUERTA: 2");
  });
});

describe("geometría de bloques", () => {
  // EQUIPO: rectángulo de 2 × 1 con punto base en (1, 0) y un PERNO anidado (círculo r 0.25).
  const bloques = {
    BLOCK_RECORD: {
      entries: [
        { name: "PERNO", basePoint: p(0, 0), entities: [{ ...comun, type: "CIRCLE", handle: "B1", center: p(0, 0), radius: 0.25 }] },
        {
          name: "EQUIPO",
          basePoint: p(1, 0),
          entities: [
            { ...comun, type: "LWPOLYLINE", handle: "B2", flag: 512, vertices: [p(0, 0), p(2, 0), p(2, 1), p(0, 1)] },
            { ...comun, type: "TEXT", handle: "B3", text: "EQ", startPoint: p(0, 0), endPoint: p(0, 0), textHeight: 1 },
            { ...comun, type: "INSERT", handle: "B4", name: "PERNO", insertionPoint: p(1, 0.5), attribs: [] },
          ],
        },
      ] as DefinicionBloque[],
    },
  };
  const extraer = (insert: Record<string, unknown>) =>
    extraerPlano(
      { tables: { ...base().tables, ...bloques }, entities: [{ ...comun, type: "INSERT", handle: "I", name: "EQUIPO", attribs: [], ...insert } as EntidadDwg] },
      "dxf",
      "x",
    ).entidades[0];

  it("expande el bloque con anidados, sin textos, y su caja es la de las partes", () => {
    const e = extraer({ insertionPoint: p(10, 5) });
    expect(e.partes).toEqual([
      { k: "p", p: [9, 5, 11, 5, 11, 6, 9, 6], cerrada: true },
      { k: "c", c: [10, 5.5], r: 0.25 },
    ]);
    expect(e.b).toEqual([9, 5, 11, 6]);
  });

  it("aplica escala y rotación", () => {
    const e = extraer({ insertionPoint: p(10, 5), xScale: 2, yScale: 2, rotation: Math.PI / 2 });
    expect(e.b![0]).toBeCloseTo(8);
    expect(e.b![1]).toBeCloseTo(3);
    expect(e.b![2]).toBeCloseTo(10);
    expect(e.b![3]).toBeCloseTo(7);
    const perno = e.partes![1] as { k: "c"; c: [number, number]; r: number };
    expect(perno.c[0]).toBeCloseTo(9);
    expect(perno.c[1]).toBeCloseTo(5);
    expect(perno.r).toBeCloseTo(0.5);
  });

  it("con escala dispareja el círculo queda como polilínea cerrada", () => {
    const e = extraer({ insertionPoint: p(0, 0), xScale: 2, yScale: 1 });
    expect(e.partes![1]).toMatchObject({ k: "p", cerrada: true });
  });

  it("MINSERT repite el bloque en filas y columnas", () => {
    const e = extraer({ insertionPoint: p(0, 0), columnCount: 3, rowCount: 2, columnSpacing: 5, rowSpacing: 4 });
    expect(e.partes).toHaveLength(12);
    expect(e.b).toEqual([-1, 0, 11, 5]);
  });

  it("conserva el nombre y plantas grandes sin entregar geometría truncada", () => {
    const serie = { insertionPoint: p(0, 0), columnCount: 40, columnSpacing: 5, rowSpacing: 4 };
    const grande = extraer({ ...serie, rowCount: 35 });
    expect(grande.nombreBloque).toBe("EQUIPO");
    expect(grande.partes).toHaveLength(2800);
    expect(extraer({ ...serie, rowCount: 60 }).partes).toBeUndefined();
  });

  it("la vista SVG dibuja las partes del bloque", () => {
    const e = extraer({ insertionPoint: p(10, 5) });
    expect(vistaPlano([e], e.b)).toContain("<circle");
  });

  it("sin definición el bloque queda como su punto de inserción", () => {
    const x = extraerPlano(base(), "dwg", "x");
    expect(x.entidades.find((e) => e.h === "I1")).toMatchObject({ b: [100, 0, 100, 0] });
    expect(x.entidades.find((e) => e.h === "I1")!.partes).toBeUndefined();
  });
});

describe("huella de entidad", () => {
  const linea = { ...comun, type: "LINE", handle: "8B", startPoint: p(1, 2), endPoint: p(3, 4) } as EntidadDwg;
  it("no cambia con el handle ni con ruido de punto flotante", () => {
    expect(huellaEntidad({ ...linea, handle: "FF", ownerBlockRecordSoftId: "99" })).toBe(huellaEntidad(linea));
    expect(huellaEntidad({ ...linea, startPoint: p(1 + 1e-9, 2) })).toBe(huellaEntidad(linea));
  });
  it("cambia si cambia la geometría o la capa", () => {
    expect(huellaEntidad({ ...linea, endPoint: p(3, 4.01) })).not.toBe(huellaEntidad(linea));
    expect(huellaEntidad({ ...linea, layer: "Otra" })).not.toBe(huellaEntidad(linea));
  });
});

describe("versión de CAD", () => {
  it("lee la firma de DWG y de DXF", () => {
    expect(nombreVersionCad(firmaVersion(new TextEncoder().encode("AC1032\0\0"), "dwg"))).toBe("AC1032 (AutoCAD 2018)");
    const dxf = "  0\r\nSECTION\r\n  2\r\nHEADER\r\n  9\r\n$ACADVER\r\n  1\r\nAC1015\r\n";
    expect(firmaVersion(new TextEncoder().encode(dxf), "dxf")).toBe("AC1015");
    expect(nombreVersionCad(null)).toBe("desconocida");
  });
});
