// Lo que comparten todas las tools: el Env del Worker, cómo responder y cómo fallar.
import type { BaseUsuarios } from "../../../../frontend/web/src/auth/usuarios";

/** Bindings y variables del Worker. Agrega aquí los que declares en wrangler.jsonc. */
export interface Env {
  /** koji-ai-files por service binding: planos, normas y su extracción. Opcional en tests. */
  FILES?: Fetcher;
  /** koji-ai-agentes por service binding: contextos de los agentes revisores. Opcional en tests. */
  AGENTES?: Fetcher;
  /** D1 koji-ai-db (usuarios y decisiones). Basta la forma mínima de D1 que usa el login. Opcional en tests. */
  DB?: BaseUsuarios;
}

/** Anotación para tools que solo leen (no cambian nada). Los clientes MCP la usan para no pedir confirmación. */
export const SOLO_LECTURA = { readOnlyHint: true, openWorldHint: false } as const;

/** Error con un mensaje pensado para el modelo: vuelve tal cual como resultado de la tool. */
export class ErrorParaModelo extends Error {}

/** Lo que lanza una tool que todavía no está construida. */
export class NoImplementada extends ErrorParaModelo {
  constructor(tool: string) {
    super(`La tool ${tool} todavía no está implementada. Díselo a la persona; no inventes un resultado.`);
  }
}

function responder(datos: Record<string, unknown>) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(datos) }],
    structuredContent: datos,
  };
}

function fallar(error: unknown) {
  if (!(error instanceof ErrorParaModelo)) console.error(error);
  const mensaje = error instanceof ErrorParaModelo ? error.message : "Error interno de la tool.";
  return { isError: true, content: [{ type: "text" as const, text: mensaje }] };
}

/** Envuelve el handler de una tool: lo que devuelve va como JSON y los errores como mensaje útil. */
export function seguro<A>(fn: (args: A) => Promise<Record<string, unknown>>) {
  return async (args: A) => {
    try {
      return responder(await fn(args));
    } catch (error) {
      return fallar(error);
    }
  };
}
