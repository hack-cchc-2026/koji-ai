// Aplicar a los agentes revisores los criterios de un estudio de proyectos (MCP: rutina
// estudiar_proyectos). Es la única vía por la que el conocimiento de la empresa entra al contexto de
// los agentes, y siempre la aprueba una persona desde la web (/estudios/<id>): el MCP no tiene
// binding a este Worker. Cada aplicación queda registrada (tabla aplicaciones_estudio, migración 0007).
//
// En el contexto .md de cada rol, los criterios van en un bloque marcado por estudio
// (<!-- estudio:<id> --> ... <!-- /estudio:<id> -->): aplicar de nuevo el mismo estudio lo reemplaza,
// y regenerar el contexto desde las normas lo conserva. No pasa por el LLM: lo que se aprueba es lo
// que queda.
import type { Caso, Criterio, EstudioDetalle } from "../../mcp/src/estudios";
import { DEF_ROL, LIMITES, ROLES } from "./config";
import { DISCIPLINA_DE_ROL } from "./decisiones";
import type { Contexto, Rol } from "./tipos";

/** Un criterio del resultado del estudio, con la clave con que se aprueba ("sanitaria/0", "coordinador/1"). */
export interface CriterioAplicable extends Criterio {
  clave: string;
  /** Disciplina del perfil, o "coordinador". */
  disciplina: string;
}

export interface Aplicacion {
  id: string;
  estudio_id: string;
  proyecto_id: string;
  criterios: { clave: string; disciplina: string; enunciado: string; confianza: string; soporte_casos: number; proyectos: number }[];
  roles: { rol: Rol; criterios: number }[];
  aprobado_por: string;
  aprobado_en: string;
  /**
   * Claves que esta aplicación retiró respecto de la anterior del mismo proyecto. No es columna: se
   * calcula al listar (cada fila es el conjunto completo aprobado en ese momento, como un commit).
   */
  retirados?: string[];
}

export class ErrorAplicacion extends Error {}

/** Nombres con que el agente del estudio puede escribir una disciplina que sí tiene agente revisor. */
const SINONIMOS: Record<string, string> = {
  sanitario: "sanitaria",
  "agua potable": "sanitaria",
  alcantarillado: "sanitaria",
  "aguas servidas": "sanitaria",
  "aguas lluvias": "sanitaria",
  electrico: "electrica",
  electricidad: "electrica",
  "corrientes debiles": "electrica",
  arquitecto: "arquitectura",
};

/**
 * La disciplina como la usan los roles ("sanitaria", "electrica"...). El estudio las escribe en texto
 * libre ("Sanitaria", "Eléctrica", "Aguas lluvias"): sin esto, un criterio de "Sanitaria" no llegaba
 * al agente sanitario. "coordinador" se mantiene.
 */
export function disciplinaCanonica(d: string): string {
  const n = d.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");
  return SINONIMOS[n] ?? n;
}

export function criteriosDelEstudio(e: Pick<EstudioDetalle, "resultado">): CriterioAplicable[] {
  if (!e.resultado) return [];
  return [
    ...e.resultado.perfiles.flatMap((p) => p.criterios.map((c, i) => ({ ...c, clave: `${p.disciplina}/${i}`, disciplina: p.disciplina }))),
    ...e.resultado.coordinador.criterios.map((c, i) => ({ ...c, clave: `coordinador/${i}`, disciplina: "coordinador" })),
  ];
}

/**
 * Agentes que reciben un criterio: el de su disciplina y los de las disciplinas que aparecen en sus
 * casos (si sanitaria no cede ante eléctrica, el eléctrico tiene que saberlo). Los del coordinador,
 * todos. Estructura y clima no tienen agente: sus criterios llegan solo por sus casos.
 */
export function rolesDe(c: CriterioAplicable, casos: Caso[]): Rol[] {
  if (c.disciplina === "coordinador") return [...ROLES];
  const disciplinas = new Set([c.disciplina, ...casos.filter((k) => c.evidencia.includes(k.id)).flatMap((k) => k.disciplinas)].map(disciplinaCanonica));
  return ROLES.filter((r) => disciplinas.has(DISCIPLINA_DE_ROL[r]));
}

const corta = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const inicio = (eid: string) => `<!-- estudio:${eid} -->`;
const fin = (eid: string) => `<!-- /estudio:${eid} -->`;
const BLOQUE = /<!-- estudio:([\w-]+) -->[\s\S]*?<!-- \/estudio:\1 -->/g;

function lineaCriterio(c: CriterioAplicable, casos: Caso[]): string {
  const soporte = c.soporte_casos
    ? `${c.soporte_casos} ${c.soporte_casos === 1 ? "caso" : "casos"} en ${c.proyectos} ${c.proyectos === 1 ? "proyecto" : "proyectos"}`
    : "solo documentos";
  const l = [`- **${c.enunciado}** (${c.tipo.replace("_", " ")}; confianza ${c.confianza}; ${soporte})`];
  for (const k of casos.filter((x) => c.evidencia.includes(x.id)).slice(0, 2)) {
    l.push(`  - ${k.proyecto}: ${corta(k.como, 140)}${k.cita ? ` — "${corta(k.cita, 180)}"` : ""} (${k.fuente})`);
  }
  for (const f of c.fuentes.slice(0, 2)) l.push(`  - Documento: ${f}`);
  return l.join("\n");
}

/** El bloque del estudio para el contexto de un rol. */
export function seccionMd(
  e: Pick<EstudioDetalle, "id" | "nombre" | "casos">,
  criterios: CriterioAplicable[],
  rol: Rol,
  aprobadoPor: string,
  aprobadoEn: string,
): string {
  const propia = DISCIPLINA_DE_ROL[rol];
  const grupos: [string, CriterioAplicable[]][] = [
    [`### Tu disciplina (${propia})`, criterios.filter((c) => disciplinaCanonica(c.disciplina) === propia)],
    ["### Cómo decide el coordinador", criterios.filter((c) => c.disciplina === "coordinador")],
    ["### De otras disciplinas que te involucran", criterios.filter((c) => disciplinaCanonica(c.disciplina) !== propia && c.disciplina !== "coordinador")],
  ];
  const cuerpo = grupos
    .filter(([, cs]) => cs.length)
    .map(([titulo, cs]) => `${titulo}\n\n${cs.map((c) => lineaCriterio(c, e.casos)).join("\n")}`)
    .join("\n\n");
  return [
    inicio(e.id),
    `## Criterios de la empresa (estudio "${e.nombre}")`,
    "",
    `Aprobados por ${aprobadoPor} el ${aprobadoEn.slice(0, 10)} desde el estudio ${e.id}. Salen de interferencias ` +
      "resueltas en proyectos anteriores de la empresa; la confianza la calcula Koji según cuántos casos y " +
      "proyectos los respaldan. Úsalos al proponer cómo resolver una interferencia y cítalos por su enunciado. " +
      "No reemplazan la norma: si la contradicen, manda la norma y lo dices.",
    "",
    cuerpo,
    fin(e.id),
  ].join("\n");
}

/** El markdown con el bloque del estudio puesto (reemplaza el anterior del mismo estudio, si había). */
export function conSeccion(markdown: string, eid: string, bloque: string): string {
  return `${sinSeccion(markdown, eid).trimEnd()}\n\n${bloque}\n`;
}

/** El markdown sin el bloque del estudio (al retirar todos sus criterios de un rol). */
export function sinSeccion(markdown: string, eid: string): string {
  return `${markdown.replace(new RegExp(`\\n*${inicio(eid)}[\\s\\S]*?${fin(eid).replace(/\//g, "\\/")}`, "g"), "").trimEnd()}\n`;
}

/** Los bloques de estudios aplicados que tiene un contexto (para conservarlos al regenerarlo). */
export function seccionesDeEstudio(markdown: string): string[] {
  return markdown.match(BLOQUE) ?? [];
}

export interface Plan {
  criterios: CriterioAplicable[];
  roles: { rol: Rol; criterios: number; markdown: string; fuentes: string[] }[];
  /** Claves aprobadas que no llegan a ningún agente (disciplina sin agente y sin casos que lo involucren). */
  sin_agente: string[];
}

/**
 * Qué queda en el contexto de cada rol si se aprueban esas claves. No escribe nada. Falla si el
 * estudio no terminó, si una clave no existe o si un contexto quedaría sobre el tope.
 *
 * Las claves son el conjunto completo que queda aprobado: lo que estaba y no viene, se retira. Un rol
 * que tenía el bloque del estudio y ya no recibe ningún criterio queda sin el bloque (criterios: 0).
 * Sin claves solo vale si hay algo que retirar.
 */
export function planAplicacion(
  e: EstudioDetalle,
  claves: string[],
  previos: Partial<Record<Rol, Contexto | null>>,
  aprobadoPor: string,
  aprobadoEn: string,
): Plan {
  if (e.estado !== "terminado" || !e.resultado) throw new ErrorAplicacion("El estudio todavía no termina: no hay criterios que aplicar.");
  const todos = criteriosDelEstudio(e);
  const desconocidas = claves.filter((k) => !todos.some((c) => c.clave === k));
  if (desconocidas.length) throw new ErrorAplicacion(`El estudio no tiene esos criterios: ${desconocidas.join(", ")}`);
  const criterios = todos.filter((c) => claves.includes(c.clave));
  const conBloque = (r: Rol) => !!previos[r]?.markdown.includes(inicio(e.id));
  if (!criterios.length && !ROLES.some(conBloque)) throw new ErrorAplicacion("Elige al menos un criterio.");

  const porRol = new Map<Rol, CriterioAplicable[]>();
  for (const c of criterios) for (const r of rolesDe(c, e.casos)) porRol.set(r, [...(porRol.get(r) ?? []), c]);

  const llegan = ROLES.filter((r) => porRol.has(r));
  if (criterios.length && !llegan.length) throw new ErrorAplicacion("Ninguno de esos criterios llega a un agente revisor (eléctrico, sanitario, gas o arquitecto).");
  const retiros = ROLES.filter((r) => !porRol.has(r) && conBloque(r)).map((rol) => {
    const previo = previos[rol]!;
    return { rol, criterios: 0, markdown: sinSeccion(previo.markdown, e.id), fuentes: previo.fuentes.filter((f) => f !== `estudio: ${e.id}`) };
  });
  const roles = llegan.map((rol) => {
    const cs = porRol.get(rol)!;
    const previo = previos[rol] ?? null;
    const base = previo?.markdown ?? `# ${DEF_ROL[rol].nombre}\n`;
    const markdown = conSeccion(base, e.id, seccionMd(e, cs, rol, aprobadoPor, aprobadoEn));
    if (markdown.length > LIMITES.max_contexto_md) {
      throw new ErrorAplicacion(
        `El contexto de ${DEF_ROL[rol].nombre.toLowerCase()} quedaría en ${markdown.length} caracteres (tope ${LIMITES.max_contexto_md}). ` +
          "Desmarca algunos criterios o acorta su contexto.",
      );
    }
    const fuentes = [...new Set([...(previo?.fuentes ?? []), `estudio: ${e.id}`])];
    return { rol, criterios: cs.length, markdown, fuentes };
  });
  const sin_agente = criterios.filter((c) => !rolesDe(c, e.casos).length).map((c) => c.clave);
  return { criterios, roles: ROLES.flatMap((r) => [...roles, ...retiros].filter((x) => x.rol === r)), sin_agente };
}

interface FilaAplicacion extends Omit<Aplicacion, "criterios" | "roles"> {
  criterios: string;
  roles: string;
}

const aAplicacion = (f: FilaAplicacion): Aplicacion => ({ ...f, criterios: JSON.parse(f.criterios), roles: JSON.parse(f.roles) });

/**
 * Pone en cada aplicación lo que retiró: las claves que la anterior del mismo proyecto tenía y esta
 * no. Recibe y devuelve la más nueva primero.
 */
export function conRetirados(aplicaciones: Aplicacion[]): Aplicacion[] {
  const orden = [...aplicaciones].reverse();
  const previa = new Map<string, Set<string>>();
  const retirados = new Map<string, string[]>();
  for (const a of orden) {
    const antes = previa.get(a.proyecto_id) ?? new Set<string>();
    const ahora = new Set(a.criterios.map((c) => c.clave));
    retirados.set(a.id, [...antes].filter((k) => !ahora.has(k)));
    previa.set(a.proyecto_id, ahora);
  }
  return aplicaciones.map((a) => ({ ...a, retirados: retirados.get(a.id) ?? [] }));
}

export async function listarAplicaciones(db: D1Database, eid: string): Promise<Aplicacion[]> {
  const { results } = await db
    .prepare(`SELECT * FROM aplicaciones_estudio WHERE estudio_id = ? ORDER BY aprobado_en DESC, rowid DESC`)
    .bind(eid)
    .all<FilaAplicacion>();
  return conRetirados(results.map(aAplicacion));
}

/** Escribe el plan: los contextos de cada rol y el registro de la aplicación, en un solo batch. */
export async function guardarAplicacion(db: D1Database, eid: string, pid: string, plan: Plan, aprobadoPor: string, aprobadoEn: string): Promise<Aplicacion> {
  const a: Aplicacion = {
    id: `apl-${crypto.randomUUID().slice(0, 8)}`,
    estudio_id: eid,
    proyecto_id: pid,
    criterios: plan.criterios.map((c) => ({
      clave: c.clave, disciplina: c.disciplina, enunciado: c.enunciado, confianza: c.confianza, soporte_casos: c.soporte_casos, proyectos: c.proyectos,
    })),
    roles: plan.roles.map((r) => ({ rol: r.rol, criterios: r.criterios })), // criterios 0: se le retiró el bloque
    aprobado_por: aprobadoPor,
    aprobado_en: aprobadoEn,
  };
  await db.batch([
    ...plan.roles.map((r) =>
      db
        .prepare(
          `INSERT INTO contextos_agente (proyecto_id, rol, markdown, fuentes, actualizado_por, actualizado_en)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6)
           ON CONFLICT (proyecto_id, rol) DO UPDATE SET markdown = ?3, fuentes = ?4, actualizado_por = ?5, actualizado_en = ?6`,
        )
        .bind(pid, r.rol, r.markdown, JSON.stringify(r.fuentes), aprobadoPor, aprobadoEn),
    ),
    db
      .prepare(`INSERT INTO aplicaciones_estudio (id, estudio_id, proyecto_id, criterios, roles, aprobado_por, aprobado_en) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(a.id, eid, pid, JSON.stringify(a.criterios), JSON.stringify(a.roles), aprobadoPor, aprobadoEn),
  ]);
  return a;
}
