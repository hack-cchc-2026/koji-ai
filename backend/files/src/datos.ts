// Acceso a D1: usuarios simulados, filas → tipos del contrato y consultas compartidas.
import type { Alcance, Documento, EstadoVersion, ResumenVersion, TipoDocumento, Usuario, Version } from "./tipos";

export const USUARIOS: Usuario[] = [
  { id: "u-nicolas", nombre: "Nicolás", rol: "Diseño" },
  { id: "u-claudia", nombre: "Claudia", rol: "Ing. estructural" },
  { id: "u-cristobal", nombre: "Cristóbal", rol: "Ing. estructural" },
  { id: "u-daniel", nombre: "Daniel", rol: "Ing. informático" },
  { id: "u-andres", nombre: "Andrés", rol: "Ing. de IA" },
];

/** Cuentas con login (tabla usuarios), por correo. Se recarga en cada petición (cargarCuentas). */
let cuentas = new Map<string, Usuario>();

/** Lee las cuentas de D1 para poner nombre a los correos de subido_por y creado_por. */
export async function cargarCuentas(db: D1Database): Promise<void> {
  const { results } = await db.prepare("SELECT correo, nombre, rol FROM usuarios").all<{ correo: string; nombre: string | null; rol: string }>();
  cuentas = new Map(results.map((c) => [c.correo, { id: c.correo, nombre: c.nombre ?? c.correo, rol: c.rol === "admin" ? "Admin" : "Miembro" }]));
}

/**
 * Usuario de la cabecera X-Koji-Usuario: el correo de la sesión, que pone koji-ai-web después del
 * login. Sin cabecera (local sin login, MCP): u-nicolas.
 */
export function usuarioDe(req: Request): Usuario {
  const id = req.headers.get("X-Koji-Usuario");
  return id ? usuarioPorId(id) : USUARIOS[0];
}

export function usuarioPorId(id: string): Usuario {
  return cuentas.get(id) ?? USUARIOS.find((u) => u.id === id) ?? { id, nombre: id, rol: "" };
}

export const ahora = () => new Date().toISOString();

export interface FilaVersion {
  id: string; documento_id: string; numero: number; archivo: string; tamano: number; sha256: string;
  mensaje: string; subido_por: string; subido_en: string; version_base: number | null; conflicto: number;
  estado: EstadoVersion; error: string | null; procesado_en: string | null; resumen: string | null;
}

export interface FilaDocumento {
  id: string; proyecto_id: string; tipo: TipoDocumento; nombre: string; alcance: Alcance | null; creado_en: string;
}

export function aVersion(f: FilaVersion): Version {
  return {
    id: f.id, documento_id: f.documento_id, numero: f.numero, archivo: f.archivo, tamano: f.tamano, sha256: f.sha256,
    mensaje: f.mensaje, subido_por: usuarioPorId(f.subido_por), subido_en: f.subido_en, version_base: f.version_base,
    conflicto: Boolean(f.conflicto), estado: f.estado, error: f.error, procesado_en: f.procesado_en,
    resumen: f.resumen ? (JSON.parse(f.resumen) as ResumenVersion) : null,
  };
}

export function aDocumento(d: FilaDocumento, nVersiones: number, ultima: FilaVersion): Documento {
  return {
    id: d.id, proyecto_id: d.proyecto_id, tipo: d.tipo, nombre: d.nombre, alcance: d.alcance, creado_en: d.creado_en,
    n_versiones: nVersiones, ultima_version: aVersion(ultima),
  };
}

/** Documentos con su última versión. Filtra por proyecto o por id de documento. */
export async function documentosCon(db: D1Database, filtro: { proyecto: string } | { documento: string }): Promise<Documento[]> {
  const [campo, valor] = "proyecto" in filtro ? ["d.proyecto_id", filtro.proyecto] : ["d.id", filtro.documento];
  const { results } = await db
    .prepare(
      `SELECT d.id AS d_id, d.proyecto_id, d.tipo, d.nombre, d.alcance, d.creado_en AS d_creado_en,
              (SELECT COUNT(*) FROM versiones x WHERE x.documento_id = d.id) AS n_versiones, v.*
       FROM documentos d
       JOIN versiones v ON v.documento_id = d.id
        AND v.numero = (SELECT MAX(numero) FROM versiones x WHERE x.documento_id = d.id)
       WHERE ${campo} = ?
       ORDER BY v.subido_en DESC`,
    )
    .bind(valor)
    .all<FilaVersion & { d_id: string; proyecto_id: string; tipo: TipoDocumento; nombre: string; alcance: Alcance | null; d_creado_en: string; n_versiones: number }>();
  return results.map((r) =>
    aDocumento(
      { id: r.d_id, proyecto_id: r.proyecto_id, tipo: r.tipo, nombre: r.nombre, alcance: r.alcance, creado_en: r.d_creado_en },
      r.n_versiones,
      r,
    ),
  );
}
