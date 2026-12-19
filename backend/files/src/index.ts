// Worker koji-ai-files: API del administrador de archivos (docs/archivos/contrato.md).
export { LectorCad } from "./lector-cad";
import { carpetaVersion, procesarCola } from "./cola";
import { detectarChoques, ORDEN_NIVEL } from "./choques";
import { compararNormas, compararPlanos } from "./comparar";
import { ahora, aVersion, cargarCuentas, documentosCon, usuarioDe, usuarioPorId, USUARIOS, type FilaVersion } from "./datos";
import { ErrorHttp } from "./errores";
import { consultaFts } from "./fragmentos";
import { subir } from "./subidas";
import type {
  ChoquesPlano,
  Alcance, Comparacion, DocumentoDetalle, Env, Evento, NormaExtraccion, PlanoExtraccion, Proyecto, ProyectoDetalle,
  ResultadoBusqueda, ResumenVersion, TipoDocumento, Trabajo,
} from "./tipos";

interface Contexto { req: Request; env: Env; ctx: ExecutionContext; p: Record<string, string>; url: URL }
type Manejador = (c: Contexto) => Promise<Response>;

const rutas: { metodo: string; re: RegExp; nombres: string[]; fn: Manejador }[] = [];
function ruta(metodo: string, patron: string, fn: Manejador) {
  const nombres: string[] = [];
  const re = new RegExp(
    "^/api/archivos" + patron.replace(/:(\w+)/g, (_, n: string) => (nombres.push(n), "([^/]+)")).replace(/\./g, "\\.") + "/?$",
  );
  rutas.push({ metodo, re, nombres, fn });
}

const json = (datos: unknown, estado = 200) => Response.json(datos, { status: estado });

// ---------- Usuarios y proyectos ----------

ruta("GET", "/usuarios", async () => json(USUARIOS));

const SQL_PROYECTOS = `
  SELECT p.*,
    (SELECT COUNT(*) FROM documentos d WHERE d.proyecto_id = p.id AND d.tipo = 'plano') AS n_planos,
    (SELECT COUNT(*) FROM documentos d WHERE d.proyecto_id = p.id AND d.tipo = 'norma') AS n_normas,
    COALESCE((SELECT MAX(v.subido_en) FROM versiones v JOIN documentos d ON d.id = v.documento_id
              WHERE d.proyecto_id = p.id), p.creado_en) AS actualizado_en
  FROM proyectos p`;
type FilaProyecto = Omit<Proyecto, "creado_por"> & { creado_por: string };
const aProyecto = (f: FilaProyecto): Proyecto => ({ ...f, creado_por: usuarioPorId(f.creado_por) });

ruta("GET", "/proyectos", async ({ env }) => {
  const { results } = await env.DB.prepare(`${SQL_PROYECTOS} ORDER BY actualizado_en DESC`).all<FilaProyecto>();
  return json(results.map(aProyecto));
});

ruta("POST", "/proyectos", async ({ req, env }) => {
  const cuerpo = (await req.json().catch(() => null)) as { nombre?: unknown; descripcion?: unknown } | null;
  const nombre = typeof cuerpo?.nombre === "string" ? cuerpo.nombre.trim() : "";
  if (!nombre) throw new ErrorHttp(400, "El proyecto necesita un nombre.");
  if (nombre.length > 120) throw new ErrorHttp(400, "El nombre del proyecto no puede pasar de 120 caracteres.");
  const descripcion = typeof cuerpo?.descripcion === "string" ? cuerpo.descripcion.trim().slice(0, 2000) : "";
  const id = crypto.randomUUID();
  await env.DB.prepare(`INSERT INTO proyectos (id, nombre, descripcion, creado_en, creado_por) VALUES (?, ?, ?, ?, ?)`)
    .bind(id, nombre, descripcion, ahora(), usuarioDe(req).id)
    .run();
  return json(await proyecto(env, id), 201);
});

async function proyecto(env: Env, id: string): Promise<Proyecto> {
  const f = await env.DB.prepare(`${SQL_PROYECTOS} WHERE p.id = ?`).bind(id).first<FilaProyecto>();
  if (!f) throw new ErrorHttp(404, "El proyecto no existe.");
  return aProyecto(f);
}

ruta("PATCH", "/proyectos/:pid", async ({ req, env, p }) => {
  await proyecto(env, p.pid);
  const cuerpo = (await req.json().catch(() => null)) as { nombre?: unknown; descripcion?: unknown } | null;
  const nombre = typeof cuerpo?.nombre === "string" ? cuerpo.nombre.trim() : undefined;
  if (nombre !== undefined && !nombre) throw new ErrorHttp(400, "El proyecto necesita un nombre.");
  if (nombre && nombre.length > 120) throw new ErrorHttp(400, "El nombre del proyecto no puede pasar de 120 caracteres.");
  const descripcion = typeof cuerpo?.descripcion === "string" ? cuerpo.descripcion.trim().slice(0, 2000) : undefined;
  await env.DB.prepare(`UPDATE proyectos SET nombre = COALESCE(?, nombre), descripcion = COALESCE(?, descripcion) WHERE id = ?`)
    .bind(nombre ?? null, descripcion ?? null, p.pid)
    .run();
  return json(await proyecto(env, p.pid));
});

/**
 * Borra el proyecto con todo lo que cuelga de él: documentos, versiones, trabajos, fragmentos,
 * revisiones, decisiones y contextos de agente, y sus archivos en el bucket. No se puede deshacer.
 */
ruta("DELETE", "/proyectos/:pid", async ({ env, p }) => {
  await proyecto(env, p.pid);
  const deVersiones = `version_id IN (SELECT v.id FROM versiones v JOIN documentos d ON d.id = v.documento_id WHERE d.proyecto_id = ?)`;
  // Las tablas de agentes y decisiones vienen de otras migraciones: solo se limpian si existen.
  const { results: tablas } = await env.DB.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all<{ name: string }>();
  const hay = new Set(tablas.map((t) => t.name));
  const sentencias: [string, string][] = [
    ["fragmentos", `DELETE FROM fragmentos WHERE ${deVersiones}`],
    ["trabajos", `DELETE FROM trabajos WHERE ${deVersiones}`],
    ["revisiones", `DELETE FROM revisiones WHERE proyecto_id = ?`],
    ["decisiones", `DELETE FROM decisiones WHERE proyecto_id = ?`],
    ["contextos_agente", `DELETE FROM contextos_agente WHERE proyecto_id = ?`],
    ["versiones", `DELETE FROM versiones WHERE documento_id IN (SELECT id FROM documentos WHERE proyecto_id = ?)`],
    ["documentos", `DELETE FROM documentos WHERE proyecto_id = ?`],
    ["proyectos", `DELETE FROM proyectos WHERE id = ?`],
  ];
  // En un solo lote: o se borra todo, o nada.
  await env.DB.batch(sentencias.filter(([t]) => hay.has(t)).map(([, sql]) => env.DB.prepare(sql).bind(p.pid)));
  // Los archivos del bucket, de a páginas.
  let cursor: string | undefined;
  do {
    const lista = await env.BUCKET.list({ prefix: `proyectos/${p.pid}/`, cursor });
    if (lista.objects.length) await env.BUCKET.delete(lista.objects.map((o) => o.key));
    cursor = lista.truncated ? lista.cursor : undefined;
  } while (cursor);
  return json({ borrado: p.pid });
});

ruta("GET", "/proyectos/:pid", async ({ env, p }) => {
  const detalle: ProyectoDetalle = { ...(await proyecto(env, p.pid)), documentos: await documentosCon(env.DB, { proyecto: p.pid }) };
  return json(detalle);
});

ruta("POST", "/proyectos/:pid/subidas", async ({ req, env, ctx, p }) => json(await subir(req, env, ctx, p.pid, usuarioDe(req)), 201));

// ---------- Actividad ----------

function detalleProcesado(resumen: string | null): string {
  if (!resumen) return "Procesado";
  const r = JSON.parse(resumen) as ResumenVersion;
  return r.tipo === "plano"
    ? `${r.capas} capas, ${r.entidades} entidades, ${r.textos} textos, ${r.recintos} recintos`
    : `${r.fragmentos} fragmentos, ${r.caracteres} caracteres${r.paginas ? `, ${r.paginas} páginas` : ""}`;
}

ruta("GET", "/proyectos/:pid/actividad", async ({ env, p }) => {
  await proyecto(env, p.pid);
  const { results } = await env.DB.prepare(
    `SELECT * FROM (
       SELECT 'subida' AS tipo, d.id AS d_id, d.nombre, d.tipo AS d_tipo, v.numero, v.subido_por AS usuario,
              v.subido_en AS en, v.mensaje AS detalle, v.conflicto, NULL AS resumen
       FROM versiones v JOIN documentos d ON d.id = v.documento_id WHERE d.proyecto_id = ?1
       UNION ALL
       SELECT CASE v.estado WHEN 'listo' THEN 'procesado' ELSE 'error' END, d.id, d.nombre, d.tipo, v.numero, NULL,
              v.procesado_en, COALESCE(v.error, ''), 0, v.resumen
       FROM versiones v JOIN documentos d ON d.id = v.documento_id
       WHERE d.proyecto_id = ?1 AND v.estado IN ('listo', 'error') AND v.procesado_en IS NOT NULL
     ) ORDER BY en DESC LIMIT 30`,
  )
    .bind(p.pid)
    .all<{ tipo: Evento["tipo"]; d_id: string; nombre: string; d_tipo: TipoDocumento; numero: number; usuario: string | null; en: string; detalle: string; conflicto: number; resumen: string | null }>();
  const eventos: Evento[] = results.map((r) => ({
    tipo: r.tipo,
    documento: { id: r.d_id, nombre: r.nombre, tipo: r.d_tipo },
    version: r.numero,
    usuario: r.usuario ? usuarioPorId(r.usuario) : null,
    en: r.en,
    detalle: r.tipo === "subida" ? r.detalle + (r.conflicto ? " (en conflicto)" : "") : r.tipo === "procesado" ? detalleProcesado(r.resumen) : r.detalle,
  }));
  return json(eventos);
});

// ---------- Búsqueda en normas ----------

const escaparHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

ruta("GET", "/proyectos/:pid/normas/buscar", async ({ env, p, url }) => {
  await proyecto(env, p.pid);
  const consulta = consultaFts(url.searchParams.get("q") ?? "");
  if (!consulta) return json([]);
  // snippet() marca con \u0001…\u0002; se escapa el HTML y luego se cambian por <mark>.
  const { results } = await env.DB.prepare(
    `SELECT d.id AS d_id, d.nombre, d.alcance, v.numero, f.orden, f.titulo, f.texto, f.pagina,
            snippet(fragmentos_fts, -1, char(1), char(2), '…', 24) AS extracto
     FROM fragmentos_fts
     JOIN fragmentos f ON f.id = fragmentos_fts.rowid
     JOIN versiones v ON v.id = f.version_id
     JOIN documentos d ON d.id = v.documento_id
     WHERE fragmentos_fts MATCH ?1 AND d.proyecto_id = ?2 AND d.tipo = 'norma'
       AND v.numero = (SELECT MAX(x.numero) FROM versiones x WHERE x.documento_id = d.id AND x.estado = 'listo')
     ORDER BY bm25(fragmentos_fts)
     LIMIT 30`,
  )
    .bind(consulta, p.pid)
    .all<{ d_id: string; nombre: string; alcance: Alcance | null; numero: number; orden: number; titulo: string | null; texto: string; pagina: number | null; extracto: string }>();
  const salida: ResultadoBusqueda[] = results.map((r) => ({
    documento: { id: r.d_id, nombre: r.nombre, alcance: r.alcance ?? "local" },
    version: r.numero,
    fragmento: { orden: r.orden, titulo: r.titulo, texto: r.texto, pagina: r.pagina },
    extracto: escaparHtml(r.extracto).replace(/\u0001/g, "<mark>").replace(/\u0002/g, "</mark>"),
  }));
  return json(salida);
});

// ---------- Documentos y versiones ----------

async function versiones(env: Env, documentoId: string): Promise<FilaVersion[]> {
  const { results } = await env.DB.prepare(`SELECT * FROM versiones WHERE documento_id = ? ORDER BY numero DESC`).bind(documentoId).all<FilaVersion>();
  return results;
}

ruta("GET", "/documentos/:did", async ({ env, p }) => {
  const [doc] = await documentosCon(env.DB, { documento: p.did });
  if (!doc) throw new ErrorHttp(404, "El documento no existe.");
  const detalle: DocumentoDetalle = { ...doc, versiones: (await versiones(env, p.did)).map(aVersion) };
  return json(detalle);
});

type VersionUbicada = FilaVersion & { proyecto_id: string; tipo: TipoDocumento };

async function versionUbicada(env: Env, where: string, ...args: unknown[]): Promise<VersionUbicada | null> {
  return env.DB.prepare(`SELECT v.*, d.proyecto_id, d.tipo FROM versiones v JOIN documentos d ON d.id = v.documento_id WHERE ${where}`)
    .bind(...args)
    .first<VersionUbicada>();
}

async function versionPorId(env: Env, id: string): Promise<VersionUbicada> {
  const v = await versionUbicada(env, "v.id = ?", id);
  if (!v) throw new ErrorHttp(404, "La versión no existe.");
  return v;
}

const carpeta = (v: VersionUbicada) => carpetaVersion(v.proyecto_id, v.documento_id, v.numero);

function exigirLista(v: VersionUbicada) {
  if (v.estado !== "listo") {
    throw new ErrorHttp(409, v.estado === "error" ? `La versión ${v.numero} no se pudo procesar: ${v.error}` : `La versión ${v.numero} aún no está procesada (${v.estado}).`);
  }
}

async function leerR2(env: Env, clave: string): Promise<R2ObjectBody> {
  const obj = await env.BUCKET.get(clave);
  if (!obj) throw new ErrorHttp(404, "El archivo no está en el almacenamiento.");
  return obj;
}

ruta("GET", "/versiones/:vid", async ({ env, p }) => json(aVersion(await versionPorId(env, p.vid))));

// Vuelve a procesar una versión terminada (lista o con error), por ejemplo un plano procesado antes
// de que la extracción trajera la geometría de los bloques. El original no cambia; la extracción,
// la vista y los fragmentos se reemplazan. Encolar y crear el trabajo van en una sola transacción.
ruta("POST", "/versiones/:vid/reprocesar", async ({ env, ctx, p }) => {
  await versionPorId(env, p.vid);
  const [actualizada] = await env.DB.batch([
    env.DB.prepare(`UPDATE versiones SET estado = 'en_cola', error = NULL WHERE id = ? AND estado IN ('listo', 'error')`).bind(p.vid),
    env.DB.prepare(`INSERT INTO trabajos (version_id, estado, creado_en) SELECT ?, 'pendiente', ? WHERE changes() = 1`).bind(p.vid, ahora()),
  ]);
  if (actualizada.meta.changes !== 1) throw new ErrorHttp(409, "La versión ya está en cola o procesándose.");
  ctx.waitUntil(procesarCola(env));
  return json(aVersion(await versionPorId(env, p.vid)), 202);
});

ruta("GET", "/versiones/:vid/descargar", async ({ env, p }) => {
  const v = await versionPorId(env, p.vid);
  const obj = await leerR2(env, `${carpeta(v)}/original/${v.archivo}`);
  return new Response(obj.body, {
    headers: {
      "Content-Type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "Content-Length": String(obj.size),
      "Content-Disposition": `attachment; filename="${v.archivo.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(v.archivo)}`,
    },
  });
});

ruta("GET", "/versiones/:vid/extraccion", async ({ env, p }) => {
  const v = await versionPorId(env, p.vid);
  exigirLista(v);
  const obj = await leerR2(env, `${carpeta(v)}/extraccion.json`);
  return new Response(obj.body, { headers: { "Content-Type": "application/json" } });
});

ruta("GET", "/versiones/:vid/choques", async ({ env, p }) => {
  const v = await versionPorId(env, p.vid);
  if (v.tipo !== "plano") throw new ErrorHttp(404, "Solo los planos tienen choques.");
  exigirLista(v);
  const clave = `${carpeta(v)}/choques.json`;
  const guardado = await env.BUCKET.get(clave);
  if (guardado) {
    const c = await guardado.json<ChoquesPlano & { procesado_en?: string | null }>();
    if (c.procesado_en === v.procesado_en) return json(c);
  }
  const ex = await (await leerR2(env, `${carpeta(v)}/extraccion.json`)).json<PlanoExtraccion>();
  const r = detectarChoques(ex.entidades);
  const grupos = [...r.grupos].sort((x, y) => ORDEN_NIVEL[x.nivel] - ORDEN_NIVEL[y.nivel] || y.choques - x.choques);
  const por_nivel = { grave: 0, medio: 0, agudo: 0 };
  for (const g of grupos) por_nivel[g.nivel]++;
  const salida: ChoquesPlano = {
    grupos: grupos.slice(0, 200),
    total: grupos.length,
    por_nivel,
    revisados: { cuerpos: r.cuerpos, fierros: r.fierros, tuberias: r.tuberias },
    advertencias: r.advertencias,
  };
  await env.BUCKET.put(clave, JSON.stringify({ ...salida, procesado_en: v.procesado_en }), { httpMetadata: { contentType: "application/json" } });
  return json(salida);
});

ruta("GET", "/versiones/:vid/vista.svg", async ({ env, p }) => {
  const v = await versionPorId(env, p.vid);
  if (v.tipo !== "plano") throw new ErrorHttp(404, "Solo los planos tienen vista.");
  exigirLista(v);
  const obj = await leerR2(env, `${carpeta(v)}/vista.svg`);
  return new Response(obj.body, { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "private, max-age=3600" } });
});

ruta("GET", "/documentos/:did/comparar", async ({ env, p, url }) => {
  const [na, nb] = ["a", "b"].map((k) => Number(url.searchParams.get(k)));
  if (!Number.isInteger(na) || !Number.isInteger(nb)) throw new ErrorHttp(400, "Indica las versiones a comparar con ?a=N&b=M.");
  const [va, vb] = await Promise.all([na, nb].map((n) => versionUbicada(env, "v.documento_id = ? AND v.numero = ?", p.did, n)));
  if (!va || !vb) throw new ErrorHttp(404, `No existe la versión ${!va ? na : nb} de este documento.`);
  exigirLista(va);
  exigirLista(vb);
  const [xa, xb] = await Promise.all([va, vb].map(async (v) => (await leerR2(env, `${carpeta(v)}/extraccion.json`)).json<PlanoExtraccion | NormaExtraccion>()));
  const base = { a: aVersion(va), b: aVersion(vb) };
  let r: Comparacion;
  if (xa.tipo === "plano" && xb.tipo === "plano") r = { tipo: "plano", ...base, ...compararPlanos(xa.entidades, xb.entidades) };
  else if (xa.tipo === "norma" && xb.tipo === "norma") r = { tipo: "norma", ...base, ...compararNormas(xa.markdown, xb.markdown) };
  else throw new ErrorHttp(400, "Las versiones no son del mismo tipo.");
  return json(r);
});

// ---------- Cola ----------

ruta("GET", "/cola", async ({ env }) => {
  const { results } = await env.DB.prepare(
    `SELECT t.id, t.estado, t.intentos, t.creado_en, v.id AS v_id, v.numero, d.id AS d_id, d.nombre AS d_nombre, d.tipo,
            p.id AS p_id, p.nombre AS p_nombre,
            CASE WHEN t.estado = 'pendiente'
                 THEN (SELECT COUNT(*) FROM trabajos x WHERE x.estado = 'pendiente' AND x.id <= t.id) END AS posicion
     FROM trabajos t
     JOIN versiones v ON v.id = t.version_id
     JOIN documentos d ON d.id = v.documento_id
     JOIN proyectos p ON p.id = d.proyecto_id
     ORDER BY t.id DESC LIMIT 50`,
  ).all<{ id: number; estado: Trabajo["estado"]; intentos: number; creado_en: string; v_id: string; numero: number; d_id: string; d_nombre: string; tipo: TipoDocumento; p_id: string; p_nombre: string; posicion: number | null }>();
  const trabajos: Trabajo[] = results.map((r) => ({
    id: r.id, posicion: r.posicion, estado: r.estado, intentos: r.intentos, creado_en: r.creado_en,
    version: { id: r.v_id, numero: r.numero },
    documento: { id: r.d_id, nombre: r.d_nombre, tipo: r.tipo },
    proyecto: { id: r.p_id, nombre: r.p_nombre },
  }));
  return json(trabajos);
});

ruta("POST", "/cola/procesar", async ({ env }) => json({ procesados: await procesarCola(env) }));

// ---------- Entrada del Worker ----------

export default {
  async fetch(req, env, ctx): Promise<Response> {
    const url = new URL(req.url);
    let rutaEncontrada = false;
    for (const r of rutas) {
      const m = r.re.exec(url.pathname);
      if (!m) continue;
      rutaEncontrada = true;
      if (r.metodo !== req.method) continue;
      const p: Record<string, string> = {};
      r.nombres.forEach((n, i) => (p[n] = decodeURIComponent(m[i + 1])));
      try {
        await cargarCuentas(env.DB);
        return await r.fn({ req, env, ctx, p, url });
      } catch (e) {
        if (e instanceof ErrorHttp) return json({ error: e.message }, e.estado);
        console.error(e);
        return json({ error: `Error interno: ${e instanceof Error ? e.message : String(e)}` }, 500);
      }
    }
    return rutaEncontrada ? json({ error: "Método no permitido." }, 405) : json({ error: "Ruta no encontrada." }, 404);
  },

  async scheduled(_evento, env, ctx) {
    ctx.waitUntil(procesarCola(env, 10 * 60_000));
  },
} satisfies ExportedHandler<Env>;
