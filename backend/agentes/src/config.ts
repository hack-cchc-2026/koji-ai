// Roles y límites de la granja. Los límites existen para que una revisión no gaste tokens sin
// fin ni deje Durable Objects trabajando: al vencer el plazo o agotar el presupuesto, se cierra
// con lo que haya.
import type { Rol } from "./tipos";

export const LIMITES = {
  /** Ronda 1: cada uno revisa. Ronda 2: cada uno responde a los demás. */
  max_rondas: 2,
  /** Tope de tokens de toda la revisión (entrada + salida, todos los agentes). */
  max_tokens_revision: 250_000,
  /** Tope por especialista en toda la revisión. */
  max_tokens_agente: 60_000,
  /** Llamadas al LLM por especialista y ronda (incluye el reintento si el JSON no es válido). */
  max_llamadas_ronda: 2,
  /** Tokens de salida por llamada. Alto porque los modelos razonan antes de responder. */
  max_tokens_salida: 8_000,
  /** Plazo total: al vencer, la revisión se cierra con lo entregado. */
  plazo_s: 10 * 60,
  timeout_llm_ms: 150_000,
  /** Observaciones por especialista y ronda. */
  max_observaciones: 4,
  /** Recortes de lo que se manda al modelo (caracteres). */
  max_plano_md: 16_000,
  /** Tope del contexto .md. Al modelo se le pide `objetivo_contexto_md` para que no se corte. */
  max_contexto_md: 14_000,
  objetivo_contexto_md: 5_000,
  max_fragmento: 1_000,
  max_fragmentos: 6,
  /**
   * "Generar v2 con IA" (planificador-v2.ts): una llamada al LLM más un reintento por plan, como
   * máximo `max_planes_v2` planes por revisión. Peor caso: 3 × 2 llamadas de ~12 000 tokens de
   * entrada (el reintento repite la primera) y 8 000 de salida: ~US$ 0,10 por revisión a precio de lista.
   */
  max_planes_v2: 3,
  max_llamadas_v2: 2,
  /** Observaciones por plan (decididas y, sin decisión, sugeridas por los agentes). */
  max_observaciones_v2: 25,
  /** Entidades del plano que van al modelo por decisión, y a qué distancia del pin (metros). */
  max_entidades_v2: 40,
  radio_v2_m: 1.5,
  /** Desplazamiento máximo que la validación acepta (metros). */
  max_mover_v2_m: 1,
  /** Recorte del material que va al modelo (caracteres). */
  max_material_v2: 24_000,
  /** Decisiones del coordinador que van a cada agente, y su recorte en caracteres. */
  max_decisiones: 15,
  max_decisiones_md: 3_000,
  /** Cruces tubo × muro por alineación en compararPlanos. Los primeros van con rótulo y distancias. */
  max_cruces: 60,
  cruces_con_detalle: 18,
  /** Tope de la salida de compararPlanos. Lo que ocupa se descuenta de los resúmenes de plano, así
   * que el material de cada especialista no pasa de max_plano_md. */
  max_evidencia: 9_000,
  min_resumen_plano: 3_500,
  max_resumen_plano: 5_750,
  /** Candidatos que clasifica el LLM; el resto lo clasifican los datos de su línea. */
  max_candidatos_llm: 18,
} as const;

export const ROLES: Rol[] = ["electrico", "sanitario", "gas", "arquitecto"];

interface DefRol {
  nombre: string;
  prefijo: string;
  /** Qué revisa. Va en el prompt y en el contexto generado. */
  foco: string;
  /** Palabras para buscar normas (FTS, una por consulta) y para reconocer capas del plano. */
  normas: string[];
  capas: RegExp;
}

export const DEF_ROL: Record<Rol, DefRol> = {
  electrico: {
    nombre: "Especialista eléctrico",
    prefijo: "ele",
    foco:
      "instalaciones eléctricas interiores: tableros, circuitos, enchufes, iluminación, puesta a tierra, " +
      "canalizaciones, distancias a otras instalaciones (gas y agua) y recintos húmedos",
    normas: ["eléctrica", "eléctricas", "tablero", "enchufe", "circuito", "iluminación", "tierra", "SEC", "conductor"],
    capas: /ele|elec|ilum|enchuf|tabler|fuerza|corriente|alumbr|\bel\b/i,
  },
  sanitario: {
    nombre: "Especialista sanitario",
    prefijo: "san",
    foco:
      "agua potable fría y caliente, alcantarillado, ventilaciones sanitarias, artefactos, cámaras de " +
      "inspección, pendientes, recintos húmedos y su relación con otras instalaciones",
    normas: ["agua", "potable", "alcantarillado", "sanitaria", "artefacto", "desagüe", "cámara", "RIDAA", "ventilación"],
    capas: /san|agua|ap\b|alc|desag|ridaa|artef|aguas|plom|isom[eé]tric|tuber|pipe|domw|plumb/i,
  },
  gas: {
    nombre: "Especialista en gas",
    prefijo: "gas",
    foco:
      "instalaciones de gas: artefactos, ventilación de recintos con artefactos a gas, ductos de evacuación, " +
      "medidores, cañerías, distancias a instalaciones eléctricas y a aberturas",
    normas: ["gas", "combustible", "artefacto", "ventilación", "evacuación", "medidor", "cañería", "calefont"],
    capas: /gas|calef|combust/i,
  },
  arquitecto: {
    nombre: "Arquitecto",
    prefijo: "arq",
    foco:
      "arquitectura y OGUC: recintos, superficies mínimas, alturas, accesibilidad universal, vías de " +
      "evacuación, puertas y ventanas, iluminación y ventilación natural, y coordinación entre especialidades",
    normas: ["recinto", "superficie", "accesibilidad", "evacuación", "altura", "ventana", "puerta", "habitable", "OGUC"],
    capas: /arq|muro|tabiq|puert|vent|recint|cota|mobil|escal|text|nivel|wall|door|pilar|cols?\b/i,
  },
};

export const nombreEspecialista = (revision: string, rol: Rol) => `${revision}--${rol}`;
