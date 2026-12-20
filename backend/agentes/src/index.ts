// Worker koji-ai-agentes: API de la granja de agentes (/api/agentes/*). Lo alcanza solo el Worker
// web por service binding; la web pone el correo de la sesión en X-Koji-Usuario.
//
// GET  /api/agentes/proyectos/:pid/contextos               contexto .md de cada rol (null si no hay)
// POST /api/agentes/proyectos/:pid/contextos/:rol/generar  lo genera desde las normas (LLM)
// PUT  /api/agentes/proyectos/:pid/contextos/:rol          {markdown} lo guarda editado a mano
// GET  /api/agentes/proyectos/:pid/revisiones              revisiones del proyecto
// POST /api/agentes/proyectos/:pid/revisiones              {version_id} inicia una revisión
// GET  /api/agentes/revisiones/:rid                        estado en vivo (agentes, conversación, observaciones)
// POST /api/agentes/revisiones/:rid/detener                la cierra con lo que haya
// GET  /api/agentes/revisiones/:rid/revision.ifc           resultado en IFC4
// POST /api/agentes/revisiones/:rid/decisiones             {observacion, decision, motivo, cede?, restriccion?, reemplaza?}
//      el coordinador decide sobre una observación: queda en la tabla decisiones y marcada en la revisión
// POST /api/agentes/revisiones/:rid/plan-v2                "Generar v2 con IA": el planificador propone un
//      paso por decisión y el código lo valida (planificador-v2.ts); máx. LIMITES.max_planes_v2 por revisión
// GET  /api/agentes/revisiones/:rid/plan-v2                el último plan, o null
// GET  /api/agentes/revisiones/:rid/decisiones             decisión vigente de cada observación decidida:
//      [{observacion, id, decision, motivo, cede?, restriccion?, decidido_por, decidido_en}]
// DELETE /api/agentes/revisiones/:rid/decisiones/:obs       {motivo?} reabre la observación: no borra nada,
//      agrega a la tabla decisiones una fila de reapertura que reemplaza a la vigente; queda sin decidir
// GET  /api/agentes/estudios                               estudios de proyectos de empresa (los escribe el MCP)
// GET  /api/agentes/estudios/:eid                          un estudio: bitácora, casos, métricas, resultado y aplicaciones
// POST /api/agentes/estudios/:eid/aplicaciones             {proyecto, criterios: ["sanitaria/0", ...]} una persona
//      aprueba criterios del estudio y quedan en el contexto de los agentes del proyecto. Única vía de
//      entrada del conocimiento de la empresa a los agentes; queda registrada con su correo.
import { getAgentByName } from "agents";
import { transformar } from "./coordinacion";
import { LIMITES, ROLES } from "./config";
import { ErrorAplicacion, guardarAplicacion, listarAplicaciones, planAplicacion } from "./aplicaciones";
import { generarContexto, guardarContexto, leerContexto, listarContextos } from "./contextos";
import { DISCIPLINA_DE_ROL, REABIERTA, vigenteDeObservacion, decisionDesdeObservacion, decisionesDeRevision, type DecisionLeida, ErrorDecision, RegistroDecisiones, type CuerpoDecision } from "./decisiones";
import { RegistroEstudios } from "../../mcp/src/estudios";
import { controlInterno } from "../../../frontend/web/src/lib/control-3d";
import { leerControlCAD, leerExtraccion, leerProyecto, leerVersion, planoParaRol } from "./expediente";
import { proyectoIfc } from "./proyecto-ifc";
import { analizarSolidos, revisarPatrones } from "./patrones-3d";
import { generar,proponer } from "./desvio";
import { actualizarIfc } from "./actualizar-ifc";
import { lecturaModelo } from "./relectura-cad";
import { cruzarPlantas } from "./cruces-planta";
import { revisionGeometrica } from "./mesa-3d";
import { disciplinas, modelo3d, type Documento3d } from "./modelo-3d";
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

  if (a === "versiones" && id && b === "material" && m === "GET") {
    const x = await leerExtraccion(env.FILES, id);
    if (x.tipo !== "plano") throw new ErrorHttp(400, "Se requiere un plano");
    return json(ROLES.map(rol => ({ rol, texto: planoParaRol(x, rol) })));
  }

  const mesa = b === "revisiones-3d" && m === "POST";
  if (a === "proyectos" && id && !c && (mesa || (m === "GET" && (b === "proyecto.ifc" || b === "modelo-3d.ifc" || b === "solidos-3d.json" || b === "patrones-3d.json")))) {
    const proyecto = await leerProyecto(env.FILES, id);
    const geometria = mesa || b === "solidos-3d.json" || b === "patrones-3d.json";
    const es3d = b === "modelo-3d.ifc" || geometria;
    const principal = url.searchParams.get(es3d ? "arquitectura" : "principal");
    const unidad = url.searchParams.get("unidad") || undefined;
    if (unidad && !["mm","cm","m"].includes(unidad)) throw new ErrorHttp(400,"Unidad IFC no válida");
    const seleccion: Documento3d[] = es3d ? disciplinas.map(rol => {
      const vid = url.searchParams.get(rol);
      const doc = proyecto.documentos.find(d => d.tipo === "plano" && d.ultima_version?.id === vid);
      const v = doc?.ultima_version;
      if (!doc || !v || v.estado !== "listo") throw new ErrorHttp(422, "Selecciona un plano listo de " + rol);
      if (/el[eé]ctri|alumbrado|empalme|canalizaci[oó]n/i.test(doc.nombre))
        throw new ErrorHttp(422, "Los planos eléctricos quedan fuera del modelo 3D.");
      return {id:v.id,nombre:v.archivo || doc.nombre,rol};
    }) : [];
    const docs = es3d ? seleccion : proyecto.documentos.filter(doc => doc.tipo === "plano").map(doc => {
      const v = doc.ultima_version;
      if (v?.estado !== "listo") throw new ErrorHttp(422, "Plano pendiente de procesar: " + doc.nombre);
      return { id:v.id, nombre:v.archivo || doc.nombre };
    });
    if (!docs.some(doc => doc.id === principal)) throw new ErrorHttp(400,"Selecciona un plano principal del proyecto.");
    docs.sort((x,y) => Number(y.id === principal) - Number(x.id === principal));
    const anclas = new Map<string, number[]>();
    for (const [key, raw] of url.searchParams) {
      if (!key.startsWith("anclas.")) continue;
      const vid = key.slice(7);
      const puntos = raw.trim().split(/\s+/).map(Number);
      if (vid === principal || !docs.some(doc => doc.id === vid) || !transformar(puntos))
        throw new ErrorHttp(400, "Indica dos puntos distintos por plano y verifica las versiones.");
      anclas.set(vid, puntos);
    }
    const leer = (vid: string) => leerExtraccion(env.FILES, vid);
    const altura = url.searchParams.get("altura");
    const trazos: import("./modelo-3d").Tramo[][] = [];
    const partesIfc = es3d
      ? modelo3d(id, proyecto.nombre, seleccion, leer, unidad, altura ? Number(altura) : undefined, anclas, geometria, true, undefined, undefined, mesa ? trazos : undefined)
      : proyectoIfc(id, proyecto.nombre, docs, leer, unidad, anclas);
    if (b === "patrones-3d.json") return json({ proyecto: id, versiones: seleccion, ...await revisarPatrones(partesIfc) });
    if (mesa) {
      const { piezas, resultados } = await analizarSolidos(partesIfc);
      const fuentes = await Promise.all(seleccion.map(async ({id,nombre})=>{
        const datos = await leerControlCAD(env.FILES,id).catch(()=>undefined);
        return {id,nombre,datos:datos && Array.isArray(datos.grupos)?datos:undefined};
      }));
      const control=controlInterno(piezas,resultados,fuentes);
      const rev = revisionGeometrica(id, usuario, { contornosEstructurales: true, docs: seleccion, altura: altura ? Number(altura) : undefined, anclas: Object.fromEntries(anclas) }, unidad, resultados, control, false, cruzarPlantas(trazos, piezas, resultados));
      await (await orquestador(env, rev.id)).registrarModelo(rev);
      await env.DB.prepare("INSERT INTO revisiones (id, proyecto_id, version_id, plano, estado, creado_por, creado_en, terminado_en, n_observaciones, tokens) VALUES (?, ?, ?, ?, 'terminada', ?, ?, ?, ?, 0)")
        .bind(rev.id, id, rev.version_id, rev.plano, usuario, rev.iniciado_en, rev.terminado_en, rev.observaciones.length).run();
      return json(rev, 201);
    }
    return respuestaIfc(partesIfc, b, geometria);
  }

  if (a === "proyectos" && id && b === "contextos") {
    if (m === "GET" && !c) {
      const hay = await listarContextos(env.DB, id);
      return json(ROLES.map((r) => ({ rol: r, contexto: hay.find((x) => x.rol === r) ?? null })));
    }
    if (m === "POST" && c && d === "generar") {
      const uso = { tokens: 0, llamadas: 0 };
      return json(await generarContexto(env, id, rol(c), usuario, uso));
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
      const datos = await cuerpo<{ version_id?: string; version_ids?: string[]; puntos?: number[]; unidad_ifc?: string }>(req);
      if(datos.unidad_ifc !== undefined && !["mm","cm","m"].includes(datos.unidad_ifc))
        throw new ErrorHttp(400,"Unidad IFC no válida");
      const ids = datos.version_ids ?? [datos.version_id];
      if (datos.puntos !== undefined && (!Array.isArray(datos.puntos) || !transformar(datos.puntos) || ids?.length !== 2)) {
        throw new ErrorHttp(400, "Se necesitan dos puntos distintos por plano");
      }
      if (!Array.isArray(ids) || !ids.length || ids.length > 2 || new Set(ids).size !== ids.length ||
          !ids.every(v => typeof v === "string" && /^[a-zA-Z0-9_-]+$/.test(v))) {
        throw new ErrorHttp(400, "Selecciona uno o dos planos distintos");
      }
      const proyecto = await leerProyecto(env.FILES, id);
      const versiones = await Promise.all(ids.map(v => leerVersion(env.FILES, v!)));
      if (new Set(versiones.map(v => v.documento_id)).size !== ids.length ||
          versiones.some(v => v.estado !== "listo" || !proyecto.documentos.some(d => d.id === v.documento_id && d.tipo === "plano"))) {
        throw new ErrorHttp(400, "Se requieren planos listos y distintos de este proyecto");
      }
      const version_id = versiones[0].id;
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
      const rev = await (await orquestador(env, rid)).iniciar({ revision_id: rid, proyecto_id: id, version_id, version_ids: versiones.map(v => v.id), puntos: datos.puntos, unidad_ifc: datos.unidad_ifc, creado_por: usuario });
      return json(rev, 201);
    }
  }

  if (a === "estudios") {
    const estudios = new RegistroEstudios(env.DB);
    if (m === "GET" && !id) return json(await estudios.listar());
    const detalle = async (eid: string) => {
      try {
        return await estudios.detalle(eid);
      } catch (e) {
        if (e instanceof ErrorDecision) throw new ErrorHttp(404, "El estudio no existe");
        throw e;
      }
    };
    if (m === "GET" && id && !b) {
      const [e, aplicaciones] = await Promise.all([detalle(id), listarAplicaciones(env.DB, id)]);
      return json({ ...e, aplicaciones });
    }
    if (m === "POST" && id && b === "aplicaciones" && !c) {
      if (!usuario) throw new ErrorHttp(401, "Aplicar criterios a los agentes requiere una persona con sesión en Koji.");
      const p = await cuerpo<{ proyecto?: unknown; criterios?: unknown }>(req);
      if (typeof p.proyecto !== "string" || !p.proyecto) throw new ErrorHttp(400, "Falta proyecto (el proyecto de Koji cuyos agentes reciben los criterios)");
      const claves = Array.isArray(p.criterios) ? [...new Set(p.criterios.filter((k): k is string => typeof k === "string"))] : [];
      const e = await detalle(id);
      if (e.estado !== "terminado") throw new ErrorHttp(400, "El estudio todavía no termina: no hay criterios que aplicar.");
      await leerProyecto(env.FILES, p.proyecto); // 404 si no existe
      const previos = Object.fromEntries(await Promise.all(ROLES.map(async (r) => [r, await leerContexto(env.DB, p.proyecto as string, r)])));
      const ahora = new Date().toISOString();
      let plan;
      try {
        plan = planAplicacion(e, claves, previos, usuario, ahora);
      } catch (err) {
        if (err instanceof ErrorAplicacion) throw new ErrorHttp(400, err.message);
        throw err;
      }
      const aplicacion = await guardarAplicacion(env.DB, id, p.proyecto, plan, usuario, ahora);
      return json({ aplicacion, sin_agente: plan.sin_agente }, 201);
    }
  }

  if (a === "revisiones" && id) {
    await revisionFila(env, id);
    const orq = await orquestador(env, id);
    if (m === "GET" && b === "material") return json(await orq.materialPlano());
    if (m === "GET" && !b) return json(await orq.ver());
    if (m === "POST" && b === "detener") return json(await orq.detener());
    if (m === "POST" && (b === "consultar-3d" || b === "revisar-cad") && !c) {
      if (!usuario) throw new ErrorHttp(401,"La consulta requiere sesión.");
      const {observacion}=await cuerpo<{observacion?:string}>(req);
      if(typeof observacion!=="string" || !observacion) throw new ErrorHttp(400,"Selecciona un hallazgo.");
      const resultado = await orq.consultarModelo(observacion,b==="revisar-cad");
      if(typeof resultado==="string") throw new ErrorHttp(409,resultado);
      return json(resultado);
    }
    if (b === "plan-v2" && !c && (m === "GET" || m === "POST")) {
      if (m === "GET") return json((await orq.ver()).planV2 ?? null);
      if (!usuario) throw new ErrorHttp(401, "Inicia sesión para generar la v2.");
      const plan = await orq.planificarV2(usuario);
      if (typeof plan === "string") throw new ErrorHttp(409, plan);
      return json(plan);
    }
    if (m === "GET" && b === "decisiones" && !c) {
      const rev = await orq.ver();
      if (!rev.observaciones.some((o) => o.decision)) return json([]);
      const todas = await new RegistroDecisiones(env.DB).listar({ proyecto: rev.proyecto_id, incluir_reemplazadas: true });
      return json(decisionesDeRevision(rev.observaciones, todas as unknown as DecisionLeida[]));
    }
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
      // Si se reabrió, la nueva decisión continúa la cadena desde la fila de reapertura.
      const nueva = decisionDesdeObservacion(rev, o, {
        observacion, decision, motivo, cede, restriccion: texto(c.restriccion), reemplaza: texto(c.reemplaza) ?? (o.decision ? undefined : o.reabierta ?? undefined),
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
    if (m === "DELETE" && b === "decisiones" && c) {
      const observacion = c;
      const rev = await orq.ver();
      const o = rev.observaciones.find((x) => x.id === observacion);
      if (!o) throw new ErrorHttp(404, `La revisión no tiene la observación "${observacion}"`);
      if (!o.decision) throw new ErrorHttp(409, "La observación no está decidida: no hay nada que reabrir.");
      const registro = new RegistroDecisiones(env.DB);
      const todas = await registro.listar({ proyecto: rev.proyecto_id, incluir_reemplazadas: true });
      const vigente = vigenteDeObservacion(o, todas as unknown as DecisionLeida[]);
      if (!vigente) {
        // La marca no está en el registro (p. ej. una cesión antigua): solo se desmarca.
        return json({ reabierta: null, revision: await orq.reabrirDecision(observacion, o.decision, "") });
      }
      const p = await cuerpo<{ motivo?: unknown }>(req).catch(() => ({}) as { motivo?: unknown });
      const motivo = typeof p.motivo === "string" && p.motivo.trim() ? p.motivo.trim() : "El coordinador la reabrió: vuelve a quedar sin decidir.";
      const plano = await leerVersion(env.FILES, rev.version_id);
      let registrada: Record<string, unknown>;
      try {
        registrada = await registro.registrar(
          decisionDesdeObservacion(rev, o, { observacion, decision: REABIERTA, motivo, reemplaza: vigente.id }, plano),
          usuario ?? "local",
        );
      } catch (e) {
        if (e instanceof ErrorDecision) throw new ErrorHttp(400, e.message);
        throw e;
      }
      const revision = await orq.reabrirDecision(observacion, vigente.id, registrada.id as string);
      return json({ reabierta: registrada, revision });
    }
    if(!c && ((m==="POST" && (b==="proponer-desvio"||b==="aprobar-desvio"))||(m==="GET" && b==="desvio.ifc"))){
      if(!usuario)throw new ErrorHttp(401,"Inicia sesión para gestionar el desvío.")
      const rev=await orq.ver()
      const datos=m==="POST"?await cuerpo<{observacion?:string;id?:string;permitirReubicacion?:boolean;confirmarExtremos?:boolean}>(req):rev.desvio
      if(!datos || typeof datos.observacion!=="string")throw new ErrorHttp(409,"Falta el hallazgo o la aprobación.")
      const cache=new Map<string,ReturnType<typeof leerExtraccion>>()
      const leer=(vid:string)=>{if(!cache.has(vid))cache.set(vid,leerExtraccion(env.FILES,vid));return cache.get(vid)!}
      const propuesta=await proponer(rev,datos.observacion,leer,m==="GET"?!!rev.desvio?.reubicado:("permitirReubicacion" in datos && datos.permitirReubicacion===true))
      if(b==="proponer-desvio")return json(propuesta)
      if(datos.id!==propuesta.id)throw new ErrorHttp(409,"La geometría cambió. Solicita otra propuesta.")
      if(b==="aprobar-desvio"){
        if(propuesta.libres && !("confirmarExtremos" in datos && datos.confirmarExtremos===true))throw new ErrorHttp(409,"Confirma la función de los extremos antes de aprobar.")
        const resultado=await orq.aprobarDesvio(propuesta,usuario,JSON.stringify(rev))
        if(typeof resultado==="string")throw new ErrorHttp(409,resultado)
        return json(resultado)
      }
      return respuestaIfc(generar(rev,leer,false,propuesta.ruta),"Muzubi-desvio-"+rev.id+".ifc",false)
    }
    if (m === "GET" && b === "revision.ifc") {
      const rev = await orq.ver();
      const original = url.searchParams.get("original") === "1";
      const decisiones = !original && rev.observaciones.some(o => o.decision)
        ? decisionesDeRevision(rev.observaciones, await new RegistroDecisiones(env.DB).listar({
            proyecto: rev.proyecto_id, incluir_reemplazadas: true,
          }) as unknown as DecisionLeida[])
        : [];
      if (rev.modelo3d) {
        const { docs, altura, anclas } = rev.modelo3d;
        const proyecto = await leerProyecto(env.FILES, rev.proyecto_id);
        const cache = new Map<string,ReturnType<typeof leerExtraccion>>();
        const leer = (vid: string) => {
          if (!cache.has(vid)) cache.set(vid, leerExtraccion(env.FILES, vid));
          return cache.get(vid)!;
        };
        const {rutas,cambios} = original ? {rutas:[],cambios:[]} : await actualizarIfc(rev,decisiones,leer);
        const partes = modelo3d(
          rev.proyecto_id, proyecto.nombre, docs, lecturaModelo(leer, rev.modelo3d), rev.unidad_ifc,
          altura, new Map(Object.entries(anclas)), false, rev.modelo3d.contornosEstructurales === true, rutas, cambios,
        );
        return respuestaIfc(partes, (cambios.length ? "Muzubi-actualizado-" : "koji-")+rev.id+".ifc", false);
      }
      const [x, proyecto] = await Promise.all([leerExtraccion(env.FILES, rev.version_id), leerProyecto(env.FILES, rev.proyecto_id)]);
      const secundaria = rev.version_ids?.[1];
      const otro = secundaria ? await leerExtraccion(env.FILES, secundaria) : undefined;
      return new Response(generarIfc(rev, x, proyecto.nombre, otro, decisiones), {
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

async function respuestaIfc(partes: AsyncGenerator<string, void>, nombre: string, geometria: boolean) {
  const encoder = new TextEncoder();
  const primero = await partes.next();
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) { if (!primero.done) controller.enqueue(encoder.encode(primero.value)); },
    async pull(controller) {
      const parte = await partes.next();
      if (parte.done) controller.close();
      else controller.enqueue(encoder.encode(parte.value));
    },
    async cancel() { await partes.return(undefined); },
  }), {headers:{"content-type":geometria ? "application/json" : "application/x-step","content-disposition":'attachment; filename="'+nombre+'"', "cache-control":"no-store"}});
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
