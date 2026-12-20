/**
 * El contexto de un especialista es markdown (lo que lee el agente). Para la "Ficha" se lee ese
 * mismo markdown y se ordena como la ficha de una persona: qué revisa, criterios de la empresa,
 * normas que cita y cómo trabaja. Sin librería: solo #, ##, ###, listas (con un nivel de
 * anidación), párrafos, **negritas** y `código`.
 */

export interface ItemLista { texto: string; hijos: string[] }
export type Bloque =
  | { tipo: "parrafo"; texto: string }
  | { tipo: "lista"; ordenada: boolean; items: ItemLista[] }
  | { tipo: "subtitulo"; texto: string };
export interface SeccionMd { titulo: string; bloques: Bloque[] }
export interface Documento { titulo: string | null; intro: Bloque[]; secciones: SeccionMd[] }

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;

/** Lee el markdown en bloques. Lo que no reconoce lo trata como párrafo, nunca lo pierde. */
export function leerMarkdown(md: string): Documento {
  const doc: Documento = { titulo: null, intro: [], secciones: [] };
  let destino = doc.intro;
  let parrafo: string[] = [];
  let lista: Extract<Bloque, { tipo: "lista" }> | null = null;

  const cerrar = () => {
    if (parrafo.length) destino.push({ tipo: "parrafo", texto: parrafo.join(" ") });
    parrafo = [];
    lista = null;
  };

  for (const crudo of md.replace(/<!--[\s\S]*?-->/g, "").split(/\r?\n/)) {
    const linea = crudo.trimEnd();
    const h = /^(#{1,6})\s+(.*)$/.exec(linea.trim());
    if (h) {
      cerrar();
      const nivel = h[1].length;
      const texto = h[2].replace(/\s*#+$/, "").trim();
      if (nivel === 1 && doc.titulo === null && doc.secciones.length === 0) doc.titulo = texto;
      else if (nivel <= 2) {
        const s: SeccionMd = { titulo: texto, bloques: [] };
        doc.secciones.push(s);
        destino = s.bloques;
      } else destino.push({ tipo: "subtitulo", texto });
      continue;
    }
    if (!linea.trim()) {
      // Una línea en blanco corta el párrafo, pero no la lista: los items pueden ir separados.
      if (parrafo.length) cerrar();
      continue;
    }
    const it = ITEM.exec(linea);
    if (it) {
      if (parrafo.length) cerrar();
      const anidado = it[1].length >= 2;
      if (anidado && lista && lista.items.length) {
        lista.items[lista.items.length - 1].hijos.push(it[3].trim());
      } else {
        if (!lista) {
          lista = { tipo: "lista", ordenada: /\d/.test(it[2]), items: [] };
          destino.push(lista);
        }
        lista.items.push({ texto: it[3].trim(), hijos: [] });
      }
      continue;
    }
    // Continuación de un item (texto sangrado bajo un "- ").
    if (lista && /^\s{2,}\S/.test(linea) && !parrafo.length) {
      const ultimo = lista.items[lista.items.length - 1];
      ultimo.texto += ` ${linea.trim()}`;
      continue;
    }
    lista = null;
    parrafo.push(linea.trim());
  }
  cerrar();
  return doc;
}

/** Pedazos de una línea: texto, **negrita** o `código`. */
export type Pedazo = { tipo: "texto" | "negrita" | "codigo"; texto: string };

export function enLinea(texto: string): Pedazo[] {
  const out: Pedazo[] = [];
  const re = /\*\*(.+?)\*\*|__(.+?)__|`([^`]+)`/g;
  let i = 0;
  for (let m = re.exec(texto); m; m = re.exec(texto)) {
    if (m.index > i) out.push({ tipo: "texto", texto: texto.slice(i, m.index) });
    out.push(m[3] != null ? { tipo: "codigo", texto: m[3] } : { tipo: "negrita", texto: m[1] ?? m[2] });
    i = m.index + m[0].length;
  }
  if (i < texto.length) out.push({ tipo: "texto", texto: texto.slice(i) });
  return out;
}

/** Bloques de criterios aprobados desde un estudio (los escribe koji-ai-agentes, aplicaciones.ts). */
const BLOQUE_ESTUDIO = /<!-- estudio:([\w-]+) -->[\s\S]*?<!-- \/estudio:\1 -->/g;

export interface BloqueEstudio { id: string; texto: string; crudo: string }

/** Separa el texto propio del especialista de los bloques de estudios, que se conservan al guardar. */
export function separar(md: string): { propio: string; bloques: BloqueEstudio[] } {
  const bloques = [...md.matchAll(BLOQUE_ESTUDIO)].map((m) => ({ id: m[1], texto: m[0].replace(/<!--[^>]*-->/g, "").trim(), crudo: m[0] }));
  return { propio: md.replace(BLOQUE_ESTUDIO, "").trim(), bloques };
}

export type Apartado = "revisa" | "normas" | "trabaja";

/** A qué apartado de la ficha va cada sección del markdown, por su título. */
export function apartadoDe(titulo: string): Apartado {
  const t = titulo.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (/norma|reglament|oguc|nch|codigo|decreto|ley\b/.test(t)) return "normas";
  if (/proyecto|alcance|rol|quien eres|foco|que revisa|disciplina|especialidad$/.test(t) && !/coordina/.test(t)) return "revisa";
  return "trabaja";
}

export interface CriteriosEstudio { id: string; titulo: string; nota: string | null; grupos: { titulo: string | null; items: ItemLista[] }[] }

export interface Ficha {
  titulo: string | null;
  revisa: { intro: Bloque[]; secciones: SeccionMd[] };
  criterios: CriteriosEstudio[];
  normas: SeccionMd[];
  trabaja: SeccionMd[];
}

/** Los criterios de un bloque de estudio: título, la nota de quién aprobó y los items por grupo. */
function criteriosDe(b: BloqueEstudio): CriteriosEstudio {
  const d = leerMarkdown(b.texto);
  const s = d.secciones[0];
  const bloques = s?.bloques ?? d.intro;
  const grupos: CriteriosEstudio["grupos"] = [];
  let nota: string | null = null;
  let actual: CriteriosEstudio["grupos"][number] | null = null;
  for (const bl of bloques) {
    if (bl.tipo === "subtitulo") {
      actual = { titulo: bl.texto, items: [] };
      grupos.push(actual);
    } else if (bl.tipo === "lista") {
      if (!actual) {
        actual = { titulo: null, items: [] };
        grupos.push(actual);
      }
      actual.items.push(...bl.items);
    } else if (nota === null) nota = bl.texto;
  }
  return { id: b.id, titulo: s?.titulo ?? `Estudio ${b.id}`, nota, grupos: grupos.filter((g) => g.items.length) };
}

/** El markdown completo de un contexto, ordenado como ficha del especialista. */
export function fichaDesdeMarkdown(md: string): Ficha {
  const { propio, bloques } = separar(md);
  const doc = leerMarkdown(propio);
  const f: Ficha = { titulo: doc.titulo, revisa: { intro: doc.intro, secciones: [] }, criterios: bloques.map(criteriosDe), normas: [], trabaja: [] };
  for (const s of doc.secciones) {
    if (!s.bloques.length) continue;
    const a = apartadoDe(s.titulo);
    if (a === "revisa") f.revisa.secciones.push(s);
    else f[a].push(s);
  }
  return f;
}

/** Cuántos criterios de la empresa lee el especialista (items de primer nivel en los bloques de estudio). */
export const cuentaCriterios = (f: Ficha) => f.criterios.reduce((n, c) => n + c.grupos.reduce((m, g) => m + g.items.length, 0), 0);
