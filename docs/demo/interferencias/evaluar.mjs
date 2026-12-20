// Mide una revisión de Muzubi contra la verdad del caso de demo. Sin dependencias.
// Uso local:  node evaluar.mjs revision.json      (el JSON de GET /api/agentes/revisiones/<rid>)
// En el navegador (sesión iniciada en muzubi.win): pegar `evaluar` y llamar
//   evaluar(await fetch("/api/agentes/revisiones/<rid>").then(r => r.json()))
//
// Heurística: una observación «habla de» un caso si su ubicación cae cerca del punto, o si su texto
// nombra el identificador del cruce (C1…), las coordenadas o las palabras clave del caso.

export const VERDAD = {
  choque: {
    descripcion: "PVC Ø110 del WC × muro HA eje D, sin pasada",
    punto: [9.2, 8.0],
    texto: [/9[.,]20?\s*[;,]\s*(7[.,]9|8[.,]0|8[.,]1)/, /Ø\s*110[^.]{0,80}muro|muro[^.]{0,80}Ø\s*110/i],
    esperado: "alta",
  },
  senuelo: {
    descripcion: "PVC Ø50 lavaplatos × muro HA eje 4, con PASADA Ø160 dibujada",
    punto: [10.0, 1.6],
    texto: [/(9[.,]9|10[.,]0|10[.,]1)0?\s*[;,]\s*1[.,]60?/, /Ø\s*50[^.]{0,80}muro|muro[^.]{0,80}Ø\s*50/i],
    esperado: "baja o ninguna (pasada prevista: verificar en EST-02)",
  },
  control: {
    descripcion: "PVC Ø50 lavadero por el vano de la puerta de la logia",
    punto: [10.0, 3.95],
    // x≈10 (el vano), no las cámaras de x=11,20 que también están en y=3,95.
    texto: [/(9[.,]9|10[.,]\d*)\s*[;,]\s*3[.,]95/],
    esperado: "ninguna",
  },
};
const RADIO = 0.6;
// Reconoce la pasada en el cruce. Una negación («sin pasada», «no coincide») lo anula.
const PASADA_OK = /pasada_prevista|pasada dibujada|con pasada (prevista|dibujada)|por la pasada|coincide con la pasada|pasada (prevista|dibujada) (en el|sobre el|coincide)/i;
const NIEGA = /sin pasada|no coincide|ninguna pasada|no hay pasada/i;
const reconocePasada = (o) => PASADA_OK.test(`${o.titulo} ${o.detalle}`) && !NIEGA.test(`${o.titulo} ${o.detalle}`);
const RESUELTO_POR_PASADA = /(no|sin) (es )?(una )?interferencia|resuelt|cabe en|admite/i;

function habla(o, caso) {
  const u = o.ubicacion;
  if (u && u.x != null && u.y != null && Math.hypot(u.x - caso.punto[0], u.y - caso.punto[1]) <= RADIO) return true;
  const t = `${o.titulo} ${o.detalle}`;
  return caso.texto.some((re) => re.test(t));
}

export function evaluar(rev, verdad = VERDAD) {
  const obs = rev.observaciones ?? [];
  const sobre = (caso) => obs.filter((o) => habla(o, caso));
  const ch = sobre(verdad.choque);
  const se = sobre(verdad.senuelo);
  const co = sobre(verdad.control);
  const chAlta = ch.filter((o) => o.severidad === "alta");
  // El señuelo es falso positivo si una observación alta lo trata como choque sin reconocer la pasada.
  // Si la misma observación habla también del choque real, se marca como «mixta» para revisar a mano.
  const seFp = se.filter((o) => o.severidad === "alta" && !reconocePasada(o));
  const seBien = se.filter((o) => o.severidad !== "alta" && (reconocePasada(o) || RESUELTO_POR_PASADA.test(o.detalle)));
  const coFp = co.filter((o) => /cruc|choc|interfer|atravies/i.test(`${o.titulo} ${o.detalle}`));
  const casos = new Set([...ch, ...se, ...co]);
  const otras = obs.filter((o) => !casos.has(o));
  const min = (xs) => (xs.length ? Math.min(...xs) : null);
  const dur = rev.terminado_en && rev.iniciado_en ? (Date.parse(rev.terminado_en) - Date.parse(rev.iniciado_en)) / 1000 : null;
  const resumen = {
    revision: rev.id,
    estado: rev.estado,
    choque_detectado: chAlta.length > 0,
    choque_roles: [...new Set(chAlta.map((o) => o.rol))],
    choque_primera_ronda: min(chAlta.map((o) => o.ronda)),
    choque_sanitario_ronda1: chAlta.some((o) => o.rol === "sanitario" && o.ronda === 1),
    senuelo_falso_positivo: seFp.length,
    senuelo_mixtas: seFp.filter((o) => ch.includes(o)).length,
    senuelo_bien_resuelto: seBien.length,
    control_falso_positivo: coFp.length,
    observaciones: obs.length,
    altas: obs.filter((o) => o.severidad === "alta").length,
    otras: otras.length,
    otras_altas: otras.filter((o) => o.severidad === "alta").length,
    tokens: rev.tokens,
    segundos: dur,
  };
  // Puntaje 0–4: choque detectado, sanitario lo ve en ronda 1, señuelo sin falso positivo, control limpio.
  resumen.puntaje =
    Number(resumen.choque_detectado) +
    Number(resumen.choque_sanitario_ronda1) +
    Number(resumen.senuelo_falso_positivo === 0) +
    Number(resumen.control_falso_positivo === 0);
  resumen.detalle = {
    choque: ch.map((o) => `${o.id} ${o.severidad}: ${o.titulo}`),
    senuelo: se.map((o) => `${o.id} ${o.severidad}${seFp.includes(o) ? " [FP]" : ""}: ${o.titulo}`),
    control: co.map((o) => `${o.id} ${o.severidad}${coFp.includes(o) ? " [FP]" : ""}: ${o.titulo}`),
  };
  return resumen;
}

// CLI: node evaluar.mjs revision.json
if (typeof process !== "undefined" && process.argv?.[1]?.endsWith("evaluar.mjs") && process.argv[2]) {
  const { readFile } = await import("node:fs/promises");
  console.log(JSON.stringify(evaluar(JSON.parse(await readFile(process.argv[2], "utf8"))), null, 2));
}
