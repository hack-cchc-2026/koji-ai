import { expect, it } from "vitest";
import { recogerLosas, resolverLosa, alturaNpt } from "../src/losas-3d";
import type { Planta } from "../src/evidencia-3d";
import { plano } from "./fixtures";

const nota = (texto: string) => ({ texto, capa: "Niveles", x: 3, y: 2 });
const doc = { nombre: "otro.dxf", id: "ver-4", rol: "estructura" as const };
function leer(...notas: string[]) {
  const p: Planta = { x: 0, y: 0, ancho: 8, fondo: 5, tipo: false, numero: 3, tramos: [], marcas: [], rotulos: [] };
  recogerLosas(
    p,
    {
      ...plano,
      textos: notas.map(nota),
      entidades: [
        { c: "Reserva-Losa-Piso-3", h: "R", t: "CIRCLE", geo: { k: "c", c: [2, 3], r: 0.2 } },
        {
          c: "Abertura losa cielo",
          h: "S",
          t: "LWPOLYLINE",
          geo: { k: "p", cerrada: true, p: [1, 1, 1, 2, 3, 2, 3, 1] },
        },
        ...["Pasos", "Reserva losa piso 2", "Abertura losa", "Pasos2"].map((c) => ({
          c,
          h: c,
          t: "CIRCLE",
          geo: { k: "c" as const, c: [2, 3] as [number, number], r: 0.1 },
        })),
      ],
    },
    doc,
    (x, y) => ({ x: x * 0.5 + 1, y: y * 0.5 }),
    0.5,
  );
  return p.losas!;
}
it("normaliza niveles desde un origen explícito y conserva la fuente", () => {
  const notas = ["Piso 1 N.P.T. -0,30 m", "Nivel 2 NPT +240 cm", "3° piso NPT 5100 mm"].map(nota);
  expect(alturaNpt(notas).altura).toBe(2.7);
  expect(alturaNpt(notas).criterio).toContain("240 cm");
  expect(alturaNpt([...notas, nota("Piso 2 NPT 2,50")]).altura).toBe(2.6);
});
it("asocia espesores solo a la cara y planta documentadas", () => {
  const d = leer("Losa piso 3 e=18 cm", "LOSA CIELO espesor 0,16 m", "LOSA PISO 4 e=35 cm", "LOSA DE FUNDACIÓN e=25");
  expect(resolverLosa(d.piso).espesor).toBe(0.18);
  expect(resolverLosa(d.cielo).espesor).toBe(0.16);
  expect(resolverLosa(d.piso).criterio).toContain("ver-4");
  expect(resolverLosa(d.piso, d.cielo).documentado).toBe(false);
  expect(resolverLosa(leer("Losa piso e=25").piso).documentado).toBe(false);
  expect(resolverLosa(leer("Losa piso e=180 mm", "Losa piso e=18 cm").piso).espesor).toBe(0.18);
});
it("transforma reservas expresas sin confundir escalones ni otros pisos", () => {
  const d = leer();
  expect(d.piso?.reservas).toHaveLength(1);
  expect(d.piso?.reservas[0]).toMatchObject({ x: 2, y: 1.5, radio: 0.1 });
  expect(d.cielo?.reservas[0]).toMatchObject({ x: 2, y: 0.75, ancho: 1, fondo: 0.5 });
});

it("limita los detalles externos a una indicación general para un piso único", () => {
  const p: Planta = { x: 0, y: 0, ancho: 8, fondo: 5, tipo: false, numero: 3, tramos: [], marcas: [], rotulos: [] };
  const x = {
    ...plano,
    textos: [
      "Detalle general de losa cielo piso 3 e=210 mm",
      "Losa cielo e=16 cm",
      "General losa cielo piso 2 e=25 cm",
    ].map((texto) => ({ ...nota(texto), x: 90 })),
  };
  const leer = () => recogerLosas(p, x, doc, (x, y) => ({ x, y }), 1);
  leer();
  expect(resolverLosa(p.losas?.cielo).documentado).toBe(false);
  p.numeroUnico = true;
  leer();
  expect(resolverLosa(p.losas?.cielo).espesor).toBe(0.21);
});

it("distingue los intervalos inclusivos y avisa sin trasladar fundaciones al piso", () => {
  for (const n of [10, 20, 25, 50]) {
    const d = resolverLosa(leer("Losa piso e=" + n).piso);
    expect(d.espesor).toBe(n / 100);
    expect(d.documentado).toBe(false);
    expect(d.criterio).toContain("Unidad supuesta");
  }
  for (const n of [9, 51, 100])
    expect(resolverLosa(leer("Losa cielo e=" + n).cielo).criterio).not.toContain("Unidad supuesta");
  const p: Planta = { x: 0, y: 0, ancho: 8, fondo: 5, tipo: false, tramos: [], marcas: [], rotulos: [] };
  const textos = [
    "Losa = 25",
    "LOSA DE FUNDACIÓN e=25",
    "Fundación=20",
    "Fundación e=100",
    "Fundación e=19",
    "Fundación e=101",
    "Fundación e=50 mm",
    "Losa=20",
  ].map(nota);
  textos[7].capa = "Losa piso";
  recogerLosas(p, { ...plano, textos }, doc, (x, y) => ({ x, y }), 1);
  expect(p.avisosLosa?.filter((v) => v.includes("Unidad supuesta"))).toHaveLength(4);
  expect(p.avisosLosa?.some((v) => v.includes("100 cm"))).toBe(true);
  expect(p.avisosLosa?.some((v) => v.includes("50 mm") && !v.includes("Unidad supuesta"))).toBe(true);
  expect(resolverLosa(p.losas?.piso).espesor).toBe(0.2);
  expect(resolverLosa(leer("Losa piso e=50 mm").piso).espesor).toBe(0.05);
});
