import type { Disciplina } from "@/api/archivos-tipos";

type Punto = [number, number];

/** El punto b llevado a la horizontal o la vertical de a, la que esté más cerca (el «orto» de AutoCAD). */
export function recto(a: Punto, b: Punto): Punto {
  return Math.abs(b[0] - a[0]) >= Math.abs(b[1] - a[1]) ? [b[0], a[1]] : [a[0], b[1]];
}

/** Sin lectura de IA, la disciplina de una capa se estima por su nombre. */
export function disciplinaPorNombre(capa: string): Disciplina {
  const n = capa.toLowerCase();
  if (/elec|ilum|enchuf|corrient|tabler|dato/.test(n)) return "electrico";
  if (/sanit|agua|alcant|desag|ap[-_ ]|ac[-_ ]|ll[-_ ]|wc/.test(n)) return "sanitario";
  // «gas» como palabra: «Vigas» no es gas
  if (/(^|[^a-z])gas([^a-z]|$)/.test(n)) return "gas";
  if (/est|ref|viga|muro|losa|pilar|fund|malla|hor|fierro|enfier/.test(n)) return "estructura";
  if (/arq|puert|vent|tabiq|mob|piso|cielo|elev|cort|plant|recint/.test(n)) return "arquitecto";
  return "otra";
}

/** El número de artículo de una cita de norma («Ordenanza v2, art. 4.1.2» → «4.1.2»), si lo trae. */
export function articuloCitado(norma: string): string | undefined {
  return norma.match(/art(?:[íi]culo)?\.?\s*([\d.]*\d)/i)?.[1];
}

/** Las etiquetas de fierros (Ø, @, L=) no son recintos. */
export const pareceFierro = (t: string | null) => !!t && /[Ø∅@]|L\s*=/.test(t);
