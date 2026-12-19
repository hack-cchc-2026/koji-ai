// Inicio de sesión de la plataforma (koji-ai-web). Lo llama worker.ts antes que todo lo demás:
//   GET  /login           página "Entrar con Google"
//   GET  /auth/google     lleva a Google (state y verificador PKCE en una cookie firmada)
//   GET  /auth/callback   vuelve de Google: crea o actualiza la cuenta y deja la sesión
//   GET  /salir           borra la sesión
//   GET  /admin           cuentas (solo admin); POST /admin guarda rol y estado
// Todo lo demás exige una sesión válida y una cuenta habilitada: si no, /login o la página de
// cuenta pendiente (las rutas /api responden 401 o 403 en JSON).
// Sin GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, SESION_CLAVE o la D1, se cierra: nadie entra.

import { azar, clienteGoogle, personaDeGoogle, RUTA_VUELTA, urlGoogle } from "./google";
import { paginaAdmin, paginaEntrar, paginaError, paginaPendiente, respuestaHtml } from "./paginas";
import {
  borrarCookie,
  cookie,
  COOKIE_LOGIN,
  COOKIE_SESION,
  DURACION_LOGIN_S,
  DURACION_SESION_S,
  firmar,
  leerCookie,
  verificar,
} from "./sesion";
import {
  actualizarUsuario,
  correosAdmin,
  leerUsuario,
  listarUsuarios,
  registrarIngreso,
  validarCambios,
  type BaseUsuarios,
  type Usuario,
} from "./usuarios";

export interface EnvAcceso {
  /** D1 koji-ai-db: tabla usuarios. */
  DB?: BaseUsuarios;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Clave para firmar la cookie de sesión. */
  SESION_CLAVE?: string;
  /** Correos que siempre entran como admin habilitado (separados por coma). */
  ADMIN_CORREOS?: string;
  /** "1" con wrangler dev en localhost: entra sin login, como USUARIO_LOCAL. */
  KOJI_LOCAL?: string;
}

/**
 * Quién eres en local, sin login (wrangler dev con KOJI_LOCAL=1, o `next dev`). Es el mismo
 * usuario que koji-ai-files usa cuando no llega cabecera, así las subidas calzan con la barra.
 */
export const USUARIO_LOCAL: Usuario = {
  correo: "u-nicolas",
  nombre: "Nicolás (local, sin login)",
  rol: "admin",
  habilitado: true,
  creado_en: "2026-01-01T00:00:00.000Z",
  ultimo_ingreso: null,
};

export type Acceso = { respuesta: Response; usuario?: never } | { usuario: Usuario; respuesta?: never };

const redirigir = (a: string, headers: HeadersInit = {}) => {
  const h = new Headers(headers);
  h.set("location", a);
  h.set("cache-control", "no-store");
  return new Response(null, { status: 302, headers: h });
};

const jsonError = (mensaje: string, status: number) =>
  Response.json({ error: mensaje }, { status, headers: { "cache-control": "no-store" } });

const esApi = (ruta: string) => ruta === "/api" || ruta.startsWith("/api/");

export async function controlarAcceso(request: Request, env: EnvAcceso): Promise<Acceso> {
  const url = new URL(request.url);
  const ruta = url.pathname.replace(/\/+$/, "") || "/";
  if (env.KOJI_LOCAL === "1" && ["localhost", "127.0.0.1"].includes(url.hostname)) return { usuario: USUARIO_LOCAL };

  const google = clienteGoogle(env);
  const clave = env.SESION_CLAVE?.trim() ?? "";
  if (!google || !clave || !env.DB) {
    const mensaje = "El inicio de sesión no está configurado (faltan los secretos de Google, SESION_CLAVE o la base).";
    return { respuesta: esApi(ruta) ? jsonError(mensaje, 503) : respuestaHtml(paginaError({ mensaje }), 503) };
  }
  const db = env.DB;
  const vuelta = `${url.origin}${RUTA_VUELTA}`;

  if (ruta === "/login") {
    return { respuesta: respuestaHtml(paginaEntrar({ accion: "/auth/google", error: url.searchParams.get("error") })) };
  }

  if (ruta === "/auth/google") {
    const state = azar();
    const verificador = azar();
    const firmado = await firmar({ state, verificador }, clave, DURACION_LOGIN_S);
    return {
      respuesta: redirigir(await urlGoogle({ cliente: google, vuelta, state, verificador }), {
        "set-cookie": cookie(COOKIE_LOGIN, firmado, DURACION_LOGIN_S),
      }),
    };
  }

  if (ruta === RUTA_VUELTA) {
    const login = await verificar<{ state: string; verificador: string }>(leerCookie(request, COOKIE_LOGIN), clave);
    const codigo = url.searchParams.get("code");
    const volver = (error: string) => ({
      respuesta: redirigir(`/login?error=${encodeURIComponent(error)}`, { "set-cookie": borrarCookie(COOKIE_LOGIN) }),
    });
    if (url.searchParams.get("error")) return volver("Cancelaste el ingreso en Google.");
    if (!login || !codigo || url.searchParams.get("state") !== login.state) return volver("El ingreso venció. Inténtalo de nuevo.");
    let usuario: Usuario;
    try {
      const persona = await personaDeGoogle({ cliente: google, vuelta, codigo, verificador: login.verificador });
      usuario = await registrarIngreso(db, persona, correosAdmin(env.ADMIN_CORREOS));
    } catch (e) {
      console.error("login: no se pudo completar el ingreso", e instanceof Error ? e.message : e);
      return volver("No se pudo completar el ingreso con Google.");
    }
    const sesion = await firmar({ correo: usuario.correo }, clave, DURACION_SESION_S);
    const h = new Headers();
    h.append("set-cookie", borrarCookie(COOKIE_LOGIN));
    h.append("set-cookie", cookie(COOKIE_SESION, sesion, DURACION_SESION_S));
    return { respuesta: redirigir("/", h) };
  }

  if (ruta === "/salir") {
    return { respuesta: redirigir("/login", { "set-cookie": borrarCookie(COOKIE_SESION) }) };
  }

  // Desde aquí, todo pide sesión.
  const sesion = await verificar<{ correo: string }>(leerCookie(request, COOKIE_SESION), clave);
  if (!sesion?.correo) {
    return { respuesta: esApi(ruta) ? jsonError("Falta iniciar sesión en Muzubi.", 401) : redirigir("/login") };
  }
  const usuario = await leerUsuario(db, sesion.correo);
  if (!usuario?.habilitado) {
    const correo = usuario?.correo ?? sesion.correo;
    return {
      respuesta: esApi(ruta)
        ? jsonError("Tu cuenta está pendiente: un admin tiene que habilitarla.", 403)
        : respuestaHtml(paginaPendiente({ correo, salir: "/salir" }), 403),
    };
  }

  if (ruta === "/admin") return { respuesta: await administrar(request, url, db, usuario, env) };
  return { usuario };
}

async function administrar(request: Request, url: URL, db: BaseUsuarios, yo: Usuario, env: EnvAcceso): Promise<Response> {
  if (yo.rol !== "admin") return respuestaHtml(paginaError({ mensaje: "Solo un admin administra las cuentas.", volver: "/" }), 403);
  const admins = correosAdmin(env.ADMIN_CORREOS);
  if (request.method === "POST") {
    // Formulario propio: la cookie es SameSite=Lax y además se exige el mismo origen, por la cabecera
    // Origin o por Sec-Fetch-Site (la pone el navegador; otra página no puede falsificarla).
    const mismoOrigen = request.headers.get("origin") === url.origin || request.headers.get("sec-fetch-site") === "same-origin";
    if (!mismoOrigen) return respuestaHtml(paginaError({ mensaje: "Origen no permitido.", volver: "/admin" }), 403);
    const form = await request.formData();
    const correo = String(form.get("correo") ?? "");
    const cambios = validarCambios({
      rol: form.has("rol") ? String(form.get("rol")) : null,
      habilitado: form.has("habilitado") ? String(form.get("habilitado")) : null,
    });
    // Nadie se quita a sí mismo el rol ni se deshabilita (el formulario ya lo bloquea).
    const propio = correo === yo.correo && typeof cambios !== "string" ? {} : cambios;
    const r = typeof propio === "string" ? propio : await actualizarUsuario(db, correo, propio, admins);
    const aviso = typeof r === "string" ? r : `Guardado: ${r.correo}.`;
    return redirigir(`/admin?aviso=${encodeURIComponent(aviso)}`);
  }
  if (request.method !== "GET") return new Response("Método no permitido.", { status: 405 });
  return respuestaHtml(
    paginaAdmin({
      yo: yo.correo,
      usuarios: await listarUsuarios(db),
      accion: "/admin",
      volver: "/",
      salir: "/salir",
      aviso: url.searchParams.get("aviso"),
    }),
  );
}
