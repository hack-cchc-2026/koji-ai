import { describe, expect, it } from "vitest";
import { limpiarNombreArchivo, validarContenido } from "../src/validacion";

const bytes = (s: string) => new TextEncoder().encode(s);

describe("validarContenido", () => {
  it("acepta firmas correctas", () => {
    expect(validarContenido("dwg", bytes("AC1032xxxx"))).toBeNull();
    expect(validarContenido("pdf", bytes("%PDF-1.7"))).toBeNull();
    expect(validarContenido("docx", new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0]))).toBeNull();
    expect(validarContenido("dxf", bytes("  0\nSECTION\n  2\nHEADER"))).toBeNull();
    expect(validarContenido("md", bytes("# Título ñ"))).toBeNull();
  });
  it("rechaza contenido que no corresponde a la extensión", () => {
    expect(validarContenido("dwg", bytes("%PDF-1.7"))).toMatch(/DWG/);
    expect(validarContenido("pdf", bytes("hola"))).toMatch(/PDF/);
    expect(validarContenido("docx", bytes("hola"))).toMatch(/Word/);
    expect(validarContenido("dxf", bytes("AutoCAD Binary DXF\r\n"))).toMatch(/binario/);
    expect(validarContenido("txt", new Uint8Array([0xff, 0xfe, 0x41]))).toMatch(/UTF-8/);
  });
});

describe("limpiarNombreArchivo", () => {
  it("quita carpetas y caracteres de control", () => {
    expect(limpiarNombreArchivo("../../etc/planta.dwg")).toBe("planta.dwg");
    expect(limpiarNombreArchivo("C:\\obra\\Planta 1.dwg")).toBe("Planta 1.dwg");
    expect(limpiarNombreArchivo("a\u0000b.md")).toBe("ab.md");
    expect(limpiarNombreArchivo("")).toBe("archivo");
  });
});
