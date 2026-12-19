// Cuentas de Koji: la tabla `usuarios` de la D1 koji-ai-db (migración 0003_usuarios.sql). La
// escriben koji-ai-web (login y página de admin) y koji-ai-mcp (login del conector), y la lee
// koji-ai-files para mostrar nombres.
// Cada persona entra con Google; la primera vez queda como miembro y deshabilitada hasta que un
// admin la habilite. Los correos de ADMIN_CORREOS entran siempre como admin y habilitados, así
// nadie deja a Koji sin admin.

export type Rol = "miembro" | "admin";
export const ROLES: readonly Rol[] = ["miembro", "admin"];
export const ROL_POR_DEFECTO: Rol = "miembro";

export interface Usuario {
  correo: string;
  nombre: string | null;
  rol: Rol;
  habilitado: boolean;
  creado_en: string;
  ultimo_ingreso: string | null;
}

/** Lo mínimo de D1 que se usa aquí (así se prueba con una base falsa). */
export interface BaseUsuarios {
  prepare(sql: string): {
    bind(...valores: unknown[]): {
      first<T = Record<string, unknown>>(): Promise<T | null>;
      all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
      run(): Promise<unknown>;
    };
  };
}

interface Fila {
  correo: string;
  nombre: string | null;
  rol: string;
  habilitado: number;
  creado_en: string;
  ultimo_ingreso: string | null;
}

const aUsuario = (f: Fila): Usuario => ({
  correo: f.correo,
  nombre: f.nombre,
  rol: f.rol === "admin" ? "admin" : "miembro",
  habilitado: f.habilitado === 1,
  creado_en: f.creado_en,
  ultimo_ingreso: f.ultimo_ingreso,
});

export const normalizarCorreo = (correo: string) => correo.trim().toLowerCase();

/** ADMIN_CORREOS: correos separados por coma, espacio o salto de línea. */
export function correosAdmin(lista: string | undefined): Set<string> {
  return new Set(
    (lista ?? "")
      .split(/[\s,;]+/)
      .map(normalizarCorreo)
      .filter((c) => c.includes("@")),
  );
}

export async function leerUsuario(db: BaseUsuarios, correo: string): Promise<Usuario | null> {
  const f = await db.prepare("SELECT * FROM usuarios WHERE correo = ?").bind(normalizarCorreo(correo)).first<Fila>();
  return f ? aUsuario(f) : null;
}

/**
 * Anota un ingreso con Google: crea la cuenta (miembro, deshabilitada) o actualiza el nombre y la
 * hora. Un correo de ADMIN_CORREOS queda admin y habilitado.
 */
export async function registrarIngreso(
  db: BaseUsuarios,
  persona: { correo: string; nombre: string | null },
  admins: Set<string>,
  ahora = new Date(),
): Promise<Usuario> {
  const correo = normalizarCorreo(persona.correo);
  const t = ahora.toISOString();
  const nombre = persona.nombre?.slice(0, 120) ?? null;
  await db
    .prepare(
      `INSERT INTO usuarios (correo, nombre, rol, habilitado, creado_en, ultimo_ingreso)
       VALUES (?, ?, ?, 0, ?, ?)
       ON CONFLICT (correo) DO UPDATE SET nombre = excluded.nombre, ultimo_ingreso = excluded.ultimo_ingreso`,
    )
    .bind(correo, nombre, ROL_POR_DEFECTO, t, t)
    .run();
  if (admins.has(correo)) {
    await db.prepare("UPDATE usuarios SET rol = 'admin', habilitado = 1 WHERE correo = ?").bind(correo).run();
  }
  return (await leerUsuario(db, correo))!;
}

export async function listarUsuarios(db: BaseUsuarios): Promise<Usuario[]> {
  const r = await db.prepare("SELECT * FROM usuarios ORDER BY habilitado ASC, creado_en DESC").bind().all<Fila>();
  return r.results.map(aUsuario);
}

export interface CambiosUsuario {
  rol?: Rol;
  habilitado?: boolean;
}

/** Valida lo que llega del formulario de admin. Error legible si algo no calza. */
export function validarCambios(form: { rol?: string | null; habilitado?: string | null }): CambiosUsuario | string {
  const cambios: CambiosUsuario = {};
  if (form.rol != null) {
    if (!ROLES.includes(form.rol as Rol)) return `Rol desconocido: ${form.rol}`;
    cambios.rol = form.rol as Rol;
  }
  if (form.habilitado != null) cambios.habilitado = form.habilitado === "1";
  return cambios;
}

/**
 * Cambia rol o habilitación. Un admin de ADMIN_CORREOS no se puede degradar ni deshabilitar: lo
 * vuelve a subir su próximo ingreso, así que se rechaza aquí para no confundir.
 */
export async function actualizarUsuario(
  db: BaseUsuarios,
  correo: string,
  cambios: CambiosUsuario,
  admins: Set<string>,
): Promise<Usuario | string> {
  const c = normalizarCorreo(correo);
  const actual = await leerUsuario(db, c);
  if (!actual) return "No existe esa cuenta.";
  if (admins.has(c) && (cambios.rol === "miembro" || cambios.habilitado === false)) {
    return "Esa cuenta está en ADMIN_CORREOS: siempre es admin y está habilitada.";
  }
  const rol = cambios.rol ?? actual.rol;
  const habilitado = cambios.habilitado ?? actual.habilitado;
  await db.prepare("UPDATE usuarios SET rol = ?, habilitado = ? WHERE correo = ?").bind(rol, habilitado ? 1 : 0, c).run();
  return (await leerUsuario(db, c))!;
}
