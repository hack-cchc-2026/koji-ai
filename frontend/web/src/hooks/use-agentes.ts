import useSWR from "swr";

import { enCurso, getContextos, getRevision, getRevisiones } from "@/api/agentes";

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
