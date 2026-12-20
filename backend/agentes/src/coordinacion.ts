import { LIMITES } from "./config";
import { aMetros } from "./expediente";
import { reticulas } from "./reticulas";
import type { Geo, Observacion, PlanoExtraccion, Severidad } from "./tipos";

type Segmento = { x: number; y: number; dx: number; dy: number; h: string };
type Plano = { nombre: string; x: PlanoExtraccion };

function segmentos(geos: Geo[], h: string): Segmento[] {
  const lista: Segmento[] = [];
  for (const g of geos) {
    if (g.k !== "l" && g.k !== "p") continue;
    const p = g.p;
    const fin = p.length - (g.k === "p" && g.cerrada ? 0 : 2);
    for (let i = 0; i < fin; i += 2) {
      const j = (i + 2) % p.length;
      const x = p[i],
        y = p[i + 1],
        dx = p[j] - x,
        dy = p[j + 1] - y;
      if (dx || dy) lista.push({ x, y, dx, dy, h });
    }
  }
  return lista;
}

// Los bloques insertados de base conservan los vectores del original. Las unidades
// declaradas por los DWG pueden ser iguales aunque la escala del dibujo difiera.
function alinear(muros: Segmento[], base: Segmento[], arquitectura: Plano, sanitario: Plano) {
  const votos = new Map<string, { escala: number; tx: number; ty: number; puntos: Set<string> }>();
  const clave = (x: number, y: number) => Math.round(x * 10) + ":" + Math.round(y * 10);
  const indice = new Map<string, Segmento[]>();
  for (const m of muros) {
    const k = clave(m.dx, m.dy);
    const grupo = indice.get(k) ?? [];
    if (grupo.length < 40) grupo.push(m);
    indice.set(k, grupo);
  }
  for (const escala of [1, 10, 100, 1000, 0.1, 0.01, 0.001]) {
    for (const b of base) {
      if (Math.hypot(b.dx, b.dy) * escala < 1) continue;
      for (const m of indice.get(clave(b.dx * escala, b.dy * escala)) ?? []) {
        const tx = m.x - b.x * escala,
          ty = m.y - b.y * escala;
        const k = escala + ":" + clave(tx, ty);
        const v = votos.get(k) ?? { escala, tx, ty, puntos: new Set<string>() };
        v.puntos.add(clave(m.x, m.y));
        votos.set(k, v);
        if (votos.size > 30000) return;
      }
    }
  }
  // Una planta tipo puede repetir casi todos los muros del primer piso.
  // Descartar la coincidencia si el rótulo de planta contradice el nivel.
  const inferior = Math.min(...base.map((s) => s.y));
  const izquierda = Math.min(...base.map((s) => s.x));
  const titulo = sanitario.x.textos
    .filter((t) => /^PLANTA\s+(TIPO|1[°º])/i.test(t.texto) && t.y < inferior)
    .sort((a, b) => Math.hypot(a.x - izquierda, a.y - inferior) - Math.hypot(b.x - izquierda, b.y - inferior))[0];
  const candidatas = [...votos.values()]
    .filter((v) => v.puntos.size >= 6)
    .filter((v) => {
      if (!titulo) return true;
      const tipo = arquitectura.x.textos.some(
        (t) =>
          /^PISO TIPO$/i.test(t.texto) &&
          Math.abs((t.y - v.ty) / v.escala - inferior) < 14 &&
          Math.abs((t.x - v.tx) / v.escala - izquierda) < 25,
      );
      return tipo === /TIPO/i.test(titulo.texto);
    });
  const [mejor, otro] = candidatas.sort((a, b) => b.puntos.size - a.puntos.size);
  if (mejor && mejor.puntos.size >= 6 && mejor.puntos.size > (otro?.puntos.size ?? 0)) return mejor;
}

// Dos puntos homólogos por dibujo. La semejanza incluye giro y escala uniforme.
export function transformar(p: number[]) {
  if (p.length !== 8 || !p.every(Number.isFinite)) return;
  const [x, y, u, v, X, Y, U, V] = p;
  const dx = u - x,
    dy = v - y,
    ax = U - X,
    ay = V - Y;
  const d = dx * dx + dy * dy;
  if (!d || !(ax * ax + ay * ay)) return;
  const a = (dx * ax + dy * ay) / d,
    b = (dx * ay - dy * ax) / d;
  if (!Number.isFinite(a + b) || !Math.hypot(a, b)) return;
  return (s: Segmento) => ({
    h: s.h,
    x: X + a * (s.x - x) - b * (s.y - y),
    y: Y + b * (s.x - x) + a * (s.y - y),
    dx: a * s.dx - b * s.dy,
    dy: b * s.dx + a * s.dy,
  });
}

const filtrar = (p: Plano, re: RegExp, fuera?: RegExp) =>
  p.x.entidades.filter((e) => re.test(e.c) && !fuera?.test(e.c) && e.geo).flatMap((e) => segmentos([e.geo!], e.h));

// Obstáculos que una tubería no puede cruzar sin pasada: muros y pilares, con nombres en español o
// estándar (A-WALL-CONC, S-COLS). Los tabiques se pueden perforar (A-WALL-PART, TABIQUES) y el
// achurado de un muro no es una cara: cada línea daría otro cruce del mismo tubo.
const CAPAS_MURO = /muro|wall|pilar|column|\bcols?\b/i;
const NO_MURO = /achur|hatch|patt|relleno|tabiq|part/i;
const obstaculos = (p: Plano) => filtrar(p, CAPAS_MURO, NO_MURO);

// Capas de rótulos: por el nombre (T-ALCANTARILLADO, TXT_AP) o porque casi todo lo que tienen es texto
// o cotas. Sus líneas son llamadas de los rótulos, no tuberías, y cruzan muros igual.
const NOMBRE_ANOTACION = /^(t|tx|txt)[-_ ]/i;
const TIPO_ANOTACION = /^(TEXT|MTEXT|ATTRIB|ATTDEF|DIMENSION|LEADER|MULTILEADER)$/;
function capasDeAnotacion(p: Plano): Set<string> {
  const cuenta = new Map<string, { n: number; texto: number }>();
  for (const e of p.x.entidades) {
    const c = cuenta.get(e.c) ?? { n: 0, texto: 0 };
    c.n++;
    if (TIPO_ANOTACION.test(e.t ?? "")) c.texto++;
    cuenta.set(e.c, c);
  }
  return new Set([...cuenta].filter(([capa, c]) => NOMBRE_ANOTACION.test(capa) || (c.n >= 5 && c.texto / c.n > 0.5)).map(([capa]) => capa));
}

// Espesor de un muro en metros: lo que permite saber en qué unidades está dibujado un plano.
const ESPESOR_MIN_M = 0.07,
  ESPESOR_MAX_M = 0.6;
const UNIDADES = [
  ["mm", 0.001],
  ["cm", 0.01],
  ["m", 1],
] as const;
const unidadesDe = new WeakMap<PlanoExtraccion, { f: number | null; declarada: string; real: string | null }>();

/**
 * Metros por unidad de dibujo. Muchas oficinas declaran mm y dibujan en cm o en metros. Se mide la
 * separación típica entre caras paralelas de los muros: si con lo declarado no da un espesor de muro,
 * se prueba con mm, cm y m. Sin muros que medir, vale lo declarado.
 */
export function metrosPorUnidad(p: Plano) {
  const cache = unidadesDe.get(p.x);
  if (cache) return cache;
  const declarado = aMetros(p.x.unidades);
  const muros = obstaculos(p)
    .filter((m) => m.dx || m.dy)
    .slice(0, 1500);
  // Separación a la cara paralela más cercana, pesada por el largo: los remates cortos de un muro
  // (su espesor) se enfrentan con el otro remate a todo el largo del muro y no deben pesar igual.
  const separaciones: { d: number; l: number }[] = [];
  for (const a of muros) {
    const la = Math.hypot(a.dx, a.dy);
    const ux = a.dx / la,
      uy = a.dy / la;
    let min = Infinity;
    for (const b of muros) {
      if (b === a) continue;
      const lb = Math.hypot(b.dx, b.dy);
      if (Math.abs(ux * b.dy - uy * b.dx) / lb > 0.03) continue; // no paralelo
      const d = Math.abs((b.x - a.x) * uy - (b.y - a.y) * ux);
      if (!d) continue;
      // Que se enfrenten: la proyección de b sobre a se superpone con a.
      const t0 = (b.x - a.x) * ux + (b.y - a.y) * uy,
        t1 = t0 + b.dx * ux + b.dy * uy;
      if (Math.max(t0, t1) <= 0 || Math.min(t0, t1) >= la) continue;
      if (d < min) min = d;
    }
    if (Number.isFinite(min)) separaciones.push({ d: min, l: la });
  }
  separaciones.sort((a, b) => a.d - b.d);
  const total = separaciones.reduce((s, x) => s + x.l, 0);
  let acumulado = 0;
  const g = separaciones.find((x) => (acumulado += x.l) >= total / 2)?.d ?? 0;
  const sirve = (f: number) => g * f >= ESPESOR_MIN_M && g * f <= ESPESOR_MAX_M;
  const r =
    separaciones.length < 10 || (declarado && sirve(declarado))
      ? { f: declarado, declarada: p.x.unidades, real: declarado ? p.x.unidades : null }
      : (() => {
          const u = UNIDADES.find(([, f]) => sirve(f));
          return u ? { f: u[1] as number, declarada: p.x.unidades, real: u[0] as string } : { f: declarado, declarada: p.x.unidades, real: null };
        })();
  unidadesDe.set(p.x, r);
  return r;
}

// Registro único para detectar y para exportar. La transformación siempre va
// desde la base insertada de instalaciones hacia la arquitectura.
export type Registro = ReturnType<typeof registros> extends Generator<infer R> ? R : never;
export function* registros(arq: Plano, san: Plano, puntosManual?: number[]) {
  const muros = obstaculos(arq);
  const manual = puntosManual && transformar(puntosManual);
  const redes = !manual && reticulas(arq.x, san.x);
  if (redes) {
    for (const r of redes) {
      const [xmin,ymin,xmax,ymax] = r.ventana;
      const h = "Retícula " + (r.i+1) + " · " + (r.nx+r.ny) + " ejes · " + r.muros + " muros · XY";
      const puntos = new Set(Array.from({length:r.nx+r.ny},(_,i)=>String(i)));
      const cos=Math.cos(r.angulo),sin=Math.sin(r.angulo);
      const rotar=(s:Segmento)=>({...s,x:s.x*cos-s.y*sin,y:s.x*sin+s.y*cos,dx:s.dx*cos-s.dy*sin,dy:s.dx*sin+s.dy*cos});
      yield {escala:r.escala,tx:r.tx,ty:r.ty,puntos,bloque:{h,partes:[] as Geo[]},manual:rotar,directo:false,xmin,ymin,xmax,ymax,red:r};
    }
    return;
  }
  const ejes = (p: Plano) =>
    p.x.entidades
      .filter((e) => /ejes?|grid/i.test(e.c))
      .flatMap((e) => segmentos(e.partes ?? (e.geo ? [e.geo] : []), e.h))
      .slice(0, 4000);
  const ref = ejes(arq),
    origen = ejes(san);
  const compartido = !manual ? alinear(muros, obstaculos(san).slice(0, 4000), arq, san) : undefined;
  const ajusteEjes = compartido ?? (!manual && ref.length && origen.length ? alinear(ref, origen, arq, san) : undefined);
  const directo = manual || ajusteEjes;
  const bases = directo
    ? [{ h: manual ? "manual" : compartido ? "muros comunes" : "ejes", partes: [] }]
    : san.x.entidades
        .filter((e) => e.partes?.length)
        .sort((a, b) => b.partes!.length - a.partes!.length)
        .slice(0, 6);

  for (const bloque of bases) {
    const base = segmentos(bloque.partes!, bloque.h).slice(0, 4000);
    const ajuste = manual
      ? { escala: 1, tx: 0, ty: 0, puntos: new Set([1, 2]) }
      : (ajusteEjes ?? alinear(muros, base, arq, san));
    if (!ajuste) continue;
    const { escala, tx, ty, puntos } = ajuste;
    const xs = base.flatMap((b) => [b.x, b.x + b.dx]),
      ys = base.flatMap((b) => [b.y, b.y + b.dy]);
    const xmin = Math.min(...xs),
      xmax = Math.max(...xs),
      ymin = Math.min(...ys),
      ymax = Math.max(...ys);
    yield { escala, tx, ty, puntos, bloque, manual, directo, xmin, xmax, ymin, ymax, red:undefined };
  }
}

// Tuberías de cualquier red de agua (alcantarillado, agua potable), en español o con nombres
// estándar (P-SANR-PIPE, P-DOMW-PIPE). Y las capas de esas redes que no son trazos de tubería.
const CAPAS_TUBO = /alcantar|tuber|desag|ca[ñn]er|agua|potable|pipe|sanr|domw|plumb/i;
const NO_TUBO = /camar|artef|text|rotul|cota|simb|anno|txt/i;
// Pasadas y camisas, dibujadas o anotadas en el plano de los muros.
const PASADA = /pasad|camis|sleeve|shaft|penetr/i;
// Diámetro escrito en un rótulo o en el texto de una pasada, en mm («PVC Ø110», «PASADA Ø160»).
const DIAMETRO = /Ø\s*(\d+(?:[.,]\d+)?)/i;
const diametro = (s: string) => { const m = s.match(DIAMETRO); return m ? Number(m[1].replace(",", ".")) : null; };
// Rótulo de una tubería: material o diámetro.
const ROTULO_TUBO = /Ø|PVC|HDPE|PEAD|\bPP\b|cobre|\bCU\b|\d+\s*mm/i;
// Marcas de la línea de un cruce que deciden su clasificación (ver candidatos).
const CHOQUE = /SIN PASADA|PASADA INSUFICIENTE/;
const MARCA = /^(SIN PASADA|PASADA |texto «)/;
/** Radios de búsqueda en metros. */
const RADIO_PASADA_M = 0.3,
  RADIO_TEXTO_M = 1,
  RADIO_CARAS_M = 1,
  // Dos tubos paralelos que cortan el mismo muro a menos de esto son los contornos de un tubo de
  // doble línea (Ø ≤ 200 mm): un solo cruce.
  RADIO_MISMO_CRUCE_M = 0.2;

type Cruce = { tubo: Segmento; muro: string; px: number; py: number; wx: number; wy: number; ox: number; oy: number };

const distSegmento = (s: Segmento, x: number, y: number) => {
  const l = s.dx * s.dx + s.dy * s.dy;
  const k = l ? Math.max(0, Math.min(1, ((x - s.x) * s.dx + (y - s.y) * s.dy) / l)) : 0;
  return Math.hypot(s.x + k * s.dx - x, s.y + k * s.dy - y);
};
const metros = (d: number, f: number) => (d * f).toFixed(2) + " m";
const corto = (s: string) => (s.length > 60 ? s.slice(0, 57) + "…" : s);

/**
 * Datos de un cruce que un modelo chico no debería deducir cruzando coordenadas: capas, rótulo del
 * tubo y pasadas cerca del muro. Las distancias usan las unidades reales de cada plano (`fa`, `fs`, en
 * metros por unidad); sin ellas no se busca nada cerca.
 */
function contextoCruce(
  c: Cruce[],
  arq: Plano,
  san: Plano,
  capas: { arq: Map<string, string>; san: Map<string, string> },
  fa: number | null,
  fs: number | null,
) {
  const [p] = c;
  const datos = [(capas.san.get(p.tubo.h) ?? "?") + " × " + (capas.arq.get(p.muro) ?? "?")];
  if (c.length > 1 && fa) {
    const d = Math.max(...c.map((q) => Math.hypot(q.wx - p.wx, q.wy - p.wy)));
    datos.push(c.length + " caras a " + metros(d, fa));
  }
  let tuboMm: number | null = null;
  if (fs) {
    const rotulo = san.x.textos
      .filter((t) => ROTULO_TUBO.test(t.texto))
      .map((t) => ({ t, d: distSegmento(p.tubo, t.x, t.y) * fs }))
      .filter((r) => r.d <= RADIO_TEXTO_M)
      .sort((a, b) => a.d - b.d)[0];
    datos.push(rotulo ? "rótulo del tubo «" + corto(rotulo.t.texto) + "» a " + rotulo.d.toFixed(2) + " m" : "tubo sin rótulo a menos de 1 m");
    tuboMm = rotulo ? diametro(rotulo.t.texto) : null;
  }
  if (!fa) return datos.join(" · ");
  const mx = c.reduce((s, q) => s + q.wx, 0) / c.length,
    my = c.reduce((s, q) => s + q.wy, 0) / c.length;
  // Pasadas dibujadas a menos de 1 m. Solo cubre el cruce la que está en él (RADIO_PASADA_M): una
  // dibujada al lado, aunque tenga su texto cerca, es para otro trazado o quedó corrida.
  const dibujadas = arq.x.entidades
    .filter((e) => PASADA.test(e.c) && (e.geo?.k === "c" || e.b))
    .map((e) => {
      const [cx, cy] = e.geo?.k === "c" ? e.geo.c : [(e.b![0] + e.b![2]) / 2, (e.b![1] + e.b![3]) / 2];
      const lado = e.geo?.k === "c" ? 2 * e.geo.r : Math.min(e.b![2] - e.b![0], e.b![3] - e.b![1]);
      return { capa: e.c, d: Math.hypot(cx - mx, cy - my) * fa, mm: Math.round(lado * fa * 1000) };
    })
    .filter((r) => r.d <= RADIO_TEXTO_M)
    .sort((a, b) => a.d - b.d);
  const dibujada = dibujadas.find((r) => r.d <= RADIO_PASADA_M);
  const corrida = !dibujada ? dibujadas[0] : undefined;
  const texto = arq.x.textos
    .filter((t) => PASADA.test(t.texto))
    .map((t) => ({ t, d: Math.hypot(t.x - mx, t.y - my) * fa }))
    .filter((r) => r.d <= RADIO_TEXTO_M)
    .sort((a, b) => a.d - b.d)[0];
  if (dibujada) datos.push("PASADA DIBUJADA en capa " + dibujada.capa + " a " + dibujada.d.toFixed(2) + " m");
  if (corrida) datos.push("SIN PASADA EN EL CRUCE: la dibujada más cercana (capa " + corrida.capa + ") está a " + corrida.d.toFixed(2) + " m");
  if (texto) datos.push("texto «" + corto(texto.t.texto) + "» a " + texto.d.toFixed(2) + " m");
  if (!dibujada && !corrida && !texto) datos.push("SIN PASADA a menos de 1 m");
  // La camisa tiene que ser más ancha que el tubo. El margen exacto lo fija la especificación del
  // proyecto: aquí solo se informa la holgura, y una pasada igual o menor que el tubo no sirve.
  const pasadaMm = dibujada ? dibujada.mm : !corrida && texto ? diametro(texto.t.texto) : null;
  if (pasadaMm && tuboMm)
    datos.push(
      pasadaMm <= tuboMm
        ? "PASADA INSUFICIENTE: Ø" + pasadaMm + " para tubo Ø" + tuboMm
        : "holgura de la pasada " + (pasadaMm - tuboMm) + " mm (Ø" + pasadaMm + " para tubo Ø" + tuboMm + ")",
    );
  return datos.join(" · ");
}

/** `n` numera los cruces (C1, C2…) en toda la salida de compararPlanos: ambas direcciones y bases. */
function cruces(arq: Plano, san: Plano, principal: Plano, n: { v: number }, puntosManual?: number[]) {
  const muros = obstaculos(arq);
  const anotacion = capasDeAnotacion(san);
  const tubos = san.x.entidades
    .filter((e) => CAPAS_TUBO.test(e.c) && !NO_TUBO.test(e.c) && !anotacion.has(e.c) && e.geo)
    .flatMap((e) => segmentos([e.geo!], e.h))
    .sort((a, b) => Math.hypot(b.dx, b.dy) - Math.hypot(a.dx, a.dy));
  if (!muros.length || !tubos.length) return [];
  const capas = {
    arq: new Map(arq.x.entidades.map((e) => [e.h, e.c])),
    san: new Map(san.x.entidades.map((e) => [e.h, e.c])),
  };
  const fa = metrosPorUnidad(arq).f;
  const mismo = (q: Cruce, c: Cruce) => {
    const d = fa ? Math.hypot(q.wx - c.wx, q.wy - c.wy) * fa : null;
    if (q.tubo.h === c.tubo.h) return q.muro === c.muro ? d === null || d <= RADIO_CARAS_M : d !== null && d <= ESPESOR_MAX_M;
    const paralelos = Math.abs(q.tubo.dx * c.tubo.dy - q.tubo.dy * c.tubo.dx) <= 0.05 * Math.hypot(q.tubo.dx, q.tubo.dy) * Math.hypot(c.tubo.dx, c.tubo.dy);
    return paralelos && d !== null && d <= RADIO_MISMO_CRUCE_M;
  };
  // Un plano sanitario con dos vistas iguales (dos pisos de planta tipo) las alinea sobre la misma
  // planta de arquitectura: el cruce que ya salió con otra vista no se repite.
  const reportados: Cruce[] = [];
  const resultados: string[] = [];
  let presupuesto = 2_000_000;
  for (const { escala, tx, ty, puntos, bloque, manual, directo, xmin, xmax, ymin, ymax, red } of registros(arq, san, puntosManual)) {
    // Un mismo cruce puede dar varios cortes: las dos caras del muro (en una entidad o en dos), o los
    // dos contornos de un tubo dibujado con doble línea. Van en un solo cruce.
    const fs = manual ? metrosPorUnidad(san).f : fa && fa * escala;
    const grupos: Cruce[][] = [];
    const sumar = (c: Cruce) => {
      const g = grupos.find((grupo) => grupo.some((q) => mismo(q, c)));
      if (g) g.push(c);
      else grupos.push([c]);
    };
    for (const original of tubos) {
      const t = manual ? manual(original) : original;
      const dx = t.dx * escala,
        dy = t.dy * escala;
      for (const m of muros) {
        if (--presupuesto < 0) return [...resultados, "Comparación parcial por límite geométrico."];
        const det = dx * m.dy - dy * m.dx;
        if (!det) continue;
        const u = m.x - t.x * escala - tx,
          v = m.y - t.y * escala - ty;
        const a = (u * m.dy - v * m.dx) / det,
          b = (u * dy - v * dx) / det;
        if (!(a > 0 && a < 1 && b > 0 && b < 1)) continue;
        const x = t.x + t.dx * a,
          y = t.y + t.dy * a;
        // Con retícula, la ventana está en coordenadas del primer plano.
        const uBase = red ? x * escala + tx : x,
          vBase = red ? y * escala + ty : y;
        if (!directo && (uBase < xmin || uBase > xmax || vBase < ymin || vBase > ymax)) continue;
        const wx = x * escala + tx,
          wy = y * escala + ty,
          ox = original.x + original.dx * a,
          oy = original.y + original.dy * a;
        const px = principal === arq ? wx : ox;
        const py = principal === arq ? wy : oy;
        sumar({ tubo: original, muro: m.h, px, py, wx, wy, ox, oy });
        if (grupos.length >= LIMITES.max_cruces) break;
      }
      if (grupos.length >= LIMITES.max_cruces) break;
    }
    // Los choques primero: son los que van con detalle si hay más cruces que CRUCES_CON_DETALLE.
    // Del resto quedan las capas y las marcas de pasada, que bastan para clasificarlos.
    const nuevos = grupos.filter((g) => !g.some((c) => reportados.some((q) => mismo(q, c))));
    for (const g of nuevos) reportados.push(...g);
    const lista = nuevos
      .map((c) => ({ c, contexto: contextoCruce(c, arq, san, capas, fa, fs) }))
      .sort((a, b) => Number(CHOQUE.test(b.contexto)) - Number(CHOQUE.test(a.contexto)))
      .map(({ c, contexto }, i) => {
        const px = c.reduce((s, q) => s + q.px, 0) / c.length,
          py = c.reduce((s, q) => s + q.py, 0) / c.length;
        const partes = contexto.split(" · ");
        const datos = i < LIMITES.cruces_con_detalle ? contexto : [partes[0], ...partes.slice(1).filter((d) => MARCA.test(d))].join(" · ");
        return "C" + ++n.v + " · " + c[0].tubo.h + " × " + c[0].muro + " en " + px.toFixed(4) + ", " + py.toFixed(4) + " · " + datos;
      });
    if (lista.length)
      resultados.push(
        "Base " +
          bloque.h +
          " → " +
          arq.nombre +
          " (" +
          puntos.size +
          " anclas" +
          (manual ? "" : ", escala ×" + escala) +
          "). Trazo de " +
          san.nombre +
          " × muro, XY del primer plano:\n" +
          lista.join("\n") +
          (lista.length > LIMITES.cruces_con_detalle
            ? "\n(" + lista.length + " cruces: desde el " + (LIMITES.cruces_con_detalle + 1) + "° van sin rótulo ni distancias)"
            : ""),
      );
  }
  return resultados.length
    ? resultados
    : ["Sin cruces verificables con las bases reconocidas. Comprobar alineación manualmente."];
}

function niveles(p: Plano) {
  const pisos = new Map<string, Set<number>>();
  for (const t of p.x.textos) {
    const m = t.texto.match(/^\s*(\d+)\s*[º°]?\s*PISO\s*(?:NPT\s*)?[+±]\s*(\d+[.,]\d+)/i);
    if (!m) continue;
    const alturas = pisos.get(m[1]) ?? new Set<number>();
    alturas.add(Number(m[2].replace(",", ".")));
    pisos.set(m[1], alturas);
  }
  return pisos;
}

export function compararPlanos(a: Plano, b: Plano, puntos?: number[]) {
  const lineas = [
    "Coordinación entre " +
      a.nombre +
      " y " +
      b.nombre +
      ". Revisar candidatos 2D. No afirmar choque 3D sin cotas absolutas, fundaciones y pasadas. " +
      "Cada cruce (C1, C2…) trae capas, rótulo del tubo y pasadas cercanas: SIN PASADA, SIN PASADA EN EL CRUCE o " +
      "PASADA INSUFICIENTE es un choque a resolver; una PASADA DIBUJADA o un texto de pasada junto al cruce, sin " +
      "esas marcas, indica que probablemente está prevista.",
  ];
  for (const p of [a, b]) {
    const u = metrosPorUnidad(p);
    if (u.real && u.real !== u.declarada)
      lineas.push(p.nombre + " declara " + (u.declarada || "sin unidades") + ", pero sus muros miden como " + u.real + ": se usa " + u.real + ".");
  }
  const segundo = niveles(b);
  for (const [piso, valores] of niveles(a)) {
    const otros = segundo.get(piso);
    if (!otros || valores.size !== 1 || otros.size !== 1) continue;
    const [x] = valores,
      [y] = otros;
    if (x !== y)
      lineas.push(
        "Piso " +
          piso +
          ": " +
          x +
          " frente a " +
          y +
          " m, diferencia " +
          Math.round(Math.abs(x - y) * 1000) +
          " mm. Confirmar referencia común.",
      );
  }
  for (const p of [a, b]) {
    const vistos = new Set<string>();
    for (const t of p.x.textos) {
      const m = t.texto.match(/i\s*=\s*([\d.,]+)\s*%.*?L\s*=\s*([\d.,]+)\s*m\b/i);
      if (!m || vistos.has(m[0])) continue;
      const desnivel = (Number(m[1].replace(",", ".")) * Number(m[2].replace(",", "."))) / 100;
      if (!Number.isFinite(desnivel)) continue;
      vistos.add(m[0]);
      lineas.push(p.nombre + " " + m[0] + " → desnivel relativo " + desnivel.toFixed(3) + " m.");
      if (vistos.size >= 8) break;
    }
  }
  const n = { v: 0 };
  const texto = [...lineas, ...cruces(a, b, a, n, puntos && [...puntos.slice(4), ...puntos.slice(0, 4)]), ...cruces(b, a, a, n, puntos)]
    .join("\n");
  // Se corta en un fin de línea: una línea de cruce a medias daría un candidato con datos falsos.
  return texto.length <= LIMITES.max_evidencia ? texto : texto.slice(0, texto.lastIndexOf("\n", LIMITES.max_evidencia)) + "\n(evidencia recortada)";
}


// ─── Candidatos: los cruces con id que clasifica el especialista ─────────────────

export const CLASIFICACIONES = ["choque_sin_pasada", "pasada_prevista_verificar", "sin_interferencia", "falta_informacion"] as const;
export type Clasificacion = (typeof CLASIFICACIONES)[number];
/** `regla`: clasificación que dictan los datos de la línea; la usa el respaldo si el modelo no clasifica. */
export type Candidato = { id: string; capas: string; x: number; y: number; rotulo: string | null; regla: Clasificacion | null };

// "C1 · 78 × 57 en 9.2000, 8.0000 · TUBO × MURO · … · rótulo del tubo «PVC Ø110 i=3% L=3.35 m» a 0.10 m · …"
const LINEA_CANDIDATO = /^(C\d+) · \S+ × \S+ en (-?[\d.]+), (-?[\d.]+)(?: · ([^·\n]+))?(.*)$/gm;

/** Candidatos de la evidencia de compararPlanos (o de un plano_md que la incluya), por id. */
export function candidatos(evidencia: string): Map<string, Candidato> {
  const m = new Map<string, Candidato>();
  for (const [, id, x, y, capas, resto] of evidencia.matchAll(LINEA_CANDIDATO)) {
    const rotulo = resto.match(/rótulo del tubo «([^»]+)»/)?.[1].split(/\s+[iL]\s*=/)[0].trim() || null;
    // Primero lo que no sirve: una pasada corrida o insuficiente también deja un texto de pasada cerca.
    const regla: Clasificacion | null = CHOQUE.test(resto)
      ? "choque_sin_pasada"
      : /PASADA DIBUJADA|texto «[^»]*PASAD/i.test(resto)
        ? "pasada_prevista_verificar"
        : null;
    m.set(id, { id, capas: capas?.trim() ?? "", x: Number(x), y: Number(y), rotulo, regla });
  }
  return m;
}

const SEVERIDAD: Record<Clasificacion, Severidad | null> = {
  choque_sin_pasada: "alta",
  falta_informacion: "media",
  pasada_prevista_verificar: "baja",
  sin_interferencia: null,
};
const FRASE: Record<Clasificacion, string> = {
  choque_sin_pasada: "sin pasada",
  falta_informacion: "falta información",
  pasada_prevista_verificar: "pasada prevista a verificar",
  sin_interferencia: "sin interferencia",
};

/**
 * Clasificación → observación, sin LLM. El título empieza con el id del candidato ("C1: …") para que
 * dos especialistas que clasifican el mismo cruce se puedan juntar. Se ignoran ids que no están en la
 * evidencia y repetidos; "sin_interferencia" no genera observación.
 */
export function observacionesDeCandidatos(
  evidencia: string,
  clasificados: { id: string; clasificacion: Clasificacion; motivo: string }[],
): Omit<Observacion, "id" | "rol" | "ronda" | "respuestas">[] {
  const lista = candidatos(evidencia);
  const vistos = new Set<string>();
  return clasificados.flatMap((k) => {
    const c = lista.get(k.id);
    const severidad = SEVERIDAD[k.clasificacion];
    if (!c || !severidad || vistos.has(k.id)) return [];
    vistos.add(k.id);
    const titulo = `${c.id}: ${c.capas} ${FRASE[k.clasificacion]}${c.rotulo ? ` (${c.rotulo})` : ""} en ${c.x.toFixed(2)}, ${c.y.toFixed(2)}`;
    return [{
      titulo: titulo.slice(0, 160),
      detalle: k.motivo.trim() || `Candidato ${c.id} de la comparación de planos.`,
      severidad,
      norma: null,
      ubicacion: { recinto: null, x: c.x, y: c.y },
    }];
  });
}
