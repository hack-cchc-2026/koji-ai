import { detectar, type Pieza } from "./solapes-3d";
import { alimentacion, revisarLosa } from "./pasos-3d";

export const estados = ["Conflicto probable", "Revisar", "Falso positivo probable", "Conexión directa"] as const;
export type Estado = (typeof estados)[number];
type Par = { a: Pieza; b: Pieza; mm: number };
export type Decision = {
  estado: Estado;
  motivo: string;
  regla: string;
  limiteEspesorMm?: number;
  evidencia?: string[];
  soloPlanta?: boolean;
  posicion?: [number, number, number];
};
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
function atraviesa(t: Pieza, m: Pieza, soloPlanta = false) {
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
    return s > 0 && s < l && (soloPlanta || (z > 0 && z < m.alto));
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
// Contacto de extremo contra cara en muros de modelos distintos.
// La profundidad medida en planta evita dar por bueno un cruce que solo sea fino en Z.
function contactoMuros(a: Pieza, b: Pieza, mm: number, tolerancia: number) {
  if (
    a.clase !== "IFCWALL" ||
    b.clase !== "IFCWALL" ||
    a.nivel !== b.nivel ||
    a.doc.id === b.doc.id ||
    new Set([a.doc.rol, b.doc.rol, "arquitectura", "estructura"]).size !== 2 ||
    a.doc.rol === b.doc.rol ||
    !(mm > 0 && mm <= tolerancia)
  )
    return false;
  const limite = tolerancia / 1000;
  const z = Math.min(a.base + a.z + a.alto, b.base + b.z + b.alto) - Math.max(a.base + a.z, b.base + b.z);
  if (!(z > limite)) return false;
  const toca = (p: Pieza, q: Pieza) => {
    const l = largo(q),
      dx = (q.u - q.x) / l,
      dy = (q.v - q.y) / l;
    const cos = ((p.u - p.x) * dx + (p.v - p.y) * dy) / largo(p);
    if (!(Math.abs(cos) < 1e-4)) return false;
    const normal = (x: number, y: number) => (x - q.x) * dy - (y - q.y) * dx;
    const inicio = normal(p.x, p.y),
      fin = normal(p.u, p.v);
    if (inicio * fin <= 0 || Math.max(Math.abs(inicio), Math.abs(fin)) <= q.ancho / 2 + limite) return false;
    const borde = Math.min(Math.abs(inicio), Math.abs(fin)) - (Math.abs(cos) * p.ancho) / 2;
    const [x, y] = Math.abs(inicio) < Math.abs(fin) ? [p.x, p.y] : [p.u, p.v];
    const s = (x - q.x) * dx + (y - q.y) * dy;
    return s >= 0 && s <= l && Math.abs(borde - q.ancho / 2) <= limite;
  };
  return toca(a, b) || toca(b, a);
}

// Un extremo en el eje del receptor, o en su cara opuesta en la misma
// disciplina. El ancho completo del ramal debe caber entre los extremos.
function encuentroT(r: Pieza, m: Pieza) {
  const eps = 1e-5;
  if (
    r.clase !== "IFCWALL" ||
    m.clase !== "IFCWALL" ||
    r.perfil ||
    m.perfil ||
    r.nivel !== m.nivel ||
    Math.abs(r.base + r.z - m.base - m.z) > eps ||
    Math.abs(r.alto - m.alto) > eps ||
    r.reservas?.length ||
    m.reservas?.length
  )
    return false;
  const mismo = r.doc.id === m.doc.id && r.doc.rol === m.doc.rol;
  if (
    !mismo &&
    !(
      r.doc.rol === "arquitectura" &&
      /tabiq|partition|drywall/i.test(r.capa) &&
      m.doc.rol === "estructura" &&
      r.ancho < m.ancho
    )
  )
    return false;
  const l = largo(m),
    k = largo(r);
  if (!(l > r.ancho && k > m.ancho)) return false;
  const dx = (m.u - m.x) / l,
    dy = (m.v - m.y) / l;
  if (Math.abs((r.u - r.x) * dx + (r.v - r.y) * dy) > eps) return false;
  const d = (x: number, y: number) => (x - m.x) * dy - (y - m.y) * dx;
  const a = d(r.x, r.y),
    b = d(r.u, r.v);
  if (Math.max(Math.abs(a), Math.abs(b)) <= m.ancho / 2 + eps) return false;
  const fin = Math.abs(a) < Math.abs(b) ? a : b;
  if (Math.abs(fin) > eps && !(mismo && a * b < 0 && Math.abs(Math.abs(fin) - m.ancho / 2) <= eps)) return false;
  const s = (r.x - m.x) * dx + (r.y - m.y) * dy;
  return s >= r.ancho / 2 && s <= l - r.ancho / 2;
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
    if (p.clase === "IFCWALL" && p.doc.rol === "estructura" && mm > tolerancia && t.perfil) {
      const d = largo(p);
      const lados = t.perfil.map(([x, y]) => ((t.x + x - p.x) * (p.v - p.y) - (t.y + y - p.y) * (p.u - p.x)) / d);
      const margen = p.ancho / 2 + tolerancia / 1000;
      if (Math.min(...lados) < -margen && Math.max(...lados) > margen)
        return dictamen(
          probable,
          "artefacto en muro",
          "El contorno sanitario ocupa ambos lados de un muro estructural. Verificar ubicación y dimensiones del artefacto.",
        );
    }
    return (
      alimentacion(t, p, g) ??
      dictamen(
        revisar,
        "artefacto",
        "La envolvente rectangular del artefacto es estimada. Comprobar la geometría y la posición de sus bocas.",
      )
    );
  }
  if (a.clase === "IFCSLAB" || b.clase === "IFCSLAB") {
    return a.clase === "IFCSLAB" ? revisarLosa(a, b, g) : revisarLosa(b, a, g);
  }
  if (estructura(a) && estructura(b)) {
    if (contactoMuros(a, b, mm, tolerancia))
      return dictamen(
        previsto,
        "contacto entre muros",
        "El extremo de un muro llega a la cara del otro dentro de la tolerancia en planta. Confirmar la junta entre disciplinas.",
      );
    if (encuentro(a, b))
      return dictamen(
        previsto,
        "encuentro",
        "Extremos ortogonales de la misma disciplina y planta. Revisar si se requiere una junta.",
      );
    if (encuentroT(a, b) || encuentroT(b, a))
      return dictamen(
        previsto,
        "encuentro en T",
        "El muro perpendicular termina en el eje o la cara de remate del receptor, con igual base y altura. Encuentro constructivo probable.",
      );
    return dictamen(
      revisar,
      "estructura",
      "Comprobar continuidad, duplicación o encuentro estructural entre las dos piezas.",
    );
  }
  if (segmento(a) && segmento(b)) {
    const union = comunes.length === 1 ? comunes[0] : undefined;
    if (
      union?.clase === "IFCPIPEFITTING" &&
      union.tipo === "JUNCTION" &&
      union.color === a.color &&
      a.color === b.color &&
      union.puertos?.length === 3 &&
      g.get(union)?.size === 3 &&
      union.ancho > 0 &&
      union.ancho * 1000 + tolerancia < Math.min(a.ancho, b.ancho) * 1000
    )
      return {
        estado: revisar,
        regla: "derivación con envolvente pequeña",
        evidencia: [union.guid],
        motivo:
          "La envolvente de la unión de tres vías mide " +
          (union.ancho * 1000).toFixed(1) +
          " mm, menos que ambos tubos (" +
          (a.ancho * 1000).toFixed(1) +
          " y " +
          (b.ancho * 1000).toFixed(1) +
          " mm). Verificar el accesorio y el recorte de los tramos antes de modificar la ruta.",
      };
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
    if (
      segmento(p) &&
      m.clase === "IFCWALL" &&
      m.doc.rol === "arquitectura" &&
      /tabiq|partition|drywall/i.test(m.capa) &&
      atraviesa(p, m)
    )
      return dictamen(
        revisar,
        "paso por tabique",
        "Paso por tabique arquitectónico. Comprobar refuerzos, sellado y espacio disponible antes de considerarlo conflicto.",
      );
    if (segmento(p) && atraviesa(p, m) && mm > tolerancia)
      return dictamen(
        probable,
        "atraviesa",
        "El eje atraviesa ambas caras sin abertura modelada. Confirmar el paso en el proyecto." +
          (p.nivel > m.nivel
            ? " Cruce con el nivel inferior. Verificar la continuidad del muro y la repetición de la red."
            : "") +
          (p.cotaEstimada ? " Cota del eje estimada." : ""),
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
// Solo consolidar si el prisma arquitectónico completo cabe en el estructural.
function contieneMuro(m: Pieza, a: Pieza) {
  const l = largo(m),
    k = largo(a),
    eps = 1e-6;
  const dx = (m.u - m.x) / l,
    dy = (m.v - m.y) / l;
  if (
    m.nivel !== a.nivel ||
    m.perfil ||
    a.perfil ||
    a.base + a.z < m.base + m.z - eps ||
    a.base + a.z + a.alto > m.base + m.z + m.alto + eps
  )
    return false;
  const nx = (((a.v - a.y) / k) * a.ancho) / 2,
    ny = (((a.x - a.u) / k) * a.ancho) / 2;
  return [
    [a.x, a.y],
    [a.u, a.v],
  ].every(([x, y]) =>
    [-1, 1].every((sign) => {
      const u = x - m.x + sign * nx,
        v = y - m.y + sign * ny,
        s = u * dx + v * dy;
      return s >= -eps && s <= l + eps && Math.abs(u * dy - v * dx) <= m.ancho / 2 + eps;
    }),
  );
}
export function clasificar(piezas: Pieza[], pares: Par[], tolerancia = 1): Resultado[] {
  if (!Number.isFinite(tolerancia) || tolerancia < 0) throw Error("Tolerancia inválida");
  const g = topologia(piezas);
  const decisiones = pares.map((p) => ({ ...p, ...evaluar(p, g, tolerancia) }));
  const porTubo = new Map<Pieza, Pieza[]>();
  for (const { a, b, regla } of decisiones) {
    const [t, m] = segmento(a) ? [a, b] : [b, a];
    if (regla !== "atraviesa" || m.clase !== "IFCWALL" || m.doc.rol !== "estructura") continue;
    if (!porTubo.has(t)) porTubo.set(t, []);
    porTubo.get(t)!.push(m);
  }
  for (const r of decisiones) {
    const [t, m] = segmento(r.a) ? [r.a, r.b] : [r.b, r.a];
    if (
      r.regla === "atraviesa" &&
      m.clase === "IFCWALL" &&
      m.doc.rol === "arquitectura" &&
      porTubo.get(t)?.some((e) => contieneMuro(e, m))
    ) {
      r.estado = "Revisar";
      r.regla = "posible duplicado";
      r.motivo =
        "Muro arquitectónico contenido en el estructural atravesado por la misma tubería. El aviso principal corresponde a estructura.";
    }
  }
  return decisiones.sort((a, b) => estados.indexOf(a.estado) - estados.indexOf(b.estado) || b.mm - a.mm);
}
export function revisar(piezas: Pieza[]) {
  if (!piezas.length || new Set(piezas.map((p) => p.guid)).size !== piezas.length)
    throw Error("El modelo está vacío o tiene identificadores repetidos.");
  const resultados = clasificar(piezas, detectar(piezas));
  // La misma vista CAD puede repetirse en varios niveles. Conservar cada par
  // volumétrico, pero evitar un segundo aviso XY para el mismo tramo de muro.
  const origen = (t: Pieza, m: Pieza) => JSON.stringify([t.guid, m.doc.id, m.h, m.x, m.y, m.u, m.v, m.ancho]);
  const resueltos = new Set<string>();
  for (const r of resultados) {
    const [t, m] = segmento(r.a) ? [r.a, r.b] : [r.b, r.a];
    if (r.regla === "atraviesa" && m.clase === "IFCWALL" && m.doc.rol === "estructura" && m.nivel === t.nivel - 1)
      resueltos.add(origen(t, m));
  }
  const existentes = new Set(resultados.map(({ a, b }) => [a.guid, b.guid].sort().join("/")));
  const muros = piezas.filter((m) => m.clase === "IFCWALL" && m.doc.rol === "estructura");
  for (const a of piezas) {
    if (!segmento(a) || a.color !== "saneamiento" || !a.cotaEstimada || largo(a) < Math.abs(a.zFin! - a.z)) continue;
    for (const b of muros) {
      if (
        a.nivel !== b.nivel ||
        !atraviesa(a, b, true) ||
        existentes.has([a.guid, b.guid].sort().join("/")) ||
        resueltos.has(origen(a, b))
      )
        continue;
      const dx = b.u - b.x,
        dy = b.v - b.y;
      const f = ((b.x - a.x) * dy - (b.y - a.y) * dx) / ((a.u - a.x) * dy - (a.v - a.y) * dx);
      const z = a.base + a.z + f * (a.zFin! - a.z);
      if (z + a.ancho / 2 >= b.base + b.z) continue;
      resultados.push({
        a,
        b,
        mm: 0,
        soloPlanta: true,
        estado: "Revisar",
        regla: "cruce en planta",
        posicion: [a.x + f * (a.u - a.x), a.y + f * (a.v - a.y), z],
        motivo:
          "Candidato 2D sin solape volumétrico. Desagüe bajo un muro estructural con cota estimada. Verificar elevación y continuidad bajo el piso.",
      });
    }
  }
  return resultados;
}
