// Pruebas de qué criterios de un estudio cuentan como aprobados en cada proyecto (components/estudios).
// Corre con `bun test` (fuera de tsconfig: usa los tipos de Bun, no los de Next).

import { describe, expect, test } from "bun:test";

import type { Aplicacion, EstudioDetalle } from "../src/api/estudios-tipos";
import { aprobadosPorProyecto } from "../src/components/estudios/aplicar-agentes";

const ap = (proyecto_id: string, aprobado_en: string, claves: string[]) =>
  ({ id: `${proyecto_id}-${aprobado_en}`, estudio_id: "e1", proyecto_id, aprobado_en, aprobado_por: "x", roles: [],
    criterios: claves.map((clave) => ({ clave, disciplina: "", enunciado: "", confianza: "alta", soporte_casos: 0, proyectos: 0 })) }) as Aplicacion;

describe("aprobadosPorProyecto", () => {
  test("vale la última aplicación de cada proyecto, porque reemplaza a la anterior", () => {
    const e = { aplicaciones: [ap("p1", "2026-12-01", ["a/0", "a/1"]), ap("p1", "2026-12-05", ["a/1"]), ap("p2", "2026-12-02", ["a/0"])] } as EstudioDetalle;
    const m = aprobadosPorProyecto(e);
    expect([...m.get("p1")!]).toEqual(["a/1"]);
    expect([...m.get("p2")!]).toEqual(["a/0"]);
  });
  test("sin aplicaciones no hay nada aprobado", () => {
    expect(aprobadosPorProyecto({} as EstudioDetalle).size).toBe(0);
  });
});
