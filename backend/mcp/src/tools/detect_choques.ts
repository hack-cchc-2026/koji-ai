// TODO(equipo): implementar la detección de choques (interferencias entre elementos del plano).
// La geometría está en `archivos.extraccionDe(documento, version)` → `extraccion.entidades`
// (cada una con capa `c`, caja `b` y `geo`). Devuelve choques concretos, no la geometría.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ClienteArchivos } from "../archivos";
import { NoImplementada, SOLO_LECTURA, seguro } from "./comun";

export function registrarDetectChoques(server: McpServer, _archivos: ClienteArchivos) {
  server.registerTool(
    "detect_choques",
    {
      title: "Detectar choques",
      description: "Detecta choques (interferencias) entre elementos de un plano del proyecto.",
      // TODO(equipo): ajustar la entrada (capas a cruzar, tolerancia...).
      inputSchema: {
        documento: z.string().describe("Id del plano (sale de read_files)."),
        version: z.number().int().min(1).optional().describe("Número de versión. Sin él, la última procesada."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (_args: { documento: string; version?: number }) => {
      throw new NoImplementada("detect_choques");
    }),
  );
}
