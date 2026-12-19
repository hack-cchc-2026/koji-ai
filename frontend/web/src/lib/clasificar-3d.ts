import { detectar, type Pieza } from "./solapes-3d";

export const estados = ["Conflicto probable", "Revisar", "Falso positivo probable", "Conexión directa"] as const;
export type Estado = (typeof estados)[number];
type Par = { a: Pieza; b: Pieza; mm: number };
type Decision = { estado: Estado; motivo: string; regla: string };
export type Resultado = Par & Decision;
type Grafo = Map<Pieza, Set<Pieza>>;

// Misma identidad de puerto que el exportador IFC. Las coincidencias múltiples quedan abiertas.
function topologia(piezas: Pieza[]) {
  const vecinos: Grafo = new Map(),
    bocas = new Map<string, Pieza[]>();
  for (const p of piezas) {
    vecinos.set(p, new Set());
    for (const [i, [x, y, z]] of (p.puertos ?? []).entries()) {
      const k = [p.redes?.[i] ?? p.color, ...[x, y, z + p.base].map((n) => Math.round(n * 1e5))].join("/");
      const grupo = bocas.get(k) ?? [];
      grupo.push(p);
      bocas.set(k, grupo);
    }
  }
  for (const par of bocas.values())
    if (par.length === 2 && par[0] !== par[1]) {
      vecinos.get(par[0])!.add(par[1]);
      vecinos.get(par[1])!.add(par[0]);
    }
  return vecinos;
}
const segmento = (p: Pieza) => p.clase === "IFCPIPESEGMENT";
const terminal = (p: Pieza) => p.clase === "IFCSANITARYTERMINAL";
const estructura = (p: Pieza) => p.clase === "IFCWALL" || p.clase === "IFCBEAM";
const largo = (p: Pieza) => Math.hypot(p.u - p.x, p.v - p.y);
function atraviesa(t: Pieza, m: Pieza) {
  const l = largo(m),
    dx = (m.u - m.x) / l,
    dy = (m.v - m.y) / l;
  const lado = (x: number, y: number) => (x - m.x) * dy - (y - m.y) * dx;
  const a = lado(t.x, t.y),
    b = lado(t.u, t.v);
  if (a * b >= 0 || Math.min(Math.abs(a), Math.abs(b)) <= m.ancho / 2) return false;
  return [-m.ancho / 2, m.ancho / 2].every((cara) => {
    const f = (a - cara) / (a - b),
      x = t.x + f * (t.u - t.x),
      y = t.y + f * (t.v - t.y);
    const s = (x - m.x) * dx + (y - m.y) * dy,
      z = t.base + t.z + f * (t.zFin! - t.z) - m.base - m.z;
    return s > 0 && s < l && z > 0 && z < m.alto;
  });
}
function encuentro(a: Pieza, b: Pieza) {
  const l = largo(a),
    k = largo(b);
  const cos = Math.abs(((a.u - a.x) * (b.u - b.x) + (a.v - a.y) * (b.v - b.y)) / (l * k));
  if (cos > 0.1 || a.nivel !== b.nivel || a.doc.id !== b.doc.id) return false;
  return [
    [a.x, a.y],
    [a.u, a.v],
  ].some(([x, y]) =>
    [
      [b.x, b.y],
      [b.u, b.v],
    ].some(([u, v]) => Math.hypot(x - u, y - v) <= Math.hypot(a.ancho, b.ancho) / 2 + 0.001),
  );
}
function evaluar({ a, b, mm }: Par, g: Grafo, tolerancia: number): Decision {
  const dictamen = (estado: Estado, regla: string, motivo: string) => ({ estado, regla, motivo });
  const [probable, revisar, previsto, unido] = estados;
  const va = g.get(a)!,
    vb = g.get(b)!;
  if (va.has(b))
    return dictamen(
      unido,
      "puertos",
      "Ambas piezas comparten un puerto de la misma red. Comprobar el montaje si el solape resulta excesivo.",
    );
  const comunes = [...va].filter((p) => vb.has(p));
  if (
    segmento(a) &&
    segmento(b) &&
    a.color === b.color &&
    comunes.some((p) => p.clase === "IFCPIPEFITTING" || p.clase === "IFCVALVE")
  ) {
    // Dos tubos que salen del mismo accesorio pueden tocarse solo en su entorno.
    const desde = (p: Pieza, c: Pieza) => {
      const d1 = Math.hypot(p.x - c.x, p.y - c.y, p.base + p.z - c.base - c.z - c.alto / 2);
      const d2 = Math.hypot(p.u - c.x, p.v - c.y, p.base + p.zFin! - c.base - c.z - c.alto / 2);
      const s = d1 <= d2 ? 1 : -1;
      return [p.u - p.x, p.v - p.y, p.zFin! - p.z].map((v) => (s * v) / p.alto);
    };
    if (
      comunes.some((c) => {
        if (c.clase !== "IFCPIPEFITTING" && c.clase !== "IFCVALVE") return false;
        const u = desde(a, c),
          v = desde(b, c);
        return u.reduce((s, x, i) => s + x * v[i], 0) < 0.5 && mm <= 1000 * Math.min(a.ancho, b.ancho);
      })
    )
      return dictamen(
        previsto,
        "accesorio",
        "Los tramos divergen desde un accesorio común de la misma red. El solape es compatible con la unión.",
      );
  }
  if (terminal(a) || terminal(b)) {
    const [t, p] = terminal(a) ? [a, b] : [b, a];
    if (
      comunes.some((q) => segmento(q) && q.color === p.color && q.alto <= Math.max(t.ancho, t.v - t.y)) &&
      p.clase === "IFCPIPEFITTING"
    )
      return dictamen(
        previsto,
        "ramal",
        "El accesorio alimenta el artefacto mediante un tramo corto conectado. La envolvente es aproximada.",
      );
    if (estructura(p) && mm <= tolerancia)
      return dictamen(previsto, "apoyo", "Contacto superficial del artefacto con su soporte dentro de la tolerancia.");
    return dictamen(
      revisar,
      "artefacto",
      "La envolvente rectangular del artefacto es estimada. Comprobar la geometría y la posición de sus bocas.",
    );
  }
  if (a.clase === "IFCSLAB" || b.clase === "IFCSLAB") {
    const p = a.clase === "IFCSLAB" ? b : a;
    const paso = segmento(p) && Math.abs(p.zFin! - p.z) > largo(p);
    return dictamen(
      revisar,
      paso ? "reserva" : "espesor",
      paso
        ? "Paso vertical por losa. Confirmar reserva, diámetro y sellado."
        : "Verificar espesor y cota de montaje. La losa se reconstruyó sin descontar huecos.",
    );
  }
  if (estructura(a) && estructura(b)) {
    if (encuentro(a, b))
      return dictamen(
        previsto,
        "encuentro",
        "Extremos ortogonales de la misma disciplina y planta. Revisar si se requiere una junta.",
      );
    return dictamen(
      revisar,
      "estructura",
      "Comprobar continuidad, duplicación o encuentro estructural entre las dos piezas.",
    );
  }
  if (segmento(a) && segmento(b)) {
    if (comunes.length)
      return dictamen(
        revisar,
        "derivación",
        "Ambos tramos llegan a la misma pieza. Revisar el ángulo y las dimensiones del accesorio.",
      );
    if (mm <= tolerancia)
      return dictamen(
        revisar,
        "tolerancia",
        "Solape menor que la tolerancia. Confirmar diámetros y cotas antes de descartarlo.",
      );
    if (a.color === b.color && (!va.size || !vb.size))
      return dictamen(
        revisar,
        "aislado",
        "Tramo aislado de la misma red. Verificar símbolo CAD o derivación pendiente.",
      );
    return dictamen(
      probable,
      "redes",
      "Los volúmenes de dos tuberías se cruzan sin unión local acreditada. Verificar diámetro y elevación.",
    );
  }
  if (estructura(a) || estructura(b)) {
    const [m, p] = estructura(a) ? [a, b] : [b, a];
    if (p.clase === "IFCVALVE") {
      const l = largo(m),
        dx = (m.u - m.x) / l,
        dy = (m.v - m.y) / l;
      const s = (p.x - m.x) * dx + (p.y - m.y) * dy,
        dist = Math.abs((p.x - m.x) * dy - (p.y - m.y) * dx);
      if (
        Math.min(s, l - s, m.ancho / 2 - dist) > p.ancho / 2 + tolerancia / 1000 &&
        p.base + p.z > m.base + m.z &&
        p.base + p.z + p.alto < m.base + m.z + m.alto
      )
        return dictamen(
          probable,
          "acceso",
          "La válvula queda completamente dentro del muro o viga. Confirmar registro y acceso para mantenimiento.",
        );
    }
    if (segmento(p) && atraviesa(p, m) && mm > tolerancia)
      return dictamen(
        probable,
        "atraviesa",
        "El eje atraviesa ambas caras sin abertura modelada. Confirmar el paso en el proyecto.",
      );
    return dictamen(
      revisar,
      "empotramiento",
      "Posible empotramiento o montaje junto al muro o viga. Confirmar profundidad y acceso.",
    );
  }
  if (a.clase === "IFCPIPEFITTING" || b.clase === "IFCPIPEFITTING")
    return dictamen(
      revisar,
      "accesorio sin unión",
      "La envolvente estimada del accesorio invade otra pieza sin puerto compartido. Comprobar su tamaño y la derivación.",
    );
  return dictamen(
    revisar,
    "sin-evidencia",
    "No hay evidencia suficiente para distinguir una conexión prevista de un conflicto.",
  );
}
export function clasificar(piezas: Pieza[], pares: Par[], tolerancia = 1): Resultado[] {
  if (!Number.isFinite(tolerancia) || tolerancia < 0) throw Error("Tolerancia inválida");
  const g = topologia(piezas);
  return pares
    .map((p) => ({ ...p, ...evaluar(p, g, tolerancia) }))
    .sort((a, b) => estados.indexOf(a.estado) - estados.indexOf(b.estado) || b.mm - a.mm);
}
export function revisar(piezas: Pieza[]) {
  if (!piezas.length || new Set(piezas.map((p) => p.guid)).size !== piezas.length)
    throw Error("El modelo está vacío o tiene identificadores repetidos.");
  return clasificar(piezas, detectar(piezas));
}
