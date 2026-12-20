import type { FormaV2, FuenteV2, Observacion, OrigenV2, PasoV2 } from "@/api/agentes-tipos";
import { DUR } from "@/lib/movimiento";

/**
 * "Generar v2 con IA". En una revisión real el plan lo hace el backend (planificador del orquestador,
 * backend/agentes/src/planificador-v2.ts): el LLM propone y el código valida. La revisión de ejemplo
 * no gasta tokens: sigue este guion, con la misma forma de plan, para mostrar el flujo completo.
 */

type Guion = Omit<PasoV2, "id" | "x" | "y" | "severidad"> & { orden: number };

/** El guion de la revisión de ejemplo (src/lib/revision-ejemplo.ts), en coordenadas de su plano (metros). */
const GUION: Record<string, Guion> = {
  "arq-1": {
    orden: 1, porque: "Solo cambia un texto: no mueve nada que otro cambio necesite.",
    accion: "cambiar el texto «h cielo = 2,35» a «h cielo = 2,40»", capa: "ARQ-COTAS", aplicado: true, motivo: null,
    dibujo: { k: "texto", x: 1.6, y: 3.6, antes: "h cielo = 2,35", despues: "h cielo = 2,40" },
  },
  "san-1": {
    orden: 2, porque: "Ocupa el shaft: va antes de lo que se acomoda alrededor del baño.",
    accion: "agregar ducto Ø110", capa: "SAN-VENTILACION", aplicado: true, motivo: null,
    dibujo: { k: "agregar", x: 7.2, y: 3.6, rotulo: "ducto Ø110" },
  },
  "ele-1": {
    orden: 3, porque: "Después del ducto, para no cruzarlo al cambiar de muro.",
    accion: "desplazar el enchufe 1 m al muro del pasillo", capa: "ELE-ENCHUFES", aplicado: true, motivo: null,
    dibujo: { k: "mover", x0: 6.6, y0: 3.05, x: 6.6, y: 2.05, rotulo: "enchufe 1 m" },
  },
  "arq-2": {
    orden: 4, porque: "La ventilación del calefón depende del ducto del shaft.",
    accion: "desplazar el calefón 2,4 m al muro exterior", capa: "SAN-CALEFON", aplicado: false,
    motivo: "Supera el desplazamiento máximo de 1 m: queda como nube para el proyectista.",
    dibujo: { k: "nube" },
  },
  "ele-2": {
    orden: 5, porque: null,
    accion: "nube de revisión: cambiar el giro de la puerta del dormitorio", capa: "MUZUBI-V2", aplicado: true, motivo: null,
    dibujo: { k: "nube" },
  },
};

/** El plan del ejemplo: un paso por observación decidida, en el orden del guion. */
/** Qué entra al plan de cada observación (misma regla que el backend, planificador-v2.fuenteV2). */
export const fuenteV2 = (o: Pick<Observacion, "decision" | "sugerencia">): FuenteV2 | null =>
  o.decision ? "decision" : o.sugerencia?.decision ? "sugerencia" : null;

/** El origen del plan completo: todo decidido, todo por sugerencia o mezclado. */
export function origenV2(obs: Pick<Observacion, "decision" | "sugerencia">[]): OrigenV2 {
  const f = new Set(obs.map(fuenteV2).filter((x) => x));
  return f.size === 2 ? "mixto" : f.has("sugerencia") ? "sugerencias" : "decisiones";
}

/** Observaciones por plan: el mismo tope del backend (LIMITES.max_observaciones_v2). */
export const MAX_OBSERVACIONES_V2 = 25;

/**
 * Las observaciones que entran al plan y tienen dónde dibujarse: las decididas y, sin decisión, las
 * que traen sugerencia de los agentes.
 */
export function aplicables(obs: Observacion[]): Observacion[] {
  return obs.filter((o) => fuenteV2(o) && o.ubicacion?.x != null && o.ubicacion?.y != null);
}

export function planEjemplo(obs: Observacion[]): PasoV2[] {
  return aplicables(obs)
    .filter((o) => GUION[o.id])
    .sort((a, b) => GUION[a.id].orden - GUION[b.id].orden)
    .map((o) => {
      const { accion, capa, aplicado, motivo, dibujo, porque } = GUION[o.id];
      return { id: o.id, x: o.ubicacion!.x!, y: o.ubicacion!.y!, severidad: o.severidad, origen: fuenteV2(o)!, accion, capa, aplicado, motivo, dibujo, porque };
    });
}

/**
 * La línea de tiempo de la corrección, en segundos: primero el planificador ordena (PENSAR), después
 * cada cambio tiene su paso: la cámara llega (CAMARA, el encuadre animado de LienzoCad más 60 ms de
 * desfase, DESIGN.md) y recién ahí se aplica; queda a la vista MIRAR antes del siguiente.
 */
export const TIEMPO = { pensar: 1.4, camara: DUR.largo + 0.06, mirar: 1 } as const;

export function duracionCorreccion(n: number): number {
  return TIEMPO.pensar + n * (TIEMPO.camara + TIEMPO.mirar);
}

/** Cuándo empieza el paso `k` (la cámara sale) y cuándo se aplica su cambio. */
export function inicioPaso(k: number): number {
  return TIEMPO.pensar + k * (TIEMPO.camara + TIEMPO.mirar);
}

/** Qué se ve en el instante `t` con `n` cambios: si el planificador piensa, el paso actual y cuántos se aplicaron. */
export function estadoCorreccion(t: number, n: number): { pensando: boolean; actual: number | null; hechos: number } {
  if (t < TIEMPO.pensar) return { pensando: true, actual: null, hechos: 0 };
  if (t >= duracionCorreccion(n)) return { pensando: false, actual: null, hechos: n };
  const k = Math.min(n - 1, Math.floor((t - TIEMPO.pensar) / (TIEMPO.camara + TIEMPO.mirar)));
  return { pensando: false, actual: k, hechos: k + (t >= inicioPaso(k) + TIEMPO.camara ? 1 : 0) };
}

/**
 * Un cambio de la v2 tal como lo dibuja el visor 3D: en metros, relativo al pin de su observación,
 * con los ejes del plano (+y hacia arriba en planta).
 */
export interface Cambio3D {
  id: string;
  k: "agregar" | "mover" | "texto" | "nube";
  /** Qué se agrega (solo "agregar"): define la forma en 3D. */
  forma?: FormaV2;
  dx: number;
  dy: number;
  /** Posición anterior (solo "mover"). */
  dx0: number;
  dy0: number;
  rotulo: string;
}

/** Metros por unidad del plano, con los nombres que usa el backend al generar el IFC (expediente.aMetros). */
export function metrosPorUnidad(unidades: string | undefined): number {
  const f: Record<string, number> = { mm: 0.001, cm: 0.01, dm: 0.1, m: 1, km: 1000, pulgadas: 0.0254, pies: 0.3048, in: 0.0254, ft: 0.3048 };
  return f[(unidades ?? "").trim().toLowerCase()] ?? 1;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Los primeros `hechos` pasos como cambios 3D. Lo rechazado entra como nube con su motivo corto. */
export function cambios3d(pasos: PasoV2[], hechos: number, escala: number): Cambio3D[] {
  return pasos.slice(0, hechos).map((p) => {
    const d = p.dibujo;
    const rel = (x: number, y: number) => [r3((x - p.x) * escala), r3((y - p.y) * escala)] as const;
    const base = { id: p.id, dx: 0, dy: 0, dx0: 0, dy0: 0 };
    if (!p.aplicado || d.k === "nube") return { ...base, k: "nube", rotulo: p.aplicado ? "" : "para el proyectista" };
    if (d.k === "agregar") { const [dx, dy] = rel(d.x, d.y); return { ...base, k: "agregar", dx, dy, rotulo: d.rotulo, forma: d.forma ?? formaDe(d.rotulo, p.capa) }; }
    if (d.k === "texto") { const [dx, dy] = rel(d.x, d.y); return { ...base, k: "texto", dx, dy, rotulo: `${d.antes} → ${d.despues}` }; }
    const [dx, dy] = rel(d.x, d.y), [dx0, dy0] = rel(d.x0, d.y0);
    return { ...base, k: "mover", dx, dy, dx0, dy0, rotulo: d.rotulo };
  });
}

/**
 * La forma de lo agregado deducida del rótulo y la capa: la misma regla que el backend
 * (planificador-v2.formaV2), para los planes guardados antes de que el planificador la dijera.
 */
export function formaDe(rotulo: string, capa = ""): FormaV2 {
  const t = `${rotulo} ${capa}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/pasada|sello|manga|perforac/.test(t)) return "pasada";
  if (/camara|tapa|registro|inspecc/.test(t)) return "camara";
  if (/ducto|ventilac|bajada|shaft|chimenea|extracc/.test(t)) return "ducto";
  if (/trazado|alcantar|tuber|caner|canaliz|circuito|recorrido|\bred\b/.test(t)) return "trazado";
  if (/\bwc\b|lavamanos|lavaplatos|ducha|tina|artefacto|calefon|enchufe|lumin|tablero/.test(t)) return "artefacto";
  if (/tabique|muro|puerta|vano|recinto|ventana/.test(t)) return "tabique";
  return "marca";
}
