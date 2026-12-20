// Registro de decisiones del coordinador (tabla decisiones, migración 0005_decisiones.sql).
// Lo usan el MCP (registrar_decision, read_decisiones) y koji-ai-agentes (src/decisiones.ts).
// Solo se agregan filas: una decisión que cambia otra la `reemplaza`, y la anterior deja de estar vigente.
import { z } from "zod";
import { ErrorParaModelo, type Env } from "./tools/comun";

type Base = NonNullable<Env["DB"]>;

/** Las disciplinas de detect_choques, sin "otra". */
export const DISCIPLINA = z.enum(["estructura", "sanitaria", "electrica", "clima", "gas", "arquitectura"]);

export interface NuevaDecision {
  proyecto: string;
  documento?: string;
  version?: number;
  asunto: string;
  handles?: string[];
  disciplinas?: string[];
  propuestas?: { disciplina: string; propuesta: string }[];
  decision: string;
  cede?: string;
  motivo: string;
  restriccion?: string;
  reemplaza?: string;
}

interface Fila {
  id: string; proyecto_id: string; documento_id: string | null; version: number | null; asunto: string;
  handles: string; disciplinas: string; propuestas: string; decision: string; cede: string | null;
  motivo: string; restriccion: string | null; reemplaza: string | null; decidido_por: string;
  decidido_en: string; reemplazada_por: string | null;
}

/** Fila → lo que ve el modelo: JSON decodificado y sin campos vacíos. */
function aDecision(f: Fila) {
  const d: Record<string, unknown> = {
    id: f.id, asunto: f.asunto, decision: f.decision, motivo: f.motivo,
    decidido_por: f.decidido_por, decidido_en: f.decidido_en,
    disciplinas: JSON.parse(f.disciplinas), propuestas: JSON.parse(f.propuestas), handles: JSON.parse(f.handles),
  };
  for (const [k, v] of [["documento", f.documento_id], ["version", f.version], ["cede", f.cede], ["restriccion", f.restriccion],
    ["reemplaza", f.reemplaza], ["reemplazada_por", f.reemplazada_por]] as const) {
    if (v !== null) d[k] = v;
  }
  return d;
}

const SELECT = `SELECT d.*, (SELECT r.id FROM decisiones r WHERE r.reemplaza = d.id) AS reemplazada_por FROM decisiones d`;

export class RegistroDecisiones {
  constructor(private readonly db?: Base) {}

  private base(): Base {
    if (!this.db) throw new ErrorParaModelo("El MCP no está conectado a la base de datos (falta el binding DB).");
    return this.db;
  }

  async registrar(n: NuevaDecision, decididoPor: string) {
    const db = this.base();
    if (!(await db.prepare("SELECT 1 FROM proyectos WHERE id = ?").bind(n.proyecto).first())) {
      throw new ErrorParaModelo(`No existe el proyecto "${n.proyecto}". Usa read_files para ver los ids.`);
    }
    if (n.documento && !(await db.prepare("SELECT 1 FROM documentos WHERE id = ? AND proyecto_id = ?").bind(n.documento, n.proyecto).first())) {
      throw new ErrorParaModelo(`El documento "${n.documento}" no es de este proyecto.`);
    }
    if (n.reemplaza) {
      const previa = await db.prepare(`${SELECT} WHERE d.id = ?`).bind(n.reemplaza).first<Fila>();
      if (!previa || previa.proyecto_id !== n.proyecto) throw new ErrorParaModelo(`No existe la decisión "${n.reemplaza}" en este proyecto.`);
      if (previa.reemplazada_por) {
        throw new ErrorParaModelo(`La decisión "${n.reemplaza}" ya fue reemplazada por "${previa.reemplazada_por}": reemplaza esa.`);
      }
    }
    const id = `dec-${crypto.randomUUID().slice(0, 8)}`;
    await db
      .prepare(
        `INSERT INTO decisiones (id, proyecto_id, documento_id, version, asunto, handles, disciplinas, propuestas,
          decision, cede, motivo, restriccion, reemplaza, decidido_por, decidido_en)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        id, n.proyecto, n.documento ?? null, n.version ?? null, n.asunto,
        JSON.stringify(n.handles ?? []), JSON.stringify(n.disciplinas ?? []), JSON.stringify(n.propuestas ?? []),
        n.decision, n.cede ?? null, n.motivo, n.restriccion ?? null, n.reemplaza ?? null,
        decididoPor, new Date().toISOString(),
      )
      .run();
    const fila = await db.prepare(`${SELECT} WHERE d.id = ?`).bind(id).first<Fila>();
    return aDecision(fila!);
  }

  /** Decisiones de un proyecto, la más nueva primero. Por defecto solo las vigentes. */
  async listar(f: { proyecto: string; documento?: string; disciplina?: string; handle?: string; incluir_reemplazadas?: boolean }) {
    const donde = ["d.proyecto_id = ?"];
    const valores: unknown[] = [f.proyecto];
    if (f.documento) { donde.push("d.documento_id = ?"); valores.push(f.documento); }
    if (f.disciplina) { donde.push("EXISTS (SELECT 1 FROM json_each(d.disciplinas) WHERE value = ?)"); valores.push(f.disciplina); }
    if (f.handle) { donde.push("EXISTS (SELECT 1 FROM json_each(d.handles) WHERE value = ?)"); valores.push(f.handle); }
    if (!f.incluir_reemplazadas) donde.push("NOT EXISTS (SELECT 1 FROM decisiones r WHERE r.reemplaza = d.id)");
    // Una reapertura desde la web (koji-ai-agentes) es una fila que deja la observación sin decisión vigente.
    if (!f.incluir_reemplazadas) { donde.push("d.decision <> ?"); valores.push("(reabierta: sin decisión vigente)"); }
    const { results } = await this.base()
      .prepare(`${SELECT} WHERE ${donde.join(" AND ")} ORDER BY d.decidido_en DESC, d.rowid DESC`)
      .bind(...valores)
      .all<Fila>();
    return results.map(aDecision);
  }
}
