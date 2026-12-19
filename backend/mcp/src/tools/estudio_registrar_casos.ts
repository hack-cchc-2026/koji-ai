import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { CasoEntrada, RegistroEstudios } from "../estudios";
import { ESCRIBE, seguro } from "./comun";

export function registrarEstudioRegistrarCasos(server: McpServer, estudios: RegistroEstudios) {
  server.registerTool(
    "estudio_registrar_casos",
    {
      title: "Registrar casos de interferencias resueltas",
      description:
        "Registra casos que encontraste en los documentos de un proyecto: una interferencia entre " +
        "disciplinas, cómo se resolvió, qué disciplina cedió y por qué, con la fuente (archivo y página o " +
        "fecha) y una cita breve. Solo lo que el documento muestra; no completes con suposiciones. Devuelve " +
        "los ids de los casos: úsalos como evidencia en estudio_concluir.",
      inputSchema: {
        estudio: z.string().describe("Id del estudio."),
        casos: z
          .array(
            z.object({
              proyecto: z.string().describe("Nombre del proyecto, igual que en estudio_registrar_proyecto."),
              interferencia: z.string().min(3).max(300).describe("El choque o conflicto (p. ej. \"Colector de AS cruza viga V-12 en eje C\")."),
              disciplinas: z.array(z.string()).min(1).describe("Disciplinas involucradas."),
              cede: z.string().optional().describe("Disciplina que modificó su diseño, si la fuente lo dice."),
              como: z.string().min(3).max(300).describe("La maniobra: desvío, cambio de cota, pasada con camisa, cambio de diámetro..."),
              motivo: z.string().min(3).max(400).describe("Por qué se resolvió así, según la fuente."),
              decidido_por: z.string().optional().describe("Quién decidió (rol o cargo), si la fuente lo dice."),
              fuente: z.string().min(1).describe("Archivo (ruta relativa) y página, fecha o número de acta."),
              cita: z.string().max(400).optional().describe("Texto breve de la fuente que lo muestra."),
              confianza: z.enum(["alta", "media", "baja"]).describe("Alta: la fuente lo dice explícito. Media: se deduce de dos fuentes. Baja: se deduce de una."),
            }),
          )
          .min(1)
          .max(30),
      },
      annotations: ESCRIBE,
    },
    seguro(async (args: { estudio: string; casos: CasoEntrada[] }) => {
      const casos = await estudios.casos(args.estudio, args.casos);
      return { casos: casos.map((c) => ({ id: c.id, proyecto: c.proyecto, interferencia: c.interferencia })) };
    }),
  );
}
