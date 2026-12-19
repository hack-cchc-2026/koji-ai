import type { Aplicacion, Estudio, EstudioDetalle } from "./estudios-tipos";
import { apiFetch } from "./client";

/** Estudios de proyectos de empresa: los escribe el agente por el MCP y los sirve koji-ai-agentes. */
export const getEstudios = () => apiFetch<Estudio[]>("/agentes/estudios");
export const getEstudio = (eid: string) => apiFetch<EstudioDetalle>(`/agentes/estudios/${eid}`);

/** Una persona aprueba criterios del estudio para los agentes de un proyecto. Única vía: el MCP no puede. */
export const aplicarEstudio = (eid: string, proyecto: string, criterios: string[]) =>
  apiFetch<{ aplicacion: Aplicacion; sin_agente: string[] }>(`/agentes/estudios/${eid}/aplicaciones`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ proyecto, criterios }),
  });
