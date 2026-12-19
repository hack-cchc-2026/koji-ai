import { McpServer } from "@modelcontextprotocol/server";
import type { Env } from "./tools/comun";
import { registrarCubicacion } from "./tools/cubicacion";
import { registrarDetectChoques } from "./tools/detect_choques";
import { registrarReadFiles } from "./tools/read_files";
import { registrarReadNormas } from "./tools/read_normas";

export type { Env } from "./tools/comun";

const INSTRUCCIONES = `koji-ai: herramientas para proyectos de construcción.
- detect_choques: choques entre elementos de un modelo.
- cubicacion: cantidades de obra.
- read_files: archivos del proyecto.
- read_normas: normas técnicas.
Si una tool responde que no está implementada, dilo y no inventes el resultado.`;

/** Un servidor nuevo por petición (sin estado). Cada tool vive en su archivo de src/tools/. */
export function crearServidor(env: Env): McpServer {
  const server = new McpServer({ name: "koji-ai", version: "0.1.0" }, { instructions: INSTRUCCIONES });
  registrarDetectChoques(server, env);
  registrarCubicacion(server, env);
  registrarReadFiles(server, env);
  registrarReadNormas(server, env);
  return server;
}
