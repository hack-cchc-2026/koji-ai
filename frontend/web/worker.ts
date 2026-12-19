// Punto de entrada en Cloudflare. Primero el inicio de sesión (src/auth/acceso.ts): sin una sesión
// de una cuenta habilitada no pasa nada más. Después /api/yo (la cuenta de la sesión),
// /api/archivos/* al Worker de archivos, /api/agentes/* a la granja de agentes, el resto de /api/*
// al Worker de la API y lo demás a Next.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore: lo genera `opennextjs-cloudflare build`
import nextHandler from "./.open-next/worker.js";
import { controlarAcceso, type EnvAcceso } from "./src/auth/acceso";

type Enlace = { fetch(request: Request): Promise<Response> };
type Env = EnvAcceso & { API: Enlace; FILES: Enlace; AGENTES: Enlace; ASSETS: Enlace };

/** Cabecera con el correo de la sesión. La leen koji-ai-files y koji-ai-agentes; lo que mande el navegador se borra. */
const CABECERA_USUARIO = "X-Koji-Usuario";

function conIdentidad(request: Request, correo: string | null): Request {
  const h = new Headers(request.headers);
  h.delete(CABECERA_USUARIO);
  if (correo) h.set(CABECERA_USUARIO, correo);
  return new Request(request, { headers: h });
}

/** El ícono se ve también antes de entrar (pestaña del login). */
const SIN_SESION = new Set(["/favicon.ico"]);

const worker = {
  async fetch(request: Request, env: Env, ctx: unknown) {
    const { pathname } = new URL(request.url);
    if (SIN_SESION.has(pathname)) return env.ASSETS.fetch(request);

    // Scripts que suben con UPLOAD_TOKEN: no tienen sesión; la API valida el token.
    if (pathname === "/api/files" && request.headers.has("authorization")) {
      return env.API.fetch(conIdentidad(request, null));
    }

    const acceso = await controlarAcceso(request, env);
    if (acceso.respuesta) return acceso.respuesta;
    const { correo, nombre, rol } = acceso.usuario;
    if (pathname === "/api/yo") return Response.json({ correo, nombre, rol }, { headers: { "cache-control": "no-store" } });

    const conCuenta = conIdentidad(request, correo);
    if (pathname === "/api/archivos" || pathname.startsWith("/api/archivos/")) {
      return env.FILES.fetch(conCuenta);
    }
    if (pathname === "/api/agentes" || pathname.startsWith("/api/agentes/")) {
      return env.AGENTES.fetch(conCuenta);
    }
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return env.API.fetch(conCuenta);
    }
    // Archivos estáticos (solo con sesión, por run_worker_first). Lo que no sea archivo, a Next.
    if (request.method === "GET" || request.method === "HEAD") {
      const archivo = await env.ASSETS.fetch(new Request(request));
      if (archivo.status !== 404) return archivo;
    }
    return nextHandler.fetch(conCuenta, env, ctx);
  },
};

export default worker;
