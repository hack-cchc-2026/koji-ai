import { describe, expect, it } from "vitest";
import { LIMITES } from "../src/config";
import { candidatos, observacionesDeCandidatos } from "../src/coordinacion";
import { entregaRonda1, entregaRonda2, esquemaRonda1, esquemaRonda2, idsAClasificar, promptRonda1, promptRonda2 } from "../src/agentes/prompts";
import type { Encargo, Observacion } from "../src/tipos";

const evidencia = [
  "Coordinación entre A y S. Revisar candidatos 2D.",
  "Base muros comunes → A (40 anclas, escala ×1). Trazo de S × muro, XY del primer plano:",
  "C1 · 78 × 57 en 9.2000, 8.0000 · ALCANTARILLADO-TUBERIA × MUROS-HA · 2 caras a 0.20 m · rótulo del tubo «PVC Ø110 i=3% L=3.35 m» a 0.10 m · SIN PASADA a menos de 1 m",
  "C2 · 7A × 59 en 10.0000, 1.6000 · ALCANTARILLADO-TUBERIA × MUROS-HA · PASADA DIBUJADA en capa PASADAS a 0.00 m · texto «PASADA Ø160 PREVISTA (ver EST-02)» a 0.92 m",
  "C3 · 7B × 60 en -1.5000, 2.2500 · ALCANTARILLADO-TUBERIA × MUROS · tubo sin rótulo a menos de 1 m · SIN PASADA a menos de 1 m",
].join("\n");

const encargo = (rol: Encargo["rol"], extra: Partial<Encargo> = {}): Encargo => ({
  revision_id: "r",
  rol,
  ronda: 1,
  contexto_md: "# Contexto",
  plano_md: evidencia + "\n# A\nresumen",
  normas_md: "(sin normas)",
  decisiones_md: "",
  otras: [],
  ...extra,
});

const libre = (titulo: string) => ({ titulo, detalle: "detalle", severidad: "baja" as const, norma: null, ubicacion: null });

describe("candidatos de la evidencia", () => {
  it("lee id, capas, coordenadas y el rótulo corto del tubo", () => {
    const c = candidatos(evidencia);
    expect([...c.keys()]).toEqual(["C1", "C2", "C3"]);
    expect(c.get("C1")).toEqual({ id: "C1", capas: "ALCANTARILLADO-TUBERIA × MUROS-HA", x: 9.2, y: 8, rotulo: "PVC Ø110", regla: "choque_sin_pasada" });
    expect(c.get("C3")).toMatchObject({ x: -1.5, y: 2.25, rotulo: null });
  });
});

describe("esquema de la ronda 1", () => {
  it("acepta candidatos clasificados u omitidos", () => {
    expect(esquemaRonda1.safeParse({ observaciones: [] }).success).toBe(true);
    const ok = { observaciones: [], candidatos: [{ id: "C1", clasificacion: "choque_sin_pasada", motivo: "SIN PASADA" }] };
    expect(esquemaRonda1.safeParse(ok).success).toBe(true);
  });
  it("rechaza clasificación desconocida, id mal formado o motivo largo", () => {
    const con = (c: object) => esquemaRonda1.safeParse({ observaciones: [], candidatos: [{ id: "C1", clasificacion: "choque_sin_pasada", motivo: "m", ...c }] }).success;
    expect(con({ clasificacion: "choque" })).toBe(false);
    expect(con({ id: "cruce 1" })).toBe(false);
    expect(con({ motivo: "x".repeat(301) })).toBe(false);
  });
});

describe("conversión sin LLM", () => {
  it("mapea severidad, título con el id, ubicación y motivo", () => {
    const obs = observacionesDeCandidatos(evidencia, [
      { id: "C1", clasificacion: "choque_sin_pasada", motivo: "SIN PASADA, PVC Ø110 cruza muro HA." },
      { id: "C2", clasificacion: "pasada_prevista_verificar", motivo: "Pasada dibujada." },
      { id: "C3", clasificacion: "falta_informacion", motivo: "" },
    ]);
    expect(obs.map((o) => o.severidad)).toEqual(["alta", "baja", "media"]);
    expect(obs[0]).toEqual({
      titulo: "C1: ALCANTARILLADO-TUBERIA × MUROS-HA sin pasada (PVC Ø110) en 9.20, 8.00",
      detalle: "SIN PASADA, PVC Ø110 cruza muro HA.",
      severidad: "alta",
      norma: null,
      ubicacion: { recinto: null, x: 9.2, y: 8 },
    });
    expect(obs[1].titulo).toBe("C2: ALCANTARILLADO-TUBERIA × MUROS-HA pasada prevista a verificar en 10.00, 1.60");
    expect(obs[2].detalle).toContain("C3");
  });
  it("descarta sin_interferencia, ids inexistentes y repetidos", () => {
    const obs = observacionesDeCandidatos(evidencia, [
      { id: "C2", clasificacion: "sin_interferencia", motivo: "x" },
      { id: "C9", clasificacion: "choque_sin_pasada", motivo: "x" },
      { id: "C1", clasificacion: "choque_sin_pasada", motivo: "x" },
      { id: "C1", clasificacion: "falta_informacion", motivo: "x" },
    ]);
    expect(obs.map((o) => o.titulo.slice(0, 3))).toEqual(["C1:"]);
  });
});

describe("ronda 1", () => {
  it("solo sanitario y arquitecto clasifican, y solo si hay candidatos", () => {
    expect(promptRonda1(encargo("sanitario")).usuario).toContain("Candidatos de interferencia: C1, C2, C3");
    expect(promptRonda1(encargo("arquitecto")).usuario).toContain('Clasifica CADA id en "candidatos"');
    expect(promptRonda1(encargo("gas")).usuario).not.toContain("Candidatos de interferencia");
    expect(promptRonda1(encargo("sanitario", { plano_md: "# A\nsin cruces" })).usuario).not.toContain("Candidatos de interferencia");
  });
  it("las clasificaciones van fuera del tope de observaciones libres", () => {
    const r = {
      observaciones: Array.from({ length: 6 }, (_, i) => libre("libre " + i)),
      candidatos: [{ id: "C1", clasificacion: "choque_sin_pasada" as const, motivo: "SIN PASADA" }],
    };
    const obs = entregaRonda1(encargo("sanitario"), r);
    // C1 clasificado por el modelo; C2 y C3 por el respaldo (sus líneas dicen PASADA DIBUJADA y SIN PASADA).
    expect(obs).toHaveLength(LIMITES.max_observaciones + 3);
    expect(obs.slice(LIMITES.max_observaciones).map((o) => o.titulo.slice(0, 3))).toEqual(["C1:", "C2:", "C3:"]);
    expect(entregaRonda1(encargo("gas"), r)).toHaveLength(LIMITES.max_observaciones);
  });
  it("dos roles que clasifican el mismo cruce comparten el id en el título", () => {
    const r = { observaciones: [], candidatos: [{ id: "C1", clasificacion: "choque_sin_pasada" as const, motivo: "m" }] };
    const [san] = entregaRonda1(encargo("sanitario"), r);
    const [arq] = entregaRonda1(encargo("arquitecto"), { ...r, candidatos: [{ ...r.candidatos[0], clasificacion: "falta_informacion" }] });
    expect(san.titulo.split(":")[0]).toBe(arq.titulo.split(":")[0]);
  });
  it("pide informar la falta de planos o normas una sola vez", () => {
    expect(promptRonda1(encargo("gas")).sistema).toContain("a lo más una vez");
  });
});

describe("ronda 2", () => {
  const otra: Observacion = { id: "san-1", rol: "sanitario", ronda: 1, ...libre("C1: choque"), respuestas: [] };
  const r = {
    respuestas: [
      { observacion: "san-1", postura: "de_acuerdo" as const, texto: "Sí." },
      { observacion: "san-9", postura: "objeta" as const, texto: "No existe." },
    ],
    observaciones: [libre("faltan planos de gas")],
  };
  it("un rol sin capas responde pero no agrega observaciones", () => {
    const e = encargo("gas", { ronda: 2, otras: [otra], con_capas: false });
    expect(entregaRonda2(e, esquemaRonda2.parse(r))).toEqual({ respuestas: [r.respuestas[0]], observaciones: [] });
    expect(promptRonda2(e).sistema).toContain("no agregues observaciones nuevas");
  });
  it("un rol con capas (o sin dato) puede agregar", () => {
    for (const con_capas of [true, undefined]) {
      const e = encargo("sanitario", { ronda: 2, otras: [otra], con_capas });
      expect(entregaRonda2(e, r).observaciones).toHaveLength(1);
      expect(promptRonda2(e).sistema).toContain("agrégalo en");
    }
  });
});

it("respaldo: un candidato que el modelo no clasificó sale con la clasificación de su línea", () => {
  const evidencia = [
    "C1 · 78 × 57 en 9.2000, 8.0000 · ALCANTARILLADO-TUBERIA × MUROS-HA · 2 caras a 0.20 m · rótulo del tubo «PVC Ø110 i=3% L=3.35 m» a 0.10 m · SIN PASADA a menos de 1 m",
    "C2 · 7A × 59 en 10.0000, 1.6000 · ALCANTARILLADO-TUBERIA × MUROS-HA · 2 caras a 0.20 m · rótulo del tubo «PVC Ø50 i=3% L=1.30 m» a 0.60 m · PASADA DIBUJADA en capa PASADAS a 0.00 m",
  ].join("\n");
  const e = { rol: "sanitario", plano_md: evidencia } as unknown as Encargo;
  const obs = entregaRonda1(e, { observaciones: [], candidatos: [{ id: "C2", clasificacion: "pasada_prevista_verificar", motivo: "Pasada dibujada en el cruce." }] });
  expect(obs.map((o) => [o.titulo.slice(0, 3), o.severidad])).toEqual([["C2:", "baja"], ["C1:", "alta"]]);
  expect(obs[1].detalle).toContain("no lo clasificó");
  expect(entregaRonda1({ ...e, rol: "gas" } as Encargo, { observaciones: [] })).toEqual([]);
});

it("al modelo le pide a lo más max_candidatos_llm; el resto lo clasifican los datos", () => {
  const muchas = Array.from({ length: LIMITES.max_candidatos_llm + 5 }, (_, i) =>
    `C${i + 1} · T${i} × M en ${i}.0000, 1.0000 · ALCANTARILLADO-TUBERIA × MUROS-HA · SIN PASADA a menos de 1 m`,
  ).join("\n");
  const e = encargo("sanitario", { plano_md: muchas });
  expect(idsAClasificar(e)).toHaveLength(LIMITES.max_candidatos_llm);
  const obs = entregaRonda1(e, { observaciones: [], candidatos: [] });
  expect(obs).toHaveLength(LIMITES.max_candidatos_llm + 5);
  expect(obs.every((o) => o.severidad === "alta")).toBe(true);
});
