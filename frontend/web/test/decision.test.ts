import { describe, expect, test } from "bun:test";

import type { Mensaje, Observacion, Revision } from "@/api/agentes-tipos";
import { datosDecision, nombreDecisor, pieDecision, textoDecision } from "@/components/agentes/decision";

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

describe("decisión registrada", () => {
  test("el nombre sale del correo sin mostrarlo", () => {
    expect(nombreDecisor("ana.perez@obra.cl")).toBe("Ana Perez");
    expect(nombreDecisor("jgomez2@obra.cl")).toBe("Jgomez");
    expect(nombreDecisor("local")).toBe("el coordinador");
    expect(nombreDecisor(undefined)).toBe("el coordinador");
  });

  test("con el registro del servidor: texto, autor, fecha, quién cede y motivo", () => {
    const d = datosDecision(rev([]), obs("dec-1"), { decision: "Se mueve el tablero", decidido_por: "ana.perez@obra.cl", decidido_en: "2026-12-19T13:00:00Z", cede: "electrica", motivo: "No topa" })!;
    expect(d.texto).toBe("Se mueve el tablero");
    expect(d.motivo).toBe("No topa");
    const pie = pieDecision(d);
    expect(pie).toStartWith("Decidió Ana Perez, ");
    expect(pie).toContain("2026");
    expect(pie).toEndWith("Cede Eléctrica.");
    expect(pie).not.toContain("@");
  });

  test("sin registro ni nota, nunca muestra el id crudo", () => {
    const d = datosDecision(rev([]), obs("cesion-electrico-gas"))!;
    expect(d.texto).toBeNull();
    expect(pieDecision(d)).toBe("Decidió el coordinador.");
  });
});

import { AVISO_MOTIVO, esRelleno, restriccionFinal } from "@/components/agentes/decision";

describe("validación de motivo, «Qué queda» y restricción", () => {
  const ok = { decision: "El tablero se traslada 60 cm hacia el muro norte", motivo: "Despeja la distancia al medidor de gas" };

  test("«Porque sí» no es un motivo", () => {
    expect(faltantes({ ...ok, motivo: "Porque sí" })).toEqual([AVISO_MOTIVO]);
  });

  test("el motivo pide 20 caracteres y 4 palabras", () => {
    expect(faltantes({ ...ok, motivo: "Cumple la norma NCh" })).toEqual([AVISO_MOTIVO]); // 19 caracteres
    expect(faltantes({ ...ok, motivo: "Inconstitucionalmente desproporcionado" })).toEqual([AVISO_MOTIVO]); // 2 palabras
    expect(faltantes({ ...ok, motivo: "Cuesta menos que desviar el gas" })).toEqual([]);
  });

  test.each(["ninguna", "Ninguno", "NO", "-", "n/a", "N/A", "na", "Nada.", "  ninguna  "])("«%s» es relleno", (t) => {
    expect(esRelleno(t)).toBe(true);
  });

  test.each(["Ninguna canalización a menos de 30 cm del gas", "no mover la matriz", "nadar"])("«%s» no es relleno", (t) => {
    expect(esRelleno(t)).toBe(false);
  });

  test("«Qué queda» de relleno no es válido", () => {
    expect(faltantes({ ...ok, decision: "Ninguna" })).toHaveLength(1);
    expect(faltantes({ ...ok, decision: "n/a" })[0]).toContain("«Qué queda»");
  });

  test("una restricción de relleno se registra como sin restricción", () => {
    expect(restriccionFinal("Ninguna")).toBeUndefined();
    expect(restriccionFinal(" - ")).toBeUndefined();
    expect(restriccionFinal("")).toBeUndefined();
    expect(restriccionFinal(" Ninguna canalización a menos de 30 cm ")).toBe("Ninguna canalización a menos de 30 cm");
  });
});
