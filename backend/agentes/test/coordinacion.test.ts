import { expect, it } from "vitest";
import { plano } from "./fixtures";
import { planoParaRol } from "../src/expediente";
import { compararPlanos } from "../src/coordinacion";
import { consultar } from "../src/consultas";
import type { Geo, PlanoExtraccion } from "../src/tipos";

const texto = (s: string) => ({ texto: s, capa: "ISOMETRICO", x: 2, y: 5 });
const sanitario = {
  ...plano,
  resumen_md: "X".repeat(20000),
  textos: [
    ...Array.from({ length: 500 }, (_, i) => texto("nota " + i)),
    texto("2° PISO ± 2.45"),
    texto("4° PISO + 7.35"),
    texto("PVC 110mm. i=3% L=12.30m."),
  ],
};

it("reserva espacio a niveles, pendiente y longitud, aun con resumen saturado", () => {
  const md = planoParaRol(sanitario, "sanitario");
  for (const valor of ["2.45", "7.35", "12.30"]) expect(md).toContain(valor);
  expect(md.length).toBeLessThanOrEqual(16000);
});
it("busca también fuera del resumen con filtros de capa y espacio", () => {
  const q = {
    herramienta: "buscar_textos",
    plano: "principal",
    capa: "iso",
    contiene: "nota 498",
    zona: null,
  } as const;
  expect(consultar(sanitario, q)).toContain("nota 498");
  expect(consultar(sanitario, { ...q, zona: [0, 0, 1, 1] })).not.toContain("nota 498");
});
const lineas = (s: number, offset: number): Geo[] =>
  Array.from({ length: 8 }, (_, i) => ({
    k: "l",
    p: [offset + i * s, offset, offset + i * s, offset + (10 + i) * s],
  }));
const arq: PlanoExtraccion = {
  ...plano,
  textos: [texto("4º PISO NPT +7.38")],
  entidades: lineas(100, 1000).map((geo, i) => ({ h: "M" + i, c: "MUROS", t: "LINE", geo })),
};
const san: PlanoExtraccion = {
  ...sanitario,
  entidades: [
    { h: "B", t: "INSERT", c: "0", partes: lineas(1, 0) },
    { h: "T", t: "LINE", c: "ALCANTARILLADO", geo: { k: "l", p: [0, 4, 7, 4] } },
  ],
};
const comparar = (x: PlanoExtraccion) => compararPlanos({ nombre: "A", x }, { nombre: "S", x: san });
it("contrasta niveles y escala por anclas sin convertir desnivel en cota absoluta", () => {
  const s = comparar(arq);
  for (const dato of ["30 mm", "0.369 m", "T × M3", "1300.0000, 1400.0000", "×100"]) expect(s).toContain(dato);
  expect(s).not.toContain("T × M0");
});
it("omite cruces sin registro suficiente o con dos transformaciones igualmente válidas", () => {
  expect(comparar({ ...arq, entidades: arq.entidades.slice(0, 3) })).not.toContain("T ×");
  const copia = lineas(100, 4000).map((geo, i) => ({ ...arq.entidades[i], geo }));
  expect(comparar({ ...arq, entidades: [...arq.entidades, ...copia] })).not.toContain("T ×");
});

it("permite alinear dos puntos y devuelve XY en el sistema del plano principal", () => {
  const a = { nombre: "Sanitario", x: { ...san, entidades: san.entidades.slice(1) } };
  const b = { nombre: "Arquitectura", x: arq };
  expect(compararPlanos(a, b, [0, 0, 1, 0, 1000, 1000, 1100, 1000])).toContain("T × M3 en 3.0000, 4.0000");
  expect(compararPlanos(b, a, [1000, 1000, 1100, 1000, 0, 0, 1, 0])).toContain("1300.0000, 1400.0000");
});
it("reconoce ejes comunes sin bloques y excluye extremos", () => {
  const ejes = lineas(100, 1000).map((geo, i) => ({ h: "E" + i, c: "G-Ejes", t: "LINE", geo }));
  const a = { nombre: "A", x: { ...arq, entidades: [...arq.entidades, ...ejes] } };
  const b = { nombre: "S", x: { ...san, entidades: [...ejes, { h: "P", c: "TUBERIA", t: "LINE",
    geo: { k: "l" as const, p: [1000,1400,1700,1400] as [number,number,number,number] } }] } };
  const md = compararPlanos(a, b);
  expect(md).toContain("P × M3");
  expect(md).not.toContain("P × M0");
});
