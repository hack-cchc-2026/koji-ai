import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ClienteArchivos } from "../archivos";
import { entidadesFiltradas } from "../recortes";
import { ErrorParaModelo, SOLO_LECTURA, seguro } from "./comun";

export function registrarReadEntidades(server: McpServer, archivos: ClienteArchivos) {
  server.registerTool(
    "read_entidades",
    {
      title: "Entidades de un plano",
      description:
        "Geometría de elementos de un plano (líneas, polilíneas, círculos, arcos, textos) con su capa y " +
        "caja. Filtra por capa, tipo o zona y pagina: un plano puede tener miles de entidades, así que " +
        "pide solo lo que necesitas. Las capas y tipos disponibles salen de read_files.",
      inputSchema: {
        documento: z.string().describe("Id del plano."),
        version: z.number().int().min(1).optional().describe("Número de versión. Sin él, la última procesada."),
        capa: z.string().optional().describe("Nombre de capa exacto (sin importar mayúsculas)."),
        tipo: z.string().optional().describe("Tipo de entidad: LINE, LWPOLYLINE, CIRCLE, ARC, TEXT, INSERT..."),
        zona: z
          .array(z.number())
          .length(4)
          .optional()
          .describe("Caja [minx, miny, maxx, maxy] en unidades del plano: solo entidades que la tocan."),
        desde: z.number().int().min(0).optional().describe("Para paginar: el `siguiente_desde` de la respuesta anterior."),
        limite: z.number().int().min(1).max(200).optional().describe("Máximo de entidades (default 50)."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(
      async (args: { documento: string; version?: number; capa?: string; tipo?: string; zona?: number[]; desde?: number; limite?: number }) => {
        const { version, extraccion } = await archivos.extraccionDe(args.documento, args.version);
        if (extraccion.tipo !== "plano") throw new ErrorParaModelo("Ese documento es una norma, no un plano. Usa read_articulo.");
        const zona = args.zona as [number, number, number, number] | undefined;
        return { version: version.numero, ...entidadesFiltradas(extraccion, { ...args, zona }) };
      },
    ),
  );
}
