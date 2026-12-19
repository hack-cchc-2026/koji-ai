// Contexto (.md) de cada especialista en un proyecto: quién es, qué normas aplican y con qué
// criterios revisa. Se genera con el LLM a partir de las normas cargadas en el proyecto y se puede
// editar a mano. Más adelante podrá sumar los archivos locales del profesional (tool del MCP).
import { z } from "zod";
import { DEF_ROL, LIMITES } from "./config";
import { leerProyecto, normasParaRol } from "./expediente";
import { pedirJson, type Uso } from "./llm";
import { configLLM } from "./modelos";
import type { Contexto, Env, Rol } from "./tipos";

interface FilaContexto {
  proyecto_id: string;
  rol: Rol;
  markdown: string;
  fuentes: string;
  actualizado_por: string | null;
  actualizado_en: string;
}

const aContexto = (f: FilaContexto): Contexto => ({ ...f, fuentes: JSON.parse(f.fuentes) as string[] });

export async function listarContextos(db: D1Database, pid: string): Promise<Contexto[]> {
  const { results } = await db.prepare(`SELECT * FROM contextos_agente WHERE proyecto_id = ? ORDER BY rol`).bind(pid).all<FilaContexto>();
  return results.map(aContexto);
}

export async function leerContexto(db: D1Database, pid: string, rol: Rol): Promise<Contexto | null> {
  const f = await db.prepare(`SELECT * FROM contextos_agente WHERE proyecto_id = ? AND rol = ?`).bind(pid, rol).first<FilaContexto>();
  return f ? aContexto(f) : null;
}

export async function guardarContexto(db: D1Database, c: Omit<Contexto, "actualizado_en">): Promise<Contexto> {
  const actualizado_en = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO contextos_agente (proyecto_id, rol, markdown, fuentes, actualizado_por, actualizado_en)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT (proyecto_id, rol) DO UPDATE SET markdown = ?3, fuentes = ?4, actualizado_por = ?5, actualizado_en = ?6`,
    )
    .bind(c.proyecto_id, c.rol, c.markdown, JSON.stringify(c.fuentes), c.actualizado_por, actualizado_en)
    .run();
  return { ...c, actualizado_en };
}

const esquemaContexto = z.object({ markdown: z.string().min(50) });

export interface ArchivoLocal {
  nombre: string;
  contenido: string;
}

/** Máximo de texto de archivos locales que se le pasa al modelo de una vez. */
export const MAX_CONOCIMIENTO = 80_000;

/**
 * Integra al contexto de un rol lo que traen los archivos locales del profesional (los lee el
 * cliente MCP y llegan como texto). Si el rol no tiene contexto, lo crea solo con esos archivos.
 * Usa el modelo rápido: lo espera una tool del MCP.
 */
export async function integrarConocimiento(env: Env, pid: string, rol: Rol, archivos: ArchivoLocal[], usuario: string | null, uso: Uso): Promise<Contexto> {
  const previo = await leerContexto(env.DB, pid, rol);
  const def = DEF_ROL[rol];
  let resto = MAX_CONOCIMIENTO;
  const textos = archivos.map((a) => {
    const t = a.contenido.slice(0, Math.max(0, resto));
    resto -= t.length;
    return `### Archivo: ${a.nombre}${t.length < a.contenido.length ? " (recortado)" : ""}\n${t}`;
  });
  const r = await pedirJson(
    { ...configLLM(env, "especialista"), modelo: env.LLM_MODELO_RAPIDO },
    {
      sistema:
        `Mantienes el archivo de contexto (Markdown) de un agente revisor de proyectos de construcción en Chile: ` +
        `${def.nombre}, que revisa ${def.foco}. Recibes ${previo ? "su contexto actual y " : ""}archivos del ` +
        `profesional (memorias, especificaciones, criterios propios, checklists). Devuelve el contexto completo ` +
        `actualizado en español: conserva lo que ya tenía y agrega o ajusta la sección "## Conocimiento del ` +
        `profesional" con los criterios, valores, preferencias y lecciones que aporten los archivos para revisar ` +
        `${def.nombre.toLowerCase()}, citando el archivo de origen entre paréntesis. Ignora lo que no sea de esta ` +
        `disciplina. No inventes nada que no esté en los textos. Máximo ${LIMITES.objetivo_contexto_md} caracteres.`,
      usuario:
        (previo ? `# Contexto actual\n\n${previo.markdown}\n\n` : `# Contexto actual\n\n(no hay; créalo con "# ${def.nombre}" como título)\n\n`) +
        `# Archivos del profesional\n\n${textos.join("\n\n")}\n\nDevuelve {"markdown": "..."}.`,
      esquema: esquemaContexto,
      max_llamadas: 2,
    },
    uso,
  );
  const fuentes = [...new Set([...(previo?.fuentes ?? []), ...archivos.map((a) => `local: ${a.nombre}`)])];
  return guardarContexto(env.DB, { proyecto_id: pid, rol, markdown: r.markdown.slice(0, LIMITES.max_contexto_md), fuentes, actualizado_por: usuario });
}

/** Genera el contexto de un rol desde las normas del proyecto y lo guarda. */
export async function generarContexto(env: Env, pid: string, rol: Rol, usuario: string | null, uso: Uso): Promise<Contexto> {
  const [proyecto, normas] = await Promise.all([leerProyecto(env.FILES, pid), normasParaRol(env.FILES, pid, rol)]);
  const def = DEF_ROL[rol];
  const nombresNormas = proyecto.documentos.filter((d) => d.tipo === "norma").map((d) => d.nombre);
  const r = await pedirJson(
    configLLM(env, "orquestador"),
    {
      sistema:
        `Preparas el archivo de contexto (Markdown) de un agente revisor de proyectos de construcción en Chile. ` +
        `El agente es: ${def.nombre}. Revisa ${def.foco}. ` +
        `Escribe en español, en segunda persona ("Eres..."), con estas secciones: "# ${def.nombre}", ` +
        `"## Proyecto", "## Normas aplicables" (solo las que aparecen en los fragmentos, con su artículo), ` +
        `"## Criterios de revisión" (lista verificable: qué mirar en el plano y qué valor exige la norma), ` +
        `"## Coordinación con otras especialidades" y "## Límites" (qué no puede concluir sin más información). ` +
        `No inventes artículos ni valores que no estén en los fragmentos. Máximo ${LIMITES.objetivo_contexto_md} caracteres.`,
      usuario:
        `Proyecto: ${proyecto.nombre}. ${proyecto.descripcion}\n` +
        `Normas cargadas en el proyecto: ${nombresNormas.join(", ") || "ninguna"}\n\n` +
        `Fragmentos relevantes para tu disciplina:\n\n${normas.md}\n\n` +
        `Devuelve {"markdown": "..."}.`,
      esquema: esquemaContexto,
      max_llamadas: 2,
    },
    uso,
  );
  return guardarContexto(env.DB, {
    proyecto_id: pid,
    rol,
    markdown: r.markdown.slice(0, LIMITES.max_contexto_md),
    fuentes: normas.fuentes,
    actualizado_por: usuario,
  });
}
