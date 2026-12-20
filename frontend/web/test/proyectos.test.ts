import { describe, expect, test } from "bun:test";

import { filtrarProyectos } from "@/lib/proyectos";

const p = (nombre: string, descripcion: string, actualizado_en: string) => ({ nombre, descripcion, actualizado_en });
const lista = [
  p("Edificio Ñuñoa", "Torre de 12 pisos", "2026-12-01T10:00:00Z"),
  p("casa los aromos", "Vivienda unifamiliar en Peñalolén", "2026-12-15T10:00:00Z"),
  p("Ampliación colegio", "Gimnasio y salas", "2026-11-20T10:00:00Z"),
];
const nombres = (texto: string, orden: "recientes" | "nombre") => filtrarProyectos(lista, texto, orden).map((x) => x.nombre);

describe("filtrarProyectos", () => {
  test("sin texto: recientes primero, sin tocar la lista original", () => {
    expect(nombres("", "recientes")).toEqual(["casa los aromos", "Edificio Ñuñoa", "Ampliación colegio"]);
    expect(lista[0].nombre).toBe("Edificio Ñuñoa");
  });
  test("por nombre, sin distinguir mayúsculas ni tildes", () => {
    expect(nombres("", "nombre")).toEqual(["Ampliación colegio", "casa los aromos", "Edificio Ñuñoa"]);
  });
  test("busca en nombre y descripción, sin tildes ni mayúsculas", () => {
    expect(nombres("AMPLIACION", "recientes")).toEqual(["Ampliación colegio"]);
    expect(nombres("penalolen", "recientes")).toEqual(["casa los aromos"]);
    expect(nombres("  pisos ", "recientes")).toEqual(["Edificio Ñuñoa"]);
    expect(nombres("nada", "nombre")).toEqual([]);
  });
});
