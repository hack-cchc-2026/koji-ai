import { ShapeUtils, Vector2, Vector3 as V } from "three";

export type Pieza = {
  guid: string;
  clase: string;
  tipo?: string;
  color: string;
  nivel: number;
  base: number;
  x: number;
  y: number;
  u: number;
  v: number;
  z: number;
  zFin?: number;
  alto: number;
  ancho: number;
  reservas?: { x: number; y: number; radio?: number; ancho?: number; fondo?: number; fuente: string }[];
  avisosLosa?: string[];
  documentado?: boolean;
  cotaEstimada?: boolean;
  perfil?: [number, number][];
  puertos?: [number, number, number][];
  redes?: string[];
  doc: { rol: string; nombre: string; id: string };
  capa: string;
  h: string;
  criterio: string;
};
type Prisma = { vertices: V[]; aristas: V[]; normales: V[]; min: V; max: V };
const redondear = (n: number) => Math.round(n * 1e6) / 1e6;
const ejeZ = new V(0, 0, 1);
function prisma(base: V[], eje: V, alto: number): Prisma {
  const vertices = base.concat(base.map((v) => v.clone().addScaledVector(eje, alto)));
  const min = new V(Infinity, Infinity, Infinity),
    max = new V(-Infinity, -Infinity, -Infinity);
  for (const v of vertices) {
    min.min(v);
    max.max(v);
  }
  const aristas = [eje],
    normales = [eje];
  for (const [i, p] of base.entries()) {
    const lado = base[(i + 1) % base.length].clone().sub(p).normalize();
    if (!lado.lengthSq() || aristas.some((a) => Math.abs(a.dot(lado)) > 1 - 1e-13)) continue;
    aristas.push(lado);
    normales.push(lado.clone().cross(eje).normalize());
  }
  return { vertices, aristas, normales, min, max };
}
// Reproducir los perfiles extruidos y la precisión de las posiciones del exportador.
function geometria(p: Pieza) {
  const z = redondear(p.base) + redondear(p.z),
    alto = redondear(p.alto);
  const origen = new V(redondear(p.x), redondear(p.y), z);
  if (p.perfil) {
    const puntos = p.perfil.map(([x, y]) => new V(redondear(x), redondear(y), 0).add(origen));
    const caras = ShapeUtils.triangulateShape(
      puntos.map((v) => new Vector2(v.x, v.y)),
      [],
    );
    if (!caras.length) throw Error("No se pudo triangular el perfil " + p.h);
    return caras.map((c) =>
      prisma(
        c.map((i) => puntos[i]),
        ejeZ,
        alto,
      ),
    );
  }
  const dx = p.u - p.x,
    dy = p.v - p.y,
    l = Math.hypot(dx, dy);
  if (p.puertos) {
    const tubo = p.clase === "IFCPIPESEGMENT";
    const eje = tubo
      ? new V(redondear(dx / p.alto), redondear(dy / p.alto), redondear((p.zFin! - p.z) / p.alto)).normalize()
      : ejeZ;
    const ref = tubo && l > 0.00001 ? new V(redondear(-dy / l), redondear(dx / l), 0) : new V(1, 0, 0);
    const y = eje.clone().cross(ref).normalize(),
      x = y.clone().cross(eje);
    const radio = redondear(p.ancho / 2);
    const lados = Math.max(84, Math.ceil(Math.PI / Math.acos(Math.max(-1, 1 - 0.00005 / radio))));
    const puntos = Array.from({ length: lados }, (_, i) => {
      const a = (2 * Math.PI * i) / lados;
      return origen
        .clone()
        .addScaledVector(x, radio * Math.cos(a))
        .addScaledVector(y, radio * Math.sin(a));
    });
    return [prisma(puntos, eje, alto)];
  }
  const centro = new V(redondear((p.x + p.u) / 2), redondear((p.y + p.v) / 2), z);
  const dir = new V(redondear(dx / l), redondear(dy / l), 0).normalize();
  const normal = ejeZ.clone().cross(dir);
  return [
    prisma(
      [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ].map(([a, b]) =>
        centro
          .clone()
          .addScaledVector(dir, (a * redondear(l)) / 2)
          .addScaledVector(normal, (b * redondear(p.ancho)) / 2),
      ),
      ejeZ,
      alto,
    ),
  ];
}
const eps = 1e-8;
function profundidad(a: Prisma, b: Prisma, corte?: { margen: number }) {
  let menor = Math.min(
    a.max.x - b.min.x,
    b.max.x - a.min.x,
    a.max.y - b.min.y,
    b.max.y - a.min.y,
    a.max.z - b.min.z,
    b.max.z - a.min.z,
  );
  if (menor <= eps) return 0;
  function probar(n: V) {
    let ai = Infinity,
      bi = Infinity,
      af = -Infinity,
      bf = -Infinity;
    for (const v of a.vertices) {
      const s = v.dot(n);
      ai = Math.min(ai, s);
      af = Math.max(af, s);
    }
    for (const v of b.vertices) {
      const s = v.dot(n);
      bi = Math.min(bi, s);
      bf = Math.max(bf, s);
    }
    // Al elevar la cara inferior del prisma A, la proyección de esa cara se
    // desplaza n.z metros por metro. El primer eje separado fija el límite.
    if (corte && Math.abs(n.z) > 1e-12)
      corte.margen = Math.min(corte.margen, n.z > 0 ? (bf - ai) / n.z : (bi - af) / n.z);
    menor = Math.min(menor, af - bi, bf - ai);
    return menor > eps;
  }
  for (const n of a.normales) if (!probar(n)) return 0;
  for (const n of b.normales) if (!probar(n)) return 0;
  // En prismas paralelos las normales de cara ya contienen los ejes necesarios.
  if (Math.abs(a.aristas[0].dot(b.aristas[0])) < 1 - 1e-14) {
    const n = new V();
    for (const u of a.aristas)
      for (const v of b.aristas) {
        n.crossVectors(u, v);
        if (n.lengthSq() > 1e-20 && !probar(n.normalize())) return 0;
      }
  }
  return menor;
}

// Mantener la cara superior fija y buscar el primer espesor con intersección.
// También recorta la geometría en planta para tubos inclinados junto al borde.
export function umbralLosa(losa: Pieza, red: Pieza) {
  const partes = geometria(red);
  const superior = losa.z + losa.alto;
  // Con sección constante en Z y solape ya verificado basta la cara más alta.
  if (red.clase === "IFCPIPEFITTING" || red.zFin === red.z) {
    return Math.max(0, Math.round((losa.base + superior - Math.max(...partes.map((p) => p.max.z))) * 1e5) / 100);
  }
  let margen = 0;
  for (const a of geometria(losa))
    for (const b of partes) {
      const corte = { margen: losa.alto };
      if (profundidad(a, b, corte) > eps) margen = Math.max(margen, corte.margen);
    }
  return Math.round((losa.alto - margen) * 1e5) / 100;
}

export function detectar(piezas: Pieza[]) {
  const cajas = piezas
    .map((p) => {
      const partes = geometria(p),
        min = partes[0].min.clone(),
        max = partes[0].max.clone();
      for (const parte of partes) {
        min.min(parte.min);
        max.max(parte.max);
      }
      return { p, partes, min, max };
    })
    .sort((a, b) => a.min.x - b.min.x);
  const pares: { a: Pieza; b: Pieza; mm: number; posicion: [number, number, number] }[] = [];
  let pruebas = 0;
  for (const [i, a] of cajas.entries())
    for (let j = i + 1; j < cajas.length; j++) {
      const b = cajas[j];
      if (b.min.x >= a.max.x - eps) break;
      if (a.max.y <= b.min.y || b.max.y <= a.min.y || a.max.z <= b.min.z || b.max.z <= a.min.z) continue;
      let d = 0;
      for (const u of a.partes)
        for (const v of b.partes) {
          if (++pruebas > 200000) throw Error("Demasiados cruces. Divide el modelo por sectores.");
          d = Math.max(d, profundidad(u, v));
        }
      if (d > eps) {
        // Referencia de navegación en metros IFC, con Z vertical.
        const centro = a.min.clone().max(b.min).add(a.max.clone().min(b.max)).multiplyScalar(0.5);
        pares.push({ a: a.p, b: b.p, mm: 1000 * d, posicion: [centro.x, centro.y, centro.z] });
      }
    }
  return pares;
}
