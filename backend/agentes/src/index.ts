// Worker koji-ai-agentes: API de la granja de agentes (/api/agentes/*). Lo alcanza solo el Worker
// web por service binding; la web pone el correo de la sesión en X-Koji-Usuario.
//
// GET  /api/agentes/proyectos/:pid/contextos               contexto .md de cada rol (null si no hay)
// POST /api/agentes/proyectos/:pid/contextos/:rol/generar  lo genera desde las normas (LLM)
// PUT  /api/agentes/proyectos/:pid/contextos/:rol          {markdown} lo guarda editado a mano
// POST /api/agentes/proyectos/:pid/contextos/:rol/conocimiento  {archivos: [{nombre, contenido}]}
//      integra archivos locales del profesional (los manda el MCP) al contexto del rol
// GET  /api/agentes/proyectos/:pid/revisiones              revisiones del proyecto
// POST /api/agentes/proyectos/:pid/revisiones              {version_id} inicia una revisión
// GET  /api/agentes/revisiones/:rid                        estado en vivo (agentes, conversación, observaciones)
// POST /api/agentes/revisiones/:rid/detener                la cierra con lo que haya
// GET  /api/agentes/revisiones/:rid/revision.ifc           resultado en IFC4
// POST /api/agentes/revisiones/:rid/decisiones             {observacion, decision, motivo, cede?, restriccion?, reemplaza?}
//      el coordinador decide sobre una observación: queda en la tabla decisiones y marcada en la revisión
// GET  /api/agentes/estudios                               estudios de proyectos de empresa (los escribe el MCP)
// GET  /api/agentes/estudios/:eid                          un estudio: bitácora, casos, métricas y resultado
import { getAgentByName } from "agents";
import { LIMITES, ROLES } from "./config";
import { generarContexto, guardarContexto, integrarConocimiento, listarContextos, type ArchivoLocal } from "./contextos";
import { DISCIPLINA_DE_ROL, decisionDesdeObservacion, ErrorDecision, RegistroDecisiones, type CuerpoDecision } from "./decisiones";
import { RegistroEstudios } from "../../mcp/src/estudios";
import { leerExtraccion, leerProyecto, leerVersion } from "./expediente";
import { ErrorPlanoIfc, generarIfc } from "./ifc";
import type { Env, RevisionFila, Rol } from "./tipos";

export { EspecialistaAgent } from "./agentes/especialista";
export { OrquestadorAgent } from "./agentes/orquestador";

class ErrorHttp extends Error {
  constructor(readonly estado: number, mensaje: string) {
    super(mensaje);
  }
}

const json = (datos: unknown, estado = 200) => Response.json(datos, { status: estado, headers: { "cache-control": "no-store" } });

function rol(s: string): Rol {
  if (!(ROLES as string[]).includes(s)) throw new ErrorHttp(404, `No existe el rol "${s}"`);
  return s as Rol;
}

async function cuerpo<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ErrorHttp(400, "El cuerpo no es JSON válido");
  }
}

async function revisionFila(env: Env, rid: string): Promise<RevisionFila> {
  const f = await env.DB.prepare(`SELECT * FROM revisiones WHERE id = ?`).bind(rid).first<RevisionFila>();
  if (!f) throw new ErrorHttp(404, "La revisión no existe");
  return f;
}

const orquestador = (env: Env, rid: string) => getAgentByName(env.OrquestadorAgent, rid);

async function manejar(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  const partes = url.pathname.replace(/^\/api\/agentes\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  const usuario = req.headers.get("X-Koji-Usuario");
  const m = req.method;
  const [a, id, b, c, d] = partes;

  if (a === "proyectos" && id && b === "contextos") {
    if (m === "GET" && !c) {
      const hay = await listarContextos(env.DB, id);
      return json(ROLES.map((r) => ({ rol: r, contexto: hay.find((x) => x.rol === r) ?? null })));
    }
    if (m === "POST" && c && d === "generar") {
      const uso = { tokens: 0, llamadas: 0 };
      return json(await generarContexto(env, id, rol(c), usuario, uso));
    }
    if (m === "POST" && c && d === "conocimiento") {
      const { archivos } = await cuerpo<{ archivos?: ArchivoLocal[] }>(req);
      const validos = (Array.isArray(archivos) ? archivos : []).filter(
        (a) => a && typeof a.nombre === "string" && typeof a.contenido === "string" && a.contenido.trim(),
      );
      if (!validos.length) throw new ErrorHttp(400, "Faltan archivos con texto: [{nombre, contenido}]");
      if (validos.length > 30) throw new ErrorHttp(400, "Máximo 30 archivos por vez");
      await leerProyecto(env.FILES, id); // 404 si no existe
      const uso = { tokens: 0, llamadas: 0 };
      const contexto = await integrarConocimiento(env, id, rol(c), validos, usuario, uso);
      return json({ contexto, tokens: uso.tokens });
    }
    if (m === "PUT" && c && !d) {
      const { markdown } = await cuerpo<{ markdown?: string }>(req);
      if (!markdown?.trim()) throw new ErrorHttp(400, "El contexto no puede quedar vacío");
      if (markdown.length > LIMITES.max_contexto_md) throw new ErrorHttp(400, `El contexto supera ${LIMITES.max_contexto_md} caracteres`);
      return json(await guardarContexto(env.DB, { proyecto_id: id, rol: rol(c), markdown, fuentes: ["editado a mano"], actualizado_por: usuario }));
    }
  }

  if (a === "proyectos" && id && b === "revisiones" && !c) {
    if (m === "GET") {
      const { results } = await env.DB.prepare(`SELECT * FROM revisiones WHERE proyecto_id = ? ORDER BY creado_en DESC LIMIT 30`).bind(id).all<RevisionFila>();
      return json(results);
    }
    if (m === "POST") {
      const { version_id } = await cuerpo<{ version_id?: string }>(req);
      if (!version_id) throw new ErrorHttp(400, "Falta version_id (la versión del plano a revisar)");
      await leerProyecto(env.FILES, id); // 404 si no existe
      const enCurso = await env.DB.prepare(
        `SELECT id FROM revisiones WHERE proyecto_id = ? AND estado IN ('preparando', 'en_curso', 'consolidando') AND creado_en > ?`,
      )
        .bind(id, new Date(Date.now() - LIMITES.plazo_s * 1000).toISOString())
        .first<{ id: string }>();
      if (enCurso) throw new ErrorHttp(409, "Ya hay una revisión en curso en este proyecto; espera que termine o detenla.");
      const rid = `rev-${crypto.randomUUID().slice(0, 8)}`;
      const creado_en = new Date().toISOString();
      await env.DB.prepare(
        `INSERT INTO revisiones (id, proyecto_id, version_id, plano, estado, creado_por, creado_en) VALUES (?, ?, ?, '', 'preparando', ?, ?)`,
      )
        .bind(rid, id, version_id, usuario, creado_en)
        .run();
      const rev = await (await orquestador(env, rid)).iniciar({ revision_id: rid, proyecto_id: id, version_id, creado_por: usuario });
      return json(rev, 201);
    }
  }

  if (a === "estudios" && m === "GET" && !b) {
    const estudios = new RegistroEstudios(env.DB);
    if (!id) return json(await estudios.listar());
    try {
      return json(await estudios.detalle(id));
    } catch (e) {
      if (e instanceof ErrorDecision) throw new ErrorHttp(404, "El estudio no existe");
      throw e;
    }
  }

  if (a === "revisiones" && id) {
    await revisionFila(env, id);
    const orq = await orquestador(env, id);
    if (m === "GET" && !b) return json(await orq.ver());
    if (m === "POST" && b === "detener") return json(await orq.detener());
    if (m === "POST" && b === "decisiones") {
      const c = await cuerpo<Partial<CuerpoDecision>>(req);
      const texto = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
      const [observacion, decision, motivo] = [texto(c.observacion), texto(c.decision), texto(c.motivo)];
      if (!observacion || !decision || !motivo) throw new ErrorHttp(400, "Faltan observacion, decision y motivo");
      const cede = texto(c.cede);
      if (cede && !["estructura", "clima", ...Object.values(DISCIPLINA_DE_ROL)].includes(cede)) {
        throw new ErrorHttp(400, `"cede" debe ser una disciplina: estructura, sanitaria, electrica, clima, gas o arquitectura`);
      }
      const rev = await orq.ver();
      const o = rev.observaciones.find((x) => x.id === observacion);
      if (!o) throw new ErrorHttp(404, `La revisión no tiene la observación "${observacion}"`);
      const plano = await leerVersion(env.FILES, rev.version_id);
      const nueva = decisionDesdeObservacion(rev, o, {
        observacion, decision, motivo, cede, restriccion: texto(c.restriccion), reemplaza: texto(c.reemplaza),
      }, plano);
      let registrada: Record<string, unknown>;
      try {
        registrada = await new RegistroDecisiones(env.DB).registrar(nueva, usuario ?? "local");
      } catch (e) {
        if (e instanceof ErrorDecision) throw new ErrorHttp(400, e.message);
        throw e;
      }
      const revision = await orq.marcarDecision(observacion, registrada.id as string, decision);
      return json({ decision: registrada, revision }, 201);
    }
    if (m === "GET" && b === "revision.ifc") {
      const rev = await orq.ver();
      const [x, proyecto] = await Promise.all([leerExtraccion(env.FILES, rev.version_id), leerProyecto(env.FILES, rev.proyecto_id)]);
      return new Response(generarIfc(rev, x, proyecto.nombre), {
        headers: {
          "content-type": "application/x-step",
          "content-disposition": `attachment; filename="koji-${rev.id}.ifc"`,
          "cache-control": "no-store",
        },
      });
    }
  }

  throw new ErrorHttp(404, "Ruta no encontrada");
}

export default {
  async fetch(req, env) {
    try {
      return await manejar(req, env);
    } catch (e) {
      if (e instanceof ErrorPlanoIfc) return json({ error: e.message }, 422);
      if (e instanceof ErrorHttp) return json({ error: e.message }, e.estado);
      console.error(e);
      return json({ error: e instanceof Error ? e.message : "Error interno" }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
