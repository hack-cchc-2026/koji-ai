// Contexto (.md) de cada especialista en un proyecto: quién es, qué normas aplican y con qué
// criterios revisa. Se genera con el LLM a partir de las normas cargadas en el proyecto y se puede
// editar a mano. Los criterios de la empresa entran solo aprobando un estudio (aplicaciones.ts).
import { z } from "zod";
import { seccionesDeEstudio } from "./aplicaciones";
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

/** Genera el contexto de un rol desde las normas del proyecto y lo guarda. */
/** Regenera el contexto desde las normas. Conserva los criterios de estudios aprobados (y sus fuentes). */
export async function generarContexto(env: Env, pid: string, rol: Rol, usuario: string | null, uso: Uso): Promise<Contexto> {
  const [proyecto, normas, previo] = await Promise.all([leerProyecto(env.FILES, pid), normasParaRol(env.FILES, pid, rol), leerContexto(env.DB, pid, rol)]);
  const estudios = seccionesDeEstudio(previo?.markdown ?? "").join("\n\n");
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
    markdown: estudios
      ? `${r.markdown.slice(0, Math.max(0, LIMITES.max_contexto_md - estudios.length - 2)).trimEnd()}\n\n${estudios}\n`
      : r.markdown.slice(0, LIMITES.max_contexto_md),
    fuentes: [...normas.fuentes, ...(previo?.fuentes ?? []).filter((f) => f.startsWith("estudio: "))],
    actualizado_por: usuario,
  });
}
