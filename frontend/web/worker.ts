// Punto de entrada en Cloudflare: /api/archivos/* va al Worker de archivos, el resto de /api/*
// al Worker de la API y lo demás a Next.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore: lo genera `opennextjs-cloudflare build`
import nextHandler from "./.open-next/worker.js";

interface Env {
  API: { fetch(request: Request): Promise<Response> };
  FILES: { fetch(request: Request): Promise<Response> };
}

const worker = {
  fetch(request: Request, env: Env, ctx: unknown) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/archivos" || pathname.startsWith("/api/archivos/")) {
      return env.FILES.fetch(request);
    }
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return env.API.fetch(request);
    }
    return nextHandler.fetch(request, env, ctx);
  },
};

export default worker;
