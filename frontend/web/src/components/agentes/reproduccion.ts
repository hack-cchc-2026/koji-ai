import type { Autor, EstadoAgente, Mensaje, Observacion, Postura, Revision, Rol } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";
import { curva, EASE } from "@/lib/movimiento";
import { centroDisciplina, NOMBRE_ESPECIALIDAD } from "./disciplinas";

/**
 * Reproducción de una revisión: convierte los mensajes reales en una línea de tiempo y calcula,
 * para cualquier instante, dónde está cada agente y en qué estado. Es puro (sin React) para
 * poder probarlo.
 *
 * El tiempo está comprimido: la reproducción avanza de evento en evento (cada mensaje, en el orden
 * real), no con el reloj. Cada hueco entre dos mensajes pesa según su hueco real, con un piso (dos
 * mensajes seguidos no quedan encima) y un techo (una espera larga no se reproduce). La revisión
 * completa dura entre DUR_MIN y DUR_MAX segundos a 1×, haya durado 2 minutos o una hora.
 */

/** Lo que dura la reproducción completa a 1×, sea cual sea su duración real. */
export const DUR_MIN = 60;
export const DUR_MAX = 90;
/** Hueco máximo entre dos mensajes a 1× (una revisión con pocos mensajes lo estira hasta DUR_MIN). */
export const HUECO_MAX = 1.2;
/** Peso mínimo de un hueco (el máximo es 1): mensajes casi simultáneos igual se ven de a uno. */
const PISO = 0.3;
/** Antes del primer mensaje y después del último (para que el último mensaje llegue), en pesos. */
const ANTES = 0.5;
const DESPUES = 1;
/** Lo que tarda un cursor en llegar al elemento antes de que salga su mensaje (como mucho). */
export const VIAJE = 1.2;
/** Lo que tarda un mensaje en recorrer la mesa. */
export const VUELO = 1.1;
/** Lo que se considera "recién dicho" (quién habla, la postura viva). */
export const VIVO = 2.4;

export interface Paso {
  t: number;
  m: Mensaje;
  obs?: Observacion;
  postura?: Postura;
  ronda: number;
}

export interface Linea {
  pasos: Paso[];
  dur: number;
  rondas: { t: number; nombre: string }[];
}

/**
 * Peso (0,3 a 1) de cada hueco real, en segundos, contra el hueco típico de la revisión: un hueco
 * de dos veces la mediana o más ya pesa lo máximo.
 */
export function pesos(huecos: number[]): number[] {
  const pos = huecos.filter((g) => g > 0).sort((a, b) => a - b);
  const tipico = pos.length ? pos[pos.length >> 1] : 1;
  return huecos.map((g) => PISO + (1 - PISO) * Math.min(1, Math.max(0, g) / (2 * tipico)));
}

export function armarLinea(rev: Revision): Linea {
  const mensajes = [...rev.mensajes].sort((a, b) => a.n - b.n);
  if (!mensajes.length) return { pasos: [], dur: 1, rondas: [{ t: 0, nombre: "Ronda 1" }] };

  // 1. Rondas y huecos reales.
  const reales = mensajes.map((m) => Date.parse(m.t));
  const huecos = mensajes.map((_, i) => (i === 0 || !Number.isFinite(reales[i]) || !Number.isFinite(reales[i - 1]) ? NaN : (reales[i] - reales[i - 1]) / 1000));
  const validos = huecos.filter(Number.isFinite);
  const w = pesos(huecos.map((g) => (Number.isFinite(g) ? g : validos.length ? validos[validos.length >> 1] : 1)));
  const marcas: (string | null)[] = [];
  let ronda = 1;
  let consolidando = false;
  const rondaDe: number[] = [];
  mensajes.forEach((m, i) => {
    const r = m.de === "orquestador" ? /^\s*ronda\s*(\d+)/i.exec(m.texto) : null; // "Ronda 2: …", no "espero a la ronda 2"
    let marca: string | null = null;
    if (r && Number(r[1]) !== ronda && i > 0) {
      ronda = Number(r[1]);
      marca = `Ronda ${ronda}`;
    }
    if (m.tipo === "resumen" && !consolidando) {
      consolidando = true;
      marca = "Consolidación";
    }
    marcas.push(marca);
    rondaDe.push(ronda);
    // Un cambio de ronda se nota: ese hueco pesa lo máximo.
    if (marca && i > 0) w[i] = 1;
  });

  // 2. Escala: todo a HUECO_MAX por peso, dentro de [DUR_MIN, DUR_MAX].
  const total = ANTES + w.slice(1).reduce((a, b) => a + b, 0) + DESPUES;
  const k = Math.min(DUR_MAX, Math.max(DUR_MIN, total * HUECO_MAX)) / total;

  const pasos: Paso[] = [];
  const rondas: Linea["rondas"] = [{ t: 0, nombre: "Ronda 1" }];
  let t = ANTES * k;
  mensajes.forEach((m, i) => {
    if (i > 0) t += w[i] * k;
    const marca = marcas[i];
    // La marca de ronda va a mitad del hueco: entre el último mensaje de la anterior y el primero de esta.
    if (marca) rondas.push({ t: t - (w[i] * k) / 2, nombre: marca });
    const obs = m.ref ? rev.observaciones.find((o) => o.id === m.ref) : undefined;
    const postura = m.tipo === "respuesta" && obs ? obs.respuestas.find((x) => x.rol === m.de)?.postura : undefined;
    pasos.push({ t, m, obs, postura, ronda: rondaDe[i] });
  });
  return { pasos, dur: t + DESPUES * k, rondas };
}

/** Instante en que el mensaje i ya llegó a destino (sin pasar al siguiente): para saltar a él. */
export function llegada(linea: Linea, i: number): number {
  const p = linea.pasos[i];
  const sig = linea.pasos[i + 1];
  return sig ? Math.min(p.t + VUELO, p.t + (sig.t - p.t) * 0.9) : Math.min(p.t + VUELO, linea.dur);
}

// ---------- Ubicación en el plano ----------

/** Dónde va una observación: exacta (sus coordenadas) o aproximada (el centro de un recinto). */
export interface Ubicada {
  x: number;
  y: number;
  aprox: boolean;
  recinto: string | null;
}

const sinTildes = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const escapar = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Los recintos con ese nombre, si todos están en el mismo lugar (una sala dibujada dos veces). Si
 * el nombre se repite en lugares distintos (dos "Baño 1" en dos departamentos), no se adivina.
 */
function recintoUnico(ex: PlanoExtraccion, iguales: PlanoExtraccion["recintos"]): [number, number] | null {
  if (!iguales.length) return null;
  const cx = iguales.reduce((a, r) => a + r.centro[0], 0) / iguales.length;
  const cy = iguales.reduce((a, r) => a + r.centro[1], 0) / iguales.length;
  const tope = margen(ex) * 0.5;
  return iguales.every((r) => Math.hypot(r.centro[0] - cx, r.centro[1] - cy) <= tope) ? [cx, cy] : null;
}

/** Un nombre de recinto que se puede buscar en un texto: con al menos tres letras ("4,8 m²" no). */
const nombrable = (e: string | null): e is string => !!e && (e.match(/\p{L}/gu)?.length ?? 0) >= 3;

/** El recinto que nombra un texto: el primero que aparece y, a igual lugar, el nombre más largo. */
function recintoMencionado(texto: string, ex: PlanoExtraccion): string | null {
  const t = sinTildes(texto);
  let mejor: { i: number; largo: number; nombre: string } | null = null;
  for (const nombre of new Set(ex.recintos.map((r) => r.etiqueta).filter(nombrable))) {
    const m = new RegExp(`(^|[^\\p{L}\\p{N}])${escapar(sinTildes(nombre))}(?![\\p{L}\\p{N}])`, "u").exec(t);
    if (!m) continue;
    const i = m.index + m[1].length;
    if (!mejor || i < mejor.i || (i === mejor.i && nombre.length > mejor.largo)) mejor = { i, largo: nombre.length, nombre };
  }
  return mejor?.nombre ?? null;
}

const ubicadas = new WeakMap<Observacion, { ex: PlanoExtraccion | undefined; u: Ubicada | null }>();

/**
 * Dónde va una observación en el plano, solo con datos: sus coordenadas; si no trae, el centro del
 * recinto que nombra (en su ubicación o, si no, en su título o detalle), marcado como aproximado.
 * null si no hay nada ubicable: entonces no se dibuja.
 */
export function ubicarObs(o: Observacion | undefined, ex: PlanoExtraccion | undefined): Ubicada | null {
  if (!o) return null;
  const memo = ubicadas.get(o);
  if (memo && memo.ex === ex) return memo.u;
  const u = calcularUbicacion(o, ex);
  ubicadas.set(o, { ex, u });
  return u;
}

function calcularUbicacion(o: Observacion, ex: PlanoExtraccion | undefined): Ubicada | null {
  const u = o.ubicacion;
  if (u?.x != null && u.y != null) return { x: u.x, y: u.y, aprox: false, recinto: u.recinto };
  if (!ex) return null;
  const conNombre = ex.recintos.filter((r) => nombrable(r.etiqueta));
  if (u?.recinto) {
    const n = sinTildes(u.recinto);
    const exactos = conNombre.filter((r) => sinTildes(r.etiqueta!) === n);
    const iguales = exactos.length ? exactos : conNombre.filter((r) => sinTildes(r.etiqueta!).includes(n));
    const c = recintoUnico(ex, iguales);
    if (c) return { x: c[0], y: c[1], aprox: true, recinto: u.recinto };
  }
  const nombre = recintoMencionado(`${o.titulo}\n${o.detalle}`, ex);
  if (!nombre) return null;
  const c = recintoUnico(ex, conNombre.filter((r) => r.etiqueta === nombre));
  return c ? { x: c[0], y: c[1], aprox: true, recinto: nombre } : null;
}

/** Dónde va una observación en el plano, como punto (ver `ubicarObs`). */
export function ubicar(o: Observacion | undefined, ex: PlanoExtraccion | undefined): [number, number] | null {
  const u = ubicarObs(o, ex);
  return u ? [u.x, u.y] : null;
}

const enfasis = curva(EASE.enfasis);

type Marca = { t: number; p: [number, number]; viaja: boolean };
const marcasMemo = new WeakMap<Linea, { ex: PlanoExtraccion | undefined; m: Map<Rol, Marca[]> }>();

/**
 * Los lugares por los que pasa el cursor de un agente, cada uno con el mensaje real que lo lleva
 * ahí. Primero, cuando le llega su primera tarea, el centro de lo que su disciplina tiene dibujado.
 * Después, cada observación suya que se puede ubicar; si no hizo ninguna ubicable, al lado de las
 * que responde. Sin capas ni ubicaciones, no hay cursor.
 */
function marcasDe(rol: Rol, linea: Linea, ex: PlanoExtraccion | undefined): Marca[] {
  let memo = marcasMemo.get(linea);
  if (!memo || memo.ex !== ex) marcasMemo.set(linea, (memo = { ex, m: new Map() }));
  const listo = memo.m.get(rol);
  if (listo) return listo;
  const marcas: Marca[] = [];
  const centro = ex ? centroDisciplina(ex, rol) : null;
  const tarea = linea.pasos.find((p) => p.m.de === rol || (p.m.de === "orquestador" && (p.m.para === "todos" || p.m.para.includes(rol))));
  if (centro && tarea) marcas.push({ t: tarea.t, p: centro, viaja: false });
  const lado = margen(ex);
  const propias = linea.pasos.flatMap((p) => {
    const u = p.m.de === rol && p.m.tipo === "observacion" ? ubicar(p.obs, ex) : null;
    return u ? [{ t: p.t, p: u, viaja: true }] : [];
  });
  const responde = linea.pasos.flatMap((p) => {
    const u = p.m.de === rol && p.m.tipo === "respuesta" ? ubicar(p.obs, ex) : null;
    return u ? [{ t: p.t, p: [u[0] + lado, u[1] - lado * 0.6] as [number, number], viaja: true }] : [];
  });
  marcas.push(...(propias.length ? propias : responde));
  memo.m.set(rol, marcas);
  return marcas;
}

/**
 * Dónde está el cursor de un agente en el instante t (null: todavía no pisa el plano). Parte en el
 * centro de su disciplina y va a cada observación que hace; al responder se queda donde está y la
 * respuesta viaja hasta el pin. Un agente que solo responde (p. ej. gas sin capas propias) entra al
 * lado de lo que responde. El viaje dura VIAJE o, si el mensaje anterior está más cerca, ese hueco.
 */
export function posicion(rol: Rol, t: number, linea: Linea, ex: PlanoExtraccion | undefined): [number, number] | null {
  const marcas = marcasDe(rol, linea, ex);
  if (!marcas.length) return null;
  const sale = (j: number) => (j === 0 ? marcas[0].t - (marcas[0].viaja ? VIAJE : 0) : Math.max(marcas[j - 1].t, marcas[j].t - VIAJE));
  if (t < sale(0)) return null;
  let i = 0;
  while (i + 1 < marcas.length && t >= sale(i + 1)) i++;
  const hacia = marcas[i];
  const desde = i > 0 ? marcas[i - 1].p : hacia.p;
  const d = hacia.t - sale(i);
  const k = d > 0 ? enfasis(Math.min(1, Math.max(0, (t - sale(i)) / d))) : 1;
  return [desde[0] + (hacia.p[0] - desde[0]) * k, desde[1] + (hacia.p[1] - desde[1]) * k];
}

/** Distancia "al lado" en unidades del dibujo: un 12 % del lado corto del plano. */
function margen(ex: PlanoExtraccion | undefined) {
  const l = ex?.limites;
  return l ? Math.min(l[2] - l[0], l[3] - l[1]) * 0.12 : 1;
}

export type Estado = EstadoAgente | "escuchando" | "terminó";

/** Estado de un agente en el instante t. Al final (o en vivo) manda el estado real. */
export function estado(autor: Autor, t: number, linea: Linea, rev: Revision): Estado {
  const alFinal = t >= linea.dur - 0.01;
  if (autor === "orquestador") {
    if (alFinal) return rev.estado === "terminada" ? "terminó" : "trabajando";
    return linea.pasos.some((p) => p.m.de === "orquestador" && Math.abs(p.t - t) < 1.6) ? "trabajando" : "escuchando";
  }
  if (alFinal) return rev.agentes.find((a) => a.rol === autor)?.estado ?? "esperando";
  const ronda = [...linea.rondas].reverse().find((r) => r.t <= t);
  const enRonda = ronda?.nombre.startsWith("Ronda") ? Number(ronda.nombre.split(" ")[1]) : null;
  const suyos = linea.pasos.filter((p) => p.m.de === autor);
  if (enRonda != null && suyos.some((p) => p.ronda === enRonda && p.t > t && linea.pasos.some((q) => q.m.de === "orquestador" && q.t <= t))) return "trabajando";
  return suyos.some((p) => p.t <= t) ? "entregó" : "esperando";
}

/** Destinatarios de un mensaje como lista. */
export const destinos = (m: Mensaje, roles: Rol[]): Autor[] => (m.para === "todos" ? roles : m.para);

/** Lo que ya pasó en el instante t de la reproducción. */
/** Orden de lectura: lo grave primero. */
export const ORDEN_GRAVEDAD = { alta: 0, media: 1, baja: 2 } as const;

export type HastaAhora = ReturnType<typeof hastaAhora>;

export function hastaAhora(rev: Revision, linea: Linea, t: number) {
  const vista = new Set(linea.pasos.filter((p) => p.m.tipo === "observacion" && p.obs && p.t <= t).map((p) => p.obs!.id));
  const obs = rev.observaciones.filter((o) => vista.has(o.id)).sort((a, b) => ORDEN_GRAVEDAD[a.severidad] - ORDEN_GRAVEDAD[b.severidad]);
  const respuestas = obs.flatMap((o) =>
    o.respuestas
      .filter((x) => linea.pasos.some((p) => p.m.tipo === "respuesta" && p.obs?.id === o.id && p.m.de === x.rol && p.t <= t))
      .map((x) => ({ ...x, autor: o.rol, obs: o.id })),
  );
  const cuenta = { alta: 0, media: 0, baja: 0 };
  for (const o of obs) cuenta[o.severidad]++;
  return { obs, respuestas, cuenta, fin: t >= linea.dur - 0.01 };
}

/**
 * Los especialistas activos en el instante t: los que trabajan en su ronda y el que acaba de
 * hablar. Al final de la reproducción nadie: el plano queda en reposo.
 */
export function activos(roles: Rol[], t: number, linea: Linea, rev: Revision): Rol[] {
  if (t >= linea.dur - 0.01) return [];
  let ultimo: Paso | undefined;
  for (const p of linea.pasos) {
    if (p.t > t) break;
    ultimo = p;
  }
  const habla = ultimo && t - ultimo.t < VIVO && ultimo.m.de !== "orquestador" ? ultimo.m.de : null;
  return roles.filter((r) => r === habla || estado(r, t, linea, rev) === "trabajando");
}

/** Largo máximo del rótulo de un hallazgo junto a su pin ("Sanitario · agua fría atraviesa muro…"). */
const MAX_HALLAZGO = 48;
/** "Sanitario · agua fría atraviesa muro sin pasada": especialidad y título, cortado a MAX_HALLAZGO. */
export function textoHallazgo(o: Pick<Observacion, "rol" | "titulo">): string {
  const t = o.titulo.trim();
  // La mayúscula inicial baja tras el punto medio, salvo siglas ("NCh", "PVC").
  const titulo = /^\p{Lu}\p{Ll}/u.test(t) ? t[0].toLowerCase() + t.slice(1) : t;
  const s = `${NOMBRE_ESPECIALIDAD[o.rol]} · ${titulo}`;
  return s.length <= MAX_HALLAZGO ? s : `${s.slice(0, MAX_HALLAZGO - 1).trimEnd()}…`;
}
