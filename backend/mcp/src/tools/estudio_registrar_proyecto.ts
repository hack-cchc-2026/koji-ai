import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ProyectoEntrada, RegistroEstudios } from "../estudios";
import { ESCRIBE, seguro } from "./comun";

const n = z.number().int().min(0);
const nota03 = z.number().int().min(0).max(3);

export function registrarEstudioRegistrarProyecto(server: McpServer, estudios: RegistroEstudios) {
  server.registerTool(
    "estudio_registrar_proyecto",
    {
      title: "Registrar un proyecto y la calidad de sus datos",
      description:
        "Registra un proyecto del estudio: cuántos archivos tiene por tipo, qué documentos de coordinación " +
        "hay, qué disciplinas aparecen y la calidad de sus datos de 0 a 3 por dimensión, según la rúbrica de " +
        "la rutina estudiar_proyectos. `apto` dice si sirve para concluir criterios. Si lo registras de nuevo " +
        "con el mismo nombre, se reemplaza.",
      inputSchema: {
        estudio: z.string().describe("Id del estudio."),
        nombre: z.string().min(1).describe("Nombre del proyecto (el de su carpeta). Úsalo igual en los casos."),
        carpeta: z.string().optional().describe("Ruta relativa a la carpeta raíz."),
        periodo: z.string().optional().describe("Años del proyecto, si se ven (p. ej. \"2021-2022\")."),
        archivos: z.object({ planos: n, pdf: n, word: n, planillas: n, otros: n }).describe("Archivos por tipo (planos = DWG/DXF)."),
        documentos: z
          .object({ versiones_planos: n, actas: n, rdis: n, especificaciones: n, memorias: n })
          .describe("Planos con más de una versión, actas o minutas de coordinación, RDI o consultas, EETT y memorias de cálculo."),
        disciplinas: z.array(z.string()).describe("Disciplinas que aparecen: estructura, sanitaria, electrica, clima, gas, arquitectura..."),
        calidad: z
          .object({ versiones: nota03, actas: nota03, especificaciones: nota03, trazabilidad: nota03 })
          .describe("Calidad de los datos, de 0 a 3 por dimensión (rúbrica de la rutina)."),
        apto: z.boolean().describe("Si los datos alcanzan para sacar criterios de este proyecto."),
        nota: z.string().max(400).describe("Por qué esa calidad: qué hay y qué falta."),
      },
      annotations: ESCRIBE,
    },
    seguro(async ({ estudio, ...p }: ProyectoEntrada & { estudio: string }) => ({ proyecto: await estudios.proyecto(estudio, p) })),
  );
}
