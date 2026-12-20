import { expect, it } from "vitest";
import { plano } from "./fixtures";
import { planoParaRol } from "../src/expediente";
import { candidatos, compararPlanos, metrosPorUnidad } from "../src/coordinacion";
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
  // Las líneas de MUROS están a 0,1 m: son caras de un mismo muro y van en un solo cruce.
  for (const dato of ["30 mm", "0.369 m", "T × M1", "6 caras a 0.50 m", "1350.0000, 1400.0000", "×100"]) expect(s).toContain(dato);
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
  expect(compararPlanos(a, b, [0, 0, 1, 0, 1000, 1000, 1100, 1000])).toContain("T × M1 en 3.5000, 4.0000");
  expect(compararPlanos(b, a, [1000, 1000, 1100, 1000, 0, 0, 1, 0])).toContain("1350.0000, 1400.0000");
});
it("reconoce ejes comunes sin bloques y excluye extremos", () => {
  const ejes = lineas(100, 1000).map((geo, i) => ({ h: "E" + i, c: "G-Ejes", t: "LINE", geo }));
  const a = { nombre: "A", x: { ...arq, entidades: [...arq.entidades, ...ejes] } };
  const b = { nombre: "S", x: { ...san, entidades: [...ejes, { h: "P", c: "TUBERIA", t: "LINE",
    geo: { k: "l" as const, p: [1000,1400,1700,1400] as [number,number,number,number] } }] } };
  const md = compararPlanos(a, b);
  expect(md).toContain("P × M1");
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

// Capas: los casos de docs/demo/interferencias/casos mostraron que solo se leían nombres en español.
const renombrar = (x: PlanoExtraccion, de: RegExp, a: string): PlanoExtraccion => ({
  ...x,
  entidades: x.entidades.map((e) => (de.test(e.c) ? { ...e, c: a } : e)),
});
const cajaM = (h: string, c: string, x0: number, y0: number, x1: number, y1: number): Entidad => ({
  h, c, t: "LWPOLYLINE", geo: { k: "p", cerrada: true, p: [x0, y0, x1, y0, x1, y1, x0, y1] },
});

it("lee muros y tuberías con nombres estándar (A-WALL-CONC, P-SANR-PIPE) y de agua potable", () => {
  const arqStd = renombrar(arqM, /MUROS-HA/, "A-WALL-CONC");
  for (const capa of ["P-SANR-PIPE", "P-DOMW-PIPE", "AGUA-POTABLE-CANERIA"]) {
    const md = compararPlanos({ nombre: "A", x: arqStd }, { nombre: "S", x: renombrar(sanM, /ALCANTARILLADO-TUBERIA/, capa) });
    expect(cruceDe(md, "T"), capa).toContain(`${capa} × A-WALL-CONC · 2 caras a 0.20 m`);
  }
});

it("un pilar es un obstáculo; un tabique y el achurado de un muro no", () => {
  const conTodo: PlanoExtraccion = {
    ...arqM,
    entidades: [
      ...arqM.entidades,
      cajaM("PL", "S-COLS", 1.85, 1.85, 2.15, 2.15), // pilar en el tramo del tubo T (y = 2)
      cajaM("TB", "A-WALL-PART", 4.2, 0, 4.3, 6), // tabique cruzado por T
      { h: "AH", c: "MUROS-HA-ACHURADO", t: "LINE", geo: { k: "l", p: [3, 1.9, 3.2, 2.1] } }, // achurado del muro M1
    ],
  };
  const md = compararPlanos({ nombre: "A", x: conTodo }, { nombre: "S", x: sanM });
  expect(md).toMatch(/^C\d+ · T × PL en 2\.0000, 2\.0000 · ALCANTARILLADO-TUBERIA × S-COLS/m);
  expect(md).not.toContain("T × TB ");
  expect(md).not.toContain("T × AH ");
  expect(md.match(/^C\d+ · T × M1 /gm)).toHaveLength(1);
});

// El tubo T cruza el muro M1 en (3.1, 2) y lleva el rótulo «PVC Ø110».
const conPasadaEn = (x: number, y: number, r: number, texto?: string): PlanoExtraccion => ({
  ...arqM,
  textos: texto ? [{ texto, capa: "PASADAS", x: x + 0.3, y: y + 0.3 }] : [],
  entidades: [...arqM.entidades, { h: "P", c: "PASADAS", t: "CIRCLE", geo: { k: "c", c: [x, y], r } }],
});
const lineaT = (x: PlanoExtraccion) => cruceDe(compararPlanos({ nombre: "A", x }, { nombre: "S", x: sanM }), "T");

it("una pasada dibujada al lado del cruce no lo cubre, aunque su texto esté cerca", () => {
  const t = lineaT(conPasadaEn(3.1, 2.7, 0.08, "PASADA Ø160 PREVISTA"));
  expect(t).toContain("SIN PASADA EN EL CRUCE: la dibujada más cercana (capa PASADAS) está a 0.70 m");
  expect(t).not.toContain("PASADA DIBUJADA en capa");
  expect(candidatos(t).get(t.split(" · ")[0])?.regla).toBe("choque_sin_pasada");
});

it("compara el diámetro de la pasada con el del tubo", () => {
  const justa = lineaT(conPasadaEn(3.1, 2, 0.055));
  expect(justa).toContain("PASADA INSUFICIENTE: Ø110 para tubo Ø110");
  expect(candidatos(justa).get(justa.split(" · ")[0])?.regla).toBe("choque_sin_pasada");
  const holgada = lineaT(conPasadaEn(3.1, 2, 0.08));
  expect(holgada).toContain("holgura de la pasada 50 mm (Ø160 para tubo Ø110)");
  expect(candidatos(holgada).get(holgada.split(" · ")[0])?.regla).toBe("pasada_prevista_verificar");
});

it("con más cruces que el detalle, los informa todos: choques primero y el resto con capas y marcas", () => {
  const tubos = Array.from({ length: 25 }, (_, i): Entidad => ({
    h: "R" + i, c: "ALCANTARILLADO-TUBERIA", t: "LINE", geo: { k: "l", p: [2.5, 0.2 + i * 0.22, 3.7, 0.2 + i * 0.22] },
  }));
  // Una pasada en el cruce del tubo R0 (a 0,22 m también cubre el de R1): esos dos van al final.
  const conPasada: PlanoExtraccion = { ...arqM, entidades: [...arqM.entidades, { h: "P", c: "PASADAS", t: "CIRCLE", geo: { k: "c", c: [3.1, 0.2], r: 0.08 } }] };
  const md = compararPlanos({ nombre: "A", x: conPasada }, { nombre: "S", x: { ...sanM, textos: [], entidades: [...ejesM, ...tubos] } });
  const lineas = md.split("\n").filter((l) => /^C\d+ · R\d+ × M1 /.test(l));
  expect(lineas).toHaveLength(25);
  expect(lineas.slice(0, 23).every((l) => l.includes("SIN PASADA"))).toBe(true);
  expect(lineas[23]).toMatch(/^C\d+ · R0 × M1 .* · ALCANTARILLADO-TUBERIA × MUROS-HA · PASADA DIBUJADA en capa PASADAS/);
  expect(lineas[0]).toContain("tubo sin rótulo"); // con detalle
  expect(lineas[20]).not.toContain("tubo sin rótulo"); // compacta
  expect(md).toContain("(25 cruces: desde el 19° van sin rótulo ni distancias)");
  expect([...candidatos(md).values()].filter((c) => c.regla === "choque_sin_pasada")).toHaveLength(23);
});

it("las líneas de una capa de rótulos no son tuberías, aunque el nombre diga alcantarillado", () => {
  const llamada = (h: string, c: string): Entidad => ({ h, c, t: "LINE", geo: { k: "l", p: [1, 5, 5, 5] } });
  const textos = (c: string) => Array.from({ length: 6 }, (_, i): Entidad => ({ h: c + i, c, t: "TEXT" }));
  const md = (c: string, extra: Entidad[] = []) =>
    compararPlanos({ nombre: "A", x: arqM }, { nombre: "S", x: { ...sanM, entidades: [...sanM.entidades, llamada("L", c), ...extra] } });
  expect(md("T-ALCANTARILLADO")).not.toContain("L × M1");
  expect(md("ALCANTARILLADO-NOTAS", textos("ALCANTARILLADO-NOTAS"))).not.toContain("L × M1");
  expect(md("ALCANTARILLADO-RAMAL")).toContain("L × M1");
});

it("infiere las unidades por el espesor de los muros cuando las declaradas no cuadran", () => {
  // Muros de 0,15 m dibujados en cm, declarados en mm.
  const muros = Array.from({ length: 12 }, (_, i): Entidad => ({
    h: "W" + i, c: "MUROS", t: "LWPOLYLINE", geo: { k: "p", cerrada: true, p: [i * 400, 0, i * 400 + 15, 0, i * 400 + 15, 500, i * 400, 500] },
  }));
  const a = { nombre: "A.dwg", x: { ...plano, unidades: "mm", entidades: muros } };
  expect(metrosPorUnidad(a)).toMatchObject({ f: 0.01, declarada: "mm", real: "cm" });
  expect(compararPlanos(a, { nombre: "S", x: sanM })).toContain("A.dwg declara mm, pero sus muros miden como cm: se usa cm.");
  // Si lo declarado da un espesor de muro, se respeta.
  expect(metrosPorUnidad({ nombre: "B", x: { ...plano, unidades: "cm", entidades: muros.map((m) => ({ ...m })) } })).toMatchObject({ f: 0.01, real: "cm" });
});

it("un tubo de doble línea y un muro con caras sueltas dan un solo cruce", () => {
  const caras: Entidad[] = [
    { h: "F1", c: "MUROS-HA", t: "LINE", geo: { k: "l", p: [3, 0, 3, 6] } },
    { h: "F2", c: "MUROS-HA", t: "LINE", geo: { k: "l", p: [3.2, 0, 3.2, 6] } },
  ];
  const arq: PlanoExtraccion = { ...arqM, entidades: [...ejesM, ...caras] };
  const contornos: Entidad[] = [
    { h: "D1", c: "ALCANTARILLADO-TUBERIA", t: "LINE", geo: { k: "l", p: [1, 3.945, 5, 3.945] } },
    { h: "D2", c: "ALCANTARILLADO-TUBERIA", t: "LINE", geo: { k: "l", p: [1, 4.055, 5, 4.055] } },
  ];
  const md = compararPlanos({ nombre: "A", x: arq }, { nombre: "S", x: { ...sanM, entidades: [...ejesM, ...contornos] } });
  const lineas = md.split("\n").filter((l) => /^C\d+ · D\d × F\d /.test(l));
  expect(lineas).toHaveLength(1);
  expect(lineas[0]).toContain("4 caras a 0.23 m");
});
