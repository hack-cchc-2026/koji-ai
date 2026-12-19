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
  Usuario,
} from "./archivos-tipos";
import { ApiError, apiFetch } from "./client";
import { usuarioActual } from "@/lib/usuario-actual";

/** Cliente del administrador de archivos. Contrato: docs/archivos/contrato.md. */
const BASE = "/archivos";

function conUsuario(init?: RequestInit): RequestInit {
  const headers = new Headers(init?.headers);
  headers.set("X-Koji-Usuario", usuarioActual());
  return { ...init, headers };
}

const get = <T>(path: string) => apiFetch<T>(`${BASE}${path}`, conUsuario());

const post = <T>(path: string, body?: unknown) =>
  apiFetch<T>(
    `${BASE}${path}`,
    conUsuario({
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );

export const getUsuarios = () => get<Usuario[]>("/usuarios");
export const getProyectos = () => get<Proyecto[]>("/proyectos");
export const crearProyecto = (nombre: string, descripcion?: string) =>
  post<Proyecto>("/proyectos", { nombre, descripcion });
export const getProyecto = (pid: string) => get<ProyectoDetalle>(`/proyectos/${pid}`);
export const getActividad = (pid: string) => get<Evento[]>(`/proyectos/${pid}/actividad`);
export const buscarNormas = (pid: string, q: string) =>
  get<ResultadoBusqueda[]>(`/proyectos/${pid}/normas/buscar?q=${encodeURIComponent(q)}`);
export const getDocumento = (did: string) => get<DocumentoDetalle>(`/documentos/${did}`);
export const getComparacion = (did: string, a: number, b: number) =>
  get<Comparacion>(`/documentos/${did}/comparar?a=${a}&b=${b}`);
export const getExtraccion = (vid: string) =>
  get<PlanoExtraccion | NormaExtraccion>(`/versiones/${vid}/extraccion`);
export const getCola = () => get<Trabajo[]>("/cola");
export const procesarCola = () => post<{ procesados: number }>("/cola/procesar");

export const urlDescarga = (vid: string) => `/api${BASE}/versiones/${vid}/descargar`;
export const urlVista = (vid: string) => `/api${BASE}/versiones/${vid}/vista.svg`;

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
    xhr.setRequestHeader("X-Koji-Usuario", usuarioActual());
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
