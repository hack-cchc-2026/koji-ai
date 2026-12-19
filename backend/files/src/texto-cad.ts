// Limpieza de textos de AutoCAD: códigos de formato de MTEXT y códigos %% de TEXT.

// Códigos con argumento que termina en ";": fuente, altura, ancho, ángulo, color, alineación...
const CON_ARGUMENTO = new Set(["f", "F", "H", "W", "Q", "T", "A", "C", "c", "p"]);
// Interruptores sin argumento: subrayado, sobrerrayado, tachado.
const INTERRUPTORES = new Set(["L", "l", "O", "o", "K", "k"]);

/** Convierte un MTEXT con códigos (`\P`, `{\fArial|b0;...}`, `\A1;`, `\S1^2;`) en texto plano. */
export function limpiarMtext(s: string): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "{" || ch === "}") continue;
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const n = s[i + 1];
    if (n === undefined) break;
    if (n === "P" || n === "X") {
      out += "\n";
      i++;
    } else if (n === "~") {
      out += " ";
      i++;
    } else if (n === "\\" || n === "{" || n === "}") {
      out += n;
      i++;
    } else if (INTERRUPTORES.has(n)) {
      i++;
    } else if (n === "S") {
      // Apilado: \S1^2; o \S1#2; o \S1/2; → 1/2
      const fin = s.indexOf(";", i);
      const cuerpo = s.slice(i + 2, fin < 0 ? s.length : fin);
      out += cuerpo.replace(/\s*[\^#/]\s*/, "/");
      i = fin < 0 ? s.length : fin;
    } else if (n === "U" && s[i + 2] === "+" && /^[0-9a-fA-F]{4}$/.test(s.slice(i + 3, i + 7))) {
      out += String.fromCharCode(parseInt(s.slice(i + 3, i + 7), 16));
      i += 6;
    } else if (CON_ARGUMENTO.has(n)) {
      const fin = s.indexOf(";", i);
      i = fin < 0 ? s.length : fin;
    } else {
      out += n;
      i++;
    }
  }
  return limpiarTexto(out);
}

/** Códigos %% de TEXT (diámetro, grados, más/menos) y espacios sobrantes. */
export function limpiarTexto(s: string): string {
  return s
    .replace(/%%[cC]/g, "Ø")
    .replace(/%%[dD]/g, "°")
    .replace(/%%[pP]/g, "±")
    .replace(/%%[uUoOkK]/g, "")
    .replace(/%%%/g, "%")
    .replace(/%%(\d{3})/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
