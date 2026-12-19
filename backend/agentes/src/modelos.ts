import { LIMITES } from "./config";
import type { ConfigLLM } from "./llm";
import type { Env } from "./tipos";

/** Especialistas con el modelo barato; orquestador (contextos y consolidación) con el más capaz. */
export function configLLM(env: Env, quien: "especialista" | "orquestador"): ConfigLLM {
  return {
    base_url: env.LLM_BASE_URL,
    modelo: quien === "orquestador" ? env.LLM_MODELO_ORQUESTADOR : env.LLM_MODELO_ESPECIALISTA,
    api_key: env.OPENCODE_API_KEY,
    max_tokens: LIMITES.max_tokens_salida,
    timeout_ms: LIMITES.timeout_llm_ms,
  };
}
