import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ClienteArchivos } from "../archivos";
import { ErrorParaModelo, SOLO_LECTURA, seguro } from "./comun";

export function registrarReadArticulo(server: McpServer, archivos: ClienteArchivos) {
  server.registerTool(
    "read_articulo",
    {
      title: "Leer un artículo de una norma",
      description:
        "Texto completo de un artículo (fragmento) de una norma. El `orden` sale de read_normas o del " +
        "índice que entrega read_files.",
      inputSchema: {
        documento: z.string().describe("Id de la norma."),
        orden: z.number().int().min(0).describe("Orden del artículo dentro de la norma."),
        version: z.number().int().min(1).optional().describe("Número de versión. Sin él, la última procesada."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (args: { documento: string; orden: number; version?: number }) => {
      const { documento, version, extraccion } = await archivos.extraccionDe(args.documento, args.version);
      if (extraccion.tipo !== "norma") throw new ErrorParaModelo("Ese documento es un plano, no una norma. Usa read_files.");
      const f = extraccion.fragmentos.find((x) => x.orden === args.orden);
      if (!f) throw new ErrorParaModelo(`"${documento.nombre}" no tiene un artículo con orden ${args.orden}. Revisa el índice con read_files.`);
      return { norma: documento.nombre, alcance: extraccion.alcance, version: version.numero, ...f };
    }),
  );
}
