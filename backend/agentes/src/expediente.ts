// Lo que lee cada agente: el plano y las normas del proyecto, vía koji-ai-files (service binding
// FILES, rutas de docs/archivos/contrato.md). A cada especialista le llega lo de su disciplina.
import { DEF_ROL, LIMITES } from "./config";
import type { PlanoExtraccion, ResultadoBusqueda, Rol } from "./tipos";

const BASE = "https://files/api/archivos";

async function leer<T>(files: Fetcher, ruta: string): Promise<T> {
  const r = await files.fetch(`${BASE}${ruta}`);
  if (!r.ok) {
    const cuerpo = (await r.json().catch(() => null)) as { error?: string } | null;
    throw new Error(cuerpo?.error ?? `koji-ai-files respondió ${r.status} en ${ruta}`);
  }
  return r.json() as Promise<T>;
}

export interface VersionPlano {
  id: string;
  archivo: string;
  estado: string;
  documento_id: string;
  numero: number;
}

export const leerVersion = (files: Fetcher, vid: string) => leer<VersionPlano>(files, `/versiones/${vid}`);
export const leerControlCAD = (files: Fetcher, vid: string) => leer<import("../../../frontend/web/src/api/archivos-tipos").ChoquesPlano>(files, `/versiones/${vid}/choques`);
export const leerExtraccion = (files: Fetcher, vid: string) => leer<PlanoExtraccion>(files, `/versiones/${vid}/extraccion`);
export const leerProyecto = (files: Fetcher, pid: string) =>
  leer<{ id: string; nombre: string; descripcion: string; documentos: { id: string; tipo: string; nombre: string; ultima_version?:VersionPlano|null }[] }>(files, `/proyectos/${pid}`);
const buscar = (files: Fetcher, pid: string, q: string) =>
  leer<ResultadoBusqueda[]>(files, `/proyectos/${pid}/normas/buscar?q=${encodeURIComponent(q)}`);

/** Factor de unidades de dibujo a metros (mismas unidades que informa koji-ai-files). */
export function aMetros(unidades: string): number | null {
  return ({ mm: 0.001, cm: 0.01, dm: 0.1, m: 1, km: 1000, pulgadas: 0.0254, pies: 0.3048 } as Record<string, number>)[unidades] ?? null;
}

const recortar = (s: string, n: number) => (s.length > n ? s.slice(0, n) + "\n… (recortado)" : s);

/** Capas que son de la disciplina: según la lectura de la IA si existe; si no, por el nombre. */
export function capasDeRol(x: PlanoExtraccion, rol: Rol): Set<string> {
  const ia = x.ia?.capas.filter((c) => c.disciplina === rol).map((c) => c.capa) ?? [];
  if (ia.length) return new Set([...ia, ...x.capas.map(c => c.nombre).filter(n => /nivel|cota/i.test(n) || (rol === "sanitario" && /isom[eé]tric|alcantar/i.test(n)))]);
  return new Set(x.capas.map((c) => c.nombre).filter((n) => DEF_ROL[rol].capas.test(n)));
}

/** Plano en Markdown para un especialista: resumen general, recintos y lo de sus capas. */
export function planoParaRol(x: PlanoExtraccion, rol: Rol, limite: number = LIMITES.max_plano_md): string {
  const f = aMetros(x.unidades);
  const l: string[] = [recortar(x.resumen_md.trim(), 2800)];

  if (x.ia) {
    l.push("", "## Lectura del plano por IA (preprocesamiento)", x.ia.resumen);
    if (x.ia.recintos.length) l.push("", "Usos de recintos: " + x.ia.recintos.map((r) => `${r.etiqueta} (${r.uso})`).join("; "));
    if (x.ia.alertas.length) l.push("", "Alertas:", ...x.ia.alertas.map((a) => `- ${a}`));
  }

  if (x.recintos.length) {
    l.push("", "## Recintos (etiqueta, área, centro x,y)");
    for (const r of [...x.recintos].sort((a, b) => b.area - a.area).slice(0, 40)) {
      const area = f ? `${(r.area * f * f).toFixed(2)} m²` : `${r.area.toFixed(0)} u²`;
      l.push(`- ${r.etiqueta ?? "(sin etiqueta)"}: ${area}, centro ${r.centro[0].toFixed(0)},${r.centro[1].toFixed(0)}, capa ${r.capa}`);
    }
  }

  const espacioGeneral = Math.floor(limite * 0.4);
  const general = recortar(l.join("\n"), espacioGeneral);
  l.length = 0;
  const capas = capasDeRol(x, rol);
  const datos = buscarTextos(x, capas);
  if (datos.length) l.push("## Evidencia técnica y textos de la disciplina", recortar(datos.join("\n"), Math.floor(limite * 0.49)));
  l.push("", `## Capas de tu disciplina (${capas.size})`);
  if (!capas.size) {
    l.push("No se identificaron capas de tu disciplina en este plano. Revisa con lo que hay y dilo si falta información.");
  } else {
    l.push([...capas].join(", "));
    const bloques = x.bloques.filter((b) => b.ejemplos.some((e) => capas.has(e.capa))).slice(0, 30);
    if (bloques.length) l.push("", "Bloques (símbolos) en esas capas:", ...bloques.map((b) => `- ${b.nombre}: ${b.cantidad}`));
  }
  return recortar(l.join("\n"), limite - espacioGeneral - 40) + "\n" + general;
}

/** Plano que recibe un rol en una revisión. Con dos planos: la evidencia de coordinación y cada plano recortado. */
export function planoDeRevision(planos: { nombre: string; x: PlanoExtraccion }[], evidencia: string, rol: Rol): string {
  if (!evidencia) return planoParaRol(planos[0].x, rol);
  // La evidencia va completa; los resúmenes de plano se reparten lo que queda de max_plano_md.
  const resto = Math.floor((LIMITES.max_plano_md - evidencia.length) / planos.length) - 250;
  const resumen = Math.min(LIMITES.max_resumen_plano, Math.max(LIMITES.min_resumen_plano, resto));
  return [evidencia, ...planos.map((p) => "# " + p.nombre.slice(0, 100) + "\n" + planoParaRol(p.x, rol, resumen))].join("\n");
}

/**
 * Fragmentos de normas para un rol: una búsqueda por palabra (FTS de koji-ai-files), tomando
 * por turnos de cada búsqueda para que no gane una sola palabra. Devuelve Markdown y fuentes.
 */
export async function normasParaRol(files: Fetcher, pid: string, rol: Rol): Promise<{ md: string; fuentes: string[] }> {
  const listas = await Promise.all(DEF_ROL[rol].normas.map((q) => buscar(files, pid, q).catch(() => [] as ResultadoBusqueda[])));
  const vistos = new Set<string>();
  const elegidos: ResultadoBusqueda[] = [];
  for (let i = 0; elegidos.length < LIMITES.max_fragmentos && listas.some((x) => x.length > i); i++) {
    for (const lista of listas) {
      const r = lista[i];
      if (!r) continue;
      const clave = `${r.documento.id}|${r.fragmento.titulo}|${r.fragmento.texto.slice(0, 60)}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      elegidos.push(r);
      if (elegidos.length >= LIMITES.max_fragmentos) break;
    }
  }
  if (!elegidos.length) return { md: "(El proyecto no tiene normas cargadas que traten tu disciplina.)", fuentes: [] };
  const md = elegidos
    .map((r) => {
      const pag = r.fragmento.pagina ? `, p. ${r.fragmento.pagina}` : "";
      return `### ${r.documento.nombre} — ${r.fragmento.titulo ?? "fragmento"}${pag}\n${recortar(r.fragmento.texto.trim(), LIMITES.max_fragmento)}`;
    })
    .join("\n\n");
  return { md, fuentes: [...new Set(elegidos.map((r) => r.documento.nombre))] };
}

/** Busca también en capas genéricas. Una nota repetida no desplaza otras cotas. */
export function buscarTextos(x: PlanoExtraccion, capas: Set<string>) {
  const unicos = new Map<string, { prioridad: number; linea: string }>();
  for (const t of x.textos) {
    const s = t.texto.trim().replace(/\s+/g, " ");
    const propia = capas.has(t.capa);
    const prioridad = /piso.*[±+-]\s*\d|\b[il]\s*=\s*\d/i.test(s) ? 4
      : /NPT|[±+]\s*\d+[.,]\d|[Øø]|PVC|\d+\s*mm\b/i.test(s) ? 2 : 0;
    if (!s || (!propia && !prioridad)) continue;
    const clave = t.capa + "|" + s;
    if (!unicos.has(clave)) unicos.set(clave, {
      prioridad: prioridad + Number(propia),
      linea: '- "' + s.slice(0, 220) + '" (' + t.capa + ', ' + t.x.toFixed(2) + ',' + t.y.toFixed(2) + ')',
    });
  }
  return [...unicos.values()].sort((a,b) => b.prioridad - a.prioridad).map(t => t.linea);
}
