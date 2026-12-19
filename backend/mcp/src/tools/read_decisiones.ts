import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { DISCIPLINA, type RegistroDecisiones } from "../decisiones";
import { SOLO_LECTURA, seguro } from "./comun";

const TOPE = 50;

export function registrarReadDecisiones(server: McpServer, decisiones: RegistroDecisiones) {
  server.registerTool(
    "read_decisiones",
    {
      title: "Leer las decisiones del proyecto",
      description:
        "Decisiones que ya tomó el coordinador en un proyecto (la más nueva primero) y las restricciones " +
        "vigentes que dejaron. Léelas antes de proponer o decidir sobre un choque: no reabras lo ya " +
        "decidido sin decirlo y respeta las restricciones. Filtra por plano, disciplina o handle.",
      inputSchema: {
        proyecto: z.string().describe("Id del proyecto."),
        documento: z.string().optional().describe("Solo las de este plano."),
        disciplina: DISCIPLINA.optional().describe("Solo las que involucran esta disciplina."),
        handle: z.string().optional().describe("Solo las que involucran este handle del DWG."),
        incluir_reemplazadas: z.boolean().optional().describe("También las que otra decisión reemplazó (historial)."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (args: { proyecto: string; documento?: string; disciplina?: string; handle?: string; incluir_reemplazadas?: boolean }) => {
      const todas = await decisiones.listar(args);
      const vigente = (d: Record<string, unknown>) => !d.reemplazada_por;
      return {
        restricciones: todas.filter((d) => vigente(d) && d.restriccion).map((d) => ({ decision: d.id, restriccion: d.restriccion })),
        decisiones: { total: todas.length, truncado: todas.length > TOPE, items: todas.slice(0, TOPE) },
      };
    }),
  );
}
