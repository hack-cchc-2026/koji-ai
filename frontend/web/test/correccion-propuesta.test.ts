import { describe, expect, test } from "bun:test";

import type { Observacion, Revision } from "@/api/agentes-tipos";
import { esquemaCruce, interferenciaDe, interferenciasAResolver, tocaRect } from "@/lib/correccion-propuesta";

const obs = (titulo: string, extra: Partial<Observacion> = {}): Observacion => ({
  id: "X-1", rol: "sanitario", ronda: 1, titulo, detalle: "", severidad: "alta", norma: null, ubicacion: null, respuestas: [], ...extra,
});

describe("interferenciaDe", () => {
  test("lee el título de la comparación de planos, con la ubicación del título", () => {
    expect(interferenciaDe(obs("C1: AGUA-FRIA × E-MURO sin pasada en 6.50, 7.50"))).toEqual({
      id: "C1", tuberia: "AGUA-FRIA", muro: "E-MURO", especialidad: "sanitario", diametro: null, x: 6.5, y: 7.5,
    });
  });

  test("el muro puede ir primero y el diámetro sale del rótulo", () => {
    const i = interferenciaDe(obs("C3: MUROS-HA × ALCANTARILLADO-TUBERIA sin pasada (PVC Ø110) en 9.20, 8.00"));
    expect(i).toMatchObject({ id: "C3", tuberia: "ALCANTARILLADO-TUBERIA", muro: "MUROS-HA", diametro: 110, x: 9.2, y: 8 });
  });

  test("la ubicación de la observación manda sobre la del título", () => {
    const i = interferenciaDe(obs("C1: GAS-RED × E-MURO sin pasada en 1.00, 1.00", { ubicacion: { recinto: null, x: 2, y: 3 } }));
    expect(i).toMatchObject({ especialidad: "gas", x: 2, y: 3 });
  });

  test("en prosa: una cañería que atraviesa un muro", () => {
    const i = interferenciaDe(obs("Cañería de agua fría atraviesa muro estructural", { ubicacion: { recinto: "Cocina", x: 6.5, y: 7.5 } }));
    expect(i).toMatchObject({ id: "X-1", tuberia: "Agua fría", muro: "Muro estructural", especialidad: "sanitario" });
  });

  test("con los elementos del IFC (muro y tubería) aunque el título no lo diga", () => {
    const i = interferenciaDe(obs("Choque en cocina", {
      ubicacion: { recinto: null, x: 1, y: 1 },
      elementos: [{ guid: "a", clase: "IfcWall" }, { guid: "b", clase: "IfcPipeSegment" }],
    }));
    expect(i).not.toBeNull();
  });

  test("no es interferencia: sin ubicación, otra cosa, o dos tuberías", () => {
    expect(interferenciaDe(obs("Cañería de agua fría atraviesa muro estructural"))).toBeNull();
    expect(interferenciaDe(obs("Luminaria sobre muro (probable falso positivo)", { ubicacion: { recinto: null, x: 1, y: 1 } }))).toBeNull();
    expect(interferenciaDe(obs("Enchufe junto a la tina", { ubicacion: { recinto: "Baño", x: 1, y: 1 } }))).toBeNull();
    expect(interferenciaDe(obs("C2: AGUA-FRIA × GAS-RED sin pasada en 1.00, 2.00"))).toBeNull();
  });
});

describe("esquemaCruce", () => {
  const i = interferenciaDe(obs("C1: ALCANTARILLADO × MUROS-HA sin pasada (PVC Ø110) en 9.20, 8.00"))!;
  const e = esquemaCruce(i);

  test("la interferencia queda dentro del muro y el manguito la envuelve", () => {
    expect(e.choque.x1).toBe(e.muro.x);
    expect(e.choque.x2).toBe(e.muro.x + e.muro.w);
    expect(e.tuberia.y).toBeGreaterThan(e.muro.y);
    expect(e.tuberia.y).toBeLessThan(e.muro.y + e.muro.h);
    const m = e.pasada.manguito;
    expect(m.x).toBeLessThan(e.muro.x);
    expect(m.x + m.w).toBeGreaterThan(e.muro.x + e.muro.w);
    expect(m.y).toBeLessThan(e.tuberia.y);
    expect(m.y + m.h).toBeGreaterThan(e.tuberia.y);
  });

  test("la pasada es el diámetro más 50 mm; sin diámetro, lo dice así", () => {
    expect(e.pasada.rotulo).toBe("Ø160");
    expect(esquemaCruce({ ...i, diametro: null }).pasada.rotulo).toBe("Ø+50");
  });

  test("el desvío rodea el muro por el shaft, sin cruzarlo", () => {
    const p = e.desvio.puntos;
    for (let k = 0; k < p.length - 1; k++) expect(tocaRect(p[k], p[k + 1], e.muro)).toBe(false);
    expect(p.slice(0, -1).some((a, k) => tocaRect(a, p[k + 1], e.desvio.shaft))).toBe(true);
    expect(p[0][1]).toBe(e.tuberia.y);
    expect(p[p.length - 1][1]).toBe(e.tuberia.y);
  });

  test("la cota es el punto del plano en formato chileno", () => {
    expect(e.cota).toBe("9,20 ; 8,00");
  });
});

describe("interferenciasAResolver", () => {
  test("cuenta una vez cada observación de interferencia", () => {
    const rev = {
      observaciones: [
        obs("C1: AGUA-FRIA × E-MURO sin pasada en 6.50, 7.50", { respuestas: [{ rol: "arquitecto", postura: "interferencia", texto: "" }] }),
        obs("Logia sin ventilación", { id: "X-2", respuestas: [{ rol: "gas", postura: "interferencia", texto: "" }] }),
        obs("Enchufe junto a la tina"),
      ],
    } as Revision;
    expect(interferenciasAResolver(rev)).toEqual(["X-1", "X-2"]);
  });
});
