import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { RegistroEstudios } from "../estudios";
import { ESCRIBE, seguro } from "./comun";

export function registrarEstudioIniciar(server: McpServer, estudios: RegistroEstudios, correo: string, web: string | undefined) {
  server.registerTool(
    "estudio_iniciar",
    {
      title: "Iniciar un estudio de proyectos",
      description:
        "Abre un estudio de los proyectos de una empresa (carpetas en el computador de la persona) para " +
        "concluir cómo revisa cada disciplina y cómo decide el coordinador. Úsala al empezar la rutina " +
        "estudiar_proyectos. Devuelve el id del estudio y la página de Koji donde se ve en vivo: dásela a la persona.",
      inputSchema: {
        nombre: z.string().min(1).describe("Nombre corto del estudio (p. ej. \"Proyectos de la constructora 2019-2025\")."),
        carpeta: z.string().min(1).describe("Carpeta raíz tal como la nombró la persona."),
      },
      annotations: ESCRIBE,
    },
    seguro(async (args: { nombre: string; carpeta: string }) => {
      const e = await estudios.iniciar(args.nombre, args.carpeta, correo);
      return { estudio: e.id, fase: e.fase, pagina: `${web ?? ""}/estudios/${e.id}` };
    }),
  );
}
