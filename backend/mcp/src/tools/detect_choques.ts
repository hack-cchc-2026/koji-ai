// TODO(equipo): implementar la detección de choques (interferencias entre elementos del modelo).
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { type Env, NoImplementada, SOLO_LECTURA, seguro } from "./comun";

export function registrarDetectChoques(server: McpServer, _env: Env) {
  server.registerTool(
    "detect_choques",
    {
      title: "Detectar choques",
      description: "Detecta choques (interferencias) entre elementos de un modelo del proyecto.",
      // TODO(equipo): definir la entrada real (formato del modelo, disciplinas, tolerancia...).
      inputSchema: {
        archivo: z.string().min(1).describe("Id o ruta del modelo a revisar."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (_args: { archivo: string }) => {
      throw new NoImplementada("detect_choques");
    }),
  );
}
