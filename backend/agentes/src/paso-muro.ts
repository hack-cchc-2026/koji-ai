import type { Pieza } from "../../../frontend/web/src/lib/solapes-3d";

// Contorno en metros. Los lados cortos cierran el muro, no son otros ejes.
export function ejeRectangular(p: number[]) {
  if (p.length === 10 && p[0] === p[8] && p[1] === p[9]) p = p.slice(0, 8);
  if (p.length !== 8 || !p.every(Number.isFinite)) return;
  const [x, y, a, b, c, d, e, f] = p;
  const dx = a - x,
    dy = b - y,
    ux = e - x,
    uy = f - y;
  const l = Math.hypot(dx, dy),
    w = Math.hypot(ux, uy),
    ancho = Math.min(l, w);
  if (ancho < 0.055 || ancho > 0.26 || Math.max(l, w) < 4 * ancho) return;
  if (Math.hypot(c - a - ux, d - b - uy) > 0.0001 || Math.abs(dx * ux + dy * uy) / ancho > 0.0001) return;
  const [mx, my] = l > w ? [ux / 2, uy / 2] : [dx / 2, dy / 2];
  return { x: x + mx, y: y + my, u: c - mx, v: d - my, anchoCAD: ancho };
}

type Eje = Pick<Pieza, "x" | "y" | "u" | "v" | "z" | "zFin" | "base" | "alto" | "ancho" | "clase">;
// Recortar el eje finito del tubo en coordenadas locales del muro, incluyendo la elevación.
export function medirPaso(t: Eje, m: Eje) {
  const dx = m.u - m.x,
    dy = m.v - m.y,
    l = Math.hypot(dx, dy);
  const tx = t.u - t.x,
    ty = t.v - t.y,
    lt = Math.hypot(tx, ty);
  if (l < 1e-6 || lt < 1e-6 || m.ancho <= 0 || m.alto <= 0 || t.zFin === undefined) return;
  const a = ((t.x - m.x) * dx + (t.y - m.y) * dy) / l,
    b = ((t.y - m.y) * dx - (t.x - m.x) * dy) / l;
  const da = (tx * dx + ty * dy) / l,
    db = (ty * dx - tx * dy) / l,
    dz = t.zFin - t.z,
    z = t.base + t.z - m.base - m.z;
  if (![a, b, da, db, z, dz, m.alto, m.ancho].every(Number.isFinite)) return;
  const angulo = (Math.atan2(Math.abs(db), Math.abs(da)) * 180) / Math.PI;
  let inicio = 0,
    fin = 1;
  function limitar(o: number, v: number, min: number, max: number) {
    if (Math.abs(v) < 1e-10) return o > min && o < max;
    const p = (min - o) / v,
      q = (max - o) / v;
    inicio = Math.max(inicio, Math.min(p, q));
    fin = Math.min(fin, Math.max(p, q));
    return fin - inicio > 1e-9;
  }
  const r = m.ancho / 2;
  const planta = limitar(a, da, 0, l) && limitar(b, db, -r, r);
  const dentro = planta && limitar(z, dz, 0, m.alto);
  const transversal = dentro && Math.abs(db) > 1e-9 && Math.abs(Math.abs(db) * (fin - inicio) - m.ancho) < 1e-7;
  return { angulo, planta, transversal, longitud: dentro ? (fin - inicio) * Math.hypot(lt, dz) : 0 };
}

export function comprobarPaso(a: Eje, b: Eje) {
  const [t, m] = a.clase === "IFCPIPESEGMENT" ? [a, b] : [b, a];
  if (t.clase !== "IFCPIPESEGMENT" || m.clase !== "IFCWALL") return "";
  const p = medirPaso(t, m);
  if (!p) return "Sin dirección en planta o cotas suficientes para comprobar el paso.";
  const tipo = p.angulo < 0.01 ? "paralelo" : p.angulo > 89.99 ? "perpendicular" : "oblicuo";
  const posicion = p.transversal
    ? "El eje atraviesa ambas caras."
    : p.longitud
      ? "El eje entra en el muro sin atravesar ambas caras."
      : p.planta
        ? "Hay cruce en planta sin recorrido interior del eje en altura."
        : "El eje no entra en la planta del muro.";
  return (
    "Ángulo en planta " +
    p.angulo.toFixed(2) +
    "° (" +
    tipo +
    "). Ancho modelado " +
    (m.ancho * 1000).toFixed(1) +
    " mm. Recorrido del eje dentro del sólido modelado " +
    (p.longitud * 1000).toFixed(1) +
    " mm. " +
    posicion +
    " La distancia de separación no mide el recorrido. Verificar sección, diámetro, cotas y reserva."
  );
}
