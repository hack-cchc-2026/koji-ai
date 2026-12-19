import type { Estudio, EstudioDetalle } from "./estudios-tipos";
import { apiFetch } from "./client";

/** Estudios de proyectos de empresa: los escribe el agente por el MCP y los sirve koji-ai-agentes. */
export const getEstudios = () => apiFetch<Estudio[]>("/agentes/estudios");
export const getEstudio = (eid: string) => apiFetch<EstudioDetalle>(`/agentes/estudios/${eid}`);
