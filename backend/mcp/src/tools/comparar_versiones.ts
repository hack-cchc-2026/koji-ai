import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ClienteArchivos } from "../archivos";
import { comparacionCorta } from "../recortes";
import { SOLO_LECTURA, seguro } from "./comun";

export function registrarCompararVersiones(server: McpServer, archivos: ClienteArchivos) {
  server.registerTool(
    "comparar_versiones",
    {
      title: "Comparar versiones",
      description:
        "Qué cambió entre dos versiones de un plano (elementos agregados, eliminados y modificados por " +
        "capa, y textos cambiados) o de una norma (líneas agregadas y eliminadas por artículo).",
      inputSchema: {
        documento: z.string().describe("Id del plano o norma."),
        a: z.number().int().min(1).describe("Versión anterior (número)."),
        b: z.number().int().min(1).describe("Versión nueva (número)."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (args: { documento: string; a: number; b: number }) => comparacionCorta(await archivos.comparar(args.documento, args.a, args.b))),
  );
}
