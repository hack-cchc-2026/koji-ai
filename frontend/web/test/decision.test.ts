import { describe, expect, test } from "bun:test";

import type { Mensaje, Observacion, Revision } from "@/api/agentes-tipos";
import { textoDecision } from "@/components/agentes/decision";

const nota = (texto: string, n: number): Mensaje => ({ n, t: "2026-12-19T10:00:00Z", de: "orquestador", para: "todos", tipo: "nota", texto, ref: null });
const obs = (decision: string | null): Observacion => ({
  id: "E-1", rol: "electrico", ronda: 1, titulo: "Tablero junto al gas", detalle: "", severidad: "alta", norma: null, ubicacion: null, respuestas: [], decision,
});
const rev = (mensajes: Mensaje[]) => ({ mensajes } as Revision);

describe("textoDecision", () => {
  test("sin decisión no hay texto", () => {
    expect(textoDecision(rev([]), obs(null))).toBeNull();
  });

  test("lee el texto de la nota que dejó el orquestador al registrarla", () => {
    expect(textoDecision(rev([nota("Decisión D-1 sobre E-1: se mueve el tablero", 1)]), obs("D-1"))).toBe("se mueve el tablero");
  });

  test("con una decisión que reemplaza a otra, vale la nota de la vigente", () => {
    const r = rev([nota("Decisión D-1 sobre E-1: primero", 1), nota("Decisión D-2 sobre E-1: después", 2)]);
    expect(textoDecision(r, obs("D-2"))).toBe("después");
  });

  test("sin nota (por ejemplo, la revisión de ejemplo) devuelve null", () => {
    expect(textoDecision(rev([]), obs("cesion-electrico-gas"))).toBeNull();
  });
});

import { cedePropuesto, esBasura, faltantes, hayDiscrepancia } from "@/components/agentes/decision";

describe("faltantes (validación de la decisión)", () => {
  const ok = { decision: "El tablero se traslada 60 cm hacia el muro norte", motivo: "Despeja la distancia al medidor de gas" };

  test("una decisión completa no tiene faltantes", () => {
    expect(faltantes(ok)).toEqual([]);
  });

  test("vacío o solo espacios pide ambos campos", () => {
    expect(faltantes({ decision: "   ", motivo: "\n " })).toEqual(["escribe qué queda", "escribe el motivo"]);
  });

  test("«Qué queda» corto pide más detalle", () => {
    expect(faltantes({ ...ok, decision: "Aqui" })[0]).toContain("detalle");
  });

  test("cuenta letras útiles, no espacios ni signos", () => {
    expect(faltantes({ ...ok, decision: "  a b c d e . . . " })).toHaveLength(1);
    expect(faltantes({ ...ok, decision: "Mover WC 20 cm" })).toEqual([]);
  });

  test("motivo de relleno no basta", () => {
    expect(faltantes({ ...ok, motivo: "Hola" })).toHaveLength(1);
    expect(faltantes({ ...ok, motivo: "????" })).toHaveLength(1);
  });
});

describe("esBasura", () => {
  test.each(["!!!!!!", "asdfasdf", "qwerqwer", "aaaaaaaaaaa", "hola hola hola", "test", "..."])("«%s» es basura", (t) => {
    expect(esBasura(t)).toBe(true);
  });
  test.each(["El tablero se mueve al muro norte", "Bajar la cañería 15 cm", "Sin cambios: cumple la NCh"])("«%s» no lo es", (t) => {
    expect(esBasura(t)).toBe(false);
  });
});

describe("asistencia", () => {
  const base: Observacion = { id: "E-1", rol: "electrico", ronda: 1, titulo: "Tablero junto al gas", detalle: "", severidad: "alta", norma: null, ubicacion: null, respuestas: [] };

  test("la disciplina que cede viene de la sugerencia", () => {
    expect(cedePropuesto({ ...base, sugerencia: { decision: "x", cede: "gas", motivo: "y" } })).toBe("gas");
  });

  test("o del único especialista que dice que mueve lo suyo", () => {
    expect(cedePropuesto({ ...base, respuestas: [{ rol: "gas", postura: "de_acuerdo", texto: "Trasladamos el medidor 40 cm" }] })).toBe("gas");
  });

  test("si no está claro, Ninguna", () => {
    expect(cedePropuesto(base)).toBe("");
    expect(cedePropuesto({ ...base, respuestas: [{ rol: "gas", postura: "objeta", texto: "No movemos nada" }] })).toBe("");
  });

  test("hay discrepancia si alguien objeta o marca interferencia", () => {
    expect(hayDiscrepancia(base)).toBe(false);
    expect(hayDiscrepancia({ ...base, respuestas: [{ rol: "gas", postura: "objeta", texto: "No" }] })).toBe(true);
  });
});
