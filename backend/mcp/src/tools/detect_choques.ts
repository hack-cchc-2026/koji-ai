import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import type { ClienteArchivos } from "../archivos";
import { CAPAS_FIERRO, CAPAS_TUBERIA, detectarChoques } from "../choques";
import { ErrorParaModelo, SOLO_LECTURA, seguro } from "./comun";

const MAX_GRUPOS = 100;
const redondear = (n: number) => Math.round(n * 100) / 100;

export function registrarDetectChoques(server: McpServer, archivos: ClienteArchivos) {
  server.registerTool(
    "detect_choques",
    {
      title: "Detectar choques",
      description:
        "Detecta choques (interferencias) entre elementos de un plano 2D. Dos cuerpos cerrados " +
        "(polilíneas cerradas, círculos y bloques) chocan si se superponen; tocarse en el borde no " +
        "cuenta, y un bloque es un solo cuerpo. " +
        "Los fierros solo se revisan contra tuberías: chocan si la cruzan o entran en ella. Fierros " +
        "y tuberías se reconocen por el nombre de su capa. Una tubería dibujada con líneas que cruza " +
        "las caras de un muro o tabique choca (regla tuberia_muro: grave contra muro, medio contra " +
        "tabique); si el cruce cae en una pasada o camisa dibujada, el choque trae la pasada y es " +
        "agudo. Una pasada dentro de un muro no es choque. Los sombreados (hatch) no se revisan. " +
        "Los choques de un mismo evento (las piezas de una cañería que cruzan un muro) vienen " +
        "agrupados. Cada grupo tiene un nivel según las disciplinas de sus capas: grave (fierro " +
        "contra tubería, o estructura contra instalaciones), medio (instalaciones entre sí, o " +
        "estructura contra estructura) o agudo (arquitectura o capas sin disciplina reconocida). " +
        "Vienen los más graves primero y, dentro de cada nivel, los de mayor área.",
      inputSchema: {
        documento: z.string().describe("Id del plano (sale de read_files)."),
        version: z.number().int().min(1).optional().describe("Número de versión. Sin él, la última procesada."),
        capas_fierro: z
          .string()
          .optional()
          .describe(`Expresión regular (sin importar mayúsculas) para las capas de fierros. Default: ${CAPAS_FIERRO}.`),
        capas_tuberia: z
          .string()
          .optional()
          .describe(`Expresión regular (sin importar mayúsculas) para las capas de tuberías. Default: ${CAPAS_TUBERIA}.`),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async (args: { documento: string; version?: number; capas_fierro?: string; capas_tuberia?: string }) => {
      const { version, extraccion } = await archivos.extraccionDe(args.documento, args.version);
      if (extraccion.tipo !== "plano") throw new ErrorParaModelo("Ese documento es una norma, no un plano.");
      for (const patron of [args.capas_fierro, args.capas_tuberia]) {
        if (patron === undefined) continue;
        try {
          new RegExp(patron);
        } catch {
          throw new ErrorParaModelo(`"${patron}" no es una expresión regular válida.`);
        }
      }

      const r = detectarChoques(extraccion.entidades, args.capas_fierro, args.capas_tuberia);
      const resumen = { grave: 0, medio: 0, agudo: 0 };
      for (const g of r.grupos) resumen[g.nivel]++;
      return {
        version: version.numero,
        unidades: extraccion.unidades,
        revisados: { cuerpos: r.cuerpos, fierros: r.fierros, tuberias: r.tuberias, muros: r.muros },
        choques: r.choques.length,
        resumen,
        grupos: {
          total: r.grupos.length,
          truncado: r.grupos.length > MAX_GRUPOS,
          items: r.grupos.slice(0, MAX_GRUPOS).map((g) => ({
            ...g,
            punto: g.punto.map(redondear),
            ...(g.area !== undefined ? { area: redondear(g.area) } : {}),
          })),
        },
        advertencias: r.advertencias,
      };
    }),
  );
}
