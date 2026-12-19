import type { PlanoExtraccion } from "./tipos";

type P = [number, number];
type Linea = [P, P];
const giro = (p: P, a: number): P => [
  p[0] * Math.cos(a) - p[1] * Math.sin(a),
  p[0] * Math.sin(a) + p[1] * Math.cos(a),
];
const resta = (p: P, q: P): P => [p[0] - q[0], p[1] - q[1]];
const largo = ([p, q]: Linea) => Math.hypot(...resta(p, q));
function lineas(x: PlanoExtraccion, re: RegExp) {
  const salida: Linea[] = [];
  for (const e of x.entidades) {
    if (!re.test(e.c) || /cota|texto|dimens/i.test(e.c)) continue;
    for (const g of e.partes?.length ? e.partes : e.geo ? [e.geo] : []) {
      if (g.k !== "l" && g.k !== "p") continue;
      for (let i = 2; i < g.p.length; i += 2) {
        const l: Linea = [
          [g.p[i - 2], g.p[i - 1]],
          [g.p[i], g.p[i + 1]],
        ];
        if (largo(l) > 0) salida.push(l);
      }
    }
  }
  return salida;
}
function ordenar(ns: number[]) {
  return ns
    .sort((a, b) => a - b)
    .filter((n, i, v) => !i || n - v[i - 1] > 1e-6);
}
type Red = { x: number[]; y: number[]; angulo: number; muros: Linea[] };
const rango = (v: number[]) => v[v.length - 1] - v[0];
// Componentes conexas de líneas perpendiculares. Los extremos solo sirven
// para separar vistas del mismo DWG. El ajuste usa las posiciones de los ejes.
function redes(plano: PlanoExtraccion) {
  const ls = lineas(plano, /eje|grid|axis|axes/i)
    .sort((a, b) => largo(b) - largo(a))
    .slice(0, 1000);
  const muros = lineas(plano, /muro|wall|tabiq/i);
  const familias = new Map<number, Linea[]>();
  for (const l of ls) {
    const [x, y] = resta(...l);
    const k =
      ((Math.round((Math.atan2(y, x) * 18000) / Math.PI) % 9000) + 9000) % 9000;
    const grupo = familias.get(k) ?? [];
    grupo.push(l);
    familias.set(k, grupo);
  }
  const salida: Red[] = [];
  for (const [k, grupo] of familias) {
    if (grupo.length < 6) continue;
    // El redondeo agrupa orientaciones, pero no debe alterar el ajuste.
    // Usar el eje más largo y reducirlo al cuadrante de la familia.
    const [dx, dy] = resta(...grupo[0]);
    const direccion = Math.atan2(dy, dx);
    const cuadrante = Math.PI / 2;
    const angulo = direccion - Math.round(direccion / cuadrante - k / 9000) * cuadrante;
    const rectas = grupo.map((l) => {
      const [a, b] = l.map((p) => giro(p, -angulo));
      const d = Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1]) ? 0 : 1;
      return {
        d,
        v: (a[d] + b[d]) / 2,
        min: Math.min(a[1 - d], b[1 - d]),
        max: Math.max(a[1 - d], b[1 - d]),
      };
    });
    const restantes = new Set(rectas);
    for (const r of restantes) {
      const cola = [r];
      restantes.delete(r);
      const coords: number[][] = [[], []];
      for (const t of cola) {
        coords[t.d].push(t.v);
        for (const u of restantes)
          if (
            t.d !== u.d &&
            t.min <= u.v &&
            u.v <= t.max &&
            u.min <= t.v &&
            t.v <= u.max
          ) {
            cola.push(u);
            restantes.delete(u);
          }
      }
      const spans = coords.map((c) => rango(ordenar(c)));
      const [x, y] = [0, 1].map((d) =>
        ordenar(
          cola
            .filter((t) => t.d === d && t.max - t.min >= spans[1 - d] * 0.5)
            .map((t) => t.v),
        ),
      );
      if (Math.min(x.length, y.length) < 3) continue;
      const dentro = ([u, v]: P) =>
        u >= x[0] - rango(x) * 0.03 &&
        u <= x[x.length - 1] + rango(x) * 0.03 &&
        v >= y[0] - rango(y) * 0.03 &&
        v <= y[y.length - 1] + rango(y) * 0.03;
      const locales = muros
        .map(([p, q]): Linea => [giro(p, -angulo), giro(q, -angulo)])
        .filter(([p, q]) => dentro(p) && dentro(q));
      salida.push({ x, y, angulo, muros: locales });
      if (salida.length >= 24) return salida;
    }
  }
  return salida;
}
function apoyo(a: Red, b: Red, transformar: (p: P) => P, tol: number) {
  const comunes = new Set<number>();
  const referencia = a.muros.slice(0, 500);
  for (const l of b.muros.slice(0, 500)) {
    const [p, q] = l.map(transformar);
    const d = resta(q, p);
    const longitud = Math.hypot(...d);
    if (longitud < tol * 4) continue;
    const centro: P = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    const i = referencia.findIndex(([u, v]) => {
      const [dx, dy] = resta(v, u),
        len = Math.hypot(dx, dy);
      if (Math.abs(dx * d[1] - dy * d[0]) > 0.01 * len * longitud) return false;
      const [x, y] = resta(centro, u);
      const t = (x * dx + y * dy) / len;
      return t >= 0 && t <= len && Math.abs(x * dy - y * dx) < tol * len;
    });
    if (i >= 0) comunes.add(i);
  }
  return comunes.size;
}
function comparar(a: Red, b: Red, k: number) {
  const rot = (k * Math.PI) / 2;
  const puntos = [[a.x[0], a.y[0]] as P, [a.x.at(-1)!, a.y.at(-1)!] as P];
  const [x, y] = [0, 1].map((i) =>
    ordenar(
      (k % 2 ? (i ? b.x : b.y) : i ? b.y : b.x).map(
        (v) => giro([v, v], rot)[i],
      ),
    ),
  );
  const sx = rango(a.x) / rango(x),
    sy = rango(a.y) / rango(y);
  // Si falta un eje exterior, la otra dirección conserva la escala.
  // Ensayar ambos extremos sin elegir arbitrariamente entre empates.
  const ajustes: [number, number, number][] =
    Math.abs(sx / sy - 1) <= 0.001
      ? [[(sx + sy) / 2, 0, 0]]
      : [
          [sx, 0, 0],
          [sx, 0, -1],
          [sy, 0, 0],
          [sy, -1, 0],
        ];
  return ajustes.flatMap(([escala, ix, iy]) => {
    const delta: P = [
      a.x.at(ix)! - x.at(ix)! * escala,
      a.y.at(iy)! - y.at(iy)! * escala,
    ];
    const tam = Math.max(rango(a.x), rango(a.y));
    function contar(u: number[], v: number[], t: number) {
      let n = 0,
        j = 0;
      for (const p of u) {
        while (j < v.length && v[j] * escala + t < p - tam * 0.0003) j++;
        if (j < v.length && Math.abs(v[j] * escala + t - p) <= tam * 0.0003) {
          j++;
          n++;
        }
      }
      return n;
    }
    const nx = contar(a.x, x, delta[0]),
      ny = contar(a.y, y, delta[1]);
    if (
      nx < 3 ||
      ny < 3 ||
      nx < 0.75 * Math.max(x.length, a.x.length) ||
      ny < 0.75 * Math.max(y.length, a.y.length)
    )
      return [];
    const local = (p: P): P => {
      const [u, v] = giro(p, rot);
      return [u * escala + delta[0], v * escala + delta[1]];
    };
    const muros = apoyo(a, b, local, tam * 0.001);
    const angulo = a.angulo + rot - b.angulo;
    const [tx, ty] = giro(delta, a.angulo);
    const esquinas = puntos.flatMap(([x]) =>
      puntos.map(([, y]) => giro([x, y], a.angulo)),
    );
    const xs = esquinas.map((p) => p[0]),
      ys = esquinas.map((p) => p[1]),
      m = tam * 0.015;
    const cobertura =
      (2 * (nx + ny)) / (a.x.length + a.y.length + x.length + y.length);
    return [
      {
        escala,
        angulo,
        tx,
        ty,
        nx,
        ny,
        muros,
        cobertura,
        ventana: [
          Math.min(...xs) - m,
          Math.min(...ys) - m,
          Math.max(...xs) + m,
          Math.max(...ys) + m,
        ] as [number, number, number, number],
      },
    ];
  });
}

// Cada vista puede ocupar un único destino. Exigimos evidencia de muros
// y descartamos alternativas casi empatadas en cualquier dirección.
export function reticulas(a: PlanoExtraccion, b: PlanoExtraccion) {
  const origen = redes(b);
  if (!origen.length) return;
  const destino = redes(a);
  if (!destino.length) return;
  const opciones = origen.flatMap((red, i) =>
    destino.flatMap((d, j) =>
      [0, 1, 2, 3].flatMap((k) =>
        comparar(d, red, k)
          .filter((r) => r.muros >= 3)
          .map((r) => ({
            ...r,
            i,
            j,
            puntaje: r.cobertura + Math.min(r.muros, 40) / 400,
          })),
      ),
    ),
  );
  return opciones.filter(
    (r) =>
      !opciones.some(
        (o) =>
          o !== r &&
          (o.i === r.i || o.j === r.j) &&
          o.puntaje >= r.puntaje - 0.015,
      ),
  );
}
