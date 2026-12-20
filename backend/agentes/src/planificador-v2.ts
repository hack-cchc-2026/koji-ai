// Planificador de la v2 del plano ("Generar v2 con IA"). Toma las observaciones decididas de una
// revisión y las entidades del plano cerca de cada una; el LLM propone un paso por decisión (en
// orden y con su porqué) y el código lo valida antes de darlo por aplicado. El LLM nunca escribe
// el plano: propone operaciones de una lista cerrada y lo que no pasa la validación queda como
// nube para el proyectista. Todavía no se escribe el DXF: el plan validado es lo que la web dibuja.
//
// Límites (config.LIMITES): decisiones y entidades que van al modelo, recorte del material, una
// llamada más un reintento por plan y un tope de planes por revisión (en el orquestador).
import { z } from "zod";
import { LIMITES } from "./config";
import type { Decision } from "./decisiones";
import { federar } from "./federacion";
import type { Geo, Observacion, PlanoExtraccion, Revision } from "./tipos";

type Entidad = PlanoExtraccion["entidades"][number];
type XY = [number, number];

/** Qué se agrega, para dibujarlo con su forma (y no todo como el mismo tubo). */
export const FORMAS_V2 = ["ducto", "pasada", "camara", "tabique", "trazado", "artefacto", "marca"] as const;
export type FormaV2 = (typeof FORMAS_V2)[number];

/**
 * La forma de lo agregado: la que diga el planificador si es válida; si no, por el rótulo y la capa.
 * El orden importa: "pasada AF c/sello" es pasada aunque diga agua; "recinto húmedo + ventilación", ducto.
 */
export function formaV2(forma: string | undefined, rotulo: string, capa = ""): FormaV2 {
  const f = (forma ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if ((FORMAS_V2 as readonly string[]).includes(f)) return f as FormaV2;
  const t = `${rotulo} ${capa}`.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/pasada|sello|manga|perforac/.test(t)) return "pasada";
  if (/camara|tapa|registro|inspecc/.test(t)) return "camara";
  if (/ducto|ventilac|bajada|shaft|chimenea|extracc/.test(t)) return "ducto";
  if (/trazado|alcantar|tuber|caner|canaliz|circuito|recorrido|\bred\b/.test(t)) return "trazado";
  if (/\bwc\b|lavamanos|lavaplatos|ducha|tina|artefacto|calefon|enchufe|lumin|tablero/.test(t)) return "artefacto";
  if (/tabique|muro|puerta|vano|recinto|ventana/.test(t)) return "tabique";
  return "marca";
}

/** Lo que se dibuja en la web por cada paso, en coordenadas del plano (las mismas del pin). */
export type DibujoV2 =
  | { k: "nube" }
  | { k: "agregar"; x: number; y: number; rotulo: string; forma: FormaV2 }
  | { k: "texto"; x: number; y: number; antes: string; despues: string }
  /** Desplaza la entidad con centro en (x0, y0) hasta (x, y). */
  | { k: "mover"; x0: number; y0: number; x: number; y: number; rotulo: string };

export interface PasoV2 {
  /** Id de la observación que resuelve. */
  id: string;
  x: number;
  y: number;
  severidad: Observacion["severidad"];
  /** La operación en palabras, escrita por el código a partir de lo validado. */
  accion: string;
  capa: string;
  aplicado: boolean;
  /** Por qué la validación no lo aplicó. */
  motivo: string | null;
  dibujo: DibujoV2;
  /** Por qué el planificador lo pone en este orden. */
  porque: string | null;
  origen: FuenteV2;
}

/**
 * De dónde salen las órdenes del plan: las decisiones del coordinador o, si todavía no hay ninguna,
 * las sugerencias de los agentes (modo demo: la web lo rotula "sin decisión humana").
 */
export type OrigenV2 = "decisiones" | "sugerencias" | "mixto";
/** De dónde sale cada paso: la decisión del coordinador o la sugerencia de los agentes. */
export type FuenteV2 = "decision" | "sugerencia";

export interface PlanV2 {
  n: number;
  origen: OrigenV2;
  fecha: string;
  usuario: string;
  modelo: string;
  tokens: number;
  pasos: PasoV2[];
}

/** Una entidad cercana tal como la ve el modelo: posición relativa al pin, en metros. */
interface Cercana { h: string; tipo: string; capa: string; dx: number; dy: number; texto?: string }

export interface DecisionV2 {
  o: Observacion;
  origen: FuenteV2;
  x: number;
  y: number;
  decision: string;
  cercanas: Cercana[];
  /** Entidades cercanas por identificador, con su centro en coordenadas del plano. */
  porHandle: Map<string, { e: Entidad; centro: XY }>;
}

export interface ContextoV2 {
  /** Metros por unidad del plano. */
  escala: number;
  origen: OrigenV2;
  decisiones: DecisionV2[];
  /** Decididas que no se pueden planificar (sin ubicación o fuera del tope). */
  omitidas: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** "0,3 m": coma decimal, como se escribe en los planos. */
const metrosTexto = (m: number) => `${String(r2(m)).replace(".", ",")} m`;

function centro(e: Entidad): XY | null {
  if (e.b) return [(e.b[0] + e.b[2]) / 2, (e.b[1] + e.b[3]) / 2];
  const g = e.geo;
  if (!g) return null;
  if (g.k === "c" || g.k === "a") return g.c;
  if (g.k === "t") return g.p;
  if (g.k === "l") return [(g.p[0] + g.p[2]) / 2, (g.p[1] + g.p[3]) / 2];
  if (g.k === "p" && g.p.length >= 2) {
    const xs = g.p.filter((_, i) => i % 2 === 0), ys = g.p.filter((_, i) => i % 2 === 1);
    return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  }
  return null;
}

const textoDe = (g?: Geo) => (g?.k === "t" ? g.s : undefined);

/** Qué entra al plan de cada observación: su decisión o, si no tiene, la sugerencia de los agentes. */
export const fuenteV2 = (o: Pick<Observacion, "decision" | "sugerencia">): FuenteV2 | null =>
  o.decision ? "decision" : o.sugerencia?.decision ? "sugerencia" : null;

/** El origen del plan completo: todo decidido, todo por sugerencia o mezclado. */
export function origenV2(obs: Pick<Observacion, "decision" | "sugerencia">[]): OrigenV2 {
  const f = new Set(obs.map(fuenteV2).filter((x) => x));
  return f.size === 2 ? "mixto" : f.has("sugerencia") ? "sugerencias" : "decisiones";
}

const GRAVEDAD = { alta: 0, media: 1, baja: 2 } as const;

/**
 * Arma lo que se manda al planificador: por cada observación con ubicación, su decisión (o, si no la
 * tiene, la sugerencia de los agentes) y las entidades del plano a menos de `radio_v2_m` del pin (las
 * más cercanas primero). Si son más de `max_observaciones_v2`, van primero las decididas y las graves.
 */
export function contextoV2(obs: Observacion[], decisiones: Decision[], ex: PlanoExtraccion, escala: number): ContextoV2 {
  const porId = new Map(decisiones.map((d) => [d.id, d]));
  const radio = LIMITES.radio_v2_m / escala;
  const candidatas = ex.entidades.flatMap((e) => {
    const c = centro(e);
    return c ? [{ e, c }] : [];
  });
  const omitidas: string[] = [];
  const lista: DecisionV2[] = [];
  const entran = obs
    .flatMap((o) => { const f = fuenteV2(o); return f ? [{ o, f }] : []; })
    .sort((a, b) => (a.f === b.f ? 0 : a.f === "decision" ? -1 : 1) || (GRAVEDAD[a.o.severidad] ?? 3) - (GRAVEDAD[b.o.severidad] ?? 3));
  for (const { o, f } of entran) {
    const x = o.ubicacion?.x, y = o.ubicacion?.y;
    if (x == null || y == null || lista.length >= LIMITES.max_observaciones_v2) {
      omitidas.push(o.id);
      continue;
    }
    const cerca = candidatas
      .map(({ e, c }) => ({ e, c, d: Math.hypot(c[0] - x, c[1] - y) }))
      .filter((k) => k.d <= radio)
      .sort((a, b) => a.d - b.d)
      .slice(0, LIMITES.max_entidades_v2);
    const d = f === "decision" ? porId.get(o.decision!) : o.sugerencia;
    lista.push({
      o, x, y, origen: f,
      decision: d ? `${d.decision}${d.cede ? ` (cede ${d.cede})` : ""}` : "decisión registrada, sin texto",
      cercanas: cerca.map(({ e, c }) => ({ h: e.h, tipo: e.t, capa: e.c, dx: r2((c[0] - x) * escala), dy: r2((c[1] - y) * escala), texto: textoDe(e.geo) })),
      porHandle: new Map(cerca.map(({ e, c }) => [e.h, { e, centro: c }])),
    });
  }
  return { escala, origen: origenV2(lista.map((d) => d.o)), decisiones: lista, omitidas };
}

/**
 * Una revisión de dos planos (p. ej. estructura + agua): al primero se le suman las entidades del
 * segundo, alineadas con la misma federación que arma el IFC (en las coordenadas del primero, que son
 * las de los pines). Sus identificadores llevan "2:" para no chocar con los del primero. Si no se
 * pueden alinear, queda solo el primero, como antes.
 */
export function planoConjuntoV2(
  rev: Pick<Revision, "puntos" | "unidad_ifc" | "version_ids">, ex: PlanoExtraccion, otro: PlanoExtraccion,
): PlanoExtraccion {
  const [id1, id2] = rev.version_ids ?? [];
  if (!id1 || !id2) return ex;
  try {
    const { x, fuentes } = federar(rev, { nombre: "1", id: id1, x: ex }, { nombre: "2", id: id2, x: otro });
    const vistos = new Set<string>();
    const segundo = x.entidades.flatMap((e) => {
      const f = fuentes.get(e.c);
      if (f?.version !== id2 || vistos.has(e.h)) return [];
      vistos.add(e.h);
      return [{ ...e, h: `2:${e.h}`, c: f.capa }];
    });
    return { ...ex, entidades: [...ex.entidades, ...segundo] };
  } catch {
    return ex;
  }
}

/**
 * El material para el modelo, en Markdown, dentro de `max_material_v2`. El tope se reparte entre las
 * observaciones: a cada una se le recortan las entidades más lejanas, nunca la observación entera
 * (antes el corte iba al final y las últimas quedaban sin llegar al modelo: "sin cambio propuesto").
 */
export function materialV2(ctx: ContextoV2): string {
  const n = Math.max(ctx.decisiones.length, 1);
  const porObs = Math.floor(LIMITES.max_material_v2 / n) - 2;
  const bloques = ctx.decisiones.map(({ o, origen, decision, cercanas }) => {
    const titulo = origen === "decision" ? "Decisión del coordinador" : "Sugerencia de los agentes (sin decisión humana)";
    const cabeza = [
      `## ${o.id} (${o.severidad})${o.ubicacion?.recinto ? ` · ${o.ubicacion.recinto}` : ""}`,
      `Observación: ${o.titulo}. ${o.detalle}`.slice(0, 300),
      `${titulo}: ${decision}`.slice(0, 250),
    ].join("\n");
    const ents = cercanas.map((c) => `- ${c.h} · ${c.tipo} · ${c.capa} · (${c.dx}, ${c.dy}) m${c.texto ? ` · «${c.texto.slice(0, 60)}»` : ""}`);
    if (!ents.length) return `${cabeza}\nSin entidades cerca del pin.`.slice(0, porObs);
    let bloque = `${cabeza}\nEntidades cerca del pin (identificador · tipo · capa · posición relativa), la más cercana primero:`;
    if (bloque.length > porObs) return bloque.slice(0, porObs);
    for (const e of ents) {
      if (bloque.length + 1 + e.length > porObs) break;
      bloque += "\n" + e;
    }
    return bloque;
  });
  return bloques.join("\n\n");
}

/** El id de observación como lo escriba el modelo ("SAN-1", "san-1 (alta)", "## san-1") → "san-1". */
export const claveObs = (s: string) => s.trim().toLowerCase().replace(/^#+\s*/, "").split(/[\s(·:,]/)[0];

const OPERACION = z.discriminatedUnion("tipo", [
  z.object({ tipo: z.literal("mover"), handle: z.string(), dx: z.number(), dy: z.number() }),
  z.object({ tipo: z.literal("cambiar_texto"), handle: z.string(), texto: z.string() }),
  z.object({ tipo: z.literal("agregar"), dx: z.number(), dy: z.number(), capa: z.string(), rotulo: z.string(), forma: z.string().optional() }),
  z.object({ tipo: z.literal("nube"), nota: z.string() }),
]);

export const PLAN = z.object({
  pasos: z.array(z.object({ observacion: z.string(), porque: z.string().default(""), operacion: OPERACION })),
});

export const SISTEMA_V2 =
  `Eres el planificador de correcciones de un plano de construcción en Chile. Por cada observación ` +
  `(con la decisión del coordinador o la sugerencia de los agentes), propón UNA operación sobre el plano que la aplique, y ordénalas ` +
  `(primero lo que libera espacio o fija geometría que otras necesitan). En "porque" explica el orden en ` +
  `una frase. Las operaciones posibles son solo estas, con distancias en metros relativas al pin:\n` +
  `- mover: desplaza una entidad cercana (handle de la lista) dx, dy. Máximo ${LIMITES.max_mover_v2_m} m.\n` +
  `- cambiar_texto: reemplaza el texto de una entidad de texto cercana (handle de la lista).\n` +
  `- agregar: UN elemento físico nuevo en dx, dy del pin, en la capa que corresponda, con un rótulo corto en minúsculas ` +
  `(máximo 30 caracteres, p. ej. "pasada af Ø25 c/sello") y su "forma": ${FORMAS_V2.map((f) => `"${f}"`).join(", ")} ` +
  `(ducto: vertical, ventilación o bajada; pasada: cruce por un muro; camara: cámara o tapa de registro; tabique: muro o tabique; ` +
  `trazado: tramo de cañería o canalización horizontal; artefacto: WC, lavamanos, calefón, enchufe; marca: otro).\n` +
  `- nube: si la decisión no se puede dibujar como un elemento (rotular recintos, alturas, materiales, especificaciones, ` +
  `"completar el trazado" sin geometría), una nota corta.\n` +
  `Devuelve exactamente un paso por cada observación del material, con "observacion" igual al id del título (por ejemplo "san-1"). ` +
  `Usa solo handles de la lista de esa observación. No inventes observaciones ni entidades. Responde en español.`;

const limpio = (s: string, n: number) => s.replace(/\s+/g, " ").trim().slice(0, n);
/** Nombre legible del tipo DXF, para la frase del paso (la persona no lee "INSERT 222"). */
const NOMBRE: Record<string, string> = { CIRCLE: "círculo", ARC: "arco", LINE: "línea", LWPOLYLINE: "polilínea", POLYLINE: "polilínea", INSERT: "bloque", TEXT: "texto", MTEXT: "texto" };

/**
 * Valida el plan del modelo contra el contexto: lo que no cumple queda como nube con su motivo.
 * Toda decisión planificable tiene exactamente un paso; lo que el modelo omitió se agrega al final.
 */
export function validarPlanV2(plan: z.infer<typeof PLAN>, ctx: ContextoV2): PasoV2[] {
  const porId = new Map(ctx.decisiones.map((d) => [claveObs(d.o.id), d]));
  const vistos = new Set<string>();
  const metros = (v: number) => v / ctx.escala;
  const pasos: PasoV2[] = [];
  for (const p of plan.pasos) {
    const d = porId.get(claveObs(p.observacion));
    if (!d || vistos.has(d.o.id)) continue;
    vistos.add(d.o.id);
    const base = { id: d.o.id, x: d.x, y: d.y, severidad: d.o.severidad, porque: limpio(p.porque, 200) || null, origen: d.origen };
    const rechazo = (accion: string, capa: string, motivo: string): PasoV2 => ({ ...base, accion, capa, aplicado: false, motivo, dibujo: { k: "nube" } });
    const op = p.operacion;
    if (op.tipo === "nube") {
      pasos.push({ ...base, accion: `nube de revisión: ${limpio(op.nota, 120) || "ver decisión"}`, capa: "MUZUBI-V2", aplicado: true, motivo: null, dibujo: { k: "nube" } });
      continue;
    }
    if (op.tipo === "agregar") {
      const rotulo = limpio(op.rotulo, 40) || "elemento nuevo";
      const capa = limpio(op.capa, 40) || "MUZUBI-V2";
      const dist = Math.hypot(op.dx, op.dy);
      if (!Number.isFinite(dist) || dist > LIMITES.radio_v2_m) {
        pasos.push(rechazo(`agregar ${rotulo}`, capa, `Queda a ${r2(dist)} m del pin: fuera del radio de ${LIMITES.radio_v2_m} m.`));
        continue;
      }
      pasos.push({ ...base, accion: `agregar ${rotulo}`, capa, aplicado: true, motivo: null,
        dibujo: { k: "agregar", x: d.x + metros(op.dx), y: d.y + metros(op.dy), rotulo, forma: formaV2(op.forma, rotulo, capa) } });
      continue;
    }
    const ent = d.porHandle.get(op.handle);
    if (!ent) {
      pasos.push(rechazo(`${op.tipo === "mover" ? "desplazar" : "cambiar el texto de"} ${limpio(op.handle, 20)}`, "—", "La entidad no está cerca del pin o no existe en el plano."));
      continue;
    }
    const { e, centro: c } = ent;
    if (op.tipo === "mover") {
      const dist = Math.hypot(op.dx, op.dy);
      const accion = `desplazar ${NOMBRE[e.t.toUpperCase()] ?? "elemento"} ${metrosTexto(dist)}`;
      if (!Number.isFinite(dist) || dist < 0.01) { pasos.push(rechazo(accion, e.c, "El desplazamiento es nulo.")); continue; }
      if (dist > LIMITES.max_mover_v2_m) { pasos.push(rechazo(accion, e.c, `Supera el desplazamiento máximo de ${LIMITES.max_mover_v2_m} m: queda como nube para el proyectista.`)); continue; }
      pasos.push({ ...base, accion, capa: e.c, aplicado: true, motivo: null, dibujo: { k: "mover", x0: c[0], y0: c[1], x: c[0] + metros(op.dx), y: c[1] + metros(op.dy), rotulo: metrosTexto(dist) } });
      continue;
    }
    const antes = textoDe(e.geo);
    const nuevo = limpio(op.texto, 80);
    const accion = `cambiar el texto «${antes ?? e.h}» a «${nuevo}»`;
    if (antes == null || e.geo?.k !== "t") { pasos.push(rechazo(accion, e.c, "La entidad no es un texto.")); continue; }
    if (!nuevo) { pasos.push(rechazo(accion, e.c, "El texto nuevo está vacío.")); continue; }
    pasos.push({ ...base, accion, capa: e.c, aplicado: true, motivo: null, dibujo: { k: "texto", x: e.geo.p[0], y: e.geo.p[1], antes, despues: nuevo } });
  }
  for (const d of ctx.decisiones) {
    if (vistos.has(d.o.id)) continue;
    pasos.push({ id: d.o.id, x: d.x, y: d.y, severidad: d.o.severidad, porque: null, origen: d.origen, accion: "sin cambio propuesto", capa: "—", aplicado: false,
      motivo: "El planificador no propuso un cambio: queda como nube para el proyectista.", dibujo: { k: "nube" } });
  }
  return pasos;
}

const TERMINADA = new Set(["terminada", "vencida", "detenida", "error"]);

/** Por qué no se puede generar otro plan ahora, o null si se puede. El tope cuenta los intentos. */
export function bloqueoPlanV2(s: Pick<Revision, "estado" | "planesV2" | "observaciones">, planificando: boolean): string | null {
  if (!TERMINADA.has(s.estado)) return "La revisión todavía no termina.";
  if (planificando) return "Ya se está generando un plan para esta revisión.";
  if ((s.planesV2 ?? 0) >= LIMITES.max_planes_v2) return `Esta revisión ya generó ${LIMITES.max_planes_v2} planes, el máximo.`;
  if (!s.observaciones.some((o) => o.decision || o.sugerencia?.decision)) return "No hay decisiones ni sugerencias de los agentes que aplicar.";
  return null;
}
