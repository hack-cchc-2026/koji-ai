import { expect, it } from "vitest";
import { nivelPlanta, proyectoIfc } from "../src/proyecto-ifc";
import type { Geo, PlanoExtraccion } from "../src/tipos";
import { plano } from "./fixtures";

it("normaliza rótulos y distingue los niveles de los rangos", () => {
  expect(nivelPlanta("Torre Norte_PISO_3")).toBe("3");
  expect(nivelPlanta("PLANTA 3º PISO")).toBe("3");
  expect(nivelPlanta("PLANTA TIPO 2° AL 6° PISO")).toBe("tipo");
  expect(nivelPlanta("ÚLTIMO PISO")).toBe("último");
  expect(nivelPlanta("PLANTA 2° AL 6° PISO")).toBeUndefined();
});

type Entidad = PlanoExtraccion["entidades"][number];
const dibujo = (entidades: Entidad[]): PlanoExtraccion => ({
  ...plano,
  entidades,
  textos: [],
  recintos: [],
  bloques: [],
});

function trazos(y: number, n: number): Geo[] {
  return Array.from({ length: n }, (_, i) => {
    const x = (i % 4) * 150;
    const v = y + Math.floor(i / 4) * 120;
    return { k: "l", p: [x, v, x + 50 + i, v] };
  });
}

function base(y: number, nivel: string, n = 16): Entidad {
  return {
    h: "b" + y,
    t: "INSERT",
    c: "0",
    nombreBloque: nivel,
    partes: trazos(y, n),
  };
}

async function exportar(invertir: boolean, suficientes: boolean) {
  const muros = [...trazos(0, 16), ...trazos(2000, suficientes ? 15 : 10)];
  const principal = dibujo(
    muros.map((geo, i) => ({ h: String(i), c: "WALL", t: "LINE", geo })),
  );
  const instalaciones = dibujo([
    base(5000, "PISO 3"),
    base(8000, "ÚLTIMO PISO"),
    {
      h: "a",
      t: "LINE",
      c: "Canalización",
      geo: { k: "l", p: [10, 5020, 160, 5040] },
    },
    {
      h: "b",
      t: "LINE",
      c: "Canalización",
      geo: { k: "l", p: [10, 8020, 160, 8040] },
    },
  ]);
  const guia = dibujo([
    base(2000, "PISO 3", suficientes ? 15 : 10),
    { h: "c", t: "LINE", c: "Agua", geo: { k: "l", p: [10, 2020, 160, 2040] } },
  ]);
  guia.textos = [{ texto: "PLANTA 3° PISO", capa: "Texto", x: 0, y: 1950 }];
  // El bloque de guía incluye un segmento exclusivo del destino.
  const extra: Geo = { k: "l", p: [25, 2050, 147, 2050] };
  principal.entidades.push({ h: "unico", c: "WALL", t: "LINE", geo: extra });
  guia.entidades[0].partes!.push(extra);
  const planos = [
    principal,
    ...(invertir ? [guia, instalaciones] : [instalaciones, guia]),
  ];
  const docs = planos.map((_, i) => ({
    id: String(i),
    nombre: "Documento " + i,
  }));
  let ifc = "";
  for await (const s of proyectoIfc(
    "prueba",
    "Proyecto",
    docs,
    async (id) => planos[Number(id)],
  ))
    ifc += s;
  return ifc;
}

it.each([true, false])(
  "revalida el nivel sin depender del orden (%s)",
  async (invertir) => {
    const ifc = await exportar(invertir, true);
    expect(ifc).toContain("Planta 3, Bloque con 15 puntos");
    expect(ifc).toContain("Sin ajuste confirmado para nivel");
  },
);

it("un rótulo coincidente por sí solo no autoriza el traslado", async () => {
  const ifc = await exportar(false, false);
  expect(ifc).toContain("Sin ajuste confirmado para nivel 3");
  expect(ifc).not.toContain("Plantas alineadas / Documento 1");
});
