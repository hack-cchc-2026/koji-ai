import { umbralLosa, type Pieza } from "./solapes-3d";
import type { Decision } from "./clasificar-3d";
type Grafo = Map<Pieza, Set<Pieza>>;
const segmento = (p: Pieza) => p.clase === "IFCPIPESEGMENT";
const terminal = (p: Pieza) => p.clase === "IFCSANITARYTERMINAL";
function contiene(t: Pieza, [x, y, z]: number[]) {
  return x >= t.x && x <= t.u && y >= t.y && y <= t.v && z >= t.z && z <= t.z + t.alto;
}
function dentro(t: Pieza, p: Pieza) {
  return p.nivel === t.nivel && !!p.puertos?.length && p.puertos.every((q) => contiene(t, q));
}
export function alimentacion(t: Pieza, p: Pieza, g: Grafo): Decision | undefined {
  if (
    segmento(p) &&
    p.color === "saneamiento" &&
    Math.abs(p.zFin! - p.z) > Math.hypot(p.u - p.x, p.v - p.y) &&
    p.base + Math.min(p.z, p.zFin!) < t.base + t.z &&
    p.base + Math.max(p.z, p.zFin!) > t.base + t.z + t.alto &&
    [t.z, t.z + t.alto].every((z) => {
      const f = (t.base + z - p.base - p.z) / (p.zFin! - p.z);
      return contiene(t, [p.x + f * (p.u - p.x), p.y + f * (p.v - p.y), z]);
    })
  )
    return {
      estado: "Conflicto probable",
      regla: "montante en artefacto",
      motivo:
        "Una bajante atraviesa toda la altura de la envolvente sin conexión directa. Verificar separación del ducto.",
    };
  if (
    !["fria", "caliente"].includes(p.color) ||
    p.nivel !== t.nivel ||
    (t.tipo === "TOILETPAN" && p.color === "caliente") ||
    !["IFCPIPESEGMENT", "IFCVALVE", "IFCPIPEFITTING"].includes(p.clase)
  )
    return;
  if (!t.redes?.includes(p.color)) {
    if (segmento(p) && g.get(p)!.size === 0 && dentro(t, p))
      return {
        estado: "Revisar",
        regla: "terminal aislado",
        motivo:
          "Ambos extremos quedan dentro del artefacto sin conexión a la red. Verificar el símbolo o la acometida.",
      };
    if (t.tipo === "TOILETPAN") return;
    const llaves = [...g.keys()].filter(
      (q) =>
        q.clase === "IFCVALVE" &&
        q.tipo === "ISOLATING" &&
        q.color === p.color &&
        q.puertos?.length === 2 &&
        g.get(q)!.size === 1 &&
        dentro(t, q),
    );
    if (llaves.length !== 1 || (llaves[0] !== p && !g.get(p)!.has(llaves[0]))) return;
    const llave = llaves[0],
      tubo = [...g.get(llave)!][0];
    if (
      segmento(tubo) &&
      tubo.color === p.color &&
      [...g.keys()].filter((q) => terminal(q) && dentro(q, llave)).length === 1
    )
      return {
        estado: "Falso positivo probable",
        regla: "llave de alimentación",
        evidencia: [llave.guid, tubo.guid],
        motivo:
          "Una llave de paso termina dentro de un solo artefacto compatible y recibe una sola tubería. Alimentación probable sin puerto confirmado del artefacto.",
      };
    return;
  }
  // No seguir un colector fuera de la huella ni cambiar de red en un terminal.
  const cola = [{ actual: t, ruta: [] as Pieza[] }],
    vistos = new Set([t]);
  for (const { actual, ruta } of cola) {
    for (const q of g.get(actual)!) {
      if (q.color !== p.color || vistos.has(q)) continue;
      if (q === p && ruta.length && p.puertos?.some((boca) => contiene(t, boca)))
        return {
          estado: "Falso positivo probable",
          regla: "alimentación local",
          evidencia: ruta.map((r) => r.guid),
          motivo:
            "La red llega a una boca del artefacto por un recorrido conectado dentro de su huella. El solape es compatible con la alimentación.",
        };
      if (
        ruta.length >= 3 ||
        q === p ||
        !dentro(t, q) ||
        !["IFCPIPESEGMENT", "IFCPIPEFITTING", "IFCVALVE"].includes(q.clase)
      )
        continue;
      vistos.add(q);
      cola.push({ actual: q, ruta: [...ruta, q] });
    }
  }
}
export function revisarLosa(l: Pieza, p: Pieza, g: Grafo): Decision {
  const dz = segmento(p) ? Math.abs(p.zFin! - p.z) : 0;
  const vecinos = [...g.get(p)!];
  if (dz > Math.hypot(p.u - p.x, p.v - p.y)) {
    // Comparar la sección completa en ambas caras. Una reserva CAD no
    // certifica la ejecución, la holgura ni el sellado.
    if (l.reservas?.length && segmento(p) && p.ancho > 0) {
      const t0 = (l.base + l.z - p.base - p.z) / (p.zFin! - p.z);
      const t1 = (l.base + l.z + l.alto - p.base - p.z) / (p.zFin! - p.z);
      const radio = ((p.ancho / 2) * Math.hypot(dz, p.u - p.x, p.v - p.y)) / dz;
      const candidatas = l.reservas.filter((r) =>
        [t0, t1].every((t) => {
          if (t < -1e-8 || t > 1 + 1e-8) return false;
          const x = p.x + (p.u - p.x) * t - r.x,
            y = p.y + (p.v - p.y) * t - r.y;
          return r.radio
            ? Math.hypot(x, y) + radio <= r.radio
            : Math.abs(x) + radio <= (r.ancho ?? 0) / 2 && Math.abs(y) + radio <= (r.fondo ?? 0) / 2;
        }),
      );
      if (candidatas.length === 1)
        return {
          estado: "Revisar",
          regla: "reserva CAD compatible",
          motivo:
            "La sección cabe en ambas caras según " +
            candidatas[0].fuente +
            ". Confirmar nivel, holgura y sellado. El IFC conserva la losa sin perforar.",
        };
    }
    const salida = vecinos.find(
      (q) => terminal(q) && q.redes?.includes(p.color) && Math.abs(q.base + q.z - (l.base + l.z + l.alto)) < 0.002,
    );
    if (salida && p.color === "saneamiento" && dz >= l.alto - 0.002)
      return {
        estado: "Revisar",
        regla: "reserva de descarga",
        evidencia: [salida.guid],
        motivo:
          "Descarga conectada a un artefacto en la cara superior. Paso funcional previsto. Verificar abertura y sellado antes de aprobar.",
      };
    if (vecinos.length === 2 && vecinos.every((q) => q.color === p.color) && dz > l.alto)
      return {
        estado: "Revisar",
        regla: "reserva de montante",
        evidencia: vecinos.map((q) => q.guid),
        motivo: "Montante conectado en sus dos extremos. Confirmar que el ducto o reserva cubre la sección de paso.",
      };
    return {
      estado: "Revisar",
      regla: "paso sin continuidad",
      motivo: "Paso vertical sin continuidad verificada. Comprobar la bajante y su abertura.",
    };
  }
  if ((segmento(p) || p.clase === "IFCPIPEFITTING") && l.perfil) {
    const limiteEspesorMm = umbralLosa(l, p);
    if (limiteEspesorMm > 0)
      return {
        estado: "Revisar",
        regla: "espesor y cota",
        limiteEspesorMm,
        motivo:
          "Con la cara superior y la red fijas, el solape comienza al superar aproximadamente " +
          limiteEspesorMm +
          " mm de espesor. Verificar espesor y elevación reales.",
      };
  }
  return {
    estado: "Revisar",
    regla: "interior de losa",
    motivo: "La pieza alcanza la cara superior o no tiene perfil verificable. Revisar recorrido y reserva.",
  };
}
