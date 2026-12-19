// Corta el Markdown de una norma en fragmentos por artículo o por título, para indexarlos.
import type { Fragmento } from "./tipos";

// "Artículo 4.1.2", "ARTÍCULO 12", "Art. 5°", "**Artículo 3 bis.**", "## Artículo 7". Solo al
// inicio de línea y con mayúscula, para no confundirlo con una cita dentro de un párrafo.
const ARTICULO = /^\s*(?:#{1,6}\s+)?(?:\*\*|__)?\s*(?:ART[ÍI]CULO|Art[íi]culo|Art\.)\s*\d+(?:\.\d+)*/;
const TITULO_MD = /^\s*#{1,6}\s+\S/;

const TAMANO_TROZO = 1500;
const MAXIMO_FRAGMENTO = 4000;

/** Si la línea abre un fragmento, devuelve su título limpio; si no, null. */
export function tituloDeLinea(linea: string): string | null {
  if (!ARTICULO.test(linea) && !TITULO_MD.test(linea)) return null;
  const limpio = linea.replace(/^\s*#{1,6}\s+/, "").replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim();
  return limpio.length > 120 ? limpio.slice(0, 117) + "…" : limpio;
}

/**
 * Corta el texto. `inicioPaginas` son las posiciones (en caracteres) donde empieza cada
 * página, para anotar la página de cada fragmento; null si el formato no tiene páginas.
 */
export function cortarEnFragmentos(markdown: string, inicioPaginas: number[] | null = null): Fragmento[] {
  const lineas = markdown.split("\n");
  const secciones: { titulo: string | null; texto: string; inicio: number }[] = [];
  let actual = { titulo: null as string | null, lineas: [] as string[], inicio: 0 };
  let pos = 0;
  let hayTitulos = false;

  const cerrar = () => {
    const texto = actual.lineas.join("\n").trim();
    if (texto) secciones.push({ titulo: actual.titulo, texto, inicio: actual.inicio });
  };
  for (const linea of lineas) {
    const titulo = tituloDeLinea(linea);
    if (titulo !== null) {
      hayTitulos = true;
      cerrar();
      actual = { titulo, lineas: [], inicio: pos };
    }
    actual.lineas.push(linea);
    pos += linea.length + 1;
  }
  cerrar();

  // Sin títulos: trozos de ~1.500 caracteres. Con títulos: solo se parten las secciones enormes.
  const limite = hayTitulos ? MAXIMO_FRAGMENTO : TAMANO_TROZO;
  const fragmentos: Fragmento[] = [];
  for (const s of secciones) {
    let desplazamiento = 0;
    for (const trozo of partir(s.texto, limite)) {
      fragmentos.push({ orden: fragmentos.length, titulo: s.titulo, texto: trozo, pagina: pagina(s.inicio + desplazamiento, inicioPaginas) });
      desplazamiento += trozo.length;
    }
  }
  return fragmentos;
}

/** Parte un texto en trozos de hasta `limite` caracteres, prefiriendo cortar entre párrafos. */
export function partir(texto: string, limite: number): string[] {
  if (texto.length <= limite) return [texto];
  const trozos: string[] = [];
  let resto = texto;
  while (resto.length > limite) {
    let corte = resto.lastIndexOf("\n\n", limite);
    if (corte < limite / 2) corte = resto.lastIndexOf("\n", limite);
    if (corte < limite / 2) corte = resto.lastIndexOf(" ", limite);
    if (corte < limite / 2) corte = limite;
    trozos.push(resto.slice(0, corte).trim());
    resto = resto.slice(corte).trim();
  }
  if (resto) trozos.push(resto);
  return trozos.filter(Boolean);
}

function pagina(posicion: number, inicios: number[] | null): number | null {
  if (!inicios?.length) return null;
  let p = 0;
  while (p + 1 < inicios.length && inicios[p + 1] <= posicion) p++;
  return p + 1;
}

/**
 * Convierte lo que escribe el usuario en una consulta FTS5 segura: cada palabra entre comillas
 * (sin operadores), números como 4.1.2 como frase, y la última palabra como prefijo.
 */
export function consultaFts(q: string): string | null {
  const palabras = (q.match(/[\p{L}\p{N}]+(?:[.,][\p{L}\p{N}]+)*/gu) ?? []).slice(0, 12);
  if (!palabras.length) return null;
  return palabras.map((w, i) => `"${w}"${i === palabras.length - 1 ? "*" : ""}`).join(" ");
}
