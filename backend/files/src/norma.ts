// Lee una norma (PDF, Word, HTML, texto o Markdown) y la deja como Markdown cortado en fragmentos.
import mammoth from "mammoth/mammoth.browser.js";
import { extractText, getDocumentProxy } from "unpdf";
import { cortarEnFragmentos } from "./fragmentos";
import { htmlAMarkdown } from "./html";
import type { Alcance, NormaExtraccion } from "./tipos";
import { ErrorDeContenido } from "./errores";

export interface NormaLeida {
  extraccion: NormaExtraccion;
  paginas: number | null;
  titulo: string | null;
}

/** Quita los escapes que agrega mammoth (`4\.1\.2`, `A630\-420H`). */
export function quitarEscapesMarkdown(s: string): string {
  return s.replace(/\\([\\`*_{}[\]()#+\-.!>|~])/g, "$1");
}

/** Primer título o primera línea con texto, como título del documento. */
export function tituloDeNorma(md: string): string | null {
  const linea = md.split("\n").map((l) => l.replace(/^#{1,6}\s+/, "").replace(/\*\*|__/g, "").trim()).find(Boolean);
  if (!linea) return null;
  return linea.length > 120 ? linea.slice(0, 117) + "…" : linea;
}

export async function leerNorma(bytes: Uint8Array, extension: string, alcance: Alcance): Promise<NormaLeida> {
  const advertencias: string[] = [];
  let markdown: string;
  let metodo: NormaExtraccion["metodo"];
  let paginas: number | null = null;
  let inicioPaginas: number[] | null = null;

  if (extension === "pdf") {
    metodo = "unpdf";
    let textos: string[];
    try {
      const pdf = await getDocumentProxy(bytes);
      const r = await extractText(pdf, { mergePages: false });
      paginas = r.totalPages;
      textos = r.text;
    } catch (e) {
      throw new ErrorDeContenido(`No se pudo leer el PDF: ${(e as Error).message}`);
    }
    inicioPaginas = [];
    markdown = "";
    for (const t of textos) {
      inicioPaginas.push(markdown.length);
      markdown += t.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n\n";
    }
    if (markdown.replace(/\s/g, "").length < 50 * Math.max(1, paginas)) {
      advertencias.push("El PDF casi no tiene texto (¿es un escaneo?). No se aplica OCR.");
    }
  } else if (extension === "docx") {
    metodo = "mammoth";
    try {
      const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const r = await mammoth.convertToMarkdown({ arrayBuffer: buffer });
      markdown = quitarEscapesMarkdown(r.value);
      if (r.messages.length) advertencias.push(...r.messages.slice(0, 5).map((m) => `Word: ${m.message}`));
    } catch (e) {
      throw new ErrorDeContenido(`No se pudo leer el Word: ${(e as Error).message}`);
    }
  } else if (extension === "html" || extension === "htm") {
    metodo = "html";
    markdown = htmlAMarkdown(new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, ""));
  } else {
    metodo = "texto";
    markdown = new TextDecoder("utf-8").decode(bytes).replace(/^﻿/, "");
  }

  markdown = markdown.replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
  const fragmentos = cortarEnFragmentos(markdown, inicioPaginas);
  if (!fragmentos.length) advertencias.push("El documento no tiene texto.");
  else if (fragmentos.every((f) => f.titulo === null)) {
    advertencias.push("No se encontraron artículos ni títulos; se cortó en trozos de ~1.500 caracteres.");
  }

  return {
    extraccion: { tipo: "norma", alcance, markdown, fragmentos, metodo, advertencias },
    paginas,
    titulo: tituloDeNorma(markdown),
  };
}
