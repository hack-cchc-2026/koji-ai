import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { FASES, type Fase, type RegistroEstudios } from "../estudios";
import { ESCRIBE, seguro } from "./comun";

export function registrarEstudioAvance(server: McpServer, estudios: RegistroEstudios) {
  server.registerTool(
    "estudio_avance",
    {
      title: "Anotar un avance del estudio",
      description:
        "Anota en la bitácora del estudio lo que acabas de hacer (qué carpeta recorriste, qué leíste, qué " +
        "decidiste y por qué) y cuántos archivos leíste en ese paso. Cambia la fase si pasas a otra. Llámala " +
        "al cambiar de fase y cada vez que termines de leer un grupo de archivos: es lo que la persona ve en vivo.",
      inputSchema: {
        estudio: z.string().describe("Id del estudio."),
        fase: z.enum(FASES).describe("Fase en la que estás."),
        mensaje: z.string().min(1).max(600).describe("Qué hiciste, en una o dos frases."),
        archivos_leidos: z.number().int().min(0).optional().describe("Archivos que leíste en este paso (abrir y leer su contenido, no solo listarlo)."),
      },
      annotations: ESCRIBE,
    },
    seguro(async (args: { estudio: string; fase: Fase; mensaje: string; archivos_leidos?: number }) => {
      const e = await estudios.avance(args.estudio, args.fase, args.mensaje, args.archivos_leidos ?? 0);
      return { estudio: e.id, fase: e.fase };
    }),
  );
}
