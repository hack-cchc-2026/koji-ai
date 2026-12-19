// Subida de archivos: valida, guarda el original en R2, crea la versión y la encola.
import { carpetaVersion, extensionDe, procesarCola } from "./cola";
import { ahora, aVersion, documentosCon, type FilaDocumento, type FilaVersion } from "./datos";
import { ErrorHttp } from "./errores";
import { limpiarNombreArchivo, validarContenido } from "./validacion";
import type { Alcance, Env, ResultadoSubida, TipoDocumento, Usuario } from "./tipos";

const MB = 1024 * 1024;
const TIPO_POR_EXTENSION: Record<string, TipoDocumento> = { dwg: "plano", dxf: "plano", pdf: "norma", docx: "norma", txt: "norma", md: "norma", html: "norma", htm: "norma" };
// Planos: un Worker tiene 128 MB y LibreDWG usa hasta 96 MB (scripts/preparar-libredwg.mjs). Un
// DXF de 10 MB ya llena LibreDWG; sobre 15 MB se rechaza al subir en vez de fallar al procesar.
const LIMITE: Record<TipoDocumento, number> = { plano: 15 * MB, norma: 25 * MB };
const CONSEJO: Record<TipoDocumento, string> = {
  plano: " Límpialo en AutoCAD (PURGE y AUDIT) o divídelo por nivel o especialidad.",
  norma: "",
};
const MIME: Record<string, string> = {
  dwg: "application/acad", dxf: "application/dxf", pdf: "application/pdf", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8",
  html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

const texto = (f: FormData, campo: string) => {
  const v = f.get(campo);
  return typeof v === "string" && v.trim() ? v.trim() : null;
};

export async function subir(req: Request, env: Env, ctx: ExecutionContext, proyectoId: string, usuario: Usuario): Promise<ResultadoSubida> {
  const db = env.DB;
  const proyecto = await db.prepare(`SELECT id FROM proyectos WHERE id = ?`).bind(proyectoId).first();
  if (!proyecto) throw new ErrorHttp(404, "El proyecto no existe.");

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    throw new ErrorHttp(400, "La subida debe ser multipart/form-data.");
  }
  const archivo = form.get("archivo");
  if (!archivo || typeof archivo === "string") throw new ErrorHttp(400, "Falta el campo «archivo».");

  const nombreArchivo = limpiarNombreArchivo(archivo.name);
  const ext = extensionDe(nombreArchivo);
  const tipo = TIPO_POR_EXTENSION[ext];
  if (!tipo || !nombreArchivo.includes(".")) {
    throw new ErrorHttp(400, "Tipo de archivo no soportado. Planos: .dwg o .dxf. Normas: .pdf, .docx, .html, .txt o .md.");
  }
  if (archivo.size === 0) throw new ErrorHttp(400, "El archivo está vacío.");
  if (archivo.size > LIMITE[tipo]) throw new ErrorHttp(413, `El archivo supera el límite de ${LIMITE[tipo] / MB} MB para ${tipo}s.${CONSEJO[tipo]}`);

  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const invalido = validarContenido(ext, bytes);
  if (invalido) throw new ErrorHttp(400, invalido);

  const nombre = (texto(form, "nombre") ?? nombreArchivo.replace(/\.[^.]+$/, "")).slice(0, 200);
  const alcanceCampo = texto(form, "alcance");
  if (alcanceCampo && alcanceCampo !== "general" && alcanceCampo !== "local") {
    throw new ErrorHttp(400, "«alcance» debe ser general o local.");
  }
  const alcance: Alcance | null = tipo === "norma" ? ((alcanceCampo as Alcance | null) ?? "local") : null;
  const baseCampo = texto(form, "version_base");
  const versionBase = baseCampo === null ? null : Number(baseCampo);
  if (versionBase !== null && (!Number.isInteger(versionBase) || versionBase < 0)) {
    throw new ErrorHttp(400, "«version_base» debe ser un número entero.");
  }
  const mensaje = texto(form, "mensaje");

  const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const instante = ahora();

  // Documento: se crea si no existe (el UNIQUE evita duplicados si dos suben a la vez).
  const insertado = await db
    .prepare(
      `INSERT INTO documentos (id, proyecto_id, tipo, nombre, alcance, creado_en) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (proyecto_id, tipo, nombre) DO NOTHING`,
    )
    .bind(crypto.randomUUID(), proyectoId, tipo, nombre, alcance, instante)
    .run();
  const documento = (await db
    .prepare(`SELECT * FROM documentos WHERE proyecto_id = ? AND tipo = ? AND nombre = ?`)
    .bind(proyectoId, tipo, nombre)
    .first<FilaDocumento>())!;
  const nuevoDocumento = insertado.meta.changes === 1;
  if (!nuevoDocumento && alcanceCampo && documento.alcance !== alcance) {
    await db.prepare(`UPDATE documentos SET alcance = ? WHERE id = ?`).bind(alcance, documento.id).run();
  }

  const version = await insertarVersion(db, {
    id: crypto.randomUUID(), documento: documento.id, archivo: nombreArchivo, tamano: bytes.length, sha256,
    mensaje, usuario: usuario.id, instante, versionBase,
  });

  const carpeta = carpetaVersion(proyectoId, documento.id, version.numero);
  try {
    await env.BUCKET.put(`${carpeta}/original/${nombreArchivo}`, bytes, {
      httpMetadata: { contentType: MIME[ext] }, customMetadata: { sha256, subido_por: usuario.id },
    });
  } catch (e) {
    await db.prepare(`DELETE FROM versiones WHERE id = ?`).bind(version.id).run();
    throw e;
  }
  await db.prepare(`INSERT INTO trabajos (version_id, estado, creado_en) VALUES (?, 'pendiente', ?)`).bind(version.id, instante).run();
  ctx.waitUntil(procesarCola(env));

  const [doc] = await documentosCon(db, { documento: documento.id });
  return {
    documento: doc, version: aVersion(version), nuevo_documento: nuevoDocumento,
    conflicto: Boolean(version.conflicto), ultima_antes: version.numero > 1 ? version.numero - 1 : null,
  };
}

interface NuevaVersion {
  id: string; documento: string; archivo: string; tamano: number; sha256: string; mensaje: string | null;
  usuario: string; instante: string; versionBase: number | null;
}

/**
 * Inserta la versión con número = último + 1 en una sola sentencia. Si otra subida tomó el
 * mismo número al mismo tiempo, el UNIQUE (documento_id, numero) falla y se reintenta.
 * `conflicto` queda en 1 si la última versión real es mayor que la que el usuario vio.
 */
export async function insertarVersion(db: D1Database, n: NuevaVersion): Promise<FilaVersion> {
  for (let intento = 0; ; intento++) {
    try {
      const fila = await db
        .prepare(
          `INSERT INTO versiones (id, documento_id, numero, archivo, tamano, sha256, mensaje, subido_por, subido_en, version_base, conflicto, estado)
           SELECT ?1, ?2, COALESCE(MAX(numero), 0) + 1, ?3, ?4, ?5,
                  COALESCE(?6, 'Versión ' || (COALESCE(MAX(numero), 0) + 1)), ?7, ?8, ?9,
                  CASE WHEN ?9 IS NOT NULL AND COALESCE(MAX(numero), 0) > ?9 THEN 1 ELSE 0 END, 'en_cola'
           FROM versiones WHERE documento_id = ?2
           RETURNING *`,
        )
        .bind(n.id, n.documento, n.archivo, n.tamano, n.sha256, n.mensaje, n.usuario, n.instante, n.versionBase)
        .first<FilaVersion>();
      return fila!;
    } catch (e) {
      if (intento < 5 && /UNIQUE/i.test(String(e))) continue;
      throw e;
    }
  }
}
