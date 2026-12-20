/**
 * Enlaces directos a una revisión: `?obs=<id>` deja una observación elegida y `?vista=plano|mesa|modelo`
 * elige qué va en grande. Funciones puras, para probarlas sin navegador.
 */

export type VistaGrande = "plano" | "mesa" | "modelo";

const VISTAS: readonly VistaGrande[] = ["plano", "mesa", "modelo"];

type Params = { get(nombre: string): string | null };

/**
 * Lee los parámetros del enlace. Un id que no existe o una vista que no se puede mostrar se ignoran:
 * el 3D solo vale si hay modelo, y el plano solo si hay plano.
 */
export function leerEnlace(
  params: Params | null | undefined,
  { ids, con3d, conPlano }: { ids: readonly string[]; con3d: boolean; conPlano: boolean },
): { obs: string | null; vista: VistaGrande | null } {
  const obs = params?.get("obs")?.trim() || null;
  const v = params?.get("vista")?.trim().toLowerCase() as VistaGrande | undefined;
  const vista = v && VISTAS.includes(v) && (v !== "modelo" || con3d) && (v !== "plano" || conPlano) ? v : null;
  return { obs: obs && ids.includes(obs) ? obs : null, vista };
}

/** La misma URL con `obs` puesto (o quitado con null), sin tocar los demás parámetros. */
export function conObs(busqueda: string, obs: string | null): string {
  const p = new URLSearchParams(busqueda);
  if (obs) p.set("obs", obs);
  else p.delete("obs");
  const s = p.toString();
  return s ? `?${s}` : "";
}
