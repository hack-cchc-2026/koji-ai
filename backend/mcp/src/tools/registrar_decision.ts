import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { DISCIPLINA, type NuevaDecision, type RegistroDecisiones } from "../decisiones";
import { seguro } from "./comun";

export function registrarRegistrarDecision(server: McpServer, decisiones: RegistroDecisiones, correo: string) {
  server.registerTool(
    "registrar_decision",
    {
      title: "Registrar una decisión del coordinador",
      description:
        "Guarda lo que el coordinador de proyecto decidió sobre un choque o tema: qué propuestas se " +
        "consideraron, cuál queda, qué disciplina cede y por qué. Úsala solo cuando la persona " +
        "confirme la decisión, no con propuestas. Si cambia una decisión anterior, pasa su id en " +
        "`reemplaza` (no se borra nada). `restriccion` es una regla que debe respetar el resto del " +
        "proyecto (p. ej. \"la losa del piso 3 no se perfora\").",
      inputSchema: {
        proyecto: z.string().describe("Id del proyecto."),
        documento: z.string().optional().describe("Id del plano donde está el choque."),
        version: z.number().int().min(1).optional().describe("Número de versión del plano revisada."),
        asunto: z.string().min(1).describe("El choque o tema, en una frase (p. ej. \"Colector de alcantarillado cruza viga V-12, eje C\")."),
        handles: z.array(z.string()).optional().describe("Handles del DWG involucrados (salen de detect_choques)."),
        disciplinas: z.array(DISCIPLINA).optional().describe("Disciplinas involucradas."),
        propuestas: z
          .array(z.object({ disciplina: z.string(), propuesta: z.string() }))
          .optional()
          .describe("Propuestas consideradas, incluidas las rechazadas."),
        decision: z.string().min(1).describe("Lo que queda."),
        cede: DISCIPLINA.optional().describe("Disciplina que modifica su diseño."),
        motivo: z.string().min(1).describe("Por qué se eligió y por qué no las otras propuestas."),
        restriccion: z.string().optional().describe("Regla que queda para el resto del proyecto."),
        reemplaza: z.string().optional().describe("Id de la decisión vigente que esta cambia."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    seguro(async (args: NuevaDecision) => ({ decision: await decisiones.registrar(args, correo) })),
  );
}
