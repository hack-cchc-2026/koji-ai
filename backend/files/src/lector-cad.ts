import { DurableObject } from "cloudflare:workers";

// Un único nombre en cola.ts. El proceso no necesita secretos, R2 ni salida a Internet.
export class LectorCad extends DurableObject {
  async fetch(req: Request): Promise<Response> {
    const ruta = new URL(req.url).pathname;
    if (req.method !== "POST" || !["/dwg", "/dxf"].includes(ruta)) {
      return new Response(null, { status: 404 });
    }
    const c = this.ctx.container;
    if (!c) return new Response(null, { status: 503 });
    if (!c.running) c.start({ enableInternet: false });
    await c.setInactivityTimeout(120_000);
    const puerto = c.getTcpPort(8080);
    // El arranque es asíncrono. No consumir el body hasta que el puerto esté listo.
    for (let i = 0; i < 60; i++) {
      const listo = await puerto.fetch("http://cad/health").catch(() => null);
      if (listo?.ok) return puerto.fetch(req);
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return new Response(null, { status: 503 });
  }
}
