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
