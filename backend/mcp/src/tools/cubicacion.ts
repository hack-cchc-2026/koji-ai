// TODO(equipo): implementar la cubicación (cantidades de obra a partir del plano).
// Lo extraído está en `archivos.extraccionDe(documento, version)`: `recintos` (área, perímetro),
// `bloques` (cantidades), `cotas` y `entidades`. Devuelve cantidades por partida, no la geometría.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ClienteArchivos } from "../archivos";
import { NoImplementada, SOLO_LECTURA, seguro } from "./comun";

export function registrarCubicacion(server: McpServer, _archivos: ClienteArchivos) {
  server.registerTool(
    "cubicacion",
    {
      title: "Cubicación",
      description: "Calcula las cantidades de obra (cubicación) de un plano del proyecto.",
      // TODO(equipo): ajustar la entrada (partidas, unidades, nivel de detalle...).
      inputSchema: {
        documento: z.string().describe("Id del plano (sale de read_files)."),
        version: z.number().int().min(1).optional().describe("Número de versión. Sin él, la última procesada."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (_args: { documento: string; version?: number }) => {
      throw new NoImplementada("cubicacion");
    }),
  );
}
