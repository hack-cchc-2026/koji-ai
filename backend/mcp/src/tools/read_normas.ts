// TODO(equipo): implementar la consulta de normas (por ejemplo desde D1 o R2).
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type Env, NoImplementada, SOLO_LECTURA, seguro } from "./comun";

export function registrarReadNormas(server: McpServer, _env: Env) {
  server.registerTool(
    "read_normas",
    {
      title: "Leer normas",
      description: "Busca y lee normas técnicas aplicables al proyecto.",
      // TODO(equipo): definir la entrada real (código de norma, artículo, búsqueda por texto...).
      inputSchema: {
        consulta: z.string().min(1).describe("Norma, artículo o tema a buscar."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (_args: { consulta: string }) => {
      throw new NoImplementada("read_normas");
    }),
  );
}
