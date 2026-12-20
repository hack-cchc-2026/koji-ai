import type { Observacion, Revision, Rol } from "@/api/agentes-tipos";

/**
 * PROTOTIPO. Lo que viene después de detectar una interferencia: Muzubi propone la corrección
 * dibujada y arma la v2 del plano para que el proyectista la apruebe en su CAD. Aquí solo se lee la
 * interferencia (título, ubicación, elementos) y se arma un esquema ilustrativo del cruce; no hay
 * cálculo ni geometría real del plano.
 */

export type Especialidad = Extract<Rol, "sanitario" | "gas" | "electrico">;

export interface Interferencia {
  /** "C1" si el título trae el candidato; si no, el id de la observación. */
  id: string;
  /** La tubería o canalización que cruza, como la nombra el plano ("AGUA-FRIA", "Agua fría"). */
  tuberia: string;
  /** El elemento que atraviesa ("E-MURO", "Muro estructural"). */
  muro: string;
  especialidad: Especialidad;
  /** Diámetro nominal en mm, si el título lo trae ("PVC Ø110"). */
  diametro: number | null;
  /** Punto del cruce en el plano, en metros. */
  x: number;
  y: number;
}

const num = (s: string) => Number(s.replace(",", "."));
const ES_MURO = /MURO|PILAR|VIGA|LOSA|WALL|COLUMN|\bHA\b/i;
const ES_TUBERIA = /ca[ñn]er[ií]a|tuber[ií]a|ducto|descarga|alcantarillado|agua|gas|canalizaci[oó]n|PIPE|DUCT|AP\b|AF\b|AC\b/i;
const CRUZA = /atraviesa|cruza|pasa por|sin pasada/i;

function especialidadDe(texto: string, rol: Rol): Especialidad {
  if (/gas/i.test(texto)) return "gas";
  if (/el[eé]ctr|canalizaci|conduit|bandeja/i.test(texto)) return "electrico";
  if (/agua|alcantarillado|descarga|sanit|desag|PVC|PPR|AF\b|AC\b|AP\b/i.test(texto)) return "sanitario";
  return rol === "gas" || rol === "electrico" ? rol : "sanitario";
}

/** Nombre corto de la tubería cuando el título está en prosa ("Cañería de agua fría atraviesa…"). */
function tuberiaEnProsa(t: string): string {
  const m = t.match(/agua (fr[ií]a|caliente|potable)|alcantarillado|descarga|gas|canalizaci[oó]n el[eé]ctrica/i);
  if (!m) return "Tubería";
  const s = m[0].toLowerCase();
  return s[0].toUpperCase() + s.slice(1);
}

/**
 * La interferencia tubería × muro que describe una observación, o null si no lo es o no trae dónde.
 * Reconoce el título de la comparación de planos ("C1: AGUA-FRIA × E-MURO sin pasada en 6.50, 7.50")
 * y, en prosa, una tubería que atraviesa un muro (con o sin los elementos del IFC).
 */
export function interferenciaDe(o: Observacion): Interferencia | null {
  const t = o.titulo;
  const enTitulo = t.match(/\ben (-?\d+(?:[.,]\d+)?),\s*(-?\d+(?:[.,]\d+)?)\s*$/);
  const x = o.ubicacion?.x ?? (enTitulo ? num(enTitulo[1]) : null);
  const y = o.ubicacion?.y ?? (enTitulo ? num(enTitulo[2]) : null);
  if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  const dm = t.match(/Ø\s*(\d{2,4})/);
  const diametro = dm ? Number(dm[1]) : null;

  // Formato de la comparación de planos: "C1: A × B <frase> …".
  const c = t.match(/^(C\d+):\s*(\S+)\s*[×x]\s*(\S+)\s+(sin pasada|pasada prevista|falta informaci)/i);
  if (c) {
    const [, id, a, b] = c;
    const aMuro = ES_MURO.test(a), bMuro = ES_MURO.test(b);
    if (aMuro === bMuro) return null; // dos tuberías o dos muros: no es un cruce de muro
    const tuberia = aMuro ? b : a, muro = aMuro ? a : b;
    return { id, tuberia, muro, especialidad: especialidadDe(tuberia + " " + t, o.rol), diametro, x, y };
  }

  // En prosa, o con los elementos del IFC (un muro y una tubería).
  const clases = (o.elementos ?? []).map((e) => e.clase ?? "");
  const ifc = clases.some((k) => /wall|column|beam|slab/i.test(k)) && clases.some((k) => /pipe|duct|flowsegment|cable/i.test(k));
  const prosa = ES_TUBERIA.test(t) && CRUZA.test(t) && ES_MURO.test(t);
  if (!ifc && !prosa) return null;
  const muroM = t.match(/(muro|pilar|viga|losa)( estructural| de hormig[oó]n(?: armado)?| HA)?/i);
  const muro = muroM ? muroM[0][0].toUpperCase() + muroM[0].slice(1).toLowerCase() : "Muro";
  return { id: o.id, tuberia: tuberiaEnProsa(t), muro, especialidad: especialidadDe(t, o.rol), diametro, x, y };
}

/**
 * Interferencias de la revisión que la v2 propuesta tendría que resolver: las tubería × muro que
 * reconoce `interferenciaDe`, más las que otra especialidad marcó como interferencia y los
 * conflictos 3D. Devuelve sus ids; cada observación va una vez.
 */
export function interferenciasAResolver(rev: Revision): string[] {
  return rev.observaciones.filter((o) =>
    interferenciaDe(o) != null
    || o.respuestas.some((r) => r.postura === "interferencia")
    || (o.categoria3d === "Conflictos 3D" && (o.elementos?.length ?? 0) >= 2),
  ).map((o) => o.id);
}

// ── Esquema del cruce (SVG de 280 × 160: a 1:1 en la columna de observaciones) ──

export const ANCHO = 280;
export const ALTO = 160;

export interface Rect { x: number; y: number; w: number; h: number }

export interface Esquema {
  muro: Rect;
  /** La tubería tal como está: entra y sale del muro a la misma altura. */
  tuberia: { x1: number; x2: number; y: number };
  /** El tramo de tubería dentro del muro (la interferencia). */
  choque: { x1: number; x2: number; y: number; cx: number };
  /** A · Pasada con manguito: el manguito en el muro y su diámetro rotulado. */
  pasada: { manguito: Rect; rotulo: string };
  /** B · Desvío por shaft: el shaft al pie del muro y el recorrido que lo rodea. */
  desvio: { shaft: Rect; puntos: [number, number][] };
  /** Cota del punto del cruce en el plano. */
  cota: string;
}

const coord = (n: number) => n.toFixed(2).replace(".", ",");

/**
 * Geometría del esquema: muro vertical al centro, tubería horizontal que lo cruza. El muro no
 * llega al borde de abajo: ahí va el shaft por donde la alternativa B rodea el muro. Es un esquema
 * simbólico: la orientación y las medidas no salen del plano, solo el diámetro y la cota.
 */
export function esquemaCruce(i: Interferencia): Esquema {
  const muro: Rect = { x: 130, y: 14, w: 20, h: 100 };
  const y = 56;
  const holgura = 6; // el manguito sobresale del muro y de la tubería
  const shaft: Rect = { x: 118, y: 118, w: 44, h: 28 };
  const yDesvio = shaft.y + shaft.h / 2;
  return {
    muro,
    tuberia: { x1: 12, x2: ANCHO - 12, y },
    choque: { x1: muro.x, x2: muro.x + muro.w, y, cx: muro.x + muro.w / 2 },
    pasada: {
      manguito: { x: muro.x - holgura, y: y - holgura - 2, w: muro.w + 2 * holgura, h: 2 * (holgura + 2) },
      rotulo: i.diametro ? `Ø${i.diametro + 50}` : "Ø+50",
    },
    desvio: { shaft, puntos: [[84, y], [84, yDesvio], [196, yDesvio], [196, y]] },
    cota: `${coord(i.x)} ; ${coord(i.y)}`,
  };
}

/** ¿El segmento horizontal o vertical a→b toca el rectángulo? (para comprobar que el desvío no cruza el muro) */
export function tocaRect([ax, ay]: [number, number], [bx, by]: [number, number], r: Rect): boolean {
  const x1 = Math.min(ax, bx), x2 = Math.max(ax, bx), y1 = Math.min(ay, by), y2 = Math.max(ay, by);
  return x2 >= r.x && x1 <= r.x + r.w && y2 >= r.y && y1 <= r.y + r.h;
}
