import useSWR from "swr";

import { enCurso, getContextos, getDecisiones, getRevision, getRevisiones } from "@/api/agentes";

/** Mientras la revisión corre, se consulta seguido para ver a los agentes conversar. */
const INTERVALO = 1500;

export const useContextos = (pid: string | null) => useSWR(pid ? ["agentes/contextos", pid] : null, () => getContextos(pid!));

export const useRevisiones = (pid: string) =>
  useSWR(["agentes/revisiones", pid], () => getRevisiones(pid), {
    refreshInterval: (d) => (d?.some((r) => enCurso(r.estado)) ? 3000 : 0),
  });

/** Con `null` no consulta (p. ej. la revisión de ejemplo, que no vive en el servidor). */
export const useRevision = (rid: string | null) =>
  useSWR(rid ? ["agentes/revision", rid] : null, () => getRevision(rid!), {
    refreshInterval: (d) => (!d || enCurso(d.estado) ? INTERVALO : 0),
  });

/** Clave SWR de las decisiones de una revisión: quien registra una la revalida con `mutate(claveDecisiones(rid))`. */
export const claveDecisiones = (rid: string) => ["agentes/decisiones", rid] as const;

/** Decisiones vigentes de la revisión (autor, fecha, motivo, quién cede). Con `null` no consulta. */
export const useDecisiones = (rid: string | null) => useSWR(rid ? claveDecisiones(rid) : null, () => getDecisiones(rid!));
