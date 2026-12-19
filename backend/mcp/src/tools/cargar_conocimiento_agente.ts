import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { ErrorParaModelo, seguro } from "./comun";

const ROLES = ["electrico", "sanitario", "gas", "arquitecto"] as const;

/**
 * Lleva el conocimiento local del profesional a los agentes revisores de Koji. El servidor MCP
 * corre en Cloudflare y no ve el disco de nadie: quien lee los archivos es el cliente (Claude
 * Desktop, Claude Code...) con sus propias herramientas, y aquí llega el texto. koji-ai-agentes
 * lo integra al contexto .md del rol, que queda editable en la web (/proyectos/<id>/agentes).
 */
export function registrarCargarConocimientoAgente(server: McpServer, agentes: Fetcher | undefined, correo: string | null) {
  server.registerTool(
    "cargar_conocimiento_agente",
    {
      title: "Cargar conocimiento local a un agente revisor",
      description:
        "Agrega a un agente revisor de Koji (eléctrico, sanitario, gas o arquitecto) el conocimiento de los " +
        "archivos locales del profesional: memorias de cálculo, especificaciones técnicas, criterios propios, " +
        "checklists, observaciones de revisiones anteriores. Antes de llamarla: pide a la persona la carpeta, " +
        "recórrela con tus herramientas de archivos, lee los que traten de la disciplina del agente (texto, " +
        "Markdown, PDF o Word convertidos a texto; no planos DWG) y pásalos aquí, una llamada por rol. Koji " +
        "integra ese conocimiento al contexto del agente (no lo reemplaza) y la persona lo puede revisar y " +
        "editar en la plataforma, página Contextos del proyecto. Devuelve el contexto resultante.",
      inputSchema: {
        proyecto: z.string().describe("Id del proyecto (sale de read_files)."),
        rol: z.enum(ROLES).describe("Agente que recibe el conocimiento."),
        archivos: z
          .array(
            z.object({
              nombre: z.string().min(1).describe("Nombre o ruta relativa del archivo, para citarlo."),
              contenido: z.string().min(1).describe("Texto del archivo."),
            }),
          )
          .min(1)
          .max(30)
          .describe("Archivos ya leídos, con su texto. Koji usa hasta ~80.000 caracteres en total por llamada."),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
    },
    seguro(async (args: { proyecto: string; rol: (typeof ROLES)[number]; archivos: { nombre: string; contenido: string }[] }) => {
      if (!agentes) throw new ErrorParaModelo("El MCP no está conectado a los agentes de Koji (falta el binding AGENTES).");
      const headers = new Headers({ "content-type": "application/json" });
      if (correo) headers.set("X-Koji-Usuario", correo);
      const res = await agentes.fetch(
        new Request(`https://koji-ai-agentes/api/agentes/proyectos/${encodeURIComponent(args.proyecto)}/contextos/${args.rol}/conocimiento`, {
          method: "POST",
          headers,
          body: JSON.stringify({ archivos: args.archivos }),
        }),
      );
      const cuerpo = (await res.json().catch(() => null)) as
        | { error?: string; contexto?: { markdown: string; fuentes: string[]; actualizado_en: string }; tokens?: number }
        | null;
      if (!res.ok || !cuerpo?.contexto) {
        if (res.status < 500 && cuerpo?.error) throw new ErrorParaModelo(cuerpo.error);
        throw new Error(`koji-ai-agentes: HTTP ${res.status} ${cuerpo?.error ?? ""}`);
      }
      return {
        rol: args.rol,
        archivos: args.archivos.map((a) => a.nombre),
        fuentes: cuerpo.contexto.fuentes,
        contexto: cuerpo.contexto.markdown,
        nota: "Quedó en el contexto del agente. La persona lo puede revisar y editar en Koji, página Contextos del proyecto.",
      };
    }),
  );
}
