import type { Rol } from "@/api/agentes-tipos";

/**
 * La conclusión en prosa del orquestador ("5 observaciones, 3 graves. Lo más urgente es la logia: …")
 * partida en líneas con rótulo, para leerla de un vistazo en un proyector. Reglas deterministas,
 * probadas en test/conclusion-estructurada.test.ts. Si ninguna regla de rótulo calza, devuelve null
 * y la conclusión se muestra como párrafo, igual que antes.
 */

export type LineaConclusion =
  | { tipo: "titular"; texto: string }
  | { tipo: "urgente"; tema: string; texto: string }
  | { tipo: "propuesta"; rol: Rol; texto: string }
  | { tipo: "ademas"; texto: string }
  | { tipo: "simple"; texto: string };

/** Abreviaturas tras las que un punto no cierra oración ("Art. 4", "N° 3"). */
const ABREVIATURAS = /(?:^|\s)(?:art|arts|núm|num|n|nº|n°|sr|sra|dr|ej|aprox|pág|fig|inc|cap)\.$/i;

/** Parte un párrafo en oraciones: punto, cierre de exclamación o pregunta seguido de mayúscula. */
export function oraciones(texto: string): string[] {
  const limpio = texto.replace(/\s+/g, " ").trim();
  if (!limpio) return [];
  const partes: string[] = [];
  let inicio = 0;
  const corte = /[.!?]\s+(?=[¿¡"«(]?[A-ZÁÉÍÓÚÑÜ])/g;
  for (let m = corte.exec(limpio); m; m = corte.exec(limpio)) {
    const fin = m.index + 1;
    if (ABREVIATURAS.test(limpio.slice(inicio, fin))) continue;
    partes.push(limpio.slice(inicio, fin).trim());
    inicio = m.index + m[0].length;
  }
  partes.push(limpio.slice(inicio).trim());
  return partes.filter(Boolean);
}

const mayuscula = (s: string) => s.charAt(0).toLocaleUpperCase("es") + s.slice(1);
const sinPunto = (s: string) => s.replace(/[.\s]+$/, "");
/** "la logia" → "Logia"; "el shaft norte" → "Shaft norte". */
const tema = (s: string) => mayuscula(s.trim().replace(/^(?:el|la|los|las|un|una)\s+/i, ""));

/** Nombres con que el orquestador escribe cada especialidad, y su rol. */
const ESPECIALIDADES: [RegExp, Rol][] = [
  [/\bel[eé]ctric[oa]s?\b|\bel[eé]ctrica\b/i, "electrico"],
  [/\bsanitari[oa]s?\b/i, "sanitario"],
  [/\bgas\b/i, "gas"],
  [/\barquitect(?:o|ura|ónic[oa])s?\b/i, "arquitecto"],
];

const VERBO_PROPUESTA = /\b(propone|proponen|sugiere|sugieren|recomienda|recomiendan)\b\s*(?:que\s+)?/i;

function rolDe(texto: string): Rol | null {
  let mejor: { rol: Rol; i: number } | null = null;
  for (const [re, rol] of ESPECIALIDADES) {
    const m = texto.match(re);
    if (m?.index != null && (!mejor || m.index < mejor.i)) mejor = { rol, i: m.index };
  }
  return mejor?.rol ?? null;
}

/** Clasifica una oración. `primera`: es la primera del resumen (la única que puede ser titular). */
export function clasificar(oracion: string, primera: boolean): LineaConclusion {
  const o = oracion.trim();
  if (primera && /\d+\s+observaci/i.test(o)) return { tipo: "titular", texto: sinPunto(o) };

  const urgente = o.match(/^(?:lo\s+m[aá]s\s+urgente|lo\s+urgente|la\s+prioridad|lo\s+primero)\s+es\s+(.+?)(?::\s*(.+))?$/i);
  if (urgente) {
    const [, t, detalle] = urgente;
    return { tipo: "urgente", tema: tema(sinPunto(t)), texto: detalle ? mayuscula(detalle.trim()) : "" };
  }

  const verbo = o.match(VERBO_PROPUESTA);
  if (verbo?.index != null) {
    const rol = rolDe(o);
    if (rol) {
      const sujeto = o.slice(0, verbo.index);
      // "Eléctrico propone bajarla por el hall": el sujeto es la especialidad y queda en el rótulo.
      const texto = rolDe(sujeto) === rol && sujeto.trim().split(/\s+/).length <= 3 ? o.slice(verbo.index + verbo[0].length) : o;
      return { tipo: "propuesta", rol, texto: mayuscula(texto.trim()) };
    }
  }

  const ademas = o.match(/^(?:además|también)\b[,:]?\s*(.*)$/i);
  if (ademas && ademas[1]) return { tipo: "ademas", texto: mayuscula(ademas[1].trim()) };

  return { tipo: "simple", texto: o };
}

/** Las líneas de la conclusión, o null si ninguna oración lleva rótulo (queda como párrafo). */
export function estructurarConclusion(texto: string): LineaConclusion[] | null {
  const lineas = oraciones(texto).map((o, i) => clasificar(o, i === 0));
  return lineas.some((l) => l.tipo === "urgente" || l.tipo === "propuesta" || l.tipo === "ademas") ? lineas : null;
}
