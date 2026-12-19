// Validación del contenido subido y del nombre del archivo. Sin dependencias.

const empiezaCon = (b: Uint8Array, firma: number[]) => firma.every((x, i) => b[i] === x);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** Revisa que el contenido corresponda a la extensión. Devuelve un mensaje de error o null. */
export function validarContenido(ext: string, b: Uint8Array): string | null {
  switch (ext) {
    case "dwg":
      return empiezaCon(b, ascii("AC10")) ? null : "El archivo no parece un DWG (debe empezar con AC10).";
    case "pdf":
      return empiezaCon(b, ascii("%PDF-")) ? null : "El archivo no parece un PDF (debe empezar con %PDF-).";
    case "docx":
      return empiezaCon(b, [0x50, 0x4b, 0x03, 0x04]) ? null : "El archivo no parece un Word .docx (no es un ZIP).";
    case "dxf": {
      const cabeza = new TextDecoder().decode(b.subarray(0, 4096));
      if (cabeza.startsWith("AutoCAD Binary DXF")) return "El DXF binario no está soportado; guárdalo como DXF de texto.";
      return /SECTION/.test(cabeza) ? null : "El archivo no parece un DXF de texto (no tiene SECTION al inicio).";
    }
    default: {
      // .txt y .md: texto UTF-8.
      if (b.subarray(0, 8192).includes(0)) return "El archivo de texto contiene bytes binarios.";
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(b);
        return null;
      } catch {
        return "El archivo de texto debe estar en UTF-8.";
      }
    }
  }
}

/** Nombre de archivo sin carpetas ni caracteres de control, para la clave de R2. */
export function limpiarNombreArchivo(nombre: string): string {
  const base = nombre.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const limpio = base.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return limpio.slice(-200) || "archivo";
}
