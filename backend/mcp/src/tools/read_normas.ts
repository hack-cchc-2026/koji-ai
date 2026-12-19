import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ClienteArchivos } from "../archivos";
import { resultadosNormas } from "../recortes";
import { SOLO_LECTURA, seguro } from "./comun";

export function registrarReadNormas(server: McpServer, archivos: ClienteArchivos) {
  server.registerTool(
    "read_normas",
    {
      title: "Buscar en las normas",
      description:
        "Busca por texto en las normas de un proyecto (generales como OGUC o NCh, y locales como bases o " +
        "especificaciones), en su última versión procesada. Devuelve los artículos que coinciden con un " +
        "extracto; para el texto completo de uno, usa read_articulo. Cita norma y artículo al responder.",
      inputSchema: {
        proyecto: z.string().describe("Id del proyecto (sale de read_files)."),
        consulta: z.string().min(1).describe('Palabras a buscar, por ejemplo "distanciamiento medianero" o "rasante".'),
        limite: z.number().int().min(1).max(30).optional().describe("Máximo de resultados (default 10)."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (args: { proyecto: string; consulta: string; limite?: number }) => {
      const r = await archivos.buscarNormas(args.proyecto, args.consulta);
      return { consulta: args.consulta, resultados: resultadosNormas(r, args.limite ?? 10) };
    }),
  );
}
