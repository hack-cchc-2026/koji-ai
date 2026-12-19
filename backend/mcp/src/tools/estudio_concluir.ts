import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ConclusionEntrada, RegistroEstudios } from "../estudios";
import { ESCRIBE, seguro } from "./comun";

const criterio = z.object({
  enunciado: z.string().min(5).max(400).describe("La regla, verificable (p. ej. \"El alcantarillado no cambia de cota; cede la eléctrica\")."),
  tipo: z.enum(["prioridad", "holgura", "maniobra_preferida", "prohibicion", "otro"]),
  evidencia: z.array(z.string()).optional().describe("Ids de los casos que lo muestran (de estudio_registrar_casos)."),
  fuentes: z.array(z.string()).optional().describe("Documentos que lo dicen por escrito (EETT, memorias), si no hay caso."),
});

export function registrarEstudioConcluir(server: McpServer, estudios: RegistroEstudios) {
  server.registerTool(
    "estudio_concluir",
    {
      title: "Cerrar el estudio con sus conclusiones",
      description:
        "Cierra el estudio: cómo revisa cada disciplina, cómo decide el coordinador, qué patrones de " +
        "resolución de interferencias se repiten, la calidad global de los datos y sus limitaciones. Cada " +
        "criterio cita los ids de los casos que lo respaldan: Koji calcula el soporte y la confianza (alta: 3 " +
        "o más casos en 2 o más proyectos; media: 2 casos; baja: 1 caso o solo documentos) y descarta ids que " +
        "no existen. No incluyas criterios sin evidencia ni fuente.",
      inputSchema: {
        estudio: z.string().describe("Id del estudio."),
        calidad_global: z.object({
          nivel: z.enum(["alta", "media", "baja", "insuficiente"]),
          explicacion: z.string().min(5).max(800).describe("Qué tan confiables son las conclusiones con estos datos y por qué."),
        }),
        perfiles: z
          .array(z.object({ disciplina: z.string(), resumen: z.string().min(5).max(800).describe("Cómo piensa esta disciplina al resolver interferencias."), criterios: z.array(criterio) }))
          .describe("Un perfil por disciplina con evidencia."),
        coordinador: z.object({ resumen: z.string().min(5).max(800).describe("Cómo decide el coordinador quién cede."), criterios: z.array(criterio) }),
        patrones: z
          .array(z.object({ interferencia: z.string(), resolucion: z.string(), casos: z.array(z.string()) }))
          .describe("Tipos de interferencia que se repiten y cómo se resuelven, con sus casos."),
        limitaciones: z.array(z.string()).describe("Lo que no se pudo concluir y por qué (datos que faltan, disciplinas sin casos...)."),
      },
      annotations: ESCRIBE,
    },
    seguro(async ({ estudio, ...c }: ConclusionEntrada & { estudio: string }) => {
      const d = await estudios.concluir(estudio, c);
      return {
        estudio: d.id,
        metricas: d.metricas,
        criterios: [...d.resultado!.perfiles.flatMap((p) => p.criterios.map((x) => ({ disciplina: p.disciplina, ...x }))), ...d.resultado!.coordinador.criterios.map((x) => ({ disciplina: "coordinador", ...x }))].map(
          (x) => ({ disciplina: x.disciplina, enunciado: x.enunciado, soporte_casos: x.soporte_casos, proyectos: x.proyectos, confianza: x.confianza }),
        ),
        evidencia_descartada: d.resultado!.evidencia_descartada,
      };
    }),
  );
}
