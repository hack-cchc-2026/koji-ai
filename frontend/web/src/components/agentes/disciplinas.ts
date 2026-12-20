import type { Rol } from "@/api/agentes-tipos";
import type { PlanoExtraccion } from "@/api/archivos-tipos";

/**
 * Qué capas del plano son de cada disciplina, con la misma regla que usa la granja para armar el
 * expediente de cada especialista (backend/agentes/src/expediente.ts, `capasDeRol`, y las
 * expresiones de backend/agentes/src/config.ts): la lectura con IA de la extracción si existe; si
 * no, el nombre de la capa. Si cambia allá, cambia aquí.
 *
 * Diferencia a propósito: el backend suma a todos las capas de niveles y cotas como contexto. Aquí
 * no, porque sirven para resaltar en el plano el trabajo de la disciplina, no su contexto.
 */
const NOMBRE_CAPA: Record<Rol, RegExp> = {
  electrico: /ele|elec|ilum|enchuf|tabler|fuerza|corriente|alumbr|\bel\b/i,
  sanitario: /san|agua|ap\b|alc|desag|ridaa|artef|aguas|plom|isom[eé]tric|tuber/i,
  gas: /gas|calef|combust/i,
  arquitecto: /arq|muro|tabiq|puert|vent|recint|cota|mobil|escal|text|nivel/i,
};

const memo = new WeakMap<PlanoExtraccion, Map<Rol, Set<string>>>();

export function capasDeRol(ex: PlanoExtraccion, rol: Rol): Set<string> {
  let m = memo.get(ex);
  if (!m) memo.set(ex, (m = new Map()));
  let s = m.get(rol);
  if (!s) {
    const ia = ex.ia?.capas.filter((c) => c.disciplina === rol).map((c) => c.capa) ?? [];
    s = new Set(ia.length ? ia : ex.capas.map((c) => c.nombre).filter((n) => NOMBRE_CAPA[rol].test(n)));
    m.set(rol, s);
  }
  return s;
}

const centros = new WeakMap<PlanoExtraccion, Map<Rol, [number, number] | null>>();

/**
 * Centro de lo que la disciplina tiene dibujado: la mediana de los centros de sus entidades (la
 * mediana y no el promedio, para que una entidad suelta lejos del plano no lo arrastre). null si
 * la disciplina no tiene capas o sus capas no traen geometría.
 */
export function centroDisciplina(ex: PlanoExtraccion, rol: Rol): [number, number] | null {
  let m = centros.get(ex);
  if (!m) centros.set(ex, (m = new Map()));
  if (m.has(rol)) return m.get(rol)!;
  const capas = capasDeRol(ex, rol);
  const xs: number[] = [];
  const ys: number[] = [];
  if (capas.size) {
    for (const e of ex.entidades) {
      if (!e.b || !capas.has(e.c)) continue;
      xs.push((e.b[0] + e.b[2]) / 2);
      ys.push((e.b[1] + e.b[3]) / 2);
    }
  }
  const c: [number, number] | null = xs.length ? [mediana(xs), mediana(ys)] : null;
  m.set(rol, c);
  return c;
}

function mediana(v: number[]) {
  const s = [...v].sort((a, b) => a - b);
  const i = s.length >> 1;
  return s.length % 2 ? s[i] : (s[i - 1] + s[i]) / 2;
}
