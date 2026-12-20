import type { PlanoExtraccion } from "./tipos";

type Horizontal = { x: number; u: number; y: number; h: string; capa: string };
type Apoyos = Map<string, { x: number; y: number; otro: number }[]>;
type Banda = { inferior: Horizontal; superior: Horizontal; mm: number };
const tolerancia = 0.002;
const cerca = (a: number, b: number) => Math.abs(a - b) <= tolerancia;
const mismoVano = (a: Horizontal, b: Horizontal) => a.capa === b.capa && cerca(a.x, b.x) && cerca(a.u, b.u);

// El espesor se obtiene del DWG estructural en su escala registrada. Los
// extremos verticales distinguen un entrepiso de dos líneas de dibujo próximas.
export function medirEntrepisos(cad: PlanoExtraccion, escala: number, altura: number) {
  if (!(escala > 0 && Number.isFinite(escala) && altura > 0 && Number.isFinite(altura))) return;
  const horizontales: Horizontal[] = [];
  const arranques: Apoyos = new Map(),
    terminos: Apoyos = new Map();
  const fila = (y: number) => Math.round(y / tolerancia);
  function agregar(m: Apoyos, x: number, y: number, capa: string, otro: number) {
    const k = capa + "/" + fila(y);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push({ x, y, otro });
  }
  for (const e of cad.entidades) {
    const capa = e.c
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    if (
      !/corte|seccion|elevacion|section|elevation|alzado/.test(capa) ||
      /cota|texto|text|dimens|armadura|refuerzo|rebar|fundaci|cimiento|radier|escalera|cubierta|eje|grid/.test(capa)
    )
      continue;
    for (const g of e.partes?.length ? e.partes : e.geo ? [e.geo] : []) {
      if (g.k !== "l" && g.k !== "p") continue;
      const n = g.p.length;
      for (let i = 2; i < n + (g.k === "p" && g.cerrada ? 2 : 0); i += 2) {
        const x = g.p[i - 2] * escala,
          y = g.p[i - 1] * escala,
          u = g.p[i % n] * escala,
          v = g.p[(i % n) + 1] * escala;
        if (![x, y, u, v].every(Number.isFinite)) continue;
        if (cerca(y, v) && Math.abs(u - x) >= 0.8)
          horizontales.push({ x: Math.min(x, u), u: Math.max(x, u), y: (y + v) / 2, h: e.h, capa: e.c });
        if (cerca(x, u) && Math.abs(y - v) >= 1.2 && Math.abs(y - v) <= 6) {
          agregar(arranques, y < v ? x : u, Math.min(y, v), e.c, Math.max(y, v));
          agregar(terminos, y < v ? u : x, Math.max(y, v), e.c, Math.min(y, v));
        }
      }
    }
  }
  function apoyada(l: Horizontal, m: Apoyos, fin?: number) {
    const k = fila(l.y);
    const hay = (x: number) =>
      [k - 1, k, k + 1].some((i) =>
        m
          .get(l.capa + "/" + i)
          ?.some((v) => cerca(v.x, x) && cerca(v.y, l.y) && (fin === undefined || cerca(v.otro, fin))),
      );
    return hay(l.x) && hay(l.u);
  }
  // Solo aceptar caras que cierran un vano por abajo y lo reabren por arriba.
  // No sumar como evidencia líneas CAD duplicadas en la misma posición.
  const inferiores = horizontales.filter((l) => apoyada(l, terminos));
  const superiores = horizontales.filter((l) => apoyada(l, arranques)).sort((a, b) => a.y - b.y);
  const bandas: Banda[] = [];
  let presupuesto = 2_000_000;
  let primero = 0;
  for (const inf of inferiores.sort((a, b) => a.y - b.y)) {
    while (primero < superiores.length && superiores[primero].y < inf.y + 0.039) primero++;
    for (let j = primero; j < superiores.length; j++) {
      const sup = superiores[j];
      if (--presupuesto < 0) return;
      const mm = Math.round((sup.y - inf.y) * 1000);
      if (mm < 40) continue;
      if (mm > 1000) break;
      if (!mismoVano(inf, sup) || inf.u - inf.x < (3 * mm) / 1000) continue;
      if (bandas.length >= 2000) return;
      if (!bandas.some((b) => mismoVano(inf, b.inferior) && cerca(inf.y, b.inferior.y) && cerca(sup.y, b.superior.y)))
        bandas.push({ inferior: inf, superior: sup, mm });
    }
  }
  const repetidas = new Set<Banda>();
  const pasos: number[] = [];
  let maxNiveles = 0;
  for (const [indice, b] of bandas.entries()) {
    let niveles = 1,
      actual = b;
    for (let j = indice + 1; j < bandas.length; j++) {
      const otra = bandas[j];
      if (--presupuesto < 0) return;
      const paso = otra.inferior.y - actual.inferior.y;
      if (paso > 6) break;
      if (paso < 2 || !mismoVano(actual.inferior, otra.inferior)) continue;
      // Los dos soportes deben unir las mismas caras consecutivas. La altura
      // de arquitectura se contrasta después y no determina el espesor.
      if (!apoyada(actual.superior, arranques, otra.inferior.y)) continue;
      pasos.push(paso);
      repetidas.add(actual);
      repetidas.add(otra);
      niveles++;
      actual = otra;
    }
    maxNiveles = Math.max(maxNiveles, niveles);
  }
  const evidencias = [...repetidas];
  if (!evidencias.length) return;
  const vanos: Horizontal[] = [];
  for (const b of evidencias) if (!vanos.some((v) => mismoVano(v, b.inferior))) vanos.push(b.inferior);
  if (vanos.length < 2 && maxNiveles < 3) return;
  const medidas = evidencias.map((b) => b.mm).sort((a, b) => a - b);
  if (medidas.at(-1)! - medidas[0] > 2)
    return {
      aviso:
        "Espesores distintos en cortes estructurales (" +
        medidas[0] +
        "–" +
        medidas.at(-1) +
        " mm). Verificar por zona y nivel.",
    };
  const mm = medidas[Math.floor(medidas.length / 2)];
  const ejemplo = evidencias.find((b) => b.mm === mm)!;
  const difiere = pasos.some((v) => Math.abs(v - altura) > 0.01);
  const fuente =
    ejemplo.inferior.capa +
    " #" +
    ejemplo.inferior.h +
    " y #" +
    ejemplo.superior.h +
    " · caras " +
    ejemplo.inferior.y.toFixed(3) +
    " y " +
    ejemplo.superior.y.toFixed(3) +
    " m en dibujo · " +
    evidencias.length +
    " pares en " +
    vanos.length +
    " vanos · escala " +
    Number(escala.toPrecision(6)) +
    " m/unidad. Verificar correspondencia de nivel.";
  const aviso = difiere
    ? "La separación de niveles estructurales difiere de la altura del modelo. Revisar las cotas antes de confirmar los cruces."
    : undefined;
  return { valor: mm / 1000, fuente, aviso, maxNiveles, vanos: vanos.length, pares: evidencias.length };
}
