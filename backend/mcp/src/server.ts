import { McpServer } from "@modelcontextprotocol/server";
import { ClienteArchivos } from "./archivos";
import { registrarCargarConocimientoAgente } from "./tools/cargar_conocimiento_agente";
import { RegistroDecisiones } from "./decisiones";
import { RegistroEstudios } from "./estudios";
import { registrarEstudiarProyectos, registrarEstudioRutina } from "./prompts/estudiar_proyectos";
import type { Env } from "./tools/comun";
import { registrarCompararVersiones } from "./tools/comparar_versiones";
import { registrarCubicacion } from "./tools/cubicacion";
import { registrarDetectChoques } from "./tools/detect_choques";
import { registrarEstudioAvance } from "./tools/estudio_avance";
import { registrarEstudioConcluir } from "./tools/estudio_concluir";
import { registrarEstudioIniciar } from "./tools/estudio_iniciar";
import { registrarEstudioRegistrarCasos } from "./tools/estudio_registrar_casos";
import { registrarEstudioRegistrarProyecto } from "./tools/estudio_registrar_proyecto";
import { registrarReadDecisiones } from "./tools/read_decisiones";
import { registrarReadArticulo } from "./tools/read_articulo";
import { registrarReadEntidades } from "./tools/read_entidades";
import { registrarReadFiles } from "./tools/read_files";
import { registrarReadNormas } from "./tools/read_normas";
import { registrarRegistrarDecision } from "./tools/registrar_decision";
import { registrarVerPlano } from "./tools/ver_plano";

export type { Env } from "./tools/comun";

const INSTRUCCIONES = `koji-ai: herramientas sobre los planos y normas de proyectos de construcción.
- Empieza por read_files: lista proyectos, sus planos y normas, y da los ids que piden las demás.
- Planos: read_files resume uno (capas, recintos con área, textos, cotas); read_entidades trae
  geometría filtrada por capa, tipo o zona. Pide lo justo: un plano tiene miles de entidades.
- Normas: read_normas busca por tema; read_articulo trae el texto de un artículo. Cita norma y
  artículo en la respuesta.
- ver_plano: muestra el plano como maqueta 3D en el chat. Úsala cuando pidan ver o mostrar un plano.
- comparar_versiones: qué cambió entre dos versiones de un plano o norma.
- detect_choques y cubicacion: análisis sobre un plano.
- cargar_conocimiento_agente: lleva archivos locales del profesional (los lees tú) al contexto de un
  agente revisor (eléctrico, sanitario, gas, arquitecto). Úsala cuando pidan enseñarle o pasarle sus
  criterios o documentos a los agentes.
- Criterios de la empresa: los de cada disciplina (docs/criterios) se cargan al agente con
  cargar_conocimiento_agente o se suben como norma local "Criterios <Disciplina>". Al proponer cómo
  resolver un choque como especialista, búscalos con read_normas y cita el criterio.
- Decisiones: antes de proponer o decidir sobre un choque, lee read_decisiones del proyecto y respeta
  sus restricciones. Cuando el coordinador confirme qué queda, guárdalo con registrar_decision.
- Estudio de los proyectos de una empresa (carpetas en el computador de la persona): sigue la rutina
  del prompt estudiar_proyectos (o de la tool estudio_rutina, que la devuelve) y registra cada paso con
  las tools estudio_*.
Si una tool responde que no está implementada, dilo y no inventes el resultado.`;

/**
 * Un servidor nuevo por petición (sin estado). Cada tool vive en su archivo de src/tools/.
 * `correo`: la cuenta del token OAuth (null en local sin login); queda como autor de lo que se escribe.
 */
export function crearServidor(env: Env, correo: string | null = null): McpServer {
  const server = new McpServer({ name: "koji-ai", version: "0.1.0" }, { instructions: INSTRUCCIONES });
  const archivos = new ClienteArchivos(env.FILES);
  registrarReadFiles(server, archivos);
  registrarReadEntidades(server, archivos);
  registrarReadNormas(server, archivos);
  registrarReadArticulo(server, archivos);
  registrarCompararVersiones(server, archivos);
  registrarDetectChoques(server, archivos);
  registrarCubicacion(server, archivos);
  registrarVerPlano(server, archivos);
  registrarCargarConocimientoAgente(server, env.AGENTES, correo);
  const decisiones = new RegistroDecisiones(env.DB);
  registrarReadDecisiones(server, decisiones);
  registrarRegistrarDecision(server, decisiones, correo ?? "local");
  const estudios = new RegistroEstudios(env.DB);
  registrarEstudioIniciar(server, estudios, correo ?? "local", env.WEB_URL);
  registrarEstudioAvance(server, estudios);
  registrarEstudioRegistrarProyecto(server, estudios);
  registrarEstudioRegistrarCasos(server, estudios);
  registrarEstudioConcluir(server, estudios);
  registrarEstudiarProyectos(server);
  registrarEstudioRutina(server);
  return server;
}
