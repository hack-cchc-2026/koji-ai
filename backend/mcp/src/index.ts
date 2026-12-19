// Servidor MCP sin estado: cada petición crea su McpServer (no hace falta Durable Object).
// Transporte Streamable HTTP en /mcp. Por ahora SIN autenticación: ver README.
import { createMcpHandler } from "agents/mcp/server";
import { crearServidor, type Env } from "./server";

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> | Response {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp" || pathname.startsWith("/mcp/")) {
      const handler = createMcpHandler(() => crearServidor(env), { route: "/mcp" });
      return handler(request, env, ctx);
    }
    if (pathname === "/health") return Response.json({ ok: true, servidor: "koji-ai-mcp" });
    if (pathname === "/") return new Response("koji-ai: servidor MCP en /mcp\n");
    return new Response("No encontrado.", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
