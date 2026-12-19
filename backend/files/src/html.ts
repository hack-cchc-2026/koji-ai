// Norma en HTML (p. ej. leychile.cl o una página guardada) → Markdown. Sin DOM ni dependencias:
// un Worker no tiene DOMParser, y para normas basta con títulos, párrafos, listas y tablas simples.

const ENTIDADES: Record<string, string> = {
  nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", ordm: "º", ordf: "ª", deg: "°", sect: "§",
  aacute: "á", eacute: "é", iacute: "í", oacute: "ó", uacute: "ú", Aacute: "Á", Eacute: "É", Iacute: "Í", Oacute: "Ó", Uacute: "Ú",
  ntilde: "ñ", Ntilde: "Ñ", uuml: "ü", Uuml: "Ü", iexcl: "¡", iquest: "¿", laquo: "«", raquo: "»", ndash: "–", mdash: "—",
  hellip: "…", sup2: "²", sup3: "³", middot: "·", times: "×", plusmn: "±", frac12: "½",
};

export function decodificarEntidades(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (todo, e: string) => {
    if (e[0] === "#") {
      const n = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : todo;
    }
    return ENTIDADES[e] ?? todo;
  });
}

export function htmlAMarkdown(html: string): string {
  let t = html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|head|noscript|svg|nav|footer)\b[\s\S]*?<\/\1\s*>/gi, "");
  const cuerpo = t.match(/<body\b[^>]*>([\s\S]*)<\/body\s*>/i);
  if (cuerpo) t = cuerpo[1];
  t = t
    .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_, n: string, c: string) => `\n\n${"#".repeat(Number(n))} ${c.replace(/<[^>]+>/g, "").trim()}\n\n`)
    .replace(/<li\b[^>]*>/gi, "\n- ")
    .replace(/<\/t[dh]\s*>/gi, " | ")
    .replace(/<\/tr\s*>/gi, "\n")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|ul|ol|table|blockquote|pre|header)\s*>/gi, "\n\n")
    .replace(/<(p|div|section|article|ul|ol|table|blockquote|pre)\b[^>]*>/gi, "\n\n")
    .replace(/<[^>]+>/g, "");
  return decodificarEntidades(t)
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ ?\| ?\n/g, "\n")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
