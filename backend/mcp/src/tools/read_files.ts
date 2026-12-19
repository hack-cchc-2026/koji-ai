import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ClienteArchivos } from "../archivos";
import { documentoCorto, indiceNorma, proyectoConDocumentos, resumenPlano, versionCorta } from "../recortes";
import { SOLO_LECTURA, seguro } from "./comun";

export function registrarReadFiles(server: McpServer, archivos: ClienteArchivos) {
  server.registerTool(
    "read_files",
    {
      title: "Leer archivos del proyecto",
      description:
        "Navega los archivos de los proyectos. Sin argumentos: lista los proyectos. Con `proyecto`: sus " +
        "planos y normas con la última versión. Con `documento`: un plano resumido (capas, recintos con " +
        "área, textos, cotas, bloques) o el índice de artículos de una norma. Empieza siempre por aquí " +
        "para obtener los ids que piden las demás tools.",
      inputSchema: {
        proyecto: z.string().optional().describe("Id del proyecto."),
        documento: z.string().optional().describe("Id del documento (plano o norma)."),
        version: z.number().int().min(1).optional().describe("Número de versión. Sin él, la última procesada."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (args: { proyecto?: string; documento?: string; version?: number }) => {
      if (args.documento) {
        const { documento, version, extraccion } = await archivos.extraccionDe(args.documento, args.version);
        return {
          documento: documentoCorto(documento),
          version: versionCorta(version),
          versiones: documento.versiones.map((v) => v.numero),
          contenido: extraccion.tipo === "plano" ? resumenPlano(extraccion) : indiceNorma(extraccion),
        };
      }
      if (args.proyecto) return { proyecto: proyectoConDocumentos(await archivos.proyecto(args.proyecto)) };
      const proyectos = await archivos.proyectos();
      return {
        proyectos: proyectos.map((p) => ({ id: p.id, nombre: p.nombre, descripcion: p.descripcion, planos: p.n_planos, normas: p.n_normas })),
      };
    }),
  );
}
