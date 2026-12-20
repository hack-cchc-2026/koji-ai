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

// Muro HA de 0,20 m como polilínea cerrada, en metros, con ejes comunes para alinear sin bloques.
type Entidad = PlanoExtraccion["entidades"][number];
const ejesM = Array.from({ length: 8 }, (_, i): Entidad => ({
  h: "E" + i, c: "EJES", t: "LINE", geo: { k: "l", p: [i * 2, 0, i * 2, 10 + i] },
}));
const muroHa = (h: string, x: number): Entidad => ({
  h, c: "MUROS-HA", t: "LWPOLYLINE",
  geo: { k: "p", cerrada: true, p: [x, 0, x + 0.2, 0, x + 0.2, 6, x, 6] },
});
const arqM: PlanoExtraccion = { ...plano, unidades: "m", textos: [], entidades: [...ejesM, muroHa("M1", 3), muroHa("M2", 9)] };
const sanM: PlanoExtraccion = {
  ...plano, unidades: "m",
  textos: [{ texto: "PVC Ø110 i=3% L=4.00 m", capa: "ALC-TEXTOS", x: 2, y: 2.1 }],
  entidades: [
    ...ejesM,
    { h: "T", t: "LINE", c: "ALCANTARILLADO-TUBERIA", geo: { k: "l", p: [1, 2, 5, 2] } },
    { h: "U", t: "LINE", c: "ALCANTARILLADO-TUBERIA", geo: { k: "l", p: [8, 4, 10, 4] } },
    { h: "K", t: "LWPOLYLINE", c: "ALCANTARILLADO-CAMARAS", geo: { k: "p", p: [8.9, 1, 9.5, 1, 9.5, 1.6, 8.9, 1.6], cerrada: true } },
  ],
};
const cruceDe = (md: string, h: string) => md.split("\n").find((l) => /^C\d+ · /.test(l) && l.includes(" · " + h + " × ")) ?? "";

it("junta las dos caras del muro en un cruce con capas, rótulo del tubo y sin pasada", () => {
  const md = compararPlanos({ nombre: "A", x: arqM }, { nombre: "S", x: sanM });
  const t = cruceDe(md, "T");
  expect(t).toContain("T × M1 en 3.1000, 2.0000");
  expect(t).toContain("ALCANTARILLADO-TUBERIA × MUROS-HA · 2 caras a 0.20 m");
  expect(t).toContain("«PVC Ø110 i=3% L=4.00 m» a 0.10 m");
  expect(t).toContain("SIN PASADA");
  expect(md.match(/^C\d+ · T × /gm)).toHaveLength(1);
});

it("marca la pasada dibujada o anotada junto al cruce", () => {
  const conPasada: PlanoExtraccion = {
    ...arqM,
    textos: [{ texto: "PASADA Ø160 PREVISTA", capa: "PASADAS", x: 9.6, y: 4.5 }],
    entidades: [...arqM.entidades, { h: "P", c: "PASADAS", t: "CIRCLE", geo: { k: "c", c: [9.1, 4], r: 0.08 } }],
  };
  const u = cruceDe(compararPlanos({ nombre: "A", x: conPasada }, { nombre: "S", x: sanM }), "U");
  expect(u).toContain("PASADA DIBUJADA en capa PASADAS a 0.00 m");
  expect(u).toContain("«PASADA Ø160 PREVISTA» a 0.71 m");
  expect(u).not.toContain("SIN PASADA");
});

it("no trata cámaras ni artefactos de alcantarillado como tuberías", () => {
  const md = compararPlanos({ nombre: "A", x: arqM }, { nombre: "S", x: sanM });
  expect(md).not.toContain("K × ");
});

it("numera los cruces C1, C2… sin repetir entre direcciones y al inicio de la línea", () => {
  const md = compararPlanos({ nombre: "A", x: arqM }, { nombre: "S", x: sanM });
  const ids = md.match(/^C\d+(?= · \S+ × \S+ en )/gm) ?? [];
  expect(ids.length).toBeGreaterThanOrEqual(2);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toEqual(ids.map((_, i) => "C" + (i + 1)));
  expect(cruceDe(md, "T")).toMatch(/^C\d+ · T × M1 en 3\.1000, 2\.0000 · /);
});
