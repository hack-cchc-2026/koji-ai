// Fusión de observaciones repetidas, sin LLM. Varios especialistas (y las dos rondas) suelen
// describir el mismo cruce o la misma falta de información: el coordinador tendría que decidir
// lo mismo varias veces. Lo repetido no se descarta: queda como respuesta en la observación que ya
// existía, con el rol que lo dijo.
import type { Observacion, Postura, Respuesta, Severidad } from "./tipos";

/** Cruce de la comparación de planos (id "C1"…), en coordenadas del plano principal. */
export type Cruce = { id: string; x: number; y: number };

type Nueva = Omit<Observacion, "id">;

/** Clave de lo que no debe repetirse: la falta de información va a una sola observación. */
export const FALTANTES = "faltantes";

/** Títulos que solo dicen que falta información (planos, normas, láminas, antecedentes). */
const AUSENCIA =
  /informaci[oó]n faltante|\bfalta(n)? (de )?(informaci[oó]n|planos?|normas?|l[aá]minas?|antecedentes|fragmentos)|por falta de|sin (fragmentos|planos?|normas?|antecedentes) de/i;

/** Observación que armó el código desde la clasificación de un cruce ("C1: …"). */
const DE_CRUCE = /^(C\d+):/;

/**
 * Clave de una observación: el id del cruce que nombra o junto al que está ubicada, o FALTANTES
 * si solo dice que falta información. `radio` va en unidades del plano (null: no usa distancias).
 */
export function claveDe(o: Pick<Observacion, "titulo" | "detalle" | "ubicacion">, cruces: Cruce[], radio: number | null): string | null {
  const propio = o.titulo.match(DE_CRUCE)?.[1];
  if (propio && cruces.some((c) => c.id === propio)) return propio;
  const texto = `${o.titulo} ${o.detalle}`;
  const nombrado = cruces.find((c) => new RegExp(`\\b${c.id}\\b`).test(texto));
  if (nombrado) return nombrado.id;
  const { x, y } = o.ubicacion ?? { x: null, y: null };
  if (radio && x != null && y != null) {
    const cerca = cruces
      .map((c) => ({ c, d: Math.hypot(c.x - x, c.y - y) }))
      .filter((v) => v.d <= radio)
      .sort((a, b) => a.d - b.d)[0];
    if (cerca) return cerca.c.id;
  }
  return AUSENCIA.test(o.titulo) ? FALTANTES : null;
}

const recortar = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);

function comoRespuesta(o: Nueva, ancla: Pick<Observacion, "severidad">): Respuesta {
  const mismaSeveridad = o.severidad === ancla.severidad;
  const postura: Postura = mismaSeveridad ? "de_acuerdo" : "objeta";
  const prefijo = mismaSeveridad ? "" : `Propone severidad ${o.severidad as Severidad}. `;
  return { rol: o.rol, postura, texto: recortar(`${prefijo}${o.titulo}. ${o.detalle}`, 800) };
}

/**
 * Junta las observaciones nuevas de una entrega con las que ya hay.
 * - Un cruce lo ancla la observación que armó el código ("C1: …"): las que hablan del mismo cruce
 *   pasan a ser respuestas suyas, y su severidad no cambia (la dictan los datos). Sin ancla todavía,
 *   una observación libre sobre un cruce queda como está.
 * - La falta de información queda en una sola observación: la primera que lo dijo.
 */
export function fusionar(
  previas: Observacion[],
  nuevas: Nueva[],
  cruces: Cruce[],
  radio: number | null,
  nuevoId: () => string,
): { observaciones: Observacion[]; agregadas: Observacion[]; fundidas: { en: string; respuesta: Respuesta }[] } {
  const lista = previas.map((o) => ({ ...o }));
  const clave = new Map<string, string>(); // clave → id de la observación ancla
  for (const o of lista) {
    const k = claveDe(o, cruces, radio);
    if (k && !clave.has(k) && (k === FALTANTES || DE_CRUCE.test(o.titulo))) clave.set(k, o.id);
  }
  const agregadas: Observacion[] = [];
  const fundidas: { en: string; respuesta: Respuesta }[] = [];
  // Las de los cruces primero: así anclan a las libres de la misma entrega que hablan de lo mismo.
  const orden = [...nuevas].sort((a, b) => Number(DE_CRUCE.test(b.titulo)) - Number(DE_CRUCE.test(a.titulo)));
  for (const o of orden) {
    const k = claveDe(o, cruces, radio);
    const ancla = k ? lista.find((x) => x.id === clave.get(k)) : undefined;
    if (ancla) {
      const respuesta = comoRespuesta(o, ancla);
      ancla.respuestas = [...ancla.respuestas, respuesta];
      fundidas.push({ en: ancla.id, respuesta });
      continue;
    }
    const nueva: Observacion = { ...o, id: nuevoId() };
    if (k && (k === FALTANTES || DE_CRUCE.test(o.titulo))) clave.set(k, nueva.id);
    lista.push(nueva);
    agregadas.push(nueva);
  }
  return { observaciones: lista, agregadas, fundidas };
}
