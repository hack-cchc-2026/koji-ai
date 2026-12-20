import type { Pieza } from "./solidos-ifc";
export type XY = [number, number];
export type Ruta = { guid: string; puntos: XY[] };
export const distancia = (a: XY, b: XY) => Math.hypot(b[0] - a[0], b[1] - a[1]);

// Las mismas piezas y puertos se usan al medir y al escribir el IFC.
export function descomponer(t: Pieza, puntos: XY[]): Pieza[] {
  const radio = t.ancho,
    z = t.z,
    piezas: Pieza[] = [];
  const criterio =
    "Propuesta de desvío de agua a cota constante. Verificar presión, diámetro, cotas, soportes y radio de los codos. Origen CAD " +
    t.h +
    ".";
  const acercar = (a: XY, b: XY): XY => [
    a[0] + (radio * (b[0] - a[0])) / distancia(a, b),
    a[1] + (radio * (b[1] - a[1])) / distancia(a, b),
  ];
  for (let i = 1; i < puntos.length; i++) {
    const a = puntos[i - 1],
      b = puntos[i],
      c = puntos[i + 1];
    if (distancia(a, b) < 3 * radio) throw Error("Tramo insuficiente para el codo.");
    const [x, y] = i === 1 ? a : acercar(a, b),
      [u, v] = c ? acercar(b, a) : b;
    piezas.push({
      ...t,
      x,
      y,
      u,
      v,
      alto: Math.hypot(x - u, y - v),
      puertos: [
        [x, y, z],
        [u, v, z],
      ],
      criterio,
    });
    if (c) {
      const [s, r] = acercar(b, c);
      piezas.push({
        ...t,
        clase: "IFCPIPEFITTING",
        tipo: "BEND",
        x: b[0],
        y: b[1],
        u: b[0],
        v: b[1],
        z: z - radio,
        zFin: undefined,
        alto: 2 * radio,
        ancho: 2 * radio,
        puertos: [
          [u, v, z],
          [s, r, z],
        ],
        criterio: criterio + " Envolvente de codo estimada.",
      });
    }
  }
  return piezas;
}
