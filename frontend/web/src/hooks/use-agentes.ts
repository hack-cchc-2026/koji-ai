import useSWR from "swr";

import { enCurso, getContextos, getRevision, getRevisiones } from "@/api/agentes";

/** Mientras la revisión corre, se consulta seguido para ver a los agentes conversar. */
const INTERVALO = 1500;

export const useContextos = (pid: string) => useSWR(["agentes/contextos", pid], () => getContextos(pid));

export const useRevisiones = (pid: string) =>
  useSWR(["agentes/revisiones", pid], () => getRevisiones(pid), {
    refreshInterval: (d) => (d?.some((r) => enCurso(r.estado)) ? 3000 : 0),
  });

export const useRevision = (rid: string) =>
  useSWR(["agentes/revision", rid], () => getRevision(rid), {
    refreshInterval: (d) => (!d || enCurso(d.estado) ? INTERVALO : 0),
  });
