import { describe, expect, it } from "vitest";
import { aplicarSugerencias, decisionDesdeObservacion, decisionesDeRevision, decisionesMd, REABIERTA, vigenteDeObservacion, type Decision, type DecisionLeida } from "../src/decisiones";
import { obs } from "./fixtures";

const dec = (d: Partial<Decision> & Pick<Decision, "id">): Decision => ({
  asunto: "Asunto", decision: "Se desvía", motivo: "Va por gravedad", disciplinas: [], ...d,
});

describe("decisionesMd", () => {
  const decisiones = [
    dec({ id: "dec-1", disciplinas: ["sanitaria", "electrica"], cede: "electrica", asunto: "Colector cruza canalización" }),
    dec({ id: "dec-2", disciplinas: ["gas"], restriccion: "La viga V-12 no se perfora" }),
  ];

  it("sin decisiones, vacío", () => {
    expect(decisionesMd([], "gas")).toBe("");
  });

  it("al especialista: todas las restricciones y solo las decisiones de su disciplina", () => {
    const md = decisionesMd(decisiones, "electrico");
    expect(md).toContain("- La viga V-12 no se perfora (dec-2)");
    expect(md).toContain("- dec-1: Colector cruza canalización → Se desvía (cede electrica). Motivo: Va por gravedad");
    expect(md).not.toContain("- dec-2:");
    expect(decisionesMd(decisiones, "arquitecto")).not.toContain("Decisiones que involucran");
  });

  it("al coordinador: todas", () => {
    const md = decisionesMd(decisiones);
    expect(md).toContain("## Decisiones vigentes");
    expect(md).toContain("- dec-1:");
    expect(md).toContain("- dec-2:");
  });
});

describe("decisionDesdeObservacion", () => {
  it("toma el asunto, las disciplinas y las propuestas de la observación y sus respuestas", () => {
    const o = obs({
      id: "san-1", rol: "sanitario", titulo: "Ducto eléctrico bajo colector", detalle: "Mover el ducto",
      respuestas: [
        { rol: "electrico", postura: "objeta", texto: "Mejor bajar el colector" },
        { rol: "sanitario", postura: "de_acuerdo", texto: "Insisto" },
      ],
    });
    const n = decisionDesdeObservacion({ proyecto_id: "p1" }, o, { observacion: "san-1", decision: "Se mueve el ducto", motivo: "El colector va por gravedad", cede: "electrica" }, { documento_id: "d1", numero: 3 });
    expect(n).toMatchObject({
      proyecto: "p1", documento: "d1", version: 3, asunto: "Ducto eléctrico bajo colector (san-1)",
      disciplinas: ["sanitaria", "electrica"], decision: "Se mueve el ducto", cede: "electrica",
    });
    expect(n.propuestas).toEqual([
      { disciplina: "sanitaria", propuesta: "Mover el ducto" },
      { disciplina: "electrica", propuesta: "objeta: Mejor bajar el colector" },
      { disciplina: "sanitaria", propuesta: "de_acuerdo: Insisto" },
    ]);
  });
});

describe("aplicarSugerencias", () => {
  const sug = (observacion: string, cede: string | null = "electrica") => ({ observacion, decision: " Se mueve el enchufe ", cede, motivo: "No topa " });

  it("pone la sugerencia en su observación, limpia", () => {
    const [o] = aplicarSugerencias([obs({ id: "ele-1", rol: "electrico" })], [sug("ele-1")]);
    expect(o.sugerencia).toEqual({ decision: "Se mueve el enchufe", cede: "electrica", motivo: "No topa" });
  });

  it("ignora ids que no existen y observaciones ya decididas", () => {
    const r = aplicarSugerencias([obs({ id: "ele-1", rol: "electrico", decision: "dec-1" }), obs({ id: "gas-1", rol: "gas" })], [sug("ele-1"), sug("san-9")]);
    expect(r.map((o) => o.sugerencia)).toEqual([undefined, undefined]);
  });

  it("una disciplina inventada queda como null", () => {
    expect(aplicarSugerencias([obs({ id: "ele-1", rol: "electrico" })], [sug("ele-1", "plomería")])[0].sugerencia?.cede).toBeNull();
  });
});

describe("decisionesDeRevision", () => {
  const leida = (id: string, extra: Partial<DecisionLeida> = {}): DecisionLeida => ({
    id, decision: `Queda ${id}`, motivo: "Porque sí", decidido_por: "ana.perez@obra.cl", decidido_en: "2026-12-19T10:00:00Z", ...extra,
  });

  it("devuelve la decisión marcada en cada observación, con autor, fecha, motivo y quién cede", () => {
    const r = decisionesDeRevision(
      [{ id: "san-1", decision: "dec-1" }, { id: "ele-1", decision: null }],
      [leida("dec-1", { cede: "electrica" }), leida("dec-9")],
    );
    expect(r).toEqual([{
      observacion: "san-1", id: "dec-1", decision: "Queda dec-1", motivo: "Porque sí",
      decidido_por: "ana.perez@obra.cl", decidido_en: "2026-12-19T10:00:00Z", cede: "electrica",
    }]);
  });

  it("si la reemplazaron, vale la última de la cadena", () => {
    const r = decisionesDeRevision([{ id: "san-1", decision: "dec-1" }], [
      leida("dec-1", { reemplazada_por: "dec-2" }), leida("dec-2", { reemplazada_por: "dec-3" }), leida("dec-3", { motivo: "Cambió" }),
    ]);
    expect(r.map((d) => [d.id, d.motivo])).toEqual([["dec-3", "Cambió"]]);
  });

  it("omite observaciones cuya decisión no está en el registro", () => {
    expect(decisionesDeRevision([{ id: "san-1", decision: "cesion-electrico-gas" }], [])).toEqual([]);
  });
});

describe("reabrir una decisión", () => {
  const leida = (id: string, extra: Partial<DecisionLeida> = {}): DecisionLeida => ({
    id, decision: `Queda ${id}`, motivo: "Porque sí", decidido_por: "ana@obra.cl", decidido_en: "t", ...extra,
  });
  const historial = [leida("dec-1", { reemplazada_por: "dec-2" }), leida("dec-2", { decision: REABIERTA })];

  it("la observación reabierta vuelve a estar sin decidir, aunque el historial siga en el registro", () => {
    expect(decisionesDeRevision([{ id: "san-1", decision: "dec-1" }], historial)).toEqual([]);
    expect(vigenteDeObservacion({ id: "san-1", decision: "dec-1" }, historial)).toBeNull();
  });

  it("una decisión nueva que reemplaza a la reapertura vuelve a quedar vigente", () => {
    const r = decisionesDeRevision([{ id: "san-1", decision: "dec-3" }], [
      leida("dec-1", { reemplazada_por: "dec-2" }), leida("dec-2", { decision: REABIERTA, reemplazada_por: "dec-3" }), leida("dec-3"),
    ]);
    expect(r.map((d) => d.id)).toEqual(["dec-3"]);
    expect(vigenteDeObservacion({ id: "san-1", decision: "dec-1" }, [leida("dec-1")])?.id).toBe("dec-1");
  });

  it("las reaperturas no llegan a los especialistas ni al coordinador", () => {
    expect(decisionesMd([dec({ id: "dec-2", decision: REABIERTA, disciplinas: ["gas"] })])).toBe("");
    expect(decisionesMd([dec({ id: "dec-2", decision: REABIERTA }), dec({ id: "dec-3" })])).toContain("- dec-3:");
  });
});
