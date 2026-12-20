import { describe, expect, it } from "vitest";
import type { Caso, Criterio, EstudioDetalle } from "../../mcp/src/estudios";
import { type Aplicacion, conRetirados, conSeccion, criteriosDelEstudio, disciplinaCanonica, planAplicacion, rolesDe, seccionesDeEstudio } from "../src/aplicaciones";
import { LIMITES } from "../src/config";
import type { Contexto } from "../src/tipos";

const caso = (id: string, disciplinas: string[], extra: Partial<Caso> = {}): Caso => ({
  id, proyecto: "Los Aromos", interferencia: "Cruce", disciplinas, cede: disciplinas[1] ?? null, como: "Se baja la bandeja",
  motivo: "Gravedad", decidido_por: null, fuente: "Actas/acta-12.pdf p. 2", cita: "Se acuerda bajar la bandeja", confianza: "alta",
  registrado_en: "t", ...extra,
});
const crit = (enunciado: string, evidencia: string[], extra: Partial<Criterio> = {}): Criterio => ({
  enunciado, tipo: "prioridad", evidencia, fuentes: [], soporte_casos: evidencia.length, proyectos: 1, confianza: "media", ...extra,
});

const estudio = (extra: Partial<EstudioDetalle> = {}): EstudioDetalle => ({
  id: "est-1", nombre: "Empresa", carpeta: "~/P", estado: "terminado", fase: "resultado", proyectos: [], creado_por: "clau", creado_en: "t",
  actualizado_en: "t", terminado_en: "t", eventos: [], metricas: {} as EstudioDetalle["metricas"],
  casos: [caso("c1", ["sanitaria", "electrica"]), caso("c2", ["clima", "estructura"])],
  resultado: {
    calidad_global: { nivel: "media", explicacion: "" },
    perfiles: [
      { disciplina: "sanitaria", resumen: "", criterios: [crit("El alcantarillado no sube", ["c1"], { confianza: "alta" })] },
      { disciplina: "estructura", resumen: "", criterios: [crit("No se perforan vigas", ["c2"]), crit("Sin pasadas en losas postensadas", [])] },
      { disciplina: "gas", resumen: "", criterios: [crit("Gas no va en shaft eléctrico", [], { fuentes: ["EETT Gas p. 6"] })] },
    ],
    coordinador: { resumen: "", criterios: [crit("Cede la más flexible", ["c1", "c2"])] },
    patrones: [], limitaciones: [], evidencia_descartada: [],
  },
  ...extra,
});

const ctx = (markdown: string, fuentes = ["NCh 1"]): Contexto => ({ proyecto_id: "p1", rol: "sanitario", markdown, fuentes, actualizado_por: null, actualizado_en: "t" });

describe("criterios y a quién llegan", () => {
  const e = estudio();
  const cs = criteriosDelEstudio(e);

  it("cada criterio tiene una clave estable por perfil", () => {
    expect(cs.map((c) => c.clave)).toEqual(["sanitaria/0", "estructura/0", "estructura/1", "gas/0", "coordinador/0"]);
  });

  it("llega a su disciplina y a las de sus casos; el coordinador a todos; sin agente ni casos, a nadie", () => {
    const roles = (k: string) => rolesDe(cs.find((c) => c.clave === k)!, e.casos);
    expect(roles("sanitaria/0")).toEqual(["electrico", "sanitario"]);
    expect(roles("estructura/0")).toEqual([]);
    expect(roles("gas/0")).toEqual(["gas"]);
    expect(roles("coordinador/0")).toEqual(["electrico", "sanitario", "gas", "arquitecto"]);
  });
});

describe("disciplinas en texto libre", () => {
  it("normaliza mayúsculas, tildes y sinónimos a la disciplina del rol", () => {
    expect(["Sanitaria", "Eléctrica", "Aguas lluvias", "ARQUITECTURA", " Agua  Potable ", "Pavimentación", "coordinador"].map(disciplinaCanonica))
      .toEqual(["sanitaria", "electrica", "sanitaria", "arquitectura", "sanitaria", "pavimentacion", "coordinador"]);
  });

  it("un criterio de \"Sanitaria\" llega al sanitario y queda en su disciplina (estudio de Clau)", () => {
    const e = estudio({
      casos: [caso("c1", ["Sanitaria", "Aguas lluvias"], { cede: null }), caso("c2", ["Arquitectura", "Revisión municipal"], { cede: null })],
      resultado: {
        ...estudio().resultado!,
        perfiles: [
          { disciplina: "Sanitaria", resumen: "", criterios: [crit("Contrastar con calicatas", ["c1"], { confianza: "baja" })] },
          { disciplina: "Arquitectura", resumen: "", criterios: [crit("Actualizar planta y elevación", ["c2"], { confianza: "baja" })] },
          { disciplina: "Telecomunicaciones", resumen: "", criterios: [crit("Contrastar memoria y permiso", [], { confianza: "baja" })] },
        ],
      },
    });
    const plan = planAplicacion(e, ["Sanitaria/0", "Arquitectura/0", "Telecomunicaciones/0", "coordinador/0"], {}, "ana@koji.cl", "2026-12-19T10:00:00Z");
    expect(plan.roles.map((r) => [r.rol, r.criterios])).toEqual([["electrico", 1], ["sanitario", 2], ["gas", 1], ["arquitecto", 2]]);
    expect(plan.roles.find((r) => r.rol === "sanitario")!.markdown).toContain("### Tu disciplina (sanitaria)\n\n- **Contrastar con calicatas**");
    expect(plan.sin_agente).toEqual(["Telecomunicaciones/0"]);
  });
});

describe("planAplicacion", () => {
  it("arma el bloque del estudio en cada contexto, con evidencia y quién aprobó, sin tocar lo demás", () => {
    const plan = planAplicacion(estudio(), ["sanitaria/0", "coordinador/0"], { sanitario: ctx("# Especialista sanitario\n\nTexto previo.") }, "ana@koji.cl", "2026-12-19T10:00:00Z");
    expect(plan.roles.map((r) => [r.rol, r.criterios])).toEqual([["electrico", 2], ["sanitario", 2], ["gas", 1], ["arquitecto", 1]]);
    const san = plan.roles.find((r) => r.rol === "sanitario")!;
    expect(san.markdown.startsWith("# Especialista sanitario\n\nTexto previo.\n\n<!-- estudio:est-1 -->")).toBe(true);
    expect(san.markdown).toContain("### Tu disciplina (sanitaria)\n\n- **El alcantarillado no sube** (prioridad; confianza alta; 1 caso en 1 proyecto)");
    expect(san.markdown).toContain('  - Los Aromos: Se baja la bandeja — "Se acuerda bajar la bandeja" (Actas/acta-12.pdf p. 2)');
    expect(san.markdown).toContain("Aprobados por ana@koji.cl el 2026-12-19 desde el estudio est-1");
    expect(san.markdown).toContain("### Cómo decide el coordinador");
    expect(san.fuentes).toEqual(["NCh 1", "estudio: est-1"]);
    expect(plan.roles.find((r) => r.rol === "electrico")!.markdown).toContain("### De otras disciplinas que te involucran");
  });

  it("aplicar de nuevo el mismo estudio reemplaza su bloque, y regenerar lo conserva", () => {
    const una = planAplicacion(estudio(), ["sanitaria/0"], {}, "ana", "t").roles.find((r) => r.rol === "sanitario")!;
    const otra = planAplicacion(estudio(), ["coordinador/0"], { sanitario: ctx(una.markdown) }, "ana", "t").roles.find((r) => r.rol === "sanitario")!;
    expect(otra.markdown.match(/<!-- estudio:est-1 -->/g)).toHaveLength(1);
    expect(otra.markdown).not.toContain("El alcantarillado no sube");
    expect(seccionesDeEstudio(otra.markdown)).toHaveLength(1);
    expect(conSeccion("# A\n", "est-2", "<!-- estudio:est-2 -->\nx\n<!-- /estudio:est-2 -->")).toBe("# A\n\n<!-- estudio:est-2 -->\nx\n<!-- /estudio:est-2 -->\n");
  });

  it("informa los criterios que no llegan a ningún agente", () => {
    expect(planAplicacion(estudio(), ["estructura/1", "gas/0"], {}, "ana", "t").sin_agente).toEqual(["estructura/1"]);
  });

  it("rechaza estudios sin terminar, claves inventadas, nada elegido, nada que llegue a un agente y contextos sobre el tope", () => {
    expect(() => planAplicacion(estudio({ estado: "en_curso", resultado: null }), ["sanitaria/0"], {}, "a", "t")).toThrow("todavía no termina");
    expect(() => planAplicacion(estudio(), ["sanitaria/9"], {}, "a", "t")).toThrow("sanitaria/9");
    expect(() => planAplicacion(estudio(), [], {}, "a", "t")).toThrow("al menos un criterio");
    expect(() => planAplicacion(estudio(), ["estructura/0"], {}, "a", "t")).toThrow("Ninguno");
    expect(() => planAplicacion(estudio(), ["sanitaria/0"], { sanitario: ctx("x".repeat(LIMITES.max_contexto_md)) }, "a", "t")).toThrow("tope");
  });
});

describe("retirar criterios aprobados", () => {
  const previos = () => {
    const plan = planAplicacion(estudio(), ["sanitaria/0", "gas/0"], {}, "ana", "t");
    return Object.fromEntries(plan.roles.map((r) => [r.rol, { ...ctx(r.markdown, r.fuentes), rol: r.rol }]));
  };

  it("un rol que se queda sin criterios pierde el bloque del estudio y su fuente, sin tocar lo demás", () => {
    const plan = planAplicacion(estudio(), ["sanitaria/0"], previos(), "ana", "t2");
    expect(plan.roles.map((r) => [r.rol, r.criterios])).toEqual([["electrico", 1], ["sanitario", 1], ["gas", 0]]);
    const gas = plan.roles.find((r) => r.rol === "gas")!;
    expect(gas.markdown).toBe("# Especialista en gas\n");
    expect(gas.fuentes).not.toContain("estudio: est-1");
  });

  it("retirar todos deja los contextos sin el bloque; sin nada aprobado antes, sigue pidiendo un criterio", () => {
    const plan = planAplicacion(estudio(), [], previos(), "ana", "t2");
    expect(plan.criterios).toEqual([]);
    expect(plan.roles.map((r) => [r.rol, r.criterios])).toEqual([["electrico", 0], ["sanitario", 0], ["gas", 0]]);
    expect(plan.roles.every((r) => !r.markdown.includes("estudio:est-1"))).toBe(true);
    expect(() => planAplicacion(estudio(), [], {}, "a", "t")).toThrow("al menos un criterio");
  });

  it("cada aplicación dice qué retiró respecto de la anterior del mismo proyecto", () => {
    const apl = (id: string, proyecto_id: string, claves: string[], aprobado_en: string): Aplicacion => ({
      id, estudio_id: "est-1", proyecto_id, aprobado_por: "ana", aprobado_en, roles: [],
      criterios: claves.map((clave) => ({ clave, disciplina: "x", enunciado: "e", confianza: "alta", soporte_casos: 0, proyectos: 0 })),
    });
    const r = conRetirados([apl("a3", "p1", ["gas/0"], "3"), apl("a2", "p2", ["coordinador/0"], "2"), apl("a1", "p1", ["gas/0", "sanitaria/0"], "1")]);
    expect(r.map((a) => [a.id, a.retirados])).toEqual([["a3", ["sanitaria/0"]], ["a2", []], ["a1", []]]);
  });
});
