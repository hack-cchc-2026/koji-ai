// TODO(equipo): implementar la lectura de archivos del proyecto (por ejemplo desde R2).
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type Env, NoImplementada, SOLO_LECTURA, seguro } from "./comun";

export function registrarReadFiles(server: McpServer, _env: Env) {
  server.registerTool(
    "read_files",
    {
      title: "Leer archivos",
      description: "Lista o lee archivos del proyecto (planos, modelos, especificaciones).",
      // TODO(equipo): definir la entrada real (listar vs. leer uno, paginación...).
      inputSchema: {
        ruta: z.string().optional().describe("Archivo o carpeta. Sin ruta, lista la raíz."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (_args: { ruta?: string }) => {
      throw new NoImplementada("read_files");
    }),
  );
}
