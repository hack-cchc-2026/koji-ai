import { expect, it } from "bun:test";
import { clasificar, revisar } from "../src/lib/clasificar-3d";
import { detectar, umbralLosa, type Pieza } from "../src/lib/solapes-3d";

const muro: Pieza = {
  guid: "m",
  doc: { id: "a", rol: "arquitectura", nombre: "otra planta" },
  h: "001",
  criterio: "",
  capa: "panel",
  color: "arquitectura",
  clase: "IFCWALL",
  nivel: 0,
  base: 0,
  x: 0,
  y: 0,
  u: 4,
  v: 0,
  z: 0,
  alto: 3,
  ancho: 0.2,
};
function tramo(guid: string, x: number, y: number, u: number, v: number, z = 1): Pieza {
  return {
    ...muro,
    guid,
    clase: "IFCPIPESEGMENT",
    color: "fria",
    x,
    y,
    u,
    v,
    z,
    zFin: z,
    alto: Math.hypot(u - x, v - y),
    ancho: 0.1,
    puertos: [
      [x, y, z],
      [u, v, z],
    ],
  };
}
const placa: Pieza = {
  ...muro,
  clase: "IFCSLAB",
  perfil: [
    [0, 0],
    [3, 0],
    [3, 3],
    [0, 3],
  ],
  z: -0.2,
  alto: 0.2,
  base: 4,
};
it("calcula el límite de espesor en coordenadas de planta y valida el resultado contra la geometría", () => {
  for (const dz of [0, 0.09, -0.09]) {
    const p = { ...tramo("desague", -1, 1, 2, 1, -0.19), base: 4, zFin: -0.19 + dz, alto: Math.hypot(3, dz) };
    const mm = umbralLosa(placa, p);
    const revisarEspesor = (e: number) => detectar([{ ...placa, z: -e, alto: e }, p]);
    expect(revisarEspesor((mm - 1) / 1000)).toHaveLength(0);
    expect(revisarEspesor((mm + 1) / 1000)).toHaveLength(1);
    if (!dz) expect(mm).toBe(140);
  }
});
const lavabo: Pieza = {
  ...muro,
  guid: "lav",
  clase: "IFCSANITARYTERMINAL",
  tipo: "WASHHANDBASIN",
  color: "terminal",
  x: 1,
  y: 1,
  u: 2,
  v: 2,
  alto: 0.9,
  puertos: [[1.5, 1.5, 0]],
  redes: ["saneamiento"],
};
it("distingue descargas, pasos aislados y montantes sin inventar reservas", () => {
  const d: Pieza = {
    ...tramo("d", 1.5, 1.5, 1.5, 1.5, -0.4),
    color: "saneamiento",
    zFin: 0,
    alto: 0.4,
    puertos: [
      [1.5, 1.5, -0.4],
      [1.5, 1.5, 0],
    ],
  };
  const l = { ...placa, base: 0 };
  const par = { a: d, b: l, mm: 30 };
  expect(clasificar([l, d], [par])[0].regla).toBe("paso sin continuidad");
  const [descarga] = clasificar([l, d, lavabo], [par]);
  expect(descarga.regla).toBe("reserva de descarga");
  expect(descarga.estado).toBe("Revisar");
  const m = { ...d, zFin: 3, alto: 3.4, puertos: [] };
  expect(clasificar([m, lavabo], [{ a: lavabo, b: m, mm: 40 }])[0].estado).toBe("Conflicto probable");
});
it("solo atribuye la llave a un artefacto compatible y único", () => {
  const t = tramo("t", 0, 1.5, 1.4, 1.5, 0.4);
  const v: Pieza = {
    ...t,
    guid: "v",
    clase: "IFCVALVE",
    tipo: "ISOLATING",
    x: 1.45,
    y: 1.5,
    z: 0.35,
    alto: 0.1,
    puertos: [
      [1.4, 1.5, 0.4],
      [1.5, 1.5, 0.4],
    ],
  };
  const par = { a: t, b: lavabo, mm: 20 };
  expect(clasificar([t, v, lavabo], [par])[0].regla).toBe("llave de alimentación");
  expect(clasificar([t, v, lavabo, { ...lavabo, guid: "otro" }], [par])[0].estado).toBe("Revisar");
  expect(clasificar([t, { ...v, color: "caliente" }, lavabo], [par])[0].estado).toBe("Revisar");
});
it("sigue la alimentación dentro del artefacto y conserva la revisión si el recorrido sale de su huella", () => {
  const red: Pieza = { ...lavabo, redes: ["fria"], puertos: [[1.5, 1.5, 0.4]] };
  for (const x of [1.2, 0.7]) {
    const p = tramo("p", 0, 1.5, x, 1.5, 0.4),
      local = tramo("q", x, 1.5, 1.5, 1.5, 0.4);
    const r = clasificar([red, p, local], [{ a: p, b: red, mm: 10 }])[0];
    expect(r.estado).toBe(x > 1 ? "Falso positivo probable" : "Revisar");
  }
});
it("separa candidatos sanitarios de las interferencias con volumen y respeta cotas documentadas", () => {
  const m = { ...muro, doc: { ...muro.doc, rol: "estructura" } };
  const d = { ...tramo("d", 1, -1, 1, 1, -0.35), color: "saneamiento", cotaEstimada: true };
  expect(detectar([m, d])).toHaveLength(0);
  expect(revisar([m, d])[0]).toMatchObject({ estado: "Revisar", soloPlanta: true, posicion: [1, 0, -0.35] });
  expect(revisar([m, { ...d, cotaEstimada: false }])).toHaveLength(0);
  expect(revisar([m, { ...d, nivel: 1 }])).toHaveLength(0);
  expect(revisar([m, { ...d, z: 0.5, zFin: 0.5 }])).toHaveLength(1);
  const superior = { ...m, guid: "ms", nivel: 1, base: 3 };
  const red = { ...d, nivel: 1, base: 3 };
  const cruces = revisar([m, superior, red]).filter((r) => r.a === red || r.b === red);
  expect(cruces).toHaveLength(1);
  expect(cruces[0]).toMatchObject({ estado: "Conflicto probable", posicion: [1, 0, 2.65] });
  expect(cruces[0].motivo).toContain("estimada");
  const copia = { ...muro, guid: "arq", ancho: 0.1 };
  const avisos = (y: number) =>
    revisar([m, { ...copia, y, v: y }, red]).filter(
      (r) => r.estado === "Conflicto probable" && (r.a === red || r.b === red),
    );
  expect(avisos(0)).toHaveLength(1);
  expect(avisos(0.3)).toHaveLength(2);
  expect(revisar([m, { ...superior, h: "otro" }, red]).some((r) => r.soloPlanta)).toBe(true);
});
it("reconoce un remate en T sin descartar cruces completos ni desfases", () => {
  const m = { ...muro, doc: { ...muro.doc, id: "e", rol: "estructura" } };
  const r = { ...muro, capa: "partition", guid: "otro", x: 2, u: 2, y: 2, v: 0, ancho: 0.09 };
  const caso = (c: Partial<Pieza>) => revisar([{ ...r, ...c }, m])[0];
  expect(caso({}).regla).toBe("encuentro en T");
  expect(caso({ y: 0, v: 2 }).regla).toBe("encuentro en T");
  for (const c of [
    { v: -1 },
    { v: 0.02 },
    { z: 0.05 },
    { alto: 2 },
    { capa: "hormigon" },
    { clase: "IFCBEAM" },
    { u: 2.1 },
    { nivel: 1 },
  ])
    expect(caso(c).estado).toBe("Revisar");
  expect(caso({ doc: m.doc, v: -0.1 }).regla).toBe("encuentro en T");
});
it("mantiene a la vista los pasos por tabique sin equipararlos a un muro estructural", () => {
  const t = tramo("t", 2, -1, 2, 1);
  const m = { ...muro, capa: "ARQ-TABIQUE" };
  expect(revisar([m, t])[0].estado).toBe("Revisar");
  expect(revisar([{ ...m, doc: { ...m.doc, rol: "estructura" } }, t])[0].estado).toBe("Conflicto probable");
});
it("detecta penetración en ambos sentidos y separa un empotramiento", () => {
  const a = tramo("t", 2, -1, 2, 1);
  expect(revisar([muro, a])[0].regla).toBe("atraviesa");
  expect(revisar([tramo("t", 2, 1, 2, -1), muro])[0].estado).toBe("Conflicto probable");
  expect(revisar([muro, tramo("t", 2, 0, 2, 1)])[0].estado).toBe("Revisar");
  expect(revisar([muro, tramo("t", -0.95, -1, 1.05, 1)])[0].estado).toBe("Revisar");
});
it("descarta contacto tangencial, separación por altura y hueco cóncavo", () => {
  expect(detectar([muro, { ...muro, guid: "b", y: 0.2, v: 0.2 }])).toHaveLength(0);
  expect(detectar([muro, tramo("t", 2, -1, 2, 1, 4)])).toHaveLength(0);
  const losa: Pieza = {
    ...muro,
    clase: "IFCSLAB",
    perfil: [
      [0, 0],
      [3, 0],
      [3, 1],
      [1, 1],
      [1, 3],
      [0, 3],
    ],
  };
  expect(detectar([losa, tramo("t", 2, 2, 2, 2.5)])).toHaveLength(0);
  expect(revisar([losa, tramo("t", 0.5, 2, 0.5, 2.5)])[0].estado).toBe("Revisar");
});
it("distingue la misma ubicación en otra red y no conecta tres bocas", () => {
  const a = tramo("a", 0, 0, 1, 0),
    b = tramo("b", 1, 0, 1, 1);
  expect(revisar([a, b])[0].estado).toBe("Conexión directa");
  expect(revisar([a, { ...b, color: "caliente" }])[0].estado).not.toBe("Conexión directa");
  const c = tramo("c", 1, 0, 1, -1);
  expect(revisar([a, b, c]).every((p) => p.estado !== "Conexión directa")).toBeTrue();
});
it("reconoce una unión local con codo y mantiene los cruces ajenos", () => {
  const a = tramo("a", 0, 0, 1, 0),
    b = tramo("b", 1.01, 0.01, 1.01, 1);
  const c: Pieza = {
    ...a,
    guid: "c",
    clase: "IFCPIPEFITTING",
    x: 1.01,
    y: 0,
    z: 0.99,
    alto: 0.02,
    puertos: [
      [1, 0, 1],
      [1.01, 0.01, 1],
    ],
  };
  const par = { a, b, mm: 5 };
  expect(clasificar([a, b, c], [par])[0].regla).toBe("accesorio");
  expect(clasificar([a, b], [par])[0].regla).toBe("aislado");
  const otra = { ...b, color: "caliente" };
  expect(clasificar([a, otra], [{ ...par, b: otra }])[0].estado).toBe("Conflicto probable");
});
it("rechaza modelos vacíos o con GUID no únicos", () => {
  expect(() => revisar([])).toThrow();
  expect(() => revisar([muro, muro])).toThrow();
});
it("identifica una válvula enterrada y diferencia el acceso lateral", () => {
  const v: Pieza = { ...tramo("v", 1, 0, 1, 0), clase: "IFCVALVE", alto: 0.1 };
  expect(revisar([v, muro])[0].regla).toBe("acceso");
  expect(revisar([{ ...v, y: 0.09 }, muro])[0].estado).toBe("Revisar");
});

it("exige una única reserva que cubra la sección en ambas caras y conserva la revisión", () => {
  const paso = { ...tramo("paso", 1, 1, 1, 1, 3.7), zFin: 4.1, alto: 0.4 };
  const r = { x: 1, y: 1, radio: 0.08, fuente: "E #abc" };
  const evaluar = (reservas: Pieza["reservas"], p = paso) => revisar([{ ...placa, reservas }, p])[0];
  expect(evaluar([r]).regla).toBe("reserva CAD compatible");
  expect(evaluar([r]).estado).toBe("Revisar");
  expect(evaluar([r]).motivo).toContain("E #abc");
  expect(evaluar([{ x: 1, y: 1, ancho: 0.2, fondo: 0.2, fuente: "rect" }]).regla).toBe("reserva CAD compatible");
  for (const lista of [[], [r, r], [{ ...r, radio: 0.04 }], [{ ...r, x: 1.04 }]])
    expect(evaluar(lista).regla).not.toBe("reserva CAD compatible");
  expect(evaluar([r], { ...paso, u: 1.12 }).regla).not.toBe("reserva CAD compatible");
});

it("distingue contacto de extremo entre disciplinas de un cruce o solape profundo", () => {
  const b = {
    ...muro,
    guid: "otro",
    doc: { ...muro.doc, id: "est", rol: "estructura" },
    x: 2,
    u: 2,
    y: 0.0999995,
    v: 3,
  };
  const evaluar = (q: Pieza, tol = 1) => clasificar([muro, q], detectar([muro, q]), tol)[0];
  expect(evaluar(b).regla).toBe("contacto entre muros");
  expect(evaluar(b, 0).estado).toBe("Revisar");
  expect(evaluar({ ...b, y: 0.09 }).estado).toBe("Revisar");
  expect(evaluar({ ...b, y: -1, z: 2.9999 }).estado).toBe("Revisar");
  expect(evaluar({ ...b, clase: "IFCBEAM" }).estado).toBe("Revisar");
  expect(evaluar({ ...b, nivel: 1 }).estado).toBe("Revisar");
});
it("explica la unión pequeña sin aprobarla ni inferirla por cercanía", () => {
  const a = tramo("a", 0.02, 0, 1, 0),
    b = tramo("b", 0.015, 0.015, 1, 1),
    c = tramo("c", -0.02, 0, -1, 0);
  const j = {
    ...a,
    guid: "j",
    clase: "IFCPIPEFITTING",
    tipo: "JUNCTION",
    ancho: 0.04,
    alto: 0.04,
    x: 0,
    y: 0,
    z: 0.98,
    puertos: [a, b, c].map((t) => t.puertos![0]),
  };
  const par = { a, b, mm: 70 };
  const caso = clasificar([a, b, c, j], [par])[0];
  expect(caso.estado).toBe("Revisar");
  expect(caso.regla).toBe("derivación con envolvente pequeña");
  expect(caso.evidencia).toEqual(["j"]);
  expect(clasificar([a, b, j], [par])[0].regla).toBe("derivación");
  expect(clasificar([a, b, c, { ...j, ancho: 0.11 }], [par])[0].regla).toBe("derivación");
});
