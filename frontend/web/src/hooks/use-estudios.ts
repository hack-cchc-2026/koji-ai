import useSWR from "swr";

import { getEstudio, getEstudios } from "@/api/estudios";

/** Mientras el agente trabaja, se consulta seguido para ver la bitácora en vivo. */
export const useEstudios = () =>
  useSWR("estudios", getEstudios, { refreshInterval: (d) => (d?.some((e) => e.estado === "en_curso") ? 5000 : 0) });

export const useEstudio = (eid: string) =>
  useSWR(["estudio", eid], () => getEstudio(eid), { refreshInterval: (d) => (!d || d.estado === "en_curso" ? 2000 : 0) });
