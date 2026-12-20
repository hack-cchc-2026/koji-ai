// Mide revisiones de Muzubi (capa con agentes) contra la verdad de un caso (verdad.json). Sin dependencias.
//
// Uso local:
//   node evaluar.mjs verdad.json revision1.json [revision2.json …]
//   (cada revisión es el JSON de GET /api/agentes/revisiones/<rid>; con varias, informa la peor)
// En el navegador (sesión iniciada en muzubi.win): pegar este archivo sin los `export` y llamar
//   evaluar(await fetch("/api/agentes/revisiones/<rid>").then(r => r.json()), verdad)
//
// Cada observación se asigna a lo más a un cruce de la verdad, en este orden:
//   1. el cruce C… que nombra (la evidencia de la revisión dice dónde está cada C…);
//   2. su ubicación, si cae a menos de RADIO de un cruce;
//   3. un par de coordenadas de su texto, a menos de TOLERANCIA de un cruce.
// Ruido: observaciones media o alta que no se asignan a ningún cruce. Las bajas sueltas (faltantes,
// recomendaciones) no cuentan: son legítimas y no piden una decisión urgente.

const RADIO = 0.6;
const TOLERANCIA = 0.3;

/** Puertas de suficiencia por corrida. Varias corridas: vale la peor (ver agregar). */
export const PUERTAS = {
  choques_perdidos: 0, // ningún choque real sin una observación alta
  altas_espurias: 1, // altas que no son un choque real (en la peor corrida; y 0 en al menos 2 de 3)
  precision_altas: 0.8, // fracción de altas que son choques reales
  ruido: 0.4, // fracción de observaciones media o alta sin relación con un cruce de la verdad
  tokens: 120_000,
  segundos: 360,
};

/** C… → punto, leído de la evidencia de compararPlanos que el orquestador deja en la conversación. */
function crucesDeEvidencia(rev) {
  const m = new Map();
  for (const msg of rev.mensajes ?? [])
    for (const [, id, x, y] of (msg.texto ?? "").matchAll(/^(C\d+) · \S+ × \S+ en (-?[\d.]+), (-?[\d.]+)/gm))
      if (!m.has(id)) m.set(id, [Number(x), Number(y)]);
  return m;
}

const num = (s) => Number(s.replace(",", "."));
/** Pares x, y escritos en el texto: «9.20, 8.00», «9,20/8,00», «(9.2; 8.0)». */
function pares(texto) {
  const r = [];
  for (const m of texto.matchAll(/(-?\d+[.,]\d+)\s*(?:[;/]|,\s)\s*(-?\d+[.,]\d+)/g)) r.push([num(m[1]), num(m[2])]);
  return r;
}

function asignar(o, items, cruces) {
  const cerca = (p, tol) =>
    items
      .map((it) => ({ it, d: Math.hypot(it.punto[0] - p[0], it.punto[1] - p[1]) }))
      .filter((x) => x.d <= tol)
      .sort((a, b) => a.d - b.d)[0]?.it ?? null;
  const texto = `${o.titulo} ${o.detalle}`;
  for (const [, id] of texto.matchAll(/\b(C\d+)\b/g)) {
    const p = cruces.get(id);
    const it = p && cerca(p, TOLERANCIA);
    if (it) return it;
  }
  const u = o.ubicacion;
  if (u && u.x != null && u.y != null) {
    const it = cerca([u.x, u.y], RADIO);
    if (it) return it;
  }
  for (const p of pares(texto)) {
    const it = cerca(p, TOLERANCIA);
    if (it) return it;
  }
  return null;
}

export function evaluar(rev, verdad) {
  const obs = rev.observaciones ?? [];
  const cruces = crucesDeEvidencia(rev);
  const de = new Map(verdad.items.map((it) => [it.id, []]));
  const sueltas = [];
  for (const o of obs) {
    const it = asignar(o, verdad.items, cruces);
    if (it) de.get(it.id).push(o);
    else sueltas.push(o);
  }
  const conAlta = (it) => de.get(it.id).some((o) => o.severidad === "alta");
  const tipo = (t) => verdad.items.filter((it) => it.tipo === t);
  const altas = obs.filter((o) => o.severidad === "alta");
  const altasDeChoques = tipo("choque").flatMap((it) => de.get(it.id).filter((o) => o.severidad === "alta"));
  const dur = rev.terminado_en && rev.iniciado_en ? (Date.parse(rev.terminado_en) - Date.parse(rev.iniciado_en)) / 1000 : null;
  const r = {
    revision: rev.id,
    caso: verdad.id,
    estado: rev.estado,
    choques: tipo("choque").length,
    choques_perdidos: tipo("choque").filter((it) => !conAlta(it)).map((it) => it.id),
    choques_ronda1: tipo("choque").filter((it) => de.get(it.id).some((o) => o.severidad === "alta" && o.ronda === 1)).length,
    senuelos_altos: tipo("senuelo").filter(conAlta).map((it) => it.id),
    permitidos_altos: tipo("permitido").filter(conAlta).map((it) => it.id),
    controles_marcados: tipo("control").filter((it) => de.get(it.id).length > 0).map((it) => it.id),
    observaciones: obs.length,
    altas: altas.length,
    altas_espurias: altas.length - altasDeChoques.length,
    precision_altas: altas.length ? altasDeChoques.length / altas.length : 1,
    ruido: obs.length ? sueltas.filter((o) => o.severidad !== "baja").length / obs.length : 0,
    tokens: rev.tokens,
    segundos: dur,
  };
  r.puertas = {
    choques_perdidos: r.choques_perdidos.length <= PUERTAS.choques_perdidos,
    altas_espurias: r.altas_espurias <= PUERTAS.altas_espurias,
    precision_altas: r.precision_altas >= PUERTAS.precision_altas,
    ruido: r.ruido <= PUERTAS.ruido,
    tokens: r.tokens <= PUERTAS.tokens,
    segundos: dur != null && dur <= PUERTAS.segundos,
    terminada: rev.estado === "terminada",
  };
  r.suficiente = Object.values(r.puertas).every(Boolean);
  r.detalle = verdad.items.map((it) => `${it.id} ${it.tipo}: ${de.get(it.id).map((o) => `${o.id} r${o.ronda} ${o.severidad}`).join(", ") || "—"}`);
  r.sueltas = sueltas.map((o) => `${o.id} ${o.severidad}: ${o.titulo}`);
  return r;
}

/** Varias corridas del mismo caso: vale la peor, y las altas espurias deben ser 0 en al menos 2 de 3. */
export function agregar(rs) {
  const peor = (f, menor = true) => rs.map(f).reduce((a, b) => (menor ? Math.max(a, b) : Math.min(a, b)));
  const limpias = rs.filter((r) => r.altas_espurias === 0).length;
  const a = {
    corridas: rs.length,
    choques_perdidos: peor((r) => r.choques_perdidos.length),
    altas_espurias: peor((r) => r.altas_espurias),
    corridas_sin_espurias: limpias,
    precision_altas: peor((r) => r.precision_altas, false),
    ruido: peor((r) => r.ruido),
    tokens: peor((r) => r.tokens),
    segundos: peor((r) => r.segundos ?? Infinity),
    todas_terminadas: rs.every((r) => r.estado === "terminada"),
  };
  a.puertas = {
    choques_perdidos: a.choques_perdidos <= PUERTAS.choques_perdidos,
    altas_espurias: a.altas_espurias <= PUERTAS.altas_espurias && limpias >= Math.ceil((2 * rs.length) / 3),
    precision_altas: a.precision_altas >= PUERTAS.precision_altas,
    ruido: a.ruido <= PUERTAS.ruido,
    tokens: a.tokens <= PUERTAS.tokens,
    segundos: a.segundos <= PUERTAS.segundos,
    terminada: a.todas_terminadas,
  };
  a.suficiente = Object.values(a.puertas).every(Boolean);
  return a;
}

// CLI: node evaluar.mjs verdad.json revision.json [más revisiones…]
if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("evaluar.mjs") && process.argv[3]) {
  const { readFile } = await import("node:fs/promises");
  const leer = async (p) => JSON.parse(await readFile(p, "utf8"));
  const verdad = await leer(process.argv[2]);
  const rs = [];
  for (const p of process.argv.slice(3)) rs.push(evaluar(await leer(p), verdad));
  console.log(JSON.stringify(rs.length > 1 ? { corridas: rs, peor: agregar(rs) } : rs[0], null, 2));
}
