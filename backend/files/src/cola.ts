// Cola FIFO de preprocesamiento sobre la tabla `trabajos` de D1 (sin Cloudflare Queues).
import { ahora, type FilaVersion } from "./datos";
import { leerDwg } from "./dwg";
import { ErrorDeContenido } from "./errores";
import { leerConIA } from "./lectura-ia";
import { leerNorma } from "./norma";
import { extraerPlano, firmaVersion, nombreVersionCad } from "./plano";
import { vistaPlano } from "./svg";
import type { Alcance, Env, PlanoExtraccion, ResumenVersion, TipoDocumento } from "./tipos";

const MAX_INTENTOS = 3;
const TOMADO_VENCE_MS = 5 * 60_000;

interface FilaTrabajo { id: number; version_id: string; estado: string; intentos: number }
type VersionConDocumento = FilaVersion & { proyecto_id: string; tipo: TipoDocumento; alcance: Alcance | null };

/** Prefijo en R2 de una versión: proyectos/{pid}/documentos/{did}/v{N}. */
export function carpetaVersion(proyecto: string, documento: string, numero: number): string {
  return `proyectos/${proyecto}/documentos/${documento}/v${numero}`;
}

export const extensionDe = (archivo: string) => archivo.split(".").pop()?.toLowerCase() ?? "";

/** Toma el siguiente trabajo con una sola sentencia (no hay dos workers que tomen el mismo). */
async function tomar(db: D1Database): Promise<FilaTrabajo | null> {
  const vence = new Date(Date.now() - TOMADO_VENCE_MS).toISOString();
  return db
    .prepare(
      `UPDATE trabajos SET estado = 'tomado', tomado_en = ?1, intentos = intentos + 1
       WHERE id = (SELECT id FROM trabajos
                   WHERE estado = 'pendiente' OR (estado = 'tomado' AND tomado_en < ?2)
                   ORDER BY id LIMIT 1)
       RETURNING id, version_id, estado, intentos`,
    )
    .bind(ahora(), vence)
    .first<FilaTrabajo>();
}

/** Procesa trabajos en orden de llegada hasta vaciar la cola o gastar el presupuesto de tiempo. */
export async function procesarCola(env: Env, presupuestoMs = 25_000): Promise<number> {
  const inicio = Date.now();
  let procesados = 0;
  while (Date.now() - inicio < presupuestoMs) {
    const t = await tomar(env.DB);
    if (!t) break;
    await procesarTrabajo(env, t);
    procesados++;
  }
  return procesados;
}

async function procesarTrabajo(env: Env, t: FilaTrabajo): Promise<void> {
  const db = env.DB;
  const v = await db
    .prepare(
      `SELECT v.*, d.proyecto_id, d.tipo, d.alcance FROM versiones v JOIN documentos d ON d.id = v.documento_id WHERE v.id = ?`,
    )
    .bind(t.version_id)
    .first<VersionConDocumento>();
  if (!v) {
    await db.prepare(`UPDATE trabajos SET estado = 'error', error = 'La versión no existe', terminado_en = ? WHERE id = ?`).bind(ahora(), t.id).run();
    return;
  }
  if (t.intentos > MAX_INTENTOS) {
    await terminarConError(db, t, v.id, `Se agotaron los ${MAX_INTENTOS} intentos de procesamiento.`);
    return;
  }

  await db.prepare(`UPDATE versiones SET estado = 'procesando' WHERE id = ?`).bind(v.id).run();
  try {
    const carpeta = carpetaVersion(v.proyecto_id, v.documento_id, v.numero);
    const original = await env.BUCKET.get(`${carpeta}/original/${v.archivo}`);
    if (!original) throw new ErrorDeContenido("El archivo original no está en el almacenamiento.");
    const bytes = new Uint8Array(await original.arrayBuffer());
    const resumen = v.tipo === "plano" ? await procesarPlano(env, carpeta, v, bytes) : await procesarNorma(env, carpeta, v, bytes);
    const fin = ahora();
    await db.batch([
      db.prepare(`UPDATE versiones SET estado = 'listo', resumen = ?, procesado_en = ?, error = NULL WHERE id = ?`).bind(JSON.stringify(resumen), fin, v.id),
      db.prepare(`UPDATE trabajos SET estado = 'hecho', terminado_en = ?, error = NULL WHERE id = ?`).bind(fin, t.id),
    ]);
  } catch (e) {
    const mensaje = e instanceof Error ? e.message : String(e);
    if (e instanceof ErrorDeContenido || t.intentos >= MAX_INTENTOS) {
      await terminarConError(db, t, v.id, mensaje);
    } else {
      console.error(`Trabajo ${t.id}, intento ${t.intentos}:`, e);
      await db.batch([
        db.prepare(`UPDATE versiones SET estado = 'en_cola' WHERE id = ?`).bind(v.id),
        db.prepare(`UPDATE trabajos SET estado = 'pendiente', error = ? WHERE id = ?`).bind(mensaje, t.id),
      ]);
    }
  }
}

async function terminarConError(db: D1Database, t: FilaTrabajo, versionId: string, mensaje: string) {
  const fin = ahora();
  await db.batch([
    db.prepare(`UPDATE versiones SET estado = 'error', error = ?, procesado_en = ? WHERE id = ?`).bind(mensaje, fin, versionId),
    db.prepare(`UPDATE trabajos SET estado = 'error', error = ?, terminado_en = ? WHERE id = ?`).bind(mensaje, fin, t.id),
  ]);
}

async function extraerCad(env: Env, bytes: Uint8Array, formato: "dwg" | "dxf"): Promise<PlanoExtraccion> {
  // Con el binding, nunca reservar primero los 96 MiB del WASM del Worker.
  if (!env.CAD) {
    const base = await leerDwg(bytes, formato);
    return extraerPlano(base, formato, nombreVersionCad(firmaVersion(bytes, formato)));
  }
  const lector = env.CAD.getByName("lector");
  const r = await lector.fetch("http://cad/" + formato, { method: "POST", body: bytes });
  if (r.status === 422) throw new ErrorDeContenido("LibreDWG no pudo interpretar el archivo. Verifica el formato y las referencias.");
  if (!r.ok) throw new Error("Lector CAD no disponible (" + r.status + ")");
  return r.json<PlanoExtraccion>();
}

async function procesarPlano(env: Env, carpeta: string, v: FilaVersion, bytes: Uint8Array): Promise<ResumenVersion> {
  const formato = extensionDe(v.archivo) === "dxf" ? "dxf" : "dwg";
  const x = await extraerCad(env, bytes, formato);
  // La IA complementa la lectura (capas por disciplina, usos de recintos). Si falla, sigue sin ella.
  try {
    x.ia = await leerConIA(env, x);
  } catch (e) {
    x.ia = null;
    x.advertencias.push(`No hay lectura con IA: ${e instanceof Error ? e.message : String(e)}.`);
  }
  await Promise.all([
    env.BUCKET.put(`${carpeta}/extraccion.json`, JSON.stringify(x), { httpMetadata: { contentType: "application/json" } }),
    env.BUCKET.put(`${carpeta}/vista.svg`, vistaPlano(x.entidades, x.limites), { httpMetadata: { contentType: "image/svg+xml" } }),
  ]);
  return {
    tipo: "plano", capas: x.capas.length, entidades: x.entidades.length, textos: x.textos.length,
    recintos: x.recintos.length, bloques: x.bloques.length, version_cad: x.version_cad,
  };
}

async function procesarNorma(env: Env, carpeta: string, v: VersionConDocumento, bytes: Uint8Array): Promise<ResumenVersion> {
  const { extraccion: x, paginas, titulo } = await leerNorma(bytes, extensionDe(v.archivo), v.alcance ?? "local");
  const db = env.DB;
  // Si es un reintento, se borran los fragmentos del intento anterior.
  const sentencias = [db.prepare(`DELETE FROM fragmentos WHERE version_id = ?`).bind(v.id)];
  for (const f of x.fragmentos) {
    sentencias.push(
      db.prepare(`INSERT INTO fragmentos (version_id, orden, titulo, texto, pagina) VALUES (?, ?, ?, ?, ?)`).bind(v.id, f.orden, f.titulo, f.texto, f.pagina),
    );
  }
  for (let i = 0; i < sentencias.length; i += 100) await db.batch(sentencias.slice(i, i + 100));
  await env.BUCKET.put(`${carpeta}/extraccion.json`, JSON.stringify(x), { httpMetadata: { contentType: "application/json" } });
  return { tipo: "norma", caracteres: x.markdown.length, fragmentos: x.fragmentos.length, paginas, titulo };
}
