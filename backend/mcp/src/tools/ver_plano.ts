// MCP App: ver_plano muestra una maqueta 3D del plano dentro del chat (panel ui/plano.html).
// El modelo recibe solo un resumen; la geometría la pide el panel con geometria_plano, una tool
// que solo ve la app, para no llenar el contexto con miles de coordenadas.
import { RESOURCE_MIME_TYPE, registerAppResource, registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import { type McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { z } from "zod";
// Lo genera `bun run build:ui` (vite + singlefile). wrangler lo importa como texto (regla "Text"
// de wrangler.jsonc) y los tests también (test/html-como-texto.ts); los tipos de Bun dicen otra cosa.
import planoBundle from "../../dist-ui/plano.html";
import type { ClienteArchivos } from "../archivos";
import { armarMaqueta } from "../maqueta";
import { ErrorParaModelo, SOLO_LECTURA, seguro } from "./comun";

// La URI lleva una huella del HTML: los hosts guardan el recurso por URI, así que cada versión
// nueva del panel tiene otra URI y se vuelve a pedir sin reconectar el conector.
function huella(texto: string): string {
  let h = 0x811c9dc5; // FNV-1a de 32 bits
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, "0");
}
const planoHtml = planoBundle as unknown as string;
export const PLANO_URI = `ui://koji/plano-${huella(planoHtml)}.html`;

const argsPlano = {
  documento: z.string().describe("Id del plano (sale de read_files)."),
  version: z.number().int().min(1).optional().describe("Número de versión. Sin él, la última procesada."),
};

export function registrarVerPlano(server: McpServer, archivos: ClienteArchivos) {
  registerAppTool(
    server,
    "ver_plano",
    {
      title: "Ver plano en 3D",
      description:
        "Muestra el plano como maqueta 3D dentro del chat: muros y cuerpos cerrados levantados, " +
        "cada disciplina (estructura, sanitaria, eléctrica, clima, gas) en su propio nivel y los " +
        "choques marcados por gravedad. La persona puede girarla, apagar disciplinas y pasar a " +
        "vista 2D. Úsala cuando pidan ver, mostrar o visualizar un plano. Las alturas son " +
        "ilustrativas: los planos son 2D y no traen cotas de nivel; dilo si preguntan por alturas. " +
        "Para analizar los choques en detalle usa detect_choques.",
      inputSchema: argsPlano,
      annotations: SOLO_LECTURA,
      _meta: { ui: { resourceUri: PLANO_URI } },
    },
    seguro(async (args: { documento: string; version?: number }) => {
      const { documento, version, extraccion } = await archivos.extraccionDe(args.documento, args.version);
      if (extraccion.tipo !== "plano") throw new ErrorParaModelo("Ese documento es una norma, no un plano.");
      const m = armarMaqueta(extraccion);
      const resumen = { grave: 0, medio: 0, agudo: 0 };
      for (const c of m.choques) resumen[c.nivel]++;
      return {
        documento: { id: documento.id, nombre: documento.nombre },
        version: version.numero,
        unidades: m.unidades,
        capas: m.capas.map((c) => ({ nombre: c.nombre, disciplina: c.disciplina })),
        choques: resumen,
        omitidas: m.omitidas,
        nota: "La persona ya ve la maqueta 3D en el chat. Responde en 2 o 3 frases con lo que agregue algo; no la describas entera.",
      };
    }),
  );

  const geometria = seguro(async (args: { documento: string; version?: number }) => {
    const { extraccion } = await archivos.extraccionDe(args.documento, args.version);
    if (extraccion.tipo !== "plano") throw new ErrorParaModelo("Ese documento es una norma, no un plano.");
    return { ...armarMaqueta(extraccion) };
  });
  registerAppTool(
    server,
    "geometria_plano",
    {
      title: "Geometría de la maqueta",
      description: "Geometría de la maqueta 3D de un plano. Solo la usa el panel de ver_plano.",
      inputSchema: argsPlano,
      annotations: SOLO_LECTURA,
      _meta: { ui: { resourceUri: PLANO_URI, visibility: ["app"] } },
    },
    async (args: { documento: string; version?: number }) => {
      const r = await geometria(args);
      // La geometría va solo en structuredContent: repetida como texto doblaría el tamaño.
      return "isError" in r ? r : { ...r, content: [{ type: "text" as const, text: "Geometría de la maqueta para el panel." }] };
    },
  );

  const leer = async (u: URL) => ({
    contents: [
      {
        uri: u.href,
        mimeType: RESOURCE_MIME_TYPE,
        text: planoHtml,
        _meta: { ui: { prefersBorder: true, availableDisplayModes: ["inline", "fullscreen"] } },
      },
    ],
  });
  const descripcion = "Maqueta 3D de un plano";
  registerAppResource(server, "Maqueta del plano", PLANO_URI, { description: descripcion, mimeType: RESOURCE_MIME_TYPE }, leer);
  // Un chat abierto antes de un deploy pide la huella vieja: se responde con el panel actual.
  const conHuella = new ResourceTemplate("ui://koji/plano-{huella}.html", { list: undefined });
  server.registerResource(
    "Maqueta del plano (huellas anteriores)",
    conHuella,
    { description: descripcion, mimeType: RESOURCE_MIME_TYPE },
    leer,
  );
}
