import { describe, expect, it } from "vitest";
import { LIMITES } from "../src/config";
import type { Decision } from "../src/decisiones";
import { pedirJson, type ConfigLLM } from "../src/llm";
import { bloqueoPlanV2, contextoV2, origenV2, materialV2, PLAN, SISTEMA_V2, validarPlanV2 } from "../src/planificador-v2";
import type { Observacion, PlanoExtraccion } from "../src/tipos";

// Plano en milímetros: 1 m = 1000 unidades. El pin de "ele-1" está en (6600, 3050).
const ex: PlanoExtraccion = {
  tipo: "plano", unidades: "mm", limites: null, capas: [], textos: [], bloques: [], recintos: [], resumen_md: "",
  entidades: [
    { h: "E1", t: "CIRCLE", c: "ELE-ENCHUFES", geo: { k: "c", c: [6600, 3050], r: 80 } },
    { h: "T1", t: "TEXT", c: "ARQ-COTAS", geo: { k: "t", p: [1600, 3600], s: "h cielo = 2,35", h: 180 } },
    { h: "M1", t: "LWPOLYLINE", c: "ARQ-MUROS", b: [6000, 2900, 7000, 3000] },
    { h: "LEJOS", t: "CIRCLE", c: "ELE-ENCHUFES", geo: { k: "c", c: [9000, 9000], r: 80 } },
  ],
};
const obs = (id: string, x: number | null, y: number | null, decision: string | null): Observacion => ({
  id, rol: "electrico", ronda: 1, titulo: `t ${id}`, detalle: "d", severidad: "alta", norma: null,
  ubicacion: { recinto: "Baño", x, y }, respuestas: [], decision,
});
const decisiones: Decision[] = [
  { id: "dec-1", asunto: "ele-1", decision: "El enchufe pasa al muro del pasillo", motivo: "m", disciplinas: ["electrica"] },
  { id: "dec-2", asunto: "arq-1", decision: "Subir el cielo a 2,40 m", motivo: "m", disciplinas: ["arquitectura"] },
];
const revision = [obs("ele-1", 6600, 3050, "dec-1"), obs("arq-1", 1700, 3500, "dec-2"), obs("ele-2", 8300, 2250, null), obs("san-1", null, null, "dec-3")];
const ctx = contextoV2(revision, decisiones, ex, 0.001);

describe("planificador v2: contexto", () => {
  it("solo planifica lo decidido con ubicación; lo decidido sin ubicación queda omitido", () => {
    expect(ctx.decisiones.map((d) => d.o.id)).toEqual(["ele-1", "arq-1"]);
    expect(ctx.omitidas).toEqual(["san-1"]);
  });

  it("manda las entidades cercanas en metros relativos al pin, la más cercana primero, y no las lejanas", () => {
    const ele = ctx.decisiones[0];
    expect(ele.decision).toBe("El enchufe pasa al muro del pasillo");
    expect(ele.cercanas[0]).toMatchObject({ h: "E1", dx: 0, dy: 0 });
    expect(ele.cercanas.map((c) => c.h)).not.toContain("LEJOS");
    expect(ctx.decisiones[1].cercanas.find((c) => c.h === "T1")).toMatchObject({ dx: -0.1, dy: 0.1, texto: "h cielo = 2,35" });
  });

  it("recorta el material al tope", () => {
    const muchas = Array.from({ length: 15 }, (_, i) => ({ ...obs(`o${i}`, 6600, 3050, "dec-1"), detalle: "x".repeat(2000) }));
    expect(materialV2(contextoV2(muchas, decisiones, ex, 0.001)).length).toBeLessThanOrEqual(LIMITES.max_material_v2 + 20);
  });
});

describe("planificador v2: validación", () => {
  it("aplica un desplazamiento corto y lo pasa a unidades del plano", () => {
    const [p] = validarPlanV2({ pasos: [{ observacion: "ele-1", porque: "va primero", operacion: { tipo: "mover", handle: "E1", dx: 0, dy: -1 } }] }, ctx);
    expect(p).toMatchObject({ id: "ele-1", aplicado: true, capa: "ELE-ENCHUFES", porque: "va primero", dibujo: { k: "mover", x0: 6600, y0: 3050, x: 6600, y: 2050 } });
  });

  it("rechaza con su motivo: desplazamiento largo, entidad lejana o inventada, texto sobre algo que no es texto", () => {
    const pasos = validarPlanV2({ pasos: [
      { observacion: "ele-1", porque: "", operacion: { tipo: "mover", handle: "E1", dx: 2.4, dy: 0 } },
      { observacion: "arq-1", porque: "", operacion: { tipo: "cambiar_texto", handle: "LEJOS", texto: "x" } },
    ] }, ctx);
    expect(pasos[0]).toMatchObject({ aplicado: false, dibujo: { k: "nube" } });
    expect(pasos[0].motivo).toContain("1 m");
    expect(pasos[1]).toMatchObject({ aplicado: false });
    expect(pasos[1].motivo).toContain("no está cerca");
    const [noTexto] = validarPlanV2({ pasos: [{ observacion: "ele-1", porque: "", operacion: { tipo: "cambiar_texto", handle: "E1", texto: "x" } }] }, ctx);
    expect(noTexto).toMatchObject({ aplicado: false, motivo: "La entidad no es un texto." });
  });

  it("cambia un texto cercano y agrega dentro del radio; fuera del radio, no", () => {
    const [texto, agregar] = validarPlanV2({ pasos: [
      { observacion: "arq-1", porque: "", operacion: { tipo: "cambiar_texto", handle: "T1", texto: "h cielo = 2,40" } },
      { observacion: "ele-1", porque: "", operacion: { tipo: "agregar", dx: 0.5, dy: 0, capa: "SAN-VENT", rotulo: "ducto Ø110" } },
    ] }, ctx);
    expect(texto).toMatchObject({ aplicado: true, dibujo: { k: "texto", antes: "h cielo = 2,35", despues: "h cielo = 2,40", x: 1600, y: 3600 } });
    expect(agregar).toMatchObject({ aplicado: true, capa: "SAN-VENT", dibujo: { k: "agregar", x: 7100, y: 3050 } });
    const [lejos] = validarPlanV2({ pasos: [{ observacion: "ele-1", porque: "", operacion: { tipo: "agregar", dx: 5, dy: 0, capa: "X", rotulo: "r" } }] }, ctx);
    expect(lejos.aplicado).toBe(false);
  });

  it("un paso por decisión: ignora observaciones inventadas y repetidas, y agrega las que el modelo omitió", () => {
    const pasos = validarPlanV2({ pasos: [
      { observacion: "inventada", porque: "", operacion: { tipo: "nube", nota: "x" } },
      { observacion: "ele-2", porque: "", operacion: { tipo: "nube", nota: "sin decidir" } },
      { observacion: "ele-1", porque: "", operacion: { tipo: "nube", nota: "uno" } },
      { observacion: "ele-1", porque: "", operacion: { tipo: "nube", nota: "otra vez" } },
    ] }, ctx);
    expect(pasos.map((p) => [p.id, p.aplicado])).toEqual([["ele-1", true], ["arq-1", false]]);
    expect(pasos[1].motivo).toContain("no propuso");
  });
});

describe("planificador v2: con el LLM", () => {
  it("una respuesta inválida se reintenta una vez y después falla, sin pasar del tope de llamadas", async () => {
    let llamadas = 0;
    const cfg: ConfigLLM = {
      base_url: "https://llm.test/v1", modelo: "m", api_key: "k", max_tokens: 10, timeout_ms: 1000,
      fetch: (async () => {
        llamadas++;
        return new Response(JSON.stringify({ choices: [{ message: { content: '{"pasos": [{"observacion": 1}]}' } }], usage: { total_tokens: 50 } }));
      }) as unknown as typeof fetch,
    };
    const uso = { tokens: 0, llamadas: 0 };
    await expect(pedirJson(cfg, { sistema: SISTEMA_V2, usuario: materialV2(ctx), esquema: PLAN, max_llamadas: LIMITES.max_llamadas_v2 }, uso)).rejects.toThrow();
    expect(llamadas).toBe(LIMITES.max_llamadas_v2);
    expect(uso.tokens).toBe(100);
  });

  it("un plan válido del modelo pasa por la validación completa", async () => {
    const respuesta = JSON.stringify({ pasos: [
      { observacion: "arq-1", porque: "Solo cambia un texto.", operacion: { tipo: "cambiar_texto", handle: "T1", texto: "h cielo = 2,40" } },
      { observacion: "ele-1", porque: "Después.", operacion: { tipo: "mover", handle: "E1", dx: 0, dy: -1 } },
    ] });
    const cfg: ConfigLLM = {
      base_url: "https://llm.test/v1", modelo: "m", api_key: "k", max_tokens: 10, timeout_ms: 1000,
      fetch: (async () => new Response(JSON.stringify({ choices: [{ message: { content: "```json\n" + respuesta + "\n```" } }], usage: { total_tokens: 80 } }))) as unknown as typeof fetch,
    };
    const plan = await pedirJson(cfg, { sistema: SISTEMA_V2, usuario: materialV2(ctx), esquema: PLAN, max_llamadas: 2 }, { tokens: 0, llamadas: 0 });
    expect(validarPlanV2(plan, ctx).map((p) => [p.id, p.aplicado])).toEqual([["arq-1", true], ["ele-1", true]]);
  });

  it("no deja generar más de max_planes_v2 planes, ni dos a la vez, ni antes de terminar o decidir", () => {
    const lista = { estado: "terminada" as const, observaciones: revision };
    expect(bloqueoPlanV2({ ...lista, planesV2: 0 }, false)).toBeNull();
    expect(bloqueoPlanV2({ ...lista, planesV2: 2 }, false)).toBeNull();
    expect(bloqueoPlanV2({ ...lista, planesV2: 3 }, false)).toContain("máximo");
    expect(bloqueoPlanV2({ ...lista, planesV2: 0 }, true)).toContain("Ya se está");
    expect(bloqueoPlanV2({ ...lista, estado: "en_curso" }, false)).toContain("no termina");
    expect(bloqueoPlanV2({ ...lista, observaciones: [obs("x", 1, 1, null)] }, false)).toContain("ni sugerencias");
    // Sin decisiones pero con sugerencia de los agentes: se puede (modo demo).
    expect(bloqueoPlanV2({ ...lista, observaciones: [{ ...obs("x", 1, 1, null), sugerencia: { decision: "d", cede: null, motivo: "m" } }] }, false)).toBeNull();
  });

  it("los topes del plan quedan declarados", () => {
    expect(LIMITES).toMatchObject({ max_planes_v2: 3, max_llamadas_v2: 2, max_mover_v2_m: 1 });
  });
});

describe("planificador v2: frase del paso", () => {
  it("nombra el elemento en palabras, sin el handle del DXF", () => {
    const [p] = validarPlanV2({ pasos: [{ observacion: "ele-1", porque: "", operacion: { tipo: "mover", handle: "E1", dx: 0.3, dy: 0 } }] }, ctx);
    expect(p.accion).toBe("desplazar círculo 0,3 m");
    expect(p.dibujo).toMatchObject({ k: "mover", rotulo: "0,3 m" });
  });
});

describe("planificador v2: sin decisiones usa las sugerencias de los agentes", () => {
  const sug = (id: string, x: number | null, y: number | null, texto: string | null): Observacion => ({
    ...obs(id, x, y, null), sugerencia: texto ? { decision: texto, cede: "electrica", motivo: "m" } : null,
  });
  const sinDecidir = [sug("ele-1", 6600, 3050, "Mover el enchufe 1 m"), sug("arq-1", 1700, 3500, null), sug("san-1", null, null, "Ducto")];

  it("planifica lo sugerido con ubicación, y lo rotula como sugerencia en el material", () => {
    const c = contextoV2(sinDecidir, [], ex, 0.001);
    expect(c.origen).toBe("sugerencias");
    expect(c.decisiones.map((d) => d.o.id)).toEqual(["ele-1"]);
    expect(c.decisiones[0].decision).toBe("Mover el enchufe 1 m (cede electrica)");
    expect(c.omitidas).toEqual(["san-1"]);
    expect(materialV2(c)).toContain("Sugerencia de los agentes: Mover el enchufe 1 m");
  });

  it("con una sola decisión vuelve a planificar solo lo decidido", () => {
    const mixto = [...sinDecidir, obs("ele-2", 6600, 3050, "dec-1")];
    expect(origenV2(mixto)).toBe("decisiones");
    expect(contextoV2(mixto, decisiones, ex, 0.001).decisiones.map((d) => d.o.id)).toEqual(["ele-2"]);
    expect(ctx.origen).toBe("decisiones");
  });
});
