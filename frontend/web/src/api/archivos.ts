import type {
  Alcance,
  Comparacion,
  DocumentoDetalle,
  Evento,
  NormaExtraccion,
  PlanoExtraccion,
  Proyecto,
  ProyectoDetalle,
  ResultadoBusqueda,
  ResultadoSubida,
  Trabajo,
  Version,
  ChoquesPlano,
} from "./archivos-tipos";
import { ApiError, apiFetch } from "./client";

/** Cliente del administrador de archivos. Contrato: docs/archivos/contrato.md. */
const BASE = "/archivos";

// Quién sube lo pone el servidor: worker.ts agrega X-Koji-Usuario con el correo de la sesión.
const get = <T>(path: string) => apiFetch<T>(`${BASE}${path}`);

const post = <T>(path: string, body?: unknown) =>
  apiFetch<T>(
    `${BASE}${path}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    },
  );

export const getProyectos = () => get<Proyecto[]>("/proyectos");
export const crearProyecto = (nombre: string, descripcion?: string) =>
  post<Proyecto>("/proyectos", { nombre, descripcion });
export const editarProyecto = (pid: string, cambios: { nombre?: string; descripcion?: string }) =>
  apiFetch<Proyecto>(`${BASE}/proyectos/${pid}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(cambios) });
export const borrarProyecto = (pid: string) => apiFetch<{ borrado: string }>(`${BASE}/proyectos/${pid}`, { method: "DELETE" });
export const getProyecto = (pid: string) => get<ProyectoDetalle>(`/proyectos/${pid}`);
export const getActividad = (pid: string) => get<Evento[]>(`/proyectos/${pid}/actividad`);
export const buscarNormas = (pid: string, q: string) =>
  get<ResultadoBusqueda[]>(`/proyectos/${pid}/normas/buscar?q=${encodeURIComponent(q)}`);
export const getDocumento = (did: string) => get<DocumentoDetalle>(`/documentos/${did}`);
export const getComparacion = (did: string, a: number, b: number) =>
  get<Comparacion>(`/documentos/${did}/comparar?a=${a}&b=${b}`);
export const getExtraccion = (vid: string) =>
  get<PlanoExtraccion | NormaExtraccion>(`/versiones/${vid}/extraccion`);
export const getChoques = (vid: string) => get<ChoquesPlano>(`/versiones/${vid}/choques`);
export const getCola = () => get<Trabajo[]>("/cola");
export const procesarCola = () => post<{ procesados: number }>("/cola/procesar");

export const urlDescarga = (vid: string) => `/api${BASE}/versiones/${vid}/descargar`;
/** `procesadoEn` evita que el navegador muestre la vista guardada de antes de reprocesar. */
export const urlVista = (vid: string, procesadoEn: string | null) =>
  `/api${BASE}/versiones/${vid}/vista.svg?p=${encodeURIComponent(procesadoEn ?? "")}`;
export const reprocesarVersion = (vid: string) => post<Version>(`/versiones/${vid}/reprocesar`);

export interface DatosSubida {
  archivo: File;
  nombre: string;
  alcance?: Alcance;
  mensaje?: string;
  version_base?: number | null;
}

/**
 * Sube un archivo. Usa XMLHttpRequest y no fetch porque fetch no informa
 * el avance de la subida.
 */
export function subirArchivo(
  pid: string,
  datos: DatosSubida,
  alAvanzar?: (fraccion: number) => void,
): Promise<ResultadoSubida> {
  const form = new FormData();
  form.append("archivo", datos.archivo);
  form.append("nombre", datos.nombre);
  if (datos.alcance) form.append("alcance", datos.alcance);
  if (datos.mensaje) form.append("mensaje", datos.mensaje);
  if (datos.version_base != null) form.append("version_base", String(datos.version_base));

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/api${BASE}/proyectos/${pid}/subidas`);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) alAvanzar?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve(xhr.response as ResultadoSubida);
      const error = (xhr.response as { error?: unknown } | null)?.error;
      reject(new ApiError(xhr.status, typeof error === "string" ? error : undefined));
    };
    xhr.onerror = () => reject(new ApiError(0, "No se pudo conectar con el servidor."));
    xhr.send(form);
  });
}
