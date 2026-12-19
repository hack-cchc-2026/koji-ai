import type { Autor, EstadoAgente, Mensaje, Observacion, Postura, Revision, Rol } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";
import { curva, EASE } from "@/lib/movimiento";

/**
 * Reproducción de una revisión: convierte los mensajes reales en una línea de tiempo y calcula,
 * para cualquier instante, dónde está cada agente y en qué estado. Es puro (sin React) para
 * poder probarlo.
 *
 * El tiempo de la reproducción está comprimido: cada mensaje ocupa un paso fijo, en el orden real.
 * Así una revisión de 10 minutos se ve en menos de un minuto y nada se pierde por quedar muy junto.
 */

/** Segundos de reproducción por mensaje, y pausa extra al cambiar de ronda. */
export const PASO = 2.4;
const PAUSA_RONDA = 1.4;
/** Lo que tarda un cursor en llegar al elemento antes de que salga su mensaje. */
export const VIAJE = 1.2;
/** Lo que tarda un mensaje en recorrer la mesa. */
export const VUELO = 1.1;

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

export function armarLinea(rev: Revision): Linea {
  const pasos: Paso[] = [];
  const rondas: Linea["rondas"] = [{ t: 0, nombre: "Ronda 1" }];
  let t = 0.6;
  let ronda = 1;
  for (const m of [...rev.mensajes].sort((a, b) => a.n - b.n)) {
    const r = m.de === "orquestador" ? /^\s*ronda\s*(\d+)/i.exec(m.texto) : null; // "Ronda 2: …", no "espero a la ronda 2"
    if (r && Number(r[1]) !== ronda && pasos.length) {
      ronda = Number(r[1]);
      t += PAUSA_RONDA;
      rondas.push({ t, nombre: `Ronda ${ronda}` });
    }
    if (m.tipo === "resumen" && !rondas.some((x) => x.nombre === "Consolidación")) {
      t += PAUSA_RONDA;
      rondas.push({ t, nombre: "Consolidación" });
    }
    const obs = m.ref ? rev.observaciones.find((o) => o.id === m.ref) : undefined;
    const postura = m.tipo === "respuesta" && obs ? obs.respuestas.find((x) => x.rol === m.de)?.postura : undefined;
    pasos.push({ t, m, obs, postura, ronda });
    t += PASO;
  }
  return { pasos, dur: Math.max(t, 1), rondas };
}

/** Dónde va una observación en el plano: sus coordenadas, o el centro del recinto que nombra. */
export function ubicar(o: Observacion | undefined, ex: PlanoExtraccion | undefined): [number, number] | null {
  const u = o?.ubicacion;
  if (!u) return null;
  if (u.x != null && u.y != null) return [u.x, u.y];
  if (!u.recinto || !ex) return null;
  const nombre = u.recinto.toLowerCase();
  const r = ex.recintos.find((x) => x.etiqueta && (x.etiqueta.toLowerCase() === nombre || x.etiqueta.toLowerCase().includes(nombre)));
  return r ? r.centro : null;
}

const enfasis = curva(EASE.enfasis);

/**
 * Dónde está el cursor de un agente en el instante t (null: todavía no pisa el plano). Va a cada
 * observación que hace; al responder se queda donde está y la respuesta viaja hasta el pin. Un
 * agente que solo responde (p. ej. gas sin capas propias) entra al lado de lo que responde.
 */
export function posicion(rol: Rol, t: number, linea: Linea, ex: PlanoExtraccion | undefined): [number, number] | null {
  const propias = linea.pasos.filter((p) => p.m.de === rol && p.m.tipo === "observacion");
  const lado = margen(ex);
  const fuente = propias.length ? propias : linea.pasos.filter((p) => p.m.de === rol && p.m.tipo === "respuesta");
  const marcas = fuente
    .map((p) => {
      const u = ubicar(p.obs, ex);
      return { t: p.t, p: u && !propias.length ? ([u[0] + lado, u[1] - lado * 0.6] as [number, number]) : u };
    })
    .filter((x): x is { t: number; p: [number, number] } => !!x.p);
  if (!marcas.length || t < marcas[0].t - VIAJE) return null;
  let i = 0;
  while (i + 1 < marcas.length && t >= marcas[i + 1].t - VIAJE) i++;
  const hacia = marcas[i];
  const desde = i > 0 ? marcas[i - 1].p : hacia.p;
  const k = enfasis(Math.min(1, Math.max(0, (t - (hacia.t - VIAJE)) / VIAJE)));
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
