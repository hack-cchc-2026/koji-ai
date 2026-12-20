// COPIA de backend/mcp/src/choques.ts (la fuente es la del MCP, de Daniel). Solo cambia el
// import de tipos. test/choques-copia.test.ts avisa si las dos se separan.
// Choques entre elementos de un plano 2D, a partir de las entidades de la extracción. Puro.
// - Superposición: dos cuerpos cerrados (polilíneas cerradas, círculos y bloques con partes
//   cerradas) comparten área. Tocarse en el borde no cuenta. Un bloque es un solo cuerpo.
// - Fierro contra tubería: los fierros (por capa) solo se revisan contra tuberías y chocan si la
//   cruzan o entran en ella. Con el resto de los elementos pueden cruzarse.
// - Tubería contra muro: un tramo abierto de tubería (línea o polilínea) que cruza las caras de un
//   muro o tabique. Si el cruce cae en una pasada o camisa dibujada, se informa como agudo y con
//   la pasada; una pasada dentro de un muro no es superposición.
// Cada choque tiene un nivel (grave, medio, agudo) según las disciplinas que chocan, y los choques
// de un mismo evento (las piezas de una cañería que cruzan un muro) se agrupan.
import { intersection, union, type Geom } from "polyclip-ts";
import type { Caja, EntidadPlano, Geo } from "./tipos";

type Punto = [number, number];
type Segmento = [Punto, Punto];

export const CAPAS_FIERRO = "fierro|armadura|rebar";
export const CAPAS_TUBERIA = "tuber|cañer|caner|pipe";
const CAPAS_MURO = /muro|wall|tabique/i;
const CAPAS_PASADA = /pasad|camis|sleeve|shaft/i;
/** Capas de tubería o de muro que no son tramos ni caras: cámaras, artefactos, textos, cotas. */
const NO_TRAMO = /camar|artef|text|rotul|cota|simb/i;
/** Dos caras de un muro dibujadas con líneas sueltas: casi paralelas (seno del ángulo) y separadas
 * a lo más esta fracción del largo de la cara más corta. */
const PARALELAS = 0.1;
const ESPESOR_MAXIMO = 0.25;
/** Una pasada cubre el cruce si cae en su caja agrandada en esta fracción de su tamaño. */
const MARGEN_PASADA = 0.5;
/** Superposición mínima, como fracción del área del cuerpo más chico: descarta ruido numérico. */
const AREA_MINIMA = 1e-6;
const LADOS_CIRCULO = 64;
const TRAMOS_ARCO = 32;
const EPS = 1e-9;

export type Nivel = "grave" | "medio" | "agudo";
export const ORDEN_NIVEL: Record<Nivel, number> = { grave: 0, medio: 1, agudo: 2 };

export type Disciplina = "estructura" | "sanitaria" | "electrica" | "clima" | "gas" | "arquitectura" | "otra";
// Por nombre de capa. Gana la primera que calza: "TUBERIA-GAS" es gas y "DUCTO-CLIMA" es clima.
const DISCIPLINAS: [Disciplina, RegExp][] = [
  ["gas", /(^|[^a-z])gas([^a-z]|$)/i], // palabra suelta: "gasfitería" es sanitaria
  ["clima", /clima|hvac|ventil|extrac/i],
  ["electrica", /electr|ducto|canaliz|bandeja|cable/i],
  ["sanitaria", /tuber|cañer|caner|agua|alcantar|sanit|desag|pipe|gasfit/i],
  ["arquitectura", /tabique|puerta|ventana|mueble|cielo|pavimento/i],
  ["estructura", /muro|losa|viga|columna|pilar|fundaci|hormig|estruct|fierro|armadura/i],
];
const INSTALACIONES = new Set<Disciplina>(["sanitaria", "electrica", "clima", "gas"]);

export const disciplinaDe = (capa: string): Disciplina => DISCIPLINAS.find(([, re]) => re.test(capa))?.[0] ?? "otra";

/**
 * Grave: fierro contra tubería, o estructura contra una instalación.
 * Medio: instalaciones entre sí, o estructura contra estructura.
 * Agudo: si participa arquitectura o una capa sin disciplina reconocida.
 */
export function nivelDe(regla: Choque["regla"], a: Disciplina, b: Disciplina): Nivel {
  if (regla === "fierro_tuberia") return "grave";
  // Tubería contra muro: medio si es un tabique (arquitectura), grave si es muro.
  if (regla === "tuberia_muro") return [a, b].includes("arquitectura") ? "medio" : "grave";
  if ([a, b].some((d) => d === "arquitectura" || d === "otra")) return "agudo";
  return INSTALACIONES.has(a) !== INSTALACIONES.has(b) ? "grave" : "medio";
}

export interface Choque {
  regla: "superposicion" | "fierro_tuberia" | "tuberia_muro";
  nivel: Nivel;
  a: Ref;
  b: Ref;
  punto: Punto;
  area?: number;
  /** Pasada o camisa dibujada donde la tubería cruza el muro. */
  pasada?: Pasada;
}
interface Pasada {
  handle: string;
  capa: string;
}
interface Ref {
  handle: string;
  tipo: string;
  capa: string;
  disciplina: Disciplina;
}

/** Choques de un mismo evento: un lado son los mismos elementos o piezas que se tocan, y el otro igual. */
export interface Grupo {
  nivel: Nivel;
  regla: Choque["regla"];
  a: Lado;
  b: Lado;
  choques: number;
  area?: number;
  punto: Punto;
  /** Solo si todos los cruces del grupo caen en una pasada. */
  pasada?: Pasada;
}
export interface Lado {
  capa: string;
  disciplina: Disciplina;
  elementos: number;
  handles: string[];
}
const MAX_HANDLES = 20;

interface Elemento {
  ref: Ref;
  caja: Caja;
  /** Contornos de sus partes cerradas (uno, salvo en bloques). */
  contornos: Punto[][];
  /** Tramos de sus partes abiertas. */
  abiertos: Segmento[];
  /** Todos sus tramos, incluidos los bordes de los contornos. */
  segmentos: Segmento[];
}

export interface ResultadoChoques {
  choques: Choque[];
  grupos: Grupo[];
  cuerpos: number;
  fierros: number;
  tuberias: number;
  muros: number;
  advertencias: string[];
}

export function detectarChoques(
  entidades: EntidadPlano[],
  capasFierro = CAPAS_FIERRO,
  capasTuberia = CAPAS_TUBERIA,
): ResultadoChoques {
  const esFierro = new RegExp(capasFierro, "i");
  const esTuberia = new RegExp(capasTuberia, "i");
  const elementos = entidades.map(elemento).filter((e): e is Elemento => e !== null);
  const fierros = elementos.filter((e) => esFierro.test(e.ref.capa));
  const tuberias = elementos.filter((e) => esTuberia.test(e.ref.capa));
  const cuerpos = elementos.filter((e) => e.contornos.length && !esFierro.test(e.ref.capa));
  const esPasada = (e: Elemento) => CAPAS_PASADA.test(e.ref.capa);
  const muros = elementos.filter(
    (e) => CAPAS_MURO.test(e.ref.capa) && !NO_TRAMO.test(e.ref.capa) && !esPasada(e) && !esTuberia.test(e.ref.capa),
  );
  const tubos = tuberias.filter((e) => e.abiertos.length && !NO_TRAMO.test(e.ref.capa) && !esPasada(e));
  // Solo los cuerpos: la flecha o el texto de una pasada no la ubican.
  const pasadas = elementos.filter((e) => esPasada(e) && e.contornos.length);
  const esMuro = new Set(muros);

  const hallazgos: Hallazgo[] = [];
  let fallidos = 0;

  for (const [a, b] of paresCercanos(cuerpos)) {
    if ((esPasada(a) && esMuro.has(b)) || (esPasada(b) && esMuro.has(a))) continue;
    try {
      const s = superposicion(a, b);
      if (s) hallazgos.push({ a, b, choque: { regla: "superposicion", nivel: nivelDe("superposicion", a.ref.disciplina, b.ref.disciplina), a: a.ref, b: b.ref, ...s } });
    } catch {
      fallidos++;
    }
  }

  for (const f of fierros) {
    for (const t of tuberias) {
      if (!cajasSeCruzan(f.caja, t.caja)) continue;
      const punto = fierroEnTuberia(f, t);
      if (punto) hallazgos.push({ a: f, b: t, choque: { regla: "fierro_tuberia", nivel: "grave", a: f.ref, b: t.ref, punto } });
    }
  }

  let evento = 0;
  for (const [t, caras] of tubosEnMuros(tubos, muros)) {
    for (const ms of caras) {
      const punto = ms.punto;
      const p = pasadas.find((x) => dentroDeCaja(punto, agrandar(x.caja, MARGEN_PASADA * Math.max(x.caja[2] - x.caja[0], x.caja[3] - x.caja[1]))));
      const pasada = p && { handle: p.ref.handle, capa: p.ref.capa };
      for (const m of ms.muros) {
        const nivel = pasada ? "agudo" : nivelDe("tuberia_muro", t.ref.disciplina, m.ref.disciplina);
        hallazgos.push({ a: t, b: m, evento, choque: { regla: "tuberia_muro", nivel, a: t.ref, b: m.ref, punto, ...(pasada && { pasada }) } });
      }
      evento++;
    }
  }

  const advertencias = fallidos
    ? [`${fallidos} pares de cuerpos no se pudieron comparar (geometría inválida).`]
    : [];
  return {
    choques: hallazgos.map((h) => h.choque),
    grupos: agrupar(hallazgos),
    cuerpos: cuerpos.length,
    fierros: fierros.length,
    tuberias: tuberias.length,
    muros: muros.length,
    advertencias,
  };
}

interface Hallazgo {
  a: Elemento;
  b: Elemento;
  choque: Choque;
  /** Los hallazgos de un mismo cruce (las dos caras de un muro de líneas sueltas) comparten evento. */
  evento?: number;
}

function elemento(e: EntidadPlano): Elemento | null {
  const partes = e.partes ?? (e.geo ? [e.geo] : []);
  if (!e.b || !partes.length) return null;
  const contornos: Punto[][] = [];
  const abiertos: Segmento[] = [];
  for (const g of partes) {
    const contorno = contornoDe(g);
    if (contorno) contornos.push(contorno);
    else abiertos.push(...segmentosDe(g));
  }
  const segmentos = [...abiertos, ...contornos.flatMap((c) => tramos(c, true))];
  if (!segmentos.length) return null;
  return { ref: { handle: e.h, tipo: e.t, capa: e.c, disciplina: disciplinaDe(e.c) }, caja: e.b, contornos, abiertos, segmentos };
}

function contornoDe(geo: Geo): Punto[] | null {
  if (geo.k === "c") return circulo(geo.c, geo.r);
  if (geo.k === "p" && geo.cerrada && geo.p.length >= 6) return pares(geo.p);
  return null;
}

function segmentosDe(geo: Geo): Segmento[] {
  switch (geo.k) {
    case "l":
      return [[[geo.p[0], geo.p[1]], [geo.p[2], geo.p[3]]]];
    case "p":
      return tramos(pares(geo.p), geo.cerrada);
    case "c":
      return tramos(circulo(geo.c, geo.r), true);
    case "a":
      return tramos(arco(geo.c, geo.r, geo.a0, geo.a1), false);
    case "t":
      return [];
  }
}

function pares(p: number[]): Punto[] {
  const pts: Punto[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) pts.push([p[i], p[i + 1]]);
  return pts;
}

function tramos(pts: Punto[], cerrada: boolean): Segmento[] {
  const s: Segmento[] = [];
  for (let i = 0; i + 1 < pts.length; i++) s.push([pts[i], pts[i + 1]]);
  if (cerrada && pts.length > 2) s.push([pts[pts.length - 1], pts[0]]);
  return s;
}

function circulo([cx, cy]: Punto, r: number): Punto[] {
  return Array.from({ length: LADOS_CIRCULO }, (_, i) => {
    const t = (2 * Math.PI * i) / LADOS_CIRCULO;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  });
}

/** Arco antihorario de a0 a a1 (radianes). */
function arco([cx, cy]: Punto, r: number, a0: number, a1: number): Punto[] {
  const dosPi = 2 * Math.PI;
  const barrido = (((a1 - a0) % dosPi) + dosPi) % dosPi || dosPi;
  return Array.from({ length: TRAMOS_ARCO + 1 }, (_, i) => {
    const t = a0 + (barrido * i) / TRAMOS_ARCO;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  });
}

const dentroDeCaja = (p: Punto, c: Caja) => p[0] >= c[0] && p[0] <= c[2] && p[1] >= c[1] && p[1] <= c[3];
const cajasSeCruzan = (a: Caja, b: Caja) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** Pares cuyas cajas se cruzan: ordena por x y barre, para no comparar todos contra todos. */
function paresCercanos<T extends { caja: Caja }>(elementos: T[]): [T, T][] {
  const orden = [...elementos].sort((a, b) => a.caja[0] - b.caja[0]);
  const pares: [T, T][] = [];
  for (let i = 0; i < orden.length; i++) {
    for (let j = i + 1; j < orden.length && orden[j].caja[0] <= orden[i].caja[2]; j++) {
      if (cajasSeCruzan(orden[i].caja, orden[j].caja)) pares.push([orden[i], orden[j]]);
    }
  }
  return pares;
}

function superposicion(a: Elemento, b: Elemento): { punto: Punto; area: number } | null {
  const [ga, gb] = [region(a), region(b)];
  const piezas = intersection(ga, gb);
  const areas = piezas.map(areaPoligono);
  const total = areas.reduce((s, x) => s + x, 0);
  const menor = Math.min(areaRegion(ga), areaRegion(gb));
  if (total <= AREA_MINIMA * menor) return null;
  const mayor = piezas[areas.indexOf(Math.max(...areas))][0];
  return { punto: centroide(mayor), area: total };
}

const regiones = new WeakMap<Elemento, Geom>();

/** El área que ocupa un cuerpo: su contorno o, en un bloque, la unión de sus partes cerradas. */
function region(e: Elemento): Geom {
  let r = regiones.get(e);
  if (!r) {
    r = e.contornos.length === 1 ? [e.contornos[0]] : union([e.contornos[0]], ...e.contornos.slice(1).map((c) => [c]));
    regiones.set(e, r);
  }
  return r;
}

/** Un polígono de polyclip: contorno exterior menos sus huecos. */
const areaPoligono = (anillos: Punto[][]) => Math.abs(area(anillos[0])) - anillos.slice(1).reduce((s, h) => s + Math.abs(area(h)), 0);
const areaRegion = (g: Geom) =>
  typeof g[0][0][0] === "number" ? areaPoligono(g as Punto[][]) : (g as Punto[][][]).reduce((s, p) => s + areaPoligono(p), 0);

/** Área con signo (fórmula del cordón). */
function area(pts: Punto[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    s += x1 * y2 - x2 * y1;
  }
  return s / 2;
}

function centroide(pts: Punto[]): Punto {
  const a = area(pts);
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    const f = x1 * y2 - x2 * y1;
    cx += (x1 + x2) * f;
    cy += (y1 + y2) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

/** Un punto donde el fierro entra en la tubería o la cruza; null si no la toca o solo llega al borde. */
function fierroEnTuberia(f: Elemento, t: Elemento): Punto | null {
  for (const s of f.segmentos) {
    for (const contorno of t.contornos) {
      const p = entraEnPoligono(s, contorno, t.caja);
      if (p) return p;
    }
    for (const u of t.abiertos) {
      const p = cruceEstricto(s, u);
      if (p) return p;
    }
  }
  return null;
}

const resta = (a: Punto, b: Punto): Punto => [a[0] - b[0], a[1] - b[1]];
const cruz = (a: Punto, b: Punto) => a[0] * b[1] - a[1] * b[0];
const enParametro = ([p, q]: Segmento, t: number): Punto => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];

/** Punto donde dos segmentos se cruzan en el interior de ambos (no en sus extremos, no paralelos). */
function cruceEstricto(s: Segmento, u: Segmento): Punto | null {
  const t = parametroDeCruce(s, u);
  return t === null ? null : enParametro(s, t);
}

/** El cruce estricto como fracción del largo de s (0 a 1); null si no se cruzan. */
function parametroDeCruce(s: Segmento, u: Segmento): number | null {
  const r = resta(s[1], s[0]);
  const d = resta(u[1], u[0]);
  const den = cruz(r, d);
  if (Math.abs(den) < EPS * Math.hypot(...r) * Math.hypot(...d)) return null;
  const w = resta(u[0], s[0]);
  const t = cruz(w, d) / den;
  const v = cruz(w, r) / den;
  return t > EPS && t < 1 - EPS && v > EPS && v < 1 - EPS ? t : null;
}

interface Corte {
  t: number;
  muro: Elemento;
  cara: Segmento;
}

/**
 * Cruces de cada tubo con las caras de los muros. Recorre cada tramo del tubo y empareja cortes
 * seguidos como entrada y salida del mismo muro: dos caras del mismo contorno cerrado, o dos líneas
 * sueltas de la misma capa casi paralelas y cercanas. El punto es el medio entre las dos caras; un
 * corte sin pareja (el tubo termina dentro del muro) vale por sí solo.
 */
function tubosEnMuros(tubos: Elemento[], muros: Elemento[]): Map<Elemento, { muros: Elemento[]; punto: Punto }[]> {
  const cerca = new Map<Elemento, Elemento[]>();
  const esTubo = new Set(tubos);
  for (const [x, y] of paresCercanos([...tubos, ...muros])) {
    if (esTubo.has(x) === esTubo.has(y)) continue;
    const [t, m] = esTubo.has(x) ? [x, y] : [y, x];
    cerca.set(t, [...(cerca.get(t) ?? []), m]);
  }
  const salida = new Map<Elemento, { muros: Elemento[]; punto: Punto }[]>();
  for (const [t, ms] of cerca) {
    const cruces: { muros: Elemento[]; punto: Punto }[] = [];
    for (const s of t.abiertos) {
      const cortes: Corte[] = [];
      for (const m of ms) {
        for (const cara of m.segmentos) {
          const k = parametroDeCruce(s, cara);
          if (k !== null) cortes.push({ t: k, muro: m, cara });
        }
      }
      cortes.sort((a, b) => a.t - b.t);
      for (let i = 0; i < cortes.length; i++) {
        const [c, d] = [cortes[i], cortes[i + 1]];
        if (d && mismoMuro(s, c, d)) {
          cruces.push({ muros: c.muro === d.muro ? [c.muro] : [c.muro, d.muro], punto: enParametro(s, (c.t + d.t) / 2) });
          i++;
        } else cruces.push({ muros: [c.muro], punto: enParametro(s, c.t) });
      }
    }
    if (cruces.length) salida.set(t, cruces);
  }
  return salida;
}

function mismoMuro(s: Segmento, c: Corte, d: Corte): boolean {
  if (c.muro === d.muro) return true;
  if (c.muro.contornos.length || d.muro.contornos.length || c.muro.ref.capa !== d.muro.ref.capa) return false;
  const [u, v] = [resta(c.cara[1], c.cara[0]), resta(d.cara[1], d.cara[0])];
  if (Math.abs(cruz(u, v)) > PARALELAS * Math.hypot(...u) * Math.hypot(...v)) return false;
  const espesor = (d.t - c.t) * Math.hypot(...resta(s[1], s[0]));
  return espesor <= ESPESOR_MAXIMO * Math.min(diagonal(c.muro.caja), diagonal(d.muro.caja));
}

/**
 * Parte el segmento donde toca el borde del polígono y revisa el punto medio de cada tramo: si
 * alguno queda estrictamente dentro, el segmento entra en el polígono.
 */
function entraEnPoligono(s: Segmento, poligono: Punto[], caja: Caja): Punto | null {
  const r = resta(s[1], s[0]);
  const largo2 = r[0] * r[0] + r[1] * r[1];
  if (largo2 === 0) return null;
  const cortes = [0, 1];
  for (const [p, q] of tramos(poligono, true)) {
    const d = resta(q, p);
    const den = cruz(r, d);
    const w = resta(p, s[0]);
    if (Math.abs(den) < EPS * Math.sqrt(largo2) * Math.hypot(...d)) {
      // Paralelos: si son colineales, los extremos del lado parten el segmento.
      for (const x of [p, q]) cortes.push(((x[0] - s[0][0]) * r[0] + (x[1] - s[0][1]) * r[1]) / largo2);
      continue;
    }
    const t = cruz(w, d) / den;
    const v = cruz(w, r) / den;
    if (v >= -EPS && v <= 1 + EPS) cortes.push(t);
  }
  const ts = cortes.filter((t) => t >= 0 && t <= 1).sort((a, b) => a - b);
  const tolerancia = EPS * Math.hypot(caja[2] - caja[0], caja[3] - caja[1]);
  for (let i = 0; i + 1 < ts.length; i++) {
    if (ts[i + 1] - ts[i] < EPS) continue;
    const medio = enParametro(s, (ts[i] + ts[i + 1]) / 2);
    if (dentroEstricto(medio, poligono, tolerancia)) return medio;
  }
  return null;
}

function dentroEstricto(p: Punto, poligono: Punto[], tolerancia: number): boolean {
  let dentro = false;
  for (let i = 0, j = poligono.length - 1; i < poligono.length; j = i++) {
    const [xi, yi] = poligono[i];
    const [xj, yj] = poligono[j];
    if (distanciaASegmento(p, poligono[j], poligono[i]) <= tolerancia) return false;
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}

function distanciaASegmento(p: Punto, a: Punto, b: Punto): number {
  const ab = resta(b, a);
  const largo2 = ab[0] * ab[0] + ab[1] * ab[1];
  const t = largo2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / largo2)) : 0;
  return Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
}

// ---- Agrupación ----
// Dos choques son del mismo evento si, en cada lado, sus elementos son el mismo o piezas de la
// misma capa que se tocan (una cañería dibujada en tramos encadenados). Los lados se orientan
// para que el lado `a` de un grupo reúna siempre las piezas del mismo objeto.

function agrupar(hallazgos: Hallazgo[]): Grupo[] {
  const tocan = memoTocan();
  // Unión-búsqueda con paridad: la paridad dice si un choque va al revés que la raíz de su grupo.
  const padre = hallazgos.map((_, i) => i);
  const paridad = hallazgos.map(() => 0);
  const tamano = hallazgos.map(() => 1);
  const raiz = (i: number): [number, number] => {
    let p = 0;
    while (padre[i] !== i) {
      p ^= paridad[i];
      i = padre[i];
    }
    return [i, p];
  };
  const unir = (i: number, j: number, invertido: number) => {
    const [ri, pi] = raiz(i);
    const [rj, pj] = raiz(j);
    if (ri === rj) return;
    const [mayor, menor] = tamano[ri] >= tamano[rj] ? [ri, rj] : [rj, ri];
    padre[menor] = mayor;
    paridad[menor] = pi ^ pj ^ invertido;
    tamano[mayor] += tamano[menor];
  };

  // Solo pueden ser del mismo evento si las cajas de sus elementos se cruzan.
  const conCaja = hallazgos.map((h, i) => {
    const caja: Caja = [
      Math.min(h.a.caja[0], h.b.caja[0]), Math.min(h.a.caja[1], h.b.caja[1]),
      Math.max(h.a.caja[2], h.b.caja[2]), Math.max(h.a.caja[3], h.b.caja[3]),
    ];
    return { i, caja: agrandar(caja, 1e-6 * diagonal(caja)) };
  });
  const eventos = new Map<number, number>();
  hallazgos.forEach((h, i) => {
    if (h.evento === undefined) return;
    const j = eventos.get(h.evento);
    if (j === undefined) eventos.set(h.evento, i);
    else unir(j, i, 0);
  });
  for (const [{ i }, { i: j }] of paresCercanos(conCaja)) {
    const [x, y] = [hallazgos[i], hallazgos[j]];
    if (x.choque.regla !== y.choque.regla) continue;
    if (tocan(x.a, y.a) && tocan(x.b, y.b)) unir(i, j, 0);
    else if (tocan(x.a, y.b) && tocan(x.b, y.a)) unir(i, j, 1);
  }

  const miembros = new Map<number, { h: Hallazgo; invertido: boolean }[]>();
  hallazgos.forEach((h, i) => {
    const [r, p] = raiz(i);
    miembros.set(r, [...(miembros.get(r) ?? []), { h, invertido: p === 1 }]);
  });

  const grupos = [...miembros.values()].map((ms) => {
    const ladoA = ms.map(({ h, invertido }) => (invertido ? h.b : h.a));
    const ladoB = ms.map(({ h, invertido }) => (invertido ? h.a : h.b));
    const choques = ms.map(({ h }) => h.choque);
    const areas = choques.filter((c) => c.area !== undefined).map((c) => c.area!);
    const principal = choques.reduce((m, c) => ((c.area ?? 0) > (m.area ?? 0) ? c : m));
    const grupo: Grupo = {
      nivel: choques.reduce((n, c) => (ORDEN_NIVEL[c.nivel] < ORDEN_NIVEL[n] ? c.nivel : n), "agudo" as Nivel),
      regla: principal.regla,
      a: lado(ladoA),
      b: lado(ladoB),
      choques: choques.length,
      punto: principal.punto,
    };
    if (areas.length) grupo.area = areas.reduce((s, x) => s + x, 0);
    if (choques.every((c) => c.pasada)) grupo.pasada = choques[0].pasada;
    return grupo;
  });
  return grupos.sort(
    (x, y) => ORDEN_NIVEL[x.nivel] - ORDEN_NIVEL[y.nivel] || (y.area ?? 0) - (x.area ?? 0) || y.choques - x.choques,
  );
}

function lado(elementos: Elemento[]): Lado {
  const handles = [...new Set(elementos.map((e) => e.ref.handle))];
  const { capa, disciplina } = elementos[0].ref;
  return { capa, disciplina, elementos: handles.length, handles: handles.slice(0, MAX_HANDLES) };
}

/** ¿Son el mismo elemento, o dos piezas de la misma capa que se tocan? Con memoria por par. */
function memoTocan() {
  const memo = new Map<string, boolean>();
  return (x: Elemento, y: Elemento): boolean => {
    if (x === y) return true;
    if (x.ref.capa !== y.ref.capa) return false;
    const tolerancia = 1e-6 * Math.max(diagonal(x.caja), diagonal(y.caja));
    if (!cajasSeCruzan(agrandar(x.caja, tolerancia), y.caja)) return false;
    const clave = x.ref.handle < y.ref.handle ? `${x.ref.handle}|${y.ref.handle}` : `${y.ref.handle}|${x.ref.handle}`;
    let r = memo.get(clave);
    if (r === undefined) {
      r = x.segmentos.some((s) => y.segmentos.some((u) => distanciaEntreSegmentos(s, u) <= tolerancia));
      memo.set(clave, r);
    }
    return r;
  };
}

const diagonal = (c: Caja) => Math.hypot(c[2] - c[0], c[3] - c[1]);
const agrandar = (c: Caja, d: number): Caja => [c[0] - d, c[1] - d, c[2] + d, c[3] + d];

function distanciaEntreSegmentos(s: Segmento, u: Segmento): number {
  if (cruceEstricto(s, u)) return 0;
  return Math.min(
    distanciaASegmento(s[0], u[0], u[1]),
    distanciaASegmento(s[1], u[0], u[1]),
    distanciaASegmento(u[0], s[0], s[1]),
    distanciaASegmento(u[1], s[0], s[1]),
  );
}
