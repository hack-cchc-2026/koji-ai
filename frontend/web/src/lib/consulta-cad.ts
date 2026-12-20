/**
 * Las consultas de los agentes al CAD llegan al hilo como `Consulta {json} → {json}` (ver
 * backend/agentes/src/consultas.ts). Aquí se dicen como una frase de obra, con un par de ejemplos
 * y los datos formateados para quien quiera verlos. La respuesta puede venir recortada a 3000
 * caracteres: se lee lo que se pueda y, si nada parsea, el mensaje queda tal cual.
 */

export interface ConsultaLegible {
  /** "Buscó textos con «GAS» en el plano principal". */
  frase: string;
  /** "11 resultados", "3 cruces" o el aviso del backend. Null si no hay respuesta legible. */
  resultado: string | null;
  /** 2–3 ejemplos, una línea cada uno. */
  ejemplos: string[];
  /** Los datos en JSON indentado (o el texto crudo si venía recortado). */
  datos: string;
}

type Obj = Record<string, unknown>;

const NUM = new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 });
/** Coma decimal y signo menos tipográfico: "−12,46". */
export const coord = (n: number) => NUM.format(n).replace("-", "−");

const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);
const cuenta = (n: number, uno: string, varios: string) => `${NUM.format(n)} ${n === 1 ? uno : varios}`;

/** Índice justo después del objeto/arreglo JSON balanceado que empieza en `i`, o -1. */
function finBalanceado(s: string, i: number): number {
  let prof = 0;
  let enTexto = false;
  for (let k = i; k < s.length; k++) {
    const c = s[k];
    if (enTexto) {
      if (c === "\\") k++;
      else if (c === '"') enTexto = false;
    } else if (c === '"') enTexto = true;
    else if (c === "{" || c === "[") prof++;
    else if (c === "}" || c === "]") {
      prof--;
      if (prof === 0) return k + 1;
    }
  }
  return -1;
}

function parsear(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

/** Los objetos completos del arreglo `clave` aunque el JSON venga cortado al final. */
function objetosDe(s: string, clave: string): Obj[] {
  const m = new RegExp(`"${clave}"\\s*:\\s*\\[`).exec(s);
  if (!m) return [];
  const fuera: Obj[] = [];
  let k = m.index + m[0].length;
  while (k < s.length) {
    while (k < s.length && /[\s,]/.test(s[k])) k++;
    if (s[k] !== "{") break;
    const fin = finBalanceado(s, k);
    if (fin < 0) break;
    const o = parsear(s.slice(k, fin));
    if (esObj(o)) fuera.push(o);
    k = fin;
  }
  return fuera;
}

/** Redondea a 2 decimales todos los números, para que "Ver datos" no muestre 35.2712345. */
function redondear(v: unknown): unknown {
  if (typeof v === "number") return Math.round(v * 100) / 100;
  if (Array.isArray(v)) return v.map(redondear);
  if (esObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, redondear(x)]));
  return v;
}

const plano = (p: unknown) => (p === "segundo" ? "en el segundo plano" : "en el plano principal");

function zona(z: unknown): string | null {
  if (!Array.isArray(z) || z.length !== 4 || !z.every((n) => num(n) !== null)) return null;
  const [x0, y0, x1, y1] = z as number[];
  return `en la zona (x ${coord(x0)}–${coord(x1)}, y ${coord(y0)}–${coord(y1)})`;
}

function frase(q: Obj): string {
  const capa = str(q.capa);
  const contiene = str(q.contiene);
  const donde = [zona(q.zona), plano(q.plano)].filter(Boolean).join(" ");
  const con = contiene ? ` con «${contiene}»` : "";
  const enCapa = capa ? ` en la capa ${capa}` : "";
  switch (q.herramienta) {
    case "buscar_textos":
      return `Buscó textos${con}${enCapa} ${donde}`;
    case "read_entidades":
      return `${capa ? `Revisó la capa ${capa}` : "Revisó las entidades"}${con} ${donde}`;
    case "detect_choques":
      return `Buscó interferencias${enCapa}${con} ${donde}`;
    default:
      return `Consultó el CAD${str(q.herramienta) ? ` (${q.herramienta})` : ""}${enCapa}${con} ${donde}`;
  }
}

const punto = (p: unknown) => {
  if (!Array.isArray(p) || p.length < 2) return null;
  const [x, y] = p.map(num);
  return x === null || y === null ? null : `(${coord(x)}; ${coord(y)})`;
};

function ejemploTexto(o: Obj): string | null {
  const texto = str(o.texto);
  if (!texto) return null;
  const capa = str(o.capa);
  const p = punto([o.x, o.y]);
  return [texto, capa ? `capa ${capa}` : null, p].filter(Boolean).join(" · ");
}

function ejemploEntidad(o: Obj): string | null {
  const t = str(o.t);
  if (!t) return null;
  const b = Array.isArray(o.b) ? punto(o.b) : null;
  return [t, str(o.c) ? `capa ${o.c}` : null, b].filter(Boolean).join(" · ");
}

function ejemploChoque(o: Obj): string | null {
  const regla = str(o.regla) ?? str(o.nivel);
  const capas = Array.isArray(o.capas) ? o.capas.filter((c): c is string => typeof c === "string") : [];
  const p = punto(o.punto);
  if (!regla && !capas.length) return null;
  return [regla, capas.length ? capas.join(" / ") : null, p].filter(Boolean).join(" · ");
}

/** Lee `Consulta {…} → …`. Null si no es una consulta o no se entiende: el texto queda como está. */
export function leerConsulta(texto: string): ConsultaLegible | null {
  const m = /^\s*Consulta\s*(?=\{)/.exec(texto);
  if (!m) return null;
  const ini = m[0].length;
  const fin = finBalanceado(texto, ini);
  if (fin < 0) return null;
  const q = parsear(texto.slice(ini, fin));
  if (!esObj(q)) return null;

  const resto = texto.slice(fin).replace(/^\s*(→|->)\s*/, "").trim();
  const completo = resto ? parsear(resto) : undefined;
  const r: Obj | null = esObj(completo) ? completo : null;
  const herramienta = q.herramienta;

  let resultado: string | null = null;
  let ejemplos: string[] = [];
  if (resto && !resto.startsWith("{")) {
    resultado = resto; // aviso en palabras, p. ej. "Zona demasiado amplia…"
  } else if (resto) {
    if (herramienta === "detect_choques") {
      const grupos = r && Array.isArray(r.grupos) ? (r.grupos as unknown[]).filter(esObj) : objetosDe(resto, "grupos");
      const recortado = !r;
      resultado = `${recortado ? "al menos " : ""}${cuenta(grupos.length, "cruce", "cruces")}`;
      ejemplos = grupos.map(ejemploChoque).filter((e): e is string => !!e);
    } else {
      const total = num(r?.total) ?? num(Number(/"total"\s*:\s*(\d+)/.exec(resto)?.[1] ?? NaN));
      const muestra = r && Array.isArray(r.muestra) ? (r.muestra as unknown[]).filter(esObj) : objetosDe(resto, "muestra");
      const n = total ?? muestra.length;
      resultado =
        herramienta === "buscar_textos"
          ? cuenta(n, "resultado", "resultados")
          : herramienta === "read_entidades"
            ? cuenta(n, "entidad", "entidades")
            : cuenta(n, "resultado", "resultados");
      ejemplos = muestra.map((o) => ejemploTexto(o) ?? ejemploEntidad(o)).filter((e): e is string => !!e);
    }
  }

  const datos = JSON.stringify({ consulta: q, ...(r ? { respuesta: redondear(r) } : {}) }, null, 2) +
    (resto && !r ? `\n\nRespuesta${resto.startsWith("{") ? " (recortada)" : ""}:\n${resto}` : "");

  return { frase: frase(q).trim(), resultado, ejemplos: ejemplos.slice(0, 3), datos };
}

/** Mensajes que traen un JSON largo sin ser consulta: se pliegan tras 3 líneas. */
export function tieneJsonLargo(texto: string, largo = 200): boolean {
  const i = texto.search(/[{[]/);
  if (i < 0) return false;
  const fin = finBalanceado(texto, i);
  const bloque = texto.slice(i, fin < 0 ? undefined : fin);
  return bloque.length >= largo && /["']\s*:/.test(bloque);
}
