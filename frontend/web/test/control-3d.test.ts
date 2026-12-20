import { expect, it } from "bun:test";
import { controlInterno, categoria, paraMesa, type Control } from "../src/lib/control-3d";
import type { Resultado } from "../src/lib/clasificar-3d";
import type { Pieza } from "../src/lib/solapes-3d";
const tubo = (h: string, z: number): Pieza => ({
  h,
  guid: h,
  clase: "IFCPIPESEGMENT",
  color: "fria",
  nivel: 0,
  base: 0,
  x: 0,
  y: 1,
  u: 2,
  v: 1,
  z,
  zFin: z,
  alto: 2,
  ancho: 0.1,
  cotaEstimada: false,
  documentado: true,
  doc: { id: "doc", nombre: "Plano", rol: "agua" },
  capa: "agua",
  criterio: "",
});
const a = tubo("a", 1),
  b = tubo("b", 1);
const r: Resultado = { a, b, mm: 30, estado: "Conflicto probable", regla: "atraviesa", motivo: "" };
const lado = (h: string) => ({ capa: "agua", disciplina: "sanitaria", elementos: 1, handles: [h] });
const fuente: Control = {
  id: "doc",
  nombre: "Plano",
  datos: {
    grupos: [{ a: lado("a"), b: lado("b"), punto: [1, 1], choques: 1, nivel: "grave", regla: "superposicion" }],
    total: 1,
    por_nivel: { grave: 1, medio: 0, agudo: 0 },
    revisados: { cuerpos: 2, fierros: 0, tuberias: 2 },
    advertencias: [],
  },
};
it("exige volumen y separa cotas estimadas de conflictos 3D", () => {
  expect(categoria(r)).toBe("Conflictos 3D");
  expect(categoria({ ...r, a: { ...a, cotaEstimada: true } })).toBe("Requieren verificación");
  expect(categoria({ ...r, mm: 0 })).toBe("Descartados");
  expect(categoria({ ...r, estado: "Conexión directa" })).toBe("Requieren verificación");
  const union = { ...r, estado: "Conexión directa" as const, b: { ...b, clase: "IFCPIPEFITTING" } };
  expect(paraMesa(union)).toBe(false);
  expect(paraMesa({ ...union, mm: 80 })).toBe(true);
  expect(paraMesa({ ...r, estado: "Falso positivo probable" })).toBe(true);
  expect(paraMesa({ ...r, soloPlanta: true })).toBe(false);
  expect(paraMesa({ ...r, mm: NaN })).toBe(false);
});
it("contrasta referencias por versión y respeta pares ya evaluados", () => {
  expect(controlInterno([a, b], [r], [fuente]).pendientes).toHaveLength(0);
  expect(controlInterno([a, b], [r], [{ ...fuente, id: "otro" }]).pendientes[0].categoria).toBe(
    "Requieren verificación",
  );
  expect(controlInterno([a], [], [fuente]).pendientes[0].motivo).toContain("Falta");
});
it("solo descarta cruces proyectados con separación documentada", () => {
  const alto = tubo("b", 2);
  expect(controlInterno([a, alto], [], [fuente]).pendientes[0].categoria).toBe("Descartados");
  expect(controlInterno([a, { ...alto, cotaEstimada: true }], [], [fuente]).pendientes[0].categoria).toBe(
    "Requieren verificación",
  );
  expect(controlInterno([a, { ...alto, zFin: 0 }], [], [fuente]).pendientes[0].categoria).toBe(
    "Requieren verificación",
  );
});
it("informa fallos parciales y excluye marcos de lámina", () => {
  const d = structuredClone(fuente.datos!);
  d.total = 2;
  d.grupos[0].a.capa = "ARQ-MARCO";
  const q = controlInterno(
    [],
    [],
    [
      { ...fuente, datos: d },
      { ...fuente, datos: undefined },
    ],
  );
  expect(q.avisos).toHaveLength(2);
  expect(q.pendientes).toHaveLength(0);
});
