import { it, expect } from "vitest";
import { conectar } from "../src/redes-3d";
import type { Pieza } from "../src/solidos-ifc";
import type { Planta } from "../src/evidencia-3d";
const tubo = (x: number, y: number, u: number, v: number): Pieza => ({
  x,
  y,
  u,
  v,
  doc: { nombre: "san", id: "s", rol: "alcantarillado" },
  h: "1",
  capa: "san",
  ancho: 0.11,
  alto: Math.hypot(u - x, v - y),
  clase: "IFCPIPESEGMENT",
  color: "saneamiento",
  z: -0.18,
  criterio: "",
});
function evaluar(t: Pieza[], textos: [number, string][] = []) {
  const pl: Planta = {
    x: 0,
    y: 0,
    ancho: 9,
    fondo: 4,
    tipo: false,
    tramos: [],
    marcas: [{ tipo: "camara", x: 5, y: 1, diametro: 0.8, h: "c", capa: "san" }],
    rotulos: textos.map(([x, texto]) => ({ x, y: 1, texto, rol: "alcantarillado" })),
  };
  const listas = [t];
  conectar([pl], listas, 3);
  return listas[0];
}
const nota: [number, string] = [2, "PVC 110mm i=2,5% L=4m"];
it("interpola cotas con unidades distintas sin depender del sentido ni del número de tramos", () => {
  const notas: [number, string][] = [
    [1, "COTA DE EJE: -30 cm NPT"],
    [4, "Cota eje = -360 mm NPT"],
  ];
  const [a, b] = evaluar([tubo(2, 1, 1, 1), tubo(2, 1, 4, 1)], notas);
  expect(a.z).toBeCloseTo(-0.32);
  expect(a.zFin).toBeCloseTo(-0.3);
  expect(b.zFin).toBeCloseTo(-0.36);
  expect(b.cotaEstimada).toBe(false);
  expect(b.criterio).toContain("interpolada");
  const [rama] = evaluar([tubo(1, 1, 4, 1), tubo(2, 1, 2, 2)], notas);
  expect(rama.cotaEstimada).toBe(true);
  const [parcial] = evaluar([tubo(1, 1, 4, 1)], notas.slice(0, 1));
  expect(parcial.cotaEstimada).toBe(true);
  const [ambiguo] = evaluar([tubo(1, 1, 4, 1)], [...notas, [2, "i=3%"]]);
  expect(ambiguo.cotaEstimada).toBe(true);
});
it("solo crea la cruz con rótulo inequívoco en ejes de la misma red", () => {
  const cruz = (texto: string, color = "saneamiento") =>
    evaluar([tubo(0, 1, 4, 1), { ...tubo(2, 0, 2, 3), color }], [[2, texto]]).filter((p) => p.tipo === "JUNCTION");
  const [n] = cruz("Cruz de 4 vías");
  expect(n.puertos).toHaveLength(4);
  expect(n.criterio).toContain("Cruz");
  expect(cruz("cruce sin conexión")).toHaveLength(0);
  expect(cruz("cruz", "fria")).toHaveLength(0);
  expect(
    evaluar([tubo(0, 1, 4, 1), tubo(2, 0, 2, 3), tubo(1, 0, 3, 2)], [[2, "Cruz"]]).some((p) => p.tipo === "JUNCTION"),
  ).toBe(false);
});
it("propaga el desnivel con una derivación y una cota de eje local", () => {
  const lista = evaluar([tubo(1, 1, 5, 1), tubo(3, 1, 3, 2)], [nota, [1, "Cota eje = -0,35 m NPT"]]);
  expect(lista[0].z).toBeCloseTo(-0.35);
  expect(lista[1].zFin).toBeCloseTo(-0.45);
  expect(lista[1].cotaEstimada).toBe(false);
  expect(lista[2].cotaEstimada).toBe(true);
  expect(lista[2].zFin).toBeCloseTo(-0.4);
  expect(lista.find((p) => p.tipo === "INSPECTIONCHAMBER")?.puertos).toHaveLength(1);
});
it("mantiene la caída aunque se invierta el eje del CAD", () => {
  const [p] = evaluar([tubo(5, 1, 1, 1)], [nota]);
  expect(p.z - p.zFin!).toBeCloseTo(-0.1);
});
it("descarta cotas contradictorias y pendientes ambiguas", () => {
  const [p] = evaluar([tubo(1, 1, 5, 1)], [nota, [1, "Cota eje = -0.5 m NPT"], [5, "Cota eje = -0.2 m NPT"]]);
  expect(p.criterio).toContain("incompatibles");
  const [q] = evaluar([tubo(1, 1, 5, 1)], [nota, [2, "PVC 110mm i=1% L=4m"]]);
  expect(q.z).toBe(q.zFin);
});
it("cierra brechas enfrentadas y conserva huecos ambiguos", () => {
  const [a, b] = evaluar([tubo(0, 1, 1, 1), tubo(1.01, 1, 2, 1)]);
  expect(a.u).toBe(b.x);
  const [c] = evaluar([tubo(0, 1, 1, 1), tubo(1.01, 1, 2, 1), tubo(1.02, 1, 2, 1.01)]);
  expect(c.u).toBe(1);
});
