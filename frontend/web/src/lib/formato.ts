import type { TipoDocumento } from "@/api/archivos-tipos";

export function formatoBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

const rtf = new Intl.RelativeTimeFormat("es-CL", { numeric: "auto" });
const fechaLarga = new Intl.DateTimeFormat("es-CL", { dateStyle: "medium", timeStyle: "short" });

/** "hace 3 minutos", "ayer". Para más de una semana, la fecha. */
export function hace(iso: string, ahora = Date.now()): string {
  const s = Math.round((new Date(iso).getTime() - ahora) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return "recién";
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 7 * 86400) return rtf.format(Math.round(s / 86400), "day");
  return fechaLarga.format(new Date(iso));
}

export const fecha = (iso: string) => fechaLarga.format(new Date(iso));

export const numero = (n: number, decimales = 0) =>
  n.toLocaleString("es-CL", { maximumFractionDigits: decimales, minimumFractionDigits: decimales });

const EXTENSIONES: Record<string, TipoDocumento> = {
  dwg: "plano",
  dxf: "plano",
  pdf: "norma",
  docx: "norma",
  txt: "norma",
  md: "norma",
  html: "norma",
  htm: "norma",
};

export function extension(nombre: string): string {
  const i = nombre.lastIndexOf(".");
  return i < 0 ? "" : nombre.slice(i + 1).toLowerCase();
}

/** Mismo criterio que el backend: el tipo sale de la extensión. */
export const tipoPorExtension = (nombre: string): TipoDocumento | null =>
  EXTENSIONES[extension(nombre)] ?? null;

export function sinExtension(nombre: string): string {
  const i = nombre.lastIndexOf(".");
  return i <= 0 ? nombre : nombre.slice(0, i);
}

/** Los mismos de koji-ai-files (backend/files/src/subidas.ts). */
export const LIMITE_BYTES: Record<TipoDocumento, number> = {
  plano: 15 * 1024 * 1024,
  norma: 25 * 1024 * 1024,
};
