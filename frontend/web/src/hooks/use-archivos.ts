import useSWR from "swr";

import {
  buscarNormas,
  getActividad,
  getCola,
  getComparacion,
  getDocumento,
  getExtraccion, getChoques,
  getProyecto,
  getProyectos,
} from "@/api/archivos";
import type { EstadoVersion, Version } from "@/api/archivos-tipos";

/** Mientras alguna versión visible esté en cola o procesando, se consulta cada 2 s. */
const INTERVALO = 2000;
const pendiente = (e: EstadoVersion) => e === "en_cola" || e === "procesando";
const alguna = (versiones: Version[] | undefined) =>
  versiones?.some((v) => pendiente(v.estado)) ?? false;

export const useProyectos = () => useSWR("archivos/proyectos", getProyectos);

export function useProyecto(pid: string) {
  const swr = useSWR(["archivos/proyecto", pid], () => getProyecto(pid), {
    refreshInterval: (d) => (alguna(d?.documentos.map((doc) => doc.ultima_version)) ? INTERVALO : 0),
  });
  const ocupado = alguna(swr.data?.documentos.map((doc) => doc.ultima_version));
  return { ...swr, ocupado };
}

export const useActividad = (pid: string, ocupado: boolean) =>
  useSWR(["archivos/actividad", pid], () => getActividad(pid), {
    refreshInterval: ocupado ? INTERVALO : 0,
  });

export const useCola = (ocupado: boolean) =>
  useSWR("archivos/cola", getCola, { refreshInterval: ocupado ? INTERVALO : 0 });

export const useBusquedaNormas = (pid: string, q: string) =>
  useSWR(q.trim().length >= 2 ? ["archivos/buscar", pid, q.trim()] : null, () =>
    buscarNormas(pid, q.trim()),
  { keepPreviousData: true });

export const useDocumento = (did: string) =>
  useSWR(["archivos/documento", did], () => getDocumento(did), {
    refreshInterval: (d) => (alguna(d?.versiones) ? INTERVALO : 0),
  });

/**
 * La extracción no cambia mientras no se reprocese: solo se pide cuando la versión está lista, y
 * `procesadoEn` va en la clave para que una versión reprocesada se vuelva a pedir.
 */
export const useExtraccion = (vid: string | null, procesadoEn: string | null) =>
  useSWR(vid ? ["archivos/extraccion", vid, procesadoEn] : null, () => getExtraccion(vid!), {
    revalidateOnFocus: false,
    revalidateIfStale: false,
  });

/** Choques de un plano listo. Se calculan en el servidor la primera vez (puede tardar unos segundos). */
export const useChoques = (vid: string | null, procesadoEn: string | null) =>
  useSWR(vid ? ["archivos/choques", vid, procesadoEn] : null, () => getChoques(vid!), {
    revalidateOnFocus: false,
    revalidateIfStale: false,
  });

export const useComparacion = (did: string, a: number | null, b: number | null) =>
  useSWR(
    a != null && b != null && a !== b ? ["archivos/comparar", did, a, b] : null,
    () => getComparacion(did, a!, b!),
    { revalidateOnFocus: false },
  );
