// TODO(equipo): implementar la cubicación (cantidades de obra a partir del modelo o los planos).
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type Env, NoImplementada, SOLO_LECTURA, seguro } from "./comun";

export function registrarCubicacion(server: McpServer, _env: Env) {
  server.registerTool(
    "cubicacion",
    {
      title: "Cubicación",
      description: "Calcula las cantidades de obra (cubicación) de un modelo o plano del proyecto.",
      // TODO(equipo): definir la entrada real (partidas, unidades, nivel de detalle...).
      inputSchema: {
        archivo: z.string().min(1).describe("Id o ruta del modelo o plano a cubicar."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (_args: { archivo: string }) => {
      throw new NoImplementada("cubicacion");
    }),
  );
}
