// Servidor MCP sin estado: cada petición crea su McpServer (no hace falta Durable Object).
//
// /mcp pide un token OAuth (el que piden Claude y ChatGPT al conectar). Koji es el servidor de
// autorización: al conectar, la persona ve /authorize, entra con Google y su cuenta tiene que estar
// habilitada en la tabla usuarios (la habilita un admin en koji-ai-web /admin). Los tokens y
// registros de clientes viven en el KV `OAUTH_KV` (@cloudflare/workers-oauth-provider).
// El login con Google, las cuentas y las páginas son los mismos de la web (frontend/web/src/auth).
import { OAuthProvider, authorizationErrorRedirect, type AuthRequest, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { azar, clienteGoogle, personaDeGoogle, RUTA_VUELTA, urlGoogle } from "../../../frontend/web/src/auth/google";
import { paginaConectar, paginaError, paginaPendiente, respuestaHtml } from "../../../frontend/web/src/auth/paginas";
import { correosAdmin, leerUsuario, registrarIngreso, type BaseUsuarios } from "../../../frontend/web/src/auth/usuarios";
import { crearServidor, type Env as EnvServidor } from "./server";

export interface Env extends EnvServidor {
  /** D1 koji-ai-db: tabla usuarios (cuentas del login). */
  DB: BaseUsuarios;
  /** Tokens, códigos y clientes OAuth. Lo crea `wrangler deploy` (binding sin id). */
  OAUTH_KV: KVNamespace;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Correos que siempre entran como admin habilitado. */
  ADMIN_CORREOS?: string;
  /** "1" en `bun run dev`: /mcp sin OAuth, solo en localhost (smoke y make dev). */
  MCP_SIN_LOGIN?: string;
}

type EnvConHelpers = Env & { OAUTH_PROVIDER: OAuthHelpers };

/** Lo que queda cifrado en cada token y llega al handler como ctx.props. */
interface Props {
  correo: string;
}

/** El MCP en sí. El handler se arma por petición para cerrar sobre `env`. */
function servirMcp(request: Request, env: EnvServidor, ctx: ExecutionContext, correo: string | null = null): Promise<Response> {
  const handler = createMcpHandler(() => crearServidor(env, correo), { route: "/mcp" });
  return handler(request, env, ctx);
}

const sinAcceso = (mensaje: string) => Response.json({ error: mensaje }, { status: 403, headers: { "cache-control": "no-store" } });

/** /mcp con token: la cuenta del token tiene que seguir habilitada (deshabilitarla corta el acceso). */
const apiHandler = {
  async fetch(request: Request, env: Env, ctx: ExecutionContext & { props?: Props }): Promise<Response> {
    const correo = ctx.props?.correo;
    const usuario = correo ? await leerUsuario(env.DB, correo) : null;
    if (!usuario?.habilitado) return sinAcceso("Tu cuenta de Koji no está habilitada. Pide a un admin que la habilite.");
    return servirMcp(request, env, ctx, usuario.correo);
  },
};

/** Todo lo que no es /mcp ni los endpoints de OAuth: portada, salud, /authorize y la vuelta de Google. */
const defaultHandler = {
  async fetch(request: Request, env: EnvConHelpers): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/") return new Response("koji-ai: servidor MCP en /mcp (pide iniciar sesión)\n");
    if (url.pathname === "/health") return Response.json({ ok: true, servidor: "koji-ai-mcp" });
    if (url.pathname === "/authorize") return autorizar(request, env);
    if (url.pathname === RUTA_VUELTA) return volverDeGoogle(request, env);
    return new Response("No encontrado.", { status: 404 });
  },
};

/** GET: página para conectar el cliente. POST: Cancelar o Entrar con Google. */
async function autorizar(request: Request, env: EnvConHelpers): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const google = clienteGoogle(env);
  if (!google) return respuestaHtml(paginaError({ mensaje: "El inicio de sesión no está configurado (faltan los secretos de Google)." }), 503);
  try {
    if (request.method === "GET") {
      const pedido = await oauth.parseAuthRequest(request);
      const d = await oauth.describeConsent(pedido);
      const consent = await oauth.beginConsent(pedido);
      return respuestaHtml(
        paginaConectar({ cliente: d.clientName, dominio: d.clientDomain, destino: d.redirectHost, local: d.redirectIsLoopback, handle: consent.handle }),
        200,
        consent.headers,
      );
    }
    if (request.method !== "POST") return new Response("Método no permitido.", { status: 405 });
    const form = await request.formData();
    const handle = String(form.get("handle") ?? "");
    if (form.get("decision") !== "si") {
      const negado = await oauth.denyConsent(request, handle);
      return new Response(null, { status: 302, headers: negado.headers });
    }
    const aprobado = await oauth.approveConsent(request, handle);
    const verificador = azar();
    const { state, headers } = await oauth.beginUpstream(aprobado.request, { data: { verificador }, headers: aprobado.headers });
    headers.set("location", await urlGoogle({ cliente: google, vuelta: new URL(RUTA_VUELTA, request.url).toString(), state, verificador }));
    return new Response(null, { status: 302, headers });
  } catch (e) {
    console.error("authorize:", e instanceof Error ? e.message : e);
    return respuestaHtml(paginaError({ mensaje: "La conexión venció o no es válida. Vuelve a conectar Koji desde Claude o ChatGPT." }), 400);
  }
}

/** Vuelta de Google: cuenta habilitada → completa la autorización; si no, página de pendiente. */
async function volverDeGoogle(request: Request, env: EnvConHelpers): Promise<Response> {
  const oauth = env.OAUTH_PROVIDER;
  const google = clienteGoogle(env);
  if (!google) return respuestaHtml(paginaError({ mensaje: "El inicio de sesión no está configurado." }), 503);
  const url = new URL(request.url);
  let original: AuthRequest;
  let datos: { verificador: string };
  let headers: Headers;
  try {
    const r = await oauth.finishUpstream<{ verificador: string }>(request);
    original = r.request;
    datos = r.data;
    headers = r.headers;
  } catch {
    return respuestaHtml(paginaError({ mensaje: "La conexión venció. Vuelve a conectar Koji desde Claude o ChatGPT." }), 400);
  }
  const codigo = url.searchParams.get("code");
  if (url.searchParams.get("error") || !codigo) {
    headers.set("location", authorizationErrorRedirect(original, "access_denied"));
    return new Response(null, { status: 302, headers });
  }
  try {
    const persona = await personaDeGoogle({ cliente: google, vuelta: new URL(RUTA_VUELTA, request.url).toString(), codigo, verificador: datos.verificador });
    const usuario = await registrarIngreso(env.DB, persona, correosAdmin(env.ADMIN_CORREOS));
    if (!usuario.habilitado) return respuestaHtml(paginaPendiente({ correo: usuario.correo, salir: "/" }), 403, headers);
    const { redirectTo } = await oauth.completeAuthorization({
      request: original,
      userId: usuario.correo,
      metadata: {},
      scope: original.scope,
      props: { correo: usuario.correo } satisfies Props,
    });
    headers.set("location", redirectTo);
    return new Response(null, { status: 302, headers });
  } catch (e) {
    console.error("callback:", e instanceof Error ? e.message : e);
    return respuestaHtml(paginaError({ mensaje: "No se pudo completar el ingreso con Google." }), 502);
  }
}

/** El proveedor OAuth, con las URLs de este origen (sirve igual en workers.dev y en local). */
const proveedores = new Map<string, OAuthProvider<Env>>();
function proveedor(origen: string): OAuthProvider<Env> {
  let p = proveedores.get(origen);
  if (!p) {
    p = new OAuthProvider<Env>({
      apiRoute: "/mcp",
      apiHandler: apiHandler as never,
      defaultHandler: defaultHandler as never,
      authorizeEndpoint: "/authorize",
      tokenEndpoint: "/oauth/token",
      // Claude registra su cliente (DCR); ChatGPT publica el suyo como documento (CIMD).
      clientRegistrationEndpoint: "/oauth/register",
      clientIdMetadataDocumentEnabled: true,
      scopesSupported: ["koji"],
      resourceMetadata: { resource: `${origen}/mcp`, authorization_servers: [origen] },
      refreshTokenTTL: 30 * 24 * 60 * 60,
    });
    proveedores.set(origen, p);
  }
  return p;
}

const esLocal = (url: URL) => ["localhost", "127.0.0.1"].includes(url.hostname);

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);
    if (env.MCP_SIN_LOGIN === "1" && esLocal(url) && url.pathname.startsWith("/mcp")) return servirMcp(request, env, ctx);
    return proveedor(url.origin).fetch(request, env, ctx);
  },
} satisfies ExportedHandler<Env>;
