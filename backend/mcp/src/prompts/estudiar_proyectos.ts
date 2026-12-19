// Rutina para estudiar los proyectos de una empresa desde el computador de una persona. Es un
// prompt MCP (en Claude Code, el comando /mcp__<conector>__estudiar_proyectos) y también la tool
// estudio_rutina, para clientes que no muestran prompts (Codex, Cursor y otros). El servidor
// no ve el disco: quien recorre y lee las carpetas es el cliente, con sus propias herramientas, y
// deja cada paso en Koji con las tools estudio_* para que se vea en /estudios/<id>.
import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { SOLO_LECTURA, seguro } from "../tools/comun";

export const RUTINA = `# Rutina: estudiar los proyectos de la empresa

Objetivo: revisar las carpetas de proyectos de esta persona y concluir, con evidencia, cómo revisa
cada disciplina (arquitectura, estructura, sanitaria, eléctrica, clima, gas), cómo decide el
coordinador quién cede y cómo se resuelven las interferencias. Todo lo que hagas queda en Koji para
que el equipo vea qué revisaste, con qué métricas y con qué evidencia.

Reglas:
- Lee los archivos con tus herramientas (listar, buscar, leer). No modifiques, muevas ni borres
  nada en las carpetas. No subas archivos completos a Koji: solo conteos, conclusiones y citas
  breves (máximo 400 caracteres).
- Cada conclusión debe salir de un documento que leíste. Si los datos no alcanzan, dilo: "sin
  evidencia suficiente" es un resultado válido y útil.
- Anota tu avance con estudio_avance cada vez que termines un grupo de lecturas o cambies de fase
  (con archivos_leidos = los que abriste y leíste). Es lo que el equipo ve en vivo.
- Cuida el contexto: no leas archivos enormes completos. Lee índices, primeras páginas, actas y
  secciones relevantes. Los DWG no se leen: cuenta sus versiones por el nombre (R01, rev B, fechas).
- PDF: léelos con tu herramienta de lectura. Word: en macOS, \`textutil -convert txt -stdout <archivo>\`.

## Fase 0. Inicio
1. Confirma con la persona la carpeta raíz{CARPETA}.
2. Llama estudio_iniciar (nombre{NOMBRE} y carpeta). Dale a la persona el enlace de la página.

## Fase 1. Inventario (fase "inventario")
1. Recorre la carpeta raíz e identifica los proyectos (normalmente una carpeta por proyecto).
2. Por proyecto, cuenta archivos por tipo: planos (DWG/DXF), PDF, Word, planillas, otros. Sin abrirlos.
3. Identifica por nombre y carpeta: planos con varias versiones, actas o minutas de coordinación,
   RDI o consultas técnicas, especificaciones técnicas (EETT) por especialidad y memorias de cálculo.
4. Anota en la bitácora cuántos proyectos y archivos encontraste.

## Fase 2. Calidad de los datos (fase "calidad")
Para cada proyecto, abre una muestra de sus documentos de coordinación (2 a 5) y califica de 0 a 3:
- versiones: 0 sin planos; 1 una versión por plano; 2 algunos planos con varias versiones; 3
  versiones sucesivas con revisión o fecha.
- actas (actas, minutas, RDI, correos exportados): 0 nada; 1 pocas y sueltas; 2 varias con fecha;
  3 sistemáticas, con acuerdos y responsables.
- especificaciones (EETT y memorias por especialidad): 0 ninguna; 1 una disciplina; 2 varias; 3
  todas las del proyecto.
- trazabilidad (se puede ligar un cambio con su motivo): 0 no; 1 a veces; 2 seguido; 3 casi
  siempre (el acta cita el plano o la revisión).
El proyecto es apto si suma 6 o más y tiene actas o trazabilidad de al menos 1. Registra cada
proyecto con estudio_registrar_proyecto, con una nota que diga qué hay y qué falta.

## Fase 3. Evidencia (fase "evidencia")
1. Prioriza los proyectos aptos con mayor puntaje (hasta 8 si hay muchos).
2. Lee sus actas, RDI y observaciones de revisión buscando interferencias entre disciplinas y cómo
   se resolvieron: qué chocaba, quién cedió, cómo (desvío, cambio de cota, pasada, cambio de
   diámetro, reubicación) y por qué.
3. Lee las EETT y memorias de cada especialidad buscando criterios escritos: prioridades,
   holguras, maniobras preferidas y lo que no se acepta.
4. Registra los casos con estudio_registrar_casos (fuente con archivo y página o fecha, y una cita
   breve). Guarda los ids que te devuelve.

## Fase 4. Síntesis (fase "sintesis")
1. Agrupa los casos por par de disciplinas y por tipo de interferencia.
2. Para cada disciplina con casos o EETT, escribe cómo piensa: qué defiende, qué cede, qué no
   acepta. Cada criterio cita los ids de sus casos (o los documentos que lo dicen).
3. Para el coordinador: quién cede ante quién, con qué criterio decide (costo, plazo, gravedad,
   obra ejecutada) y quién decide.
4. Anota en la bitácora qué disciplinas tienen evidencia y cuáles no.

## Fase 5. Resultado
1. Llama estudio_concluir con la calidad global de los datos, los perfiles por disciplina, el
   coordinador, los patrones y las limitaciones. Koji calcula la confianza de cada criterio desde
   sus casos: no la inventes.
2. Muestra a la persona un resumen: proyectos revisados y aptos, archivos leídos, casos, criterios
   por confianza, y lo más importante de cada disciplina y del coordinador. Dale el enlace.
3. Explícale que los criterios no pasan solos a los agentes revisores: una persona los revisa en la
   página del estudio y aprueba ahí cuáles se aplican y a qué proyecto de Koji. Tú no puedes
   cargarlos.`;

/** La rutina con la carpeta y el nombre propuestos, si vienen. */
export const rutina = (carpeta?: string, nombre?: string) =>
  RUTINA.replace("{CARPETA}", carpeta ? ` (propuesta: "${carpeta}")` : "").replace("{NOMBRE}", nombre ? `: "${nombre}"` : "");

export function registrarEstudiarProyectos(server: McpServer) {
  server.registerPrompt(
    "estudiar_proyectos",
    {
      title: "Estudiar los proyectos de la empresa",
      description:
        "Rutina guiada: recorre las carpetas de proyectos de este computador, evalúa la calidad de los datos, " +
        "junta casos de interferencias resueltas y concluye cómo revisa cada disciplina y cómo decide el " +
        "coordinador. Cada paso queda en Koji (página del estudio) con sus métricas.",
      argsSchema: z.object({
        carpeta: z.string().optional().describe("Carpeta raíz con los proyectos."),
        nombre: z.string().optional().describe("Nombre del estudio."),
      }),
    },
    ({ carpeta, nombre }) => ({
      messages: [
        {
          role: "user" as const,
          content: {
            type: "text" as const,
            text: rutina(carpeta, nombre),
          },
        },
      ],
    }),
  );
}

/** La misma rutina como tool: hay clientes MCP que leen y escriben el disco pero no muestran prompts. */
export function registrarEstudioRutina(server: McpServer) {
  server.registerTool(
    "estudio_rutina",
    {
      title: "Rutina para estudiar los proyectos de la empresa",
      description:
        "Devuelve las instrucciones paso a paso para estudiar las carpetas de proyectos de este computador: " +
        "cómo evaluar la calidad de los datos, juntar casos de interferencias resueltas y concluir cómo revisa " +
        "cada disciplina y cómo decide el coordinador, registrando todo con las tools estudio_*. Llámala primero " +
        "cuando te pidan estudiar o revisar los proyectos de la empresa, y síguela.",
      inputSchema: {
        carpeta: z.string().optional().describe("Carpeta raíz con los proyectos, si la persona la nombró."),
        nombre: z.string().optional().describe("Nombre del estudio, si la persona lo dio."),
      },
      annotations: SOLO_LECTURA,
    },
    seguro(async ({ carpeta, nombre }: { carpeta?: string; nombre?: string }) => ({ rutina: rutina(carpeta, nombre) })),
  );
}
